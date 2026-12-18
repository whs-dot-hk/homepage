+++
title = "Isolating Concurrent Coding Agents with Git Worktrees and Automated Pre-Merge Verification Gates"
description = "A developer workflow case study on eliminating .git/index.lock collisions and dirty build caches when running parallel local coding agents across isolated Git worktrees."
date = 2026-12-11T11:30:00Z
updated = 2026-12-15T04:10:00Z
template = "article.html"

[extra]
category = "Agent Systems"
category_slug = "agent-systems"
stack = "Git Worktrees · flock · uv · sccache"
tested_on = "Debian 13 · Git 2.47 · btrfs / ext4"
+++

Once `llama-server` supports continuous batching (`--parallel 4`) on a multi-GPU node, running three or four specialized coding agents simultaneously—one refactoring an AST parser, a second writing regression tests for an HTTP timeout bug, and a third migrating a SQLite schema—becomes genuinely practical. Then you point two agents at the same `/srv/project` checkout at the same time, and everything disintegrates inside ninety seconds.

Agent A edits a shared header and runs `cargo test`; midway through compilation, Agent B runs `git checkout -- .` or stages a partial hunk, throwing `fatal: Unable to create '/srv/project/.git/index.lock': File exists`. Even if neither invokes `git` concurrently, Agent B's syntax error in `src/config.py` breaks Agent A's `pytest` run, causing Agent A to hallucinate a "fix" inside files it was never assigned to touch.

Cloning the repository four separate times (`git clone`) wastes gigabytes of duplicate packfiles and drifts out of sync with local unpushed commits. Built-in **`git worktree`** directories—paired with copy-on-write dependency caches and a `flock`-serialized pre-merge verification gate—give every concurrent agent an isolated filesystem tree, private Git index, and dedicated build directory backed by a single `.git` object database.

<figure>
  <img src="/images/diagrams/agent-git-worktree-flow.svg" alt="Parallel coding agent architecture showing a shared .git object store spawning three isolated agent worktrees, converging into a flock-serialized pre-merge verification gate before fast-forward merge to main.">
  <figcaption>Figure 1: Shared Git object store feeding three concurrent agent worktrees, gated by serialized rebase, diff-scope audit, and test verification before fast-forward landing on <code>main</code>.</figcaption>
</figure>

## Anatomy of Shared Working-Tree Collisions

To appreciate why file-level mutexes inside an agent harness cannot rescue a shared checkout, trace the four stateful layers that collide on disk:

1. **The Git Index (`.git/index` and `.git/index.lock`):** Git maintains a single binary staging index per working tree. Any `git status` (which refreshes stat cache entries unless `--no-optional-locks` is passed), `git add`, or `git commit` acquires `.git/index.lock` atomically via `O_CREAT | O_EXCL`. Concurrent operations fail hard with exit code `128`.
2. **Cross-task compiler poisoning:** Compilers and test suites validate the entire transitive import graph of a working tree, not a single edited file. While Agent B is halfway through rewriting a type signature across three modules, the repository does not compile for anyone else sharing that directory.
3. **Incremental build artifact thrashing:** Rust's `target/debug/.cargo-lock`, Python's `.pytest_cache` and `.mypy_cache`, or Vite/Next.js build directories either serialize concurrent builds behind file locks or overwrite incremental artifacts repeatedly on competing compiler flags.
4. **TCP port and scratch SQLite collisions:** Two integration test suites binding `127.0.0.1:8000` or opening `/tmp/test_app.db` fail deterministically unless each agent runs inside an air-gapped [`bwrap --unshare-net --tmpfs /tmp` namespace](/agent-systems/sandboxing-coding-agents-linux-bubblewrap-namespaces/).

## How `git worktree` Separates Working State from Object Storage

Introduced in Git 2.5 and matured heavily by Git 2.47, `git worktree add` checks out a new branch into a sibling directory without copying `.git/objects`:

```text
/srv/repos/core-engine/                     # Canonical checkout (protected main)
├── .git/
│   ├── objects/                            # Single shared packfile & blob store
│   ├── refs/heads/                         # Shared branch namespace
│   └── worktrees/
│       ├── agent-parser-ast/               # Private HEAD, index, logs for Agent A
│       └── agent-http-retry/               # Private HEAD, index, logs for Agent B
/srv/worktrees/core-engine/
├── agent-parser-ast/                       # Isolated directory mounted into Agent A
└── agent-http-retry/                       # Isolated directory mounted into Agent B
```

Inside `.git/worktrees/<id>/`, Git gives each linked worktree its own `HEAD`, its own `index` (and `index.lock`), and its own reflog, while sharing `.git/objects/` and `refs/`. Creating a new worktree on a `200,000`-line repository takes `45–110 milliseconds` on NVMe storage and adds zero object-database duplication. Git also enforces a critical safety invariant automatically: **two worktrees cannot check out the same branch simultaneously**, preventing accidental split-brain commits to `main`.

## Sharing Dependency & Compiler Caches Safely Across Worktrees

The single operational trap engineers hit after adopting Git worktrees is cold dependency hydration. Because `.venv/`, `node_modules/`, and `target/` are untracked in `.gitignore`, a freshly created worktree starts without installed packages or compiled third-party crates. Running a full `pip install` or `cargo build` from scratch inside every ephemeral worktree would turn a `90 ms` worktree creation into a `3-minute` wait.

Never symlink a single mutable `.venv` or `target/` directory across concurrent worktrees—one agent upgrading a dependency or running `cargo clean` breaks every sibling agent mid-test. Instead, share **content-addressed immutable package stores** combined with compiler object caches:

- **Python (`uv` hardlink/reflink cache):** Point `UV_CACHE_DIR=/srv/caches/uv` across all worktrees and run `uv sync --frozen --offline`. On `btrfs` or `xfs` with reflinks (and via hardlinks on `ext4`), `uv` populates a fresh `450 MB` `.venv` inside a new worktree in **`0.35 seconds`** while consuming virtually zero extra disk blocks.
- **Node / TypeScript (`pnpm` content-addressable store):** Configure `store-dir=/srv/caches/pnpm-store` and invoke `pnpm install --frozen-lockfile --prefer-offline`. Every worktree gets isolated `node_modules` directory links backed by immutable global CAS blobs in under `1.2 seconds`.
- **Rust & C/C++ (`sccache` or `ccache`):** Set `RUSTC_WRAPPER=/usr/bin/sccache` and `SCCACHE_DIR=/srv/caches/sccache` (mounted into your sandbox cache directory). Each worktree retains its own private `target/` linking directory so Cargo file locks never contend, while `98%` of unchanged upstream `.rlib` and `.o` compilation units hit `sccache` in milliseconds.

## Provisioning Script: Ephemeral Worktree Lifecycle Manager

Below is the shell automation (`wt-spawn`) our agent orchestrator executes before launching an isolated coding agent session. It creates a dedicated `agent/<task-id>` branch off `main`, hydrates dependencies offline, and prints a JSON descriptor consumed by the agent runner:

```bash
#!/usr/bin/env bash
# /usr/local/bin/wt-spawn
# Usage: wt-spawn /srv/repos/core-engine parser-ast-42
set -euo pipefail

REPO_ROOT="$(realpath -e "$1")"
TASK_SLUG="$2"

if [[ ! "$TASK_SLUG" =~ ^[a-z0-9][a-z0-9-]{2,38}$ ]]; then
  echo "Invalid task slug '$TASK_SLUG' (use lowercase alphanumeric + hyphens)." >&2
  exit 64
fi

REPO_NAME="$(basename "$REPO_ROOT")"
WT_BASE="/srv/worktrees/${REPO_NAME}"
WT_DIR="${WT_BASE}/${TASK_SLUG}"
BRANCH_NAME="agent/${TASK_SLUG}"

mkdir -p "$WT_BASE"

# Prune any stale metadata from deleted directories first
git -C "$REPO_ROOT" worktree prune

if [[ -e "$WT_DIR" ]]; then
  echo "ERROR: Worktree path '$WT_DIR' already exists." >&2
  exit 65
fi

BASE_SHA="$(git -C "$REPO_ROOT" rev-parse main)"

# Create isolated branch + worktree atomically off local main
git -C "$REPO_ROOT" worktree add -q -b "$BRANCH_NAME" "$WT_DIR" "$BASE_SHA"

# Fast offline environment hydration (0.3s via hardlinks/reflinks)
if [[ -f "$WT_DIR/uv.lock" ]]; then
  UV_CACHE_DIR="/srv/caches/uv" uv sync --directory "$WT_DIR" --frozen --offline --quiet
elif [[ -f "$WT_DIR/pnpm-lock.yaml" ]]; then
  pnpm --dir "$WT_DIR" install --frozen-lockfile --prefer-offline --silent
fi

printf '{"task":"%s","branch":"%s","worktree":"%s","base_sha":"%s"}\n' \
  "$TASK_SLUG" "$BRANCH_NAME" "$WT_DIR" "$BASE_SHA"
```

## The Serialized Pre-Merge Verification Gate

Isolation during editing is only half the workflow. If three agents finish within two minutes of each other and you merge all three branches blindly into `main`, semantic merge conflicts slip straight through: Agent A renames a helper function parameter in `src/utils.py` while Agent B adds a new call site using the old signature in `src/http.py`. Git merges those two non-overlapping file diffs cleanly with zero conflict markers—and `main` immediately fails to compile!

Every agent branch must pass through a **serialized pre-merge verification gate** protected by Linux `flock(2)` before `main` advances:

1. **Acquire exclusive repository gate lock** (`/srv/worktrees/<repo>/.merge-gate.lock`) so two completed worktrees never race against `main`.
2. **Rebase the agent branch onto current `main` inside the agent's worktree.** If Agent A landed ten seconds earlier, Agent B's branch is rebased onto Agent A's commit *before* tests run. If `git rebase main` hits textual conflicts, abort the rebase cleanly and return the exact conflicting file list back to Agent B to resolve inside its own worktree.
3. **Audit diff scope and forbidden paths.** Reject any agent branch that modified `.github/workflows/`, `Makefile`, sandbox configs, or exceeded configured path boundaries (`allowed_prefixes`). Never allow an automated agent commit to weaken the test gate that evaluates it.
4. **Execute deterministic lint, typecheck, and test suites inside [`agent-bwrap-exec`](/agent-systems/sandboxing-coding-agents-linux-bubblewrap-namespaces/)** against the rebased tree.
5. **Fast-forward merge (`git merge --ff-only`) onto `main`** and tear down the ephemeral worktree and branch atomically.

Here is the complete Python 3.13 merge-gate controller implementing all five invariants:

```python
import fcntl
import subprocess
from dataclasses import dataclass
from pathlib import Path

FORBIDDEN_PATHS = {".github/", ".gitmodules", "scripts/merge_gate.py"}


@dataclass(slots=True)
class GateResult:
    merged: bool
    stage: str
    head_sha: str
    diagnostics: str


def _git(cwd: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-C", str(cwd), *args],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        check=False,
    )


def verify_and_land_worktree(
    repo_root: Path,
    worktree_dir: Path,
    branch_name: str,
    allowed_prefixes: tuple[str, ...] = ("src/", "tests/"),
) -> GateResult:
    lock_file = repo_root / ".git" / "agent-merge-gate.lock"
    with lock_file.open("w") as lock_fp:
        fcntl.flock(lock_fp.fileno(), fcntl.LOCK_EX)

        # 1. Ensure agent committed all changes cleanly (no untracked/dirty leftovers)
        status = _git(worktree_dir, "status", "--porcelain")
        if status.stdout.strip():
            return GateResult(
                False,
                "dirty_worktree",
                "",
                f"Uncommitted files remain in worktree:\n{status.stdout[:2000]}",
            )

        # 2. Rebase onto latest local main inside the isolated worktree
        rebase = _git(worktree_dir, "rebase", "main")
        if rebase.returncode != 0:
            _git(worktree_dir, "rebase", "--abort")
            return GateResult(
                False,
                "rebase_conflict",
                "",
                f"Rebase onto latest main conflicted:\n{rebase.stdout}\n{rebase.stderr}",
            )

        # 3. Audit changed file paths against forbidden & scope boundaries
        diff_names = _git(worktree_dir, "diff", "--name-only", "main...HEAD")
        changed_files = [ln.strip() for ln in diff_names.stdout.splitlines() if ln.strip()]
        if not changed_files:
            return GateResult(False, "empty_diff", "", "Branch contains zero file changes vs main.")

        for rel in changed_files:
            if any(rel == fp.rstrip("/") or rel.startswith(fp) for fp in FORBIDDEN_PATHS):
                return GateResult(
                    False, "forbidden_path", "", f"Modification of protected path '{rel}' rejected."
                )
            if allowed_prefixes and not rel.startswith(allowed_prefixes):
                return GateResult(
                    False,
                    "out_of_scope_path",
                    "",
                    f"Modified '{rel}' outside allowed scope {allowed_prefixes}.",
                )

        # 4. Run air-gapped lint + typecheck + test suite inside bwrap sandbox
        checks = [
            ("ruff_lint", ["ruff", "check", "src", "tests"]),
            ("mypy_types", ["mypy", "src"]),
            ("pytest_suite", ["pytest", "-q", "--maxfail=3"]),
        ]
        for stage_name, cmd in checks:
            proc = subprocess.run(
                ["/usr/local/bin/agent-bwrap-exec", str(worktree_dir), "--", *cmd],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
            if proc.returncode != 0:
                trace = (proc.stdout + "\n" + proc.stderr).strip()[-4000:]
                return GateResult(False, stage_name, "", f"Gate '{stage_name}' failed:\n{trace}")

        # 5. Fast-forward main in canonical repo & clean up ephemeral worktree
        rebased_sha = _git(worktree_dir, "rev-parse", "HEAD").stdout.strip()
        ff = _git(repo_root, "merge", "--ff-only", branch_name)
        if ff.returncode != 0:
            return GateResult(False, "ff_merge", rebased_sha, ff.stderr.strip())

        _git(repo_root, "worktree", "remove", "--force", str(worktree_dir))
        _git(repo_root, "branch", "-d", branch_name)
        return GateResult(True, "merged", rebased_sha, f"Merged {len(changed_files)} files cleanly.")
```

## Production Case Study: 4-Agent Refactoring Sprint Metrics

We ran this exact `wt-spawn` + `verify_and_land_worktree` workflow across a 16-task refactoring backlog on a `94,000`-line Python service (`4` concurrent agent workers powered by `Qwen2.5-Coder-32B-Instruct-Q4_K_M` on dual RTX 3090 GPUs):

| Workflow Metric | Shared Single Checkout (2 Agents) | Isolated `git worktree` + Serialized Gate (4 Agents) |
| :--- | :--- | :--- |
| **`.git/index.lock` / Dirty-Tree Aborts** | `7` aborts across 16 tasks (`43.8%` failure rate) | **`0` aborts** (`100%` filesystem & index isolation) |
| **Worktree Provision + `uv` Hydration Time** | N/A | **`0.43 s` median** (`85 ms` Git + `345 ms` hardlinked `.venv`) |
| **Extra Disk Used per Concurrent Agent** | `0 MB` | **`19 MB`** (reflinked `.venv` metadata + modified source files) |
| **Semantic Post-Merge Regressions Caught** | `2` broken builds landed directly on `main` | **`3` caught pre-merge** by rebase + `mypy`/`pytest` gate (`0` hit `main`) |
| **Total Wall-Clock Backlog Completion** | `58 min` (plus manual git reset recovery) | **`21 min`** (`2.76x` end-to-end throughput) |

Notice the semantic conflict row: three separate times during the 16-task batch, two agents edited interacting modules cleanly in parallel, passed their initial local worktree tests, and would have broken `main` under naive branch merging. Because `verify_and_land_worktree` rebased the second finisher onto the newly advanced `main` *before* running `mypy` and `pytest`, all three signature mismatches were caught automatically and bounced back to the second agent's worktree with exact compiler line numbers—keeping `main` green across every single commit.

### Automated Cleanup for Abandoned Agent Sessions

If an agent hits its [loop circuit breaker](/agent-systems/fixing-local-llm-tool-calling-json-grammar-failures/) or you cancel a task mid-run, do not delete `/srv/worktrees/<repo>/<slug>` with raw `rm -rf` alone without pruning `.git/worktrees` administrative entries. Schedule a lightweight cleanup sweep (or invoke after failed runs) that inspects worktree ages, archives unmerged diffs as `.patch` artifacts for postmortem review, and runs `git worktree remove --force` followed by `git worktree prune --expire=now`.
