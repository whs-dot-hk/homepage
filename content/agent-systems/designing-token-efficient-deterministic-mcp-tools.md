+++
title = "Designing Token-Efficient MCP Servers: Schema Pruning, Bounded Pagination, and Idempotent Error Contracts"
description = "Why auto-generated REST-to-MCP wrappers exhaust local KV-cache budgets, and how to engineer coarse-grained MCP tools with byte-capped pagination and self-correcting error hints in Python."
date = 2026-12-03T09:15:00Z
updated = 2026-12-14T18:10:00Z
template = "article.html"

[extra]
category = "Agent Systems"
category_slug = "agent-systems"
stack = "MCP · Python 3.13 · JSON Schema"
tested_on = "Debian 13 · Qwen2.5-Coder-32B-Instruct Q4_K_M"
+++

The fastest way to ruin a local coding agent is to run an OpenAPI-to-MCP code generator against an internal REST service and mount all forty resulting endpoints into the session. Before you type a single character of your prompt, `llama-server` must tokenize and prefill every JSON Schema registered in `tools/list`. Forty verbose CRUD schemas routinely consume **18,000 to 24,000 prompt tokens** on turn zero.

On a single-GPU workstation with `24 GB` of VRAM running a `32B` `Q4_K_M` checkpoint at a `32,768`-token context limit, burning `19,000` tokens on static tool definitions leaves barely `13,000` tokens for system instructions, repository diffs, compiler traces, and multi-step reasoning. Worse, tool-selection accuracy degrades sharply once overlapping schemas compete for attention heads in quantized `14B`–`32B` models.

Engineering reliable MCP servers for local and self-hosted agents requires treating **context tokens as a scarce L1 cache**. Below are the concrete schema-pruning measurements, byte-bounded pagination contracts, and structured self-healing error patterns we enforce across every Python MCP server in our lab.

## Measuring the Hidden Token Tax of `tools/list`

When an MCP host connects to your server, it fetches `tools/list` and injects each tool's `name`, `description`, and `inputSchema` into the model's system prompt (or native tool-calling template). Auto-generated schemas from Pydantic or OpenAPI carry massive structural bloat: `$defs` indirections, redundant `title` fields on every property, unconstrained `anyOf: [{"type": "string"}, {"type": "null"}]` unions for optional parameters, and 300-word marketing docstrings.

We measured exact prompt token footprints using the Qwen2.5-Coder tokenizer across three MCP server designs exposing identical repository and issue-tracker capabilities:

| MCP Server Design Pattern | Tool Count | `tools/list` JSON Bytes | Prefill Token Cost | Tool-Selection Accuracy (`32B Q4_K_M`, 50 Tasks) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Raw OpenAPI 1:1 Wrapper** (`get_issue`, `list_issues`, `update_issue_title`, `update_issue_state`, ...) | 42 tools | `71,400 B` | `19,280 tokens` | `64%` (frequent wrong-endpoint & null-union failures) |
| **2. Trimmed 1:1 Schema** (stripped `title`, `$defs` inlined, concise descriptions) | 42 tools | `34,900 B` | `9,140 tokens` | `78%` (still confuses overlapping list/search endpoints) |
| **3. Coarse-Grained Intent Tools** (`issue_query`, `issue_mutate`, `code_read_range`, `code_search`, `patch_apply`) | 5 tools | `4,820 B` | `1,260 tokens` | `96%` (deterministic parameter fill & zero hallucinated tools) |

Collapsing 42 fine-grained REST wrappers into 5 intent-aligned tools saved **18,020 tokens per conversation**—reclaiming over `55%` of a `32K` KV cache—while raising first-try tool accuracy from `64%` to `96%`.

## Principle 1: Coarse-Grained Intent Consolidation and Flat JSON Schemas

REST APIs decompose operations around resource URLs and HTTP verbs for caching and authorization granularity. LLM agents do not benefit from micro-endpoints like `get_file_metadata`, `get_file_line_count`, `read_entire_file`, and `read_file_lines`. Every extra tool multiplies decision branching during token sampling.

Follow four structural rules when authoring MCP `inputSchema` definitions:

1. **Consolidate sibling operations behind an `action` or `mode` enum** only when their target entity is identical, and keep total server tools under `6–8` per domain server.
2. **Flatten nested objects to depth ≤ 2.** Local models running under [GBNF grammar constraints](/agent-systems/fixing-local-llm-tool-calling-json-grammar-failures/) handle flat scalar arguments (`path`, `start_line`, `max_lines`) cleanly, whereas deeply nested filter ASTs (`{"filter": {"and": [{"field": "status", "op": "eq", ...}]}}`) frequently cause premature brace closure or escaped-quote loops.
3. **Eliminate `anyOf` nullable wrappers.** Instead of emitting `"start_line": {"anyOf": [{"type": "integer"}, {"type": "null"}], "default": null, "title": "Start Line"}`, declare `"start_line": {"type": "integer", "minimum": 1, "description": "1-based start line (default: 1)."}` and omit it from `required`. That single change cuts property token usage by 45% and prevents models from passing literal `"null"` strings.
4. **Strip auto-generated `title` keys.** Pydantic v2 inserts `"title": "Max Lines"` on every field automatically. Strip `title` recursively before registering schemas with your MCP server.

Here is a schema normalizer we run on every tool definition before exposing it over `tools/list`:

```python
from typing import Any

def prune_json_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """
    Strip redundant Pydantic 'title' keys and collapse nullable anyOf
    unions into clean optional scalar types for minimal LLM token overhead.
    """
    cleaned: dict[str, Any] = {}
    for key, value in schema.items():
        if key == "title":
            continue
        if key == "anyOf" and isinstance(value, list):
            non_null = [
                branch for branch in value
                if not (isinstance(branch, dict) and branch.get("type") == "null")
            ]
            if len(non_null) == 1 and isinstance(non_null[0], dict):
                merged = prune_json_schema(non_null[0])
                cleaned.update(merged)
                continue
        if isinstance(value, dict):
            cleaned[key] = prune_json_schema(value)
        elif isinstance(value, list):
            cleaned[key] = [
                prune_json_schema(item) if isinstance(item, dict) else item
                for item in value
            ]
        else:
            cleaned[key] = value
    return cleaned
```

## Principle 2: Dual-Bounded Pagination (Line Count AND Hard Byte Caps)

Schema bloat consumes tokens upfront; unbounded tool *outputs* destroy context mid-session. Consider a standard `read_file` or `grep_search` tool. Even if you cap `max_lines=200`, pointing `read_file` at a minified JavaScript bundle, a single-line SVG asset, or a JSON fixture dump where line 1 is `420 KiB` long injects roughly **110,000 tokens** in a single tool response—instantly overflowing context or forcing emergency prompt eviction that wipes the user's original instructions.

Every read, search, log, or query tool in an MCP server must enforce **dual bounds**: a logical item/line limit *and* a hard UTF-8 byte ceiling (typically `12 KiB` to `24 KiB` per call, or `~3,000–6,000` tokens), returning a deterministic continuation cursor when truncated.

Never silently slice text in half without telling the model *exact coordinates* for the next read. A vague `[truncated]` suffix causes agents to re-invoke the exact same arguments in an infinite loop. Instead, attach a compact machine-readable metadata footer showing total lines, returned range, and the exact parameters required to fetch the next window.

## Principle 3: Protocol Errors vs. Self-Correcting Tool Execution Errors

The MCP specification draws a vital distinction between two error channels that many custom servers conflate:

- **JSON-RPC Protocol Errors (`error: {"code": -32602, ...}`):** Use exclusively for transport corruption, unknown tool names, or malformed frames before handler execution. Many MCP host clients treat a top-level JSON-RPC `error` object as a hard runtime failure, aborting the agent turn or hiding the error payload from the LLM completely.
- **Tool Execution Errors (`result: {"isError": true, "content": [...]}`):** When the LLM calls a valid tool with a nonexistent file path, an out-of-bounds line range, an ambiguous search string, or a stale optimistic-concurrency hash, **return a normal JSON-RPC `result` with `"isError": true`**.

Returning `"isError": true` feeds the message straight back into the model's next reasoning step. To allow `14B`–`32B` local models to recover in one turn without hallucinating retries, format tool errors as **three-part contracts**:

1. **What failed** (specific error code and offending field value).
2. **Current ground truth** (e.g., actual file line count, or closest matching paths in the directory).
3. **Exact recovery action** (the concrete parameter adjustment to make next).

Compare how a `14B` local model reacts to a lazy exception dump versus an actionable error contract:

- **Unhelpful exception:** `Error: FileNotFoundError: [Errno 2] No such file or directory: 'src/auth/jwt.py'` -> Model guesses `src/jwt.py`, `app/auth/jwt.py`, burning 4 turns.
- **Actionable contract:** `ERROR [PATH_NOT_FOUND]: 'src/auth/jwt.py' does not exist. Closest matches in workspace: ['src/security/jwt_verify.py', 'tests/test_jwt.py']. Call code_read_range with one of those exact relative paths.` -> Model succeeds on the very next turn.

## Complete Reference Implementation: Bounded, Idempotent Workspace MCP Server

Below is a self-contained Python 3.13 implementation using the low-level `mcp` SDK (`mcp.server.Server`) demonstrating pruned flat schemas, dual line-and-byte truncation, `sha256` optimistic concurrency tokens on file edits (so retrying a patch is strictly idempotent rather than duplicating lines), and self-correcting `isError=True` hints:

```python
import asyncio
import difflib
import hashlib
from pathlib import Path
import mcp.types as types
from mcp.server import Server
from mcp.server.stdio import stdio_server

WORKSPACE_ROOT = Path("/srv/workspace").resolve()
HARD_BYTE_CAP = 16_384  # 16 KiB (~4,000 tokens max per tool output)
DEFAULT_LINE_LIMIT = 160
MAX_LINE_LIMIT = 400

app = Server("whs-workspace-mcp")


def resolve_safe_path(rel_path: str) -> Path:
    candidate = (WORKSPACE_ROOT / rel_path).resolve()
    if candidate != WORKSPACE_ROOT and WORKSPACE_ROOT not in candidate.parents:
        raise PermissionError(
            f"ERROR [PATH_OUTSIDE_WORKSPACE]: '{rel_path}' resolves outside workspace root. "
            "Pass a relative path inside the repository (e.g. 'src/main.py')."
        )
    return candidate


def suggest_similar_paths(missing_rel: str, limit: int = 4) -> list[str]:
    all_files = [
        str(p.relative_to(WORKSPACE_ROOT))
        for p in WORKSPACE_ROOT.rglob("*")
        if p.is_file() and ".git" not in p.parts
    ]
    base_name = Path(missing_rel).name
    name_hits = [p for p in all_files if Path(p).name == base_name]
    if name_hits:
        return name_hits[:limit]
    return difflib.get_close_matches(missing_rel, all_files, n=limit, cutoff=0.45)


def file_digest(raw_bytes: bytes) -> str:
    return hashlib.sha256(raw_bytes).hexdigest()[:12]


@app.list_tools()
async def list_tools() -> list[types.Tool]:
    return [
        types.Tool(
            name="code_read_range",
            description=(
                "Read numbered lines from a workspace file with a 16 KiB safety cap. "
                "Returns a 12-char sha256 revision token required by code_replace_span."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Workspace-relative file path.",
                    },
                    "start_line": {
                        "type": "integer",
                        "minimum": 1,
                        "description": "1-based first line to read (default: 1).",
                    },
                    "max_lines": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": MAX_LINE_LIMIT,
                        "description": "Line budget up to 400 (default: 160).",
                    },
                },
                "required": ["path"],
                "additionalProperties": False,
            },
        ),
        types.Tool(
            name="code_replace_span",
            description=(
                "Idempotently replace an exact unique text span in a workspace file, "
                "guarded by expected_rev from code_read_range."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Workspace-relative file path.",
                    },
                    "expected_rev": {
                        "type": "string",
                        "description": "12-char revision hash returned by code_read_range.",
                    },
                    "old_text": {
                        "type": "string",
                        "description": "Exact existing text block (must match once).",
                    },
                    "new_text": {
                        "type": "string",
                        "description": "Replacement text block.",
                    },
                },
                "required": ["path", "expected_rev", "old_text", "new_text"],
                "additionalProperties": False,
            },
        ),
    ]


def tool_error(msg: str) -> types.CallToolResult:
    return types.CallToolResult(
        isError=True,
        content=[types.TextContent(type="text", text=msg)],
    )


def tool_ok(msg: str) -> types.CallToolResult:
    return types.CallToolResult(
        isError=False,
        content=[types.TextContent(type="text", text=msg)],
    )


@app.call_tool()
async def call_tool(name: str, arguments: dict) -> types.CallToolResult:
    try:
        target = resolve_safe_path(arguments["path"])
    except (KeyError, PermissionError) as exc:
        return tool_error(str(exc))

    if not target.exists() or not target.is_file():
        hints = suggest_similar_paths(arguments["path"])
        hint_str = f" Closest workspace paths: {hints}." if hints else ""
        return tool_error(
            f"ERROR [PATH_NOT_FOUND]: '{arguments['path']}' does not exist.{hint_str} "
            "Verify the relative path and retry."
        )

    raw = target.read_bytes()
    rev = file_digest(raw)
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return tool_error(
            f"ERROR [BINARY_FILE]: '{arguments['path']}' ({len(raw)} bytes) is not UTF-8 text."
        )

    if name == "code_read_range":
        lines = text.splitlines()
        total_lines = len(lines)
        start = int(arguments.get("start_line", 1))
        limit = min(int(arguments.get("max_lines", DEFAULT_LINE_LIMIT)), MAX_LINE_LIMIT)

        if total_lines > 0 and start > total_lines:
            return tool_error(
                f"ERROR [RANGE_OUT_OF_BOUNDS]: start_line={start} exceeds file length "
                f"({total_lines} lines, rev={rev}). Retry with start_line <= {total_lines}."
            )

        out_lines: list[str] = []
        used_bytes = 0
        end_line = start - 1
        byte_capped = False

        for idx in range(start - 1, min(start - 1 + limit, total_lines)):
            formatted = f"{idx + 1:5d} | {lines[idx]}"
            encoded_len = len(formatted.encode("utf-8")) + 1
            if used_bytes + encoded_len > HARD_BYTE_CAP:
                if not out_lines:
                    # Single massive minified line: slice safely on UTF-8 boundary
                    snippet = lines[idx][:4000]
                    out_lines.append(f"{idx + 1:5d} | {snippet} ... [LINE_BYTE_CAPPED]")
                    end_line = idx + 1
                byte_capped = True
                break
            out_lines.append(formatted)
            used_bytes += encoded_len
            end_line = idx + 1

        header = f"[path={arguments['path']} rev={rev} lines={start}..{end_line} of {total_lines}]"
        footer = ""
        if end_line < total_lines:
            reason = "16KiB_BYTE_CAP" if byte_capped else "LINE_LIMIT"
            footer = (
                f"\n[TRUNCATED:{reason} next_start_line={end_line + 1} "
                f"remaining_lines={total_lines - end_line}]"
            )
        return tool_ok(header + "\n" + "\n".join(out_lines) + footer)

    if name == "code_replace_span":
        expected_rev = arguments["expected_rev"]
        old_text = arguments["old_text"]
        new_text = arguments["new_text"]

        if rev != expected_rev:
            # Idempotency check: did a retried call already apply this exact change?
            if old_text not in text and new_text in text:
                return tool_ok(
                    f"[IDEMPOTENT_NOOP path={arguments['path']} rev={rev}] "
                    "Replacement already present in file."
                )
            return tool_error(
                f"ERROR [STALE_REVISION]: expected_rev='{expected_rev}' does not match "
                f"current rev='{rev}'. Re-read the target lines with code_read_range first."
            )

        occurrences = text.count(old_text)
        if occurrences == 0:
            return tool_error(
                f"ERROR [SPAN_NOT_FOUND]: old_text did not match verbatim in '{arguments['path']}' "
                f"(rev={rev}). Include exact leading indentation without line-number prefixes."
            )
        if occurrences > 1:
            return tool_error(
                f"ERROR [AMBIGUOUS_SPAN]: old_text matched {occurrences} locations in "
                f"'{arguments['path']}'. Include 2-3 surrounding context lines to make it unique."
            )

        updated_bytes = text.replace(old_text, new_text, 1).encode("utf-8")
        new_rev = file_digest(updated_bytes)
        tmp_path = target.with_suffix(target.suffix + ".mcp_tmp")
        tmp_path.write_bytes(updated_bytes)
        tmp_path.replace(target)
        return tool_ok(
            f"[UPDATED path={arguments['path']} prev_rev={rev} new_rev={new_rev} "
            f"bytes={len(updated_bytes)}]"
        )

    return tool_error(f"ERROR [UNKNOWN_TOOL]: '{name}' is not registered.")


async def main() -> None:
    async with stdio_server() as (read_stream, write_stream):
        await app.run(read_stream, write_stream, app.create_initialization_options())


if __name__ == "__main__":
    asyncio.run(main())
```

### Why `expected_rev` Idempotency Matters for Local Agents

Look closely at the `rev != expected_rev` branch inside `code_replace_span`. When an HTTP stream times out or an agent harness retries a tool invocation, naive line-number edit tools (`replace_lines(40, 48, ...)`) blindly overwrite shifted lines and corrupt syntax. Requiring the `12`-character `sha256` token from `code_read_range` achieves two guarantees simultaneously:

1. **Zero blind edits:** The model is forced to read current file state before mutating it, eliminating hallucinated edits against outdated memory.
2. **Safe retry semantics:** If a network glitch replays the exact same `code_replace_span` request after the atomic `tmp_path.replace(target)` already succeeded, the server detects `new_text in text` and returns `[IDEMPOTENT_NOOP]` with the current `rev` instead of throwing a false failure.

## Production Checklist Before Mounting Any MCP Server

Before adding a third-party or internal MCP server to your coding agent configuration, run this four-point audit against its `tools/list` output:

- **Token budget ceiling:** Serialize `tools/list` JSON and count tokens against your model's tokenizer. Target **under 1,500 tokens per MCP server** and **under 4,000 tool-schema tokens total** across all mounted servers in a single session.
- **`additionalProperties: false` everywhere:** Reject hallucinated parameter names at the schema layer rather than silently ignoring typos like `file_path` vs. `path` while returning misleading default results.
- **Hard byte caps tested against adversarial files:** Point every read and search tool at a `5 MB` single-line minified `.js` file and a binary `.png` file. Neither should return more than `24 KiB` of UTF-8 text or crash the [JSON-RPC `stdio` pipe framer](/agent-systems/mcp-transport-architecture-stdio-vs-streamable-http/).
- **Actionable `isError: true` recovery hints:** Trigger every validation branch (missing file, out-of-bounds offset, ambiguous match, stale revision) and confirm the response names the exact corrective tool call without leaking raw Python tracebacks into the model's context window.
