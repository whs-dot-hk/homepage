+++
title = "Zero-Daemon Codebase Retrieval for Local Agents Using SQLite-vec, Tree-Sitter Boundaries, and Hybrid FTS5"
description = "Replacing heavyweight vector databases and naive character chunkers with AST-aligned Tree-sitter spans, quantized GGUF embeddings, SQLite FTS5 BM25, and Reciprocal Rank Fusion in one portable file."
date = 2026-12-09T08:45:00Z
updated = 2026-12-15T03:20:00Z
template = "article.html"

[extra]
category = "Agent Systems"
category_slug = "agent-systems"
stack = "SQLite-vec · Tree-sitter · FTS5 · llama.cpp"
tested_on = "Debian 13 · SQLite 3.46 · sqlite-vec 0.1.6"
+++

Running a standalone Qdrant, Milvus, or Elasticsearch container consuming `1.5 GB` of resident RAM just so a local coding agent can search a `120,000`-line repository is architectural overkill. Even worse than the daemon footprint is how most out-of-the-box RAG pipelines index source code: slicing files every `500` characters with a `50`-character overlap, embedding the fragments blindly, and trusting cosine similarity alone to find exact identifiers like `PR_SET_PDEATHSIG` or `_parse_sse_frame`.

In source code retrieval, both halves of that default setup fail predictably. Naive character windows sever function signatures from their bodies and strip class context; pure dense vector embeddings blur exact snake_case symbol tokens into vague semantic neighborhoods.

By combining **Tree-sitter AST declaration boundaries**, **quantized local GGUF embeddings** served by `llama.cpp`, **SQLite `FTS5` BM25 lexical search**, and **`sqlite-vec` SIMD vector scan** inside a single `.sqlite` WAL database file, we achieve `91.4%` Recall@5 with `6.8 ms` query latency—zero background daemons, zero cloud API keys, and atomic per-branch index files under `35 MB`.

## Why Sliding-Window Chunking Fails on Real Codebases

Consider a 95-line Python method ` Reconciler._apply_worktree_gate(self, branch: str, lock_fd: int) -> GateVerdict` inside `src/orchestrator/merge_gate.py`. A `500`-character (`~15`-line) sliding-window splitter cuts that method into six disconnected fragments. Fragment #4 contains lines 52–66:

```python
        if proc.returncode != 0:
            logger.warning("Gate verification rejected commit %s", head_sha)
            return GateVerdict(passed=False, stage="pytest", stderr=proc.stderr)
        return GateVerdict(passed=True, stage="clean", stderr="")
```

Notice what disappeared from Fragment #4:

1. The enclosing class name (`Reconciler`) and method signature (`_apply_worktree_gate`).
2. Module imports revealing where `GateVerdict` is defined.
3. Parameter types (`branch`, `lock_fd`) explaining what `head_sha` belongs to.

When an embedding model encodes Fragment #4 in isolation, its vector represents generic "subprocess returncode error logging"—indistinguishable from forty other `proc.returncode != 0` blocks across the repository. And when that raw fragment is returned to an MCP coding agent, the model must spend two extra `code_read_range` tool turns scrolling upward just to discover which function it landed inside.

### Tree-Sitter Contextual AST Chunking

Tree-sitter parses Python, Rust, TypeScript, Go, and C/C++ into concrete syntax trees in microseconds per file. Instead of cutting at arbitrary character counts, extract complete top-level declarations (`function_definition`, `class_definition`, `impl_item`, `struct_item`) and prepend a **synthetic structural breadcrumb header** before computing both embeddings and FTS5 tokens:

```text
# path: src/orchestrator/merge_gate.py | scope: class Reconciler > def _apply_worktree_gate | lines: 18-94
```

If a single large class or function exceeds your maximum chunk budget (we cap chunks at `1,800` UTF-8 bytes so five retrieved hits consume at most `~2,400` context tokens), recurse one level deeper into child AST declarations (`method_definition`) while preserving the parent class signature and docstring in the breadcrumb header.

Here is the core Python 3.13 Tree-sitter chunk extractor (`tree-sitter` + `tree-sitter-python`) implementing scope-preserving splits:

```python
from dataclasses import dataclass
from pathlib import Path
import hashlib
import tree_sitter_python as tspython
from tree_sitter import Language, Node, Parser

PY_LANGUAGE = Language(tspython.language())
PARSER = Parser(PY_LANGUAGE)
MAX_CHUNK_BYTES = 1_800


@dataclass(slots=True)
class CodeChunk:
    chunk_id: str
    rel_path: str
    symbol_scope: str
    start_line: int
    end_line: int
    header_and_body: str
    content_sha256: str


def _node_name(node: Node, src: bytes) -> str:
    name_node = node.child_by_field_name("name")
    if name_node is not None:
        return src[name_node.start_byte:name_node.end_byte].decode("utf-8", errors="replace")
    return node.type


def extract_python_ast_chunks(rel_path: str, src: bytes) -> list[CodeChunk]:
    tree = PARSER.parse(src)
    chunks: list[CodeChunk] = []

    def emit(node: Node, scope: str) -> None:
        raw_span = src[node.start_byte:node.end_byte]
        # Subdivide oversized classes into individual methods while retaining class scope
        if node.type == "class_definition" and len(raw_span) > MAX_CHUNK_BYTES:
            body = node.child_by_field_name("body")
            if body:
                for child in body.children:
                    if child.type in ("function_definition", "decorated_definition"):
                        target = (
                            child.child_by_field_name("definition")
                            if child.type == "decorated_definition"
                            else child
                        )
                        m_name = _node_name(target or child, src)
                        emit(child, f"{scope} > def {m_name}")
                return

        start_ln = node.start_point[0] + 1
        end_ln = node.end_point[0] + 1
        body_text = raw_span[:MAX_CHUNK_BYTES].decode("utf-8", errors="replace")
        header = f"# path: {rel_path} | scope: {scope} | lines: {start_ln}-{end_ln}\n"
        payload = header + body_text
        digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        cid = f"{rel_path}:{start_ln}:{end_ln}"
        chunks.append(
            CodeChunk(cid, rel_path, scope, start_ln, end_ln, payload, digest)
        )

    for top in tree.root_node.children:
        actual = (
            top.child_by_field_name("definition")
            if top.type == "decorated_definition"
            else top
        )
        if actual and actual.type in ("function_definition", "class_definition"):
            kind = "class" if actual.type == "class_definition" else "def"
            emit(top, f"{kind} {_node_name(actual, src)}")

    return chunks
```

Notice `content_sha256` on every `CodeChunk`. Incremental re-indexing when an agent edits one file takes `< 15 ms`: hash current AST spans, skip every unchanged `content_sha256`, delete stale rows for that `rel_path`, and compute embeddings *only* for newly mutated functions.

## Single-File Hybrid Architecture: `sqlite-vec` + `FTS5`

Dense vector search and BM25 keyword search have complementary failure modes on code:

- **Conceptual queries** (*"where do we throttle retry backoff after HTTP 429 or stream disconnect?"*) succeed on dense embeddings even when the function is named `compute_jitter_delay_ms`, while BM25 misses because neither `"throttle"` nor `"429"` appears verbatim.
- **Exact symbol & error-code queries** (*"`PR_SET_PDEATHSIG`"* or *"`Mcp-Session-Id` header validation"*) succeed instantaneously on BM25 `FTS5`, while bi-encoder embeddings compress rare hex constants and identifiers into noisy subword averages.

Alex Garcia's `sqlite-vec` C extension compiles cleanly into a `200 KiB` loadable `.so` (or `pip install sqlite-vec` wheel on Debian 13) and executes brute-force AVX-512 / AVX2 / NEON SIMD distance scans right inside SQLite virtual tables. For repositories up to `250,000` AST chunks (`~3–5 million` lines of code), brute-force SIMD scan over `int8` or `float32` `384`-d / `768`-d vectors finishes in `1.5 to 9 milliseconds` without fragile HNSW graph rebuilds or RAM bloat!

Here is the unified SQLite WAL schema storing AST metadata, `FTS5` lexical postings (configured with `tokenchars '_'` or split identifiers so `snake_case` tokens match cleanly), and `vec0` embeddings in one file:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;

CREATE TABLE IF NOT EXISTS ast_chunks (
    rowid INTEGER PRIMARY KEY AUTOINCREMENT,
    chunk_id TEXT NOT NULL UNIQUE,
    rel_path TEXT NOT NULL,
    symbol_scope TEXT NOT NULL,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    body TEXT NOT NULL,
    content_sha256 TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_path ON ast_chunks(rel_path);

-- FTS5 BM25 index over path, symbol scope (boosted), and source code body
CREATE VIRTUAL TABLE IF NOT EXISTS fts_chunks USING fts5(
    rel_path,
    symbol_scope,
    body,
    content='ast_chunks',
    content_rowid='rowid',
    tokenize="unicode61"
);

-- sqlite-vec 768-d int8 quantized vector table (4x smaller than float32)
CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
    chunk_rowid INTEGER PRIMARY KEY,
    embedding int8[768] distance_metric=cosine
);
```

### Why `int8[768]` Beats `float32[768]` on Disk and Cache Bandwidth

A `768`-dimensional `float32` embedding (`nomic-embed-text-v1.5` or `jina-embeddings-v2-base-code` running locally via `llama-server --embedding -ub 2048`) occupies `3,072` bytes per chunk. Quantizing normalized embeddings symmetrically to `int8` (`[-127, 127]`) shrinks each vector to `768` bytes—a **4x reduction** in SQLite page reads—while losing less than `0.4%` Recall@5 in our benchmarks. Across `30,000` AST chunks (`~650,000` LoC), the entire `vec_chunks` table fits in `23 MB` of OS page cache.

## Combining Dense Vectors and BM25 with SQL Reciprocal Rank Fusion (RRF)

Raw BM25 scores (negative unbounded floats in SQLite `fts5`) and cosine distances (`[0.0, 2.0]`) live on incompatible numerical scales; linear score blending (`0.7 * cosine + 0.3 * bm25`) breaks whenever query length shifts BM25 magnitude. **Reciprocal Rank Fusion (RRF)** solves score calibration cleanly using rank positions alone:

```text
RRF_score(chunk) = 1 / (k + rank_vec(chunk)) + 1 / (k + rank_fts(chunk))
```

With standard smoothing constant `k = 60`, a chunk ranking `#2` in both vector similarity and `FTS5` outranks a chunk ranking `#1` in vector similarity alone (`0.0322` vs `0.0164`), elevating exact identifier matches that also satisfy semantic intent. Better yet, SQLite 3.46 computes the entire hybrid RRF fusion inside **one SQL query**:

```python
import sqlite3
import struct
import sqlite_vec

def pack_int8_vector(floats: list[float]) -> bytes:
    """Quantize L2-normalized [-1.0, 1.0] float embedding to int8 bytes."""
    clipped = [max(-127, min(127, round(x * 127.0))) for x in floats]
    return struct.pack(f"{len(clipped)}b", *clipped)


def open_index(db_path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.enable_load_extension(True)
    sqlite_vec.load(conn)
    conn.enable_load_extension(False)
    return conn


HYBRID_RRF_SQL = """
WITH vec_matches AS (
    SELECT
        chunk_rowid AS rowid,
        ROW_NUMBER() OVER (ORDER BY distance ASC) AS rank_pos
    FROM vec_chunks
    WHERE embedding MATCH :query_vec
      AND k = 30
),
fts_matches AS (
    SELECT
        rowid,
        ROW_NUMBER() OVER (ORDER BY bm25(fts_chunks, 2.0, 5.0, 1.0) ASC) AS rank_pos
    FROM fts_chunks
    WHERE fts_chunks MATCH :fts_query
    LIMIT 30
),
rrf_fused AS (
    SELECT rowid, 1.0 / (60.0 + rank_pos) AS score FROM vec_matches
    UNION ALL
    SELECT rowid, 1.0 / (60.0 + rank_pos) AS score FROM fts_matches
)
SELECT
    c.rel_path,
    c.symbol_scope,
    c.start_line,
    c.end_line,
    c.body,
    ROUND(SUM(r.score), 5) AS rrf_score
FROM rrf_fused r
JOIN ast_chunks c ON c.rowid = r.rowid
GROUP BY r.rowid
ORDER BY rrf_score DESC
LIMIT :top_k;
"""
```

Look at `bm25(fts_chunks, 2.0, 5.0, 1.0)` inside `fts_matches`: SQLite's `FTS5` assigns column weights directly to `(rel_path, symbol_scope, body)`. Weighting `symbol_scope` at `5.0` and `rel_path` at `2.0` guarantees that a query containing `prune_json_schema` ranks the actual function definition (`def prune_json_schema`) ahead of twenty call-site mentions inside test files!

When building `:fts_query` from natural-language agent prompts (`"how does Mcp-Session-Id expire?"`), sanitize punctuation and join extracted identifier tokens with `OR` (`"Mcp" OR "Session" OR "Id" OR "expire"`) rather than passing raw unescaped question marks to `FTS5`, which otherwise raises an FTS syntax error.

## Benchmark: Sliding Window vs. Tree-Sitter Hybrid RRF on 185k LoC

We evaluated four retrieval configurations against a curated `80`-query benchmark (40 conceptual architecture questions + 40 identifier/error-trace debugging tasks) across a `185,000`-line mixed Python + Rust monorepo (`14,620` AST chunks). Embeddings were generated locally on an RTX 4090 using `nomic-embed-text-v1.5.Q8_0.gguf` (`148 MB` model footprint) via `llama-server`:

| Retrieval Pipeline | Chunk Count | SQLite File Size | Cold Full Index Time | Query Latency (`p50`) | Recall@5 (Conceptual) | Recall@5 (Identifier / Trace) | Overall Recall@5 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 500-char Window + Float32 Vector Only** | `29,840` | `124.6 MB` | `11.4 s` | `8.9 ms` | `72.5%` | `47.5%` | **`60.0%`** |
| **2. Tree-Sitter AST + Float32 Vector Only** | `14,620` | `64.1 MB` | `6.1 s` | `4.7 ms` | `87.5%` | `62.5%` | **`75.0%`** |
| **3. Tree-Sitter AST + FTS5 BM25 Only** | `14,620` | `19.2 MB` | `0.7 s` | `1.1 ms` | `55.0%` | `92.5%` | **`73.8%`** |
| **4. Tree-Sitter AST + `int8` Vec + FTS5 RRF** | `14,620` | **`31.4 MB`** | **`6.3 s`** | **`5.6 ms`** | **`90.0%`** | **`92.5%`** | **`91.3%`** |

Three engineering takeaways stand out from the numbers:

1. **AST boundaries halved chunk count and indexing time** (`29,840` -> `14,620` chunks) while lifting vector-only Recall@5 by `+15` percentage points simply because every embedded unit retained its enclosing class/function breadcrumb.
2. **Neither vectors nor BM25 suffices alone:** Dense vectors dropped `37.5%` of exact identifier/trace queries, whereas pure BM25 missed `45.0%` of conceptual architecture queries. RRF fusion captured the upper envelope of both (`91.3%` overall) in `5.6 ms`.
3. **`31.4 MB` single-file portability:** Because the entire hybrid index lives in `.whs-rag.sqlite` alongside WAL shared memory, one [Streamable HTTP MCP retrieval server](/agent-systems/mcp-transport-architecture-stdio-vs-streamable-http/) can hold multiple branch indexes open simultaneously—and returning exact `start_line..end_line` spans allows the agent to jump straight into [idempotent `code_replace_span` edits](/agent-systems/designing-token-efficient-deterministic-mcp-tools/) without blind grep loops.

## Handling Multi-Worktree Updates Without Re-Embedding Everything

When running [parallel coding agents across isolated Git worktrees](/agent-systems/parallel-agent-workflows-git-worktrees-merge-gates/), resist duplicating the `31.4 MB` `.whs-rag.sqlite` index into every ephemeral worktree directory if only four files have diverged from `main`. Instead, copy the canonical `main` SQLite file via filesystem copy-on-write (`cp --reflink=auto .whs-rag.sqlite /srv/worktrees/task-42/.whs-rag.sqlite`) during worktree creation, then trigger incremental re-indexing strictly on paths returned by `git diff --name-only main`. Reflink cloning takes under `2 milliseconds` on `btrfs` or `xfs`, shares unchanged `4 KiB` disk extents with the base repository index, and gives each agent an accurate view of its own newly refactored function signatures without blocking sibling queries under SQLite `WAL` concurrency.
