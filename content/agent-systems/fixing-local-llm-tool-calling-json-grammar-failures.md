+++
title = "Why Local Models Fail at Multi-Step Tool Calling: GBNF Grammar Constraints, Context Rot, and Loop Breakers"
description = "A debugging postmortem on 1,200 multi-step local coding-agent trajectories—fixing broken JSON escapes, KV-cache quantization drift, context rot, and infinite tool-retry loops on llama-server."
date = 2026-12-13T15:40:00Z
updated = 2026-12-15T05:15:00Z
template = "article.html"

[extra]
category = "Agent Systems"
category_slug = "agent-systems"
stack = "llama.cpp · GBNF · OpenAI Tool API · Python 3.13"
tested_on = "Debian 13 · llama.cpp b4310 · 8B–32B GGUF"
+++

A local `14B` or `32B` coding model often looks flawless on a two-turn demo ("read `main.py` and explain the bug"), then collapses completely on turn 11 of a real debugging trajectory. Across `1,200` recorded multi-step MCP coding runs logged on our [local LLM testbed](/local-llms/) over the past quarter, failed sessions almost never ended with the model politely admitting defeat. Instead, trajectories died in one of three mechanical ways: unescaped double quotes inside multi-line Python code patches broke JSON parsing, accumulating compiler logs pushed active context past `20,000` tokens until tool arguments hallucinated nonexistent parameter names, or the agent locked into an identical 15-turn retry loop burning GPU wattage until manual intervention.

This postmortem dissects the exact failure distribution we measured across `8B`, `14B`, and `32B` GGUF models served via `llama-server`, explains why aggressive weight and KV-cache quantization disproportionately damages structured tool emission, and documents the three runtime defenses—**schema-compiled GBNF constrained decoding**, **rolling stale-output compaction**, and **hash-based loop circuit breakers**—that raised our unattended 15-step task completion rate from `51.5%` to `86.0%`.

## Failure Taxonomy Across 1,200 Local Agent Trajectories

Before changing prompts or sampling flags, we instrumented our Python MCP host client sitting in front of `llama-server` (`b4310`, OpenAI-compatible `/v1/chat/completions` endpoint) and categorized every failed run across `Qwen2.5-Coder-7B/14B/32B-Instruct` and `Llama-3.1-8B-Instruct` (`Q4_K_M` weights, `32,768` context window):

| Primary Failure Mode | Share of Failed Runs | Typical Onset Turn | Root Mechanical Trigger |
| :--- | :--- | :--- | :--- |
| **1. Identical / Oscillating Tool Retry Loop** | **`36.4%`** | Turns `6–14` | Vague tool errors + elevated repetition penalties or greedy temperature locking the model into repeating a failed edit/grep call verbatim. |
| **2. Context Rot & Parameter Hallucination** | **`29.8%`** | Turns `9–18` (`>16k` tokens) | Uncompacted historical `pytest` / file-read outputs dilute attention over initial `tools/list` schemas; model invents `file_path` instead of `path`. |
| **3. Malformed JSON / Double-Escaped Code Strings** | **`21.3%`** | Any turn emitting `>25` lines of code | Unconstrained token sampling drops a backslash inside nested quotes (`"old_text": "fmt.Printf("hi\n")"`) or wraps JSON inside Markdown prose fences. |
| **4. Premature Stop / Fake Tool Narration** | **`12.5%`** | Turns `4–10` | Chat-template mismatch (`<tool_call>` vs raw JSON) or `q4_0` KV-cache degradation causing the model to *describe* calling a tool in prose instead of emitting a `tool_calls` block. |

Notice that only `21.3%` of failures are syntax-level JSON errors. Enforcing valid JSON syntax is necessary, **but GBNF grammar constraints alone will not save a trajectory suffering from `24,000` tokens of stale log pollution or an uncaught retry loop**. You have to engineer all three layers together.

## Layer 1: Schema-Derived GBNF Constraints (and Why Pure Free-Form Grammars Trap You)

In `llama.cpp`, **GBNF (GGML BNF)** grammars mask the vocabulary logit vector immediately before token sampling: any token whose character sequence cannot legally continue the active grammar production receives `-∞` (`-inf`) logit probability. When `llama-server` translates an OpenAI `tools` JSON Schema into an internal GBNF grammar (triggered reliably when `tool_choice` constrains tool structure or via `response_format` JSON schema compilation), malformed JSON syntax drops from `21.3%` to **`0.0%`**.

However, GBNF introduces three subtle traps that catch engineers migrating from cloud APIs:

1. **Unbounded `"additionalProperties": true` schemas:** If your MCP tool schema omits `"additionalProperties": false`, the compiled JSON grammar permits arbitrary trailing keys after required parameters. Under slight sampling noise, an `8B` model satisfies the grammar legally while inventing `"line_offset": 50` instead of `"start_line": 50`. Always pair `llama-server` grammar constraints with [strict, flat `additionalProperties: false` MCP schemas](/agent-systems/designing-token-efficient-deterministic-mcp-tools/).
2. **Runaway whitespace or string-length generation inside grammar states:** A grammar that enforces legal JSON string escaping cannot stop a confused model from emitting `8,192` spaces or repeating a comment line inside `"new_text"` until `n_predict` runs out. Always set a per-turn `max_tokens` ceiling (`2048`–`4096` tokens) on tool-calling turns.
3. **Quantization + KV-Cache precision interactions:** Structured code-inside-JSON requires tracking two nested syntactic stacks simultaneously (for example, valid Python indentation and quote escaping *inside* a JSON string literal). Before blaming your model architecture, check your memory configuration in our [LLM VRAM & Bandwidth Calculator](/vram-calculator/):
   - Dropping model weights below `Q4_K_M` (such as `IQ3_XS` or `Q3_K_S`) noticeably increases escaped-quote confusion inside multi-line `code_replace_span` arguments on `8B` and `14B` models.
   - Even more critical is **KV-cache quantization**. Running `--cache-type-k q4_0 --cache-type-v q4_0` degrades exact line-number and `12`-char `sha256` revision-hash recall across 12+ turns. Keep keys at `f16` or `q8_0` (`--cache-type-k q8_0 --cache-type-v q8_0`), which saves `~45%` KV VRAM versus `f16` with virtually zero multi-step tool-argument degradation.
   - **Never apply `repeat_penalty > 1.05` on tool-calling sessions!** Default CLI flags like `--repeat-penalty 1.15` actively penalize the model for repeating exact variable names, JSON schema keys (`"path"`, `"old_text"`), and indentation spaces copied from `code_read_range`, forcing the model to mutate verbatim identifiers and fail exact span matching! Run `llama-server` with `temperature=0.1` (or `0.0` until a retry breaker triggers) and `repeat_penalty=1.0`.

Here is our verified `llama-server` launch baseline for reliable multi-step MCP coding sessions on a `24 GB` GPU:

```bash
llama-server \
  --model /srv/models/Qwen2.5-Coder-32B-Instruct-Q4_K_M.gguf \
  --ctx-size 32768 \
  --n-gpu-layers 99 \
  --flash-attn \
  --cache-type-k q8_0 \
  --cache-type-v q8_0 \
  --jinja \
  --parallel 1 \
  --port 8080 \
  --host 127.0.0.1
```

Passing `--jinja` on modern `llama-server` builds is mandatory: without `--jinja`, `llama-server` falls back to generic chat templates instead of executing the model checkpoint's native embedded Jinja tool-calling template (`<tools>` / `<tool_call>` delimiters), which alone accounts for the majority of "model narrated the tool call in plain text" failures.

## Layer 2: Eliminating Context Rot with Rolling Stale-Output Compaction

Why do `14B` and `32B` models start hallucinating parameter names after turn 10 even when `32,768` context tokens fit comfortably in VRAM?

Trace what accumulates inside the `messages` array during an ordinary bug-fix trajectory:

- Turn 2: `code_read_range` dumps `150` lines (`2,100` tokens) of `src/server.py`.
- Turn 4: `pytest` fails with a `120`-line traceback (`1,900` tokens).
- Turn 6: `code_replace_span` edits `src/server.py`.
- Turn 7: `code_read_range` re-reads the updated `src/server.py` (`2,150` tokens).
- Turn 8: `pytest` fails on 1 remaining assertion (`950` tokens).

By turn 10, the conversation history contains **four obsolete snapshots of `src/server.py` and three superseded stack traces** totaling `18,500` tokens. Not only does every obsolete file snapshot have an invalid `expected_rev` hash that tempts the model into `STALE_REVISION` errors, it crowds out attention over the system prompt and user goal. Furthermore, when you let history grow monotonically and evade earlier turns dynamically, you invalidate `llama-server`'s **KV-cache prefix reuse** if you mutate prompt prefixes inconsistently.

The cleanest fix is **ephemeral tool-output aging** inside your agent orchestrator loop: keep full verbatim tool outputs for the **most recent `K = 4` tool results**, and replace older bulky read/test outputs (anything exceeding `600` characters from turns `< current_turn - 4`) with a compact deterministic tombstone preserving the tool call metadata and revision summary:

```text
[COMPACTED_HISTORICAL_OUTPUT turn=2 tool=code_read_range path=src/server.py lines=1..150 superseded_rev=a91c04f2b811 — re-read with code_read_range if current lines are needed]
```

Compacting superseded read/test payloads older than 4 turns keeps active trajectory context flat between **`4,500` and `8,500` tokens** even across a 25-step debugging session, while keeping the LLM's recent working memory (`turns N-3..N`) 100% verbatim.

## Layer 3: Deterministic Loop Detection & Circuit-Breaker State Machine

At `temperature=0.0` or `0.1`, an LLM is an almost deterministic function of its context window. If a model calls `code_replace_span` with a slightly wrong indentation block, receives an unhelpful error string, and its recent context looks virtually unchanged, sampling again at `temperature=0.0` has a very high probability of emitting the **exact same broken tool call** on the next turn—and the turn after that, indefinitely.

Never rely on prompt instructions like *"Do not repeat failed tool calls"* to break sampling loops. Enforce a **stateful tool-call circuit breaker** in Python around your `/v1/chat/completions` loop that hashes `(tool_name, canonical_json_arguments)` on every invocation:

```python
import hashlib
import json
from collections import Counter
from dataclasses import dataclass, field


@dataclass
class ToolCircuitBreaker:
    max_identical_calls: int = 2
    max_consecutive_errors: int = 4
    max_total_steps: int = 24
    call_counts: Counter[str] = field(default_factory=Counter)
    consecutive_errors: int = 0
    step_count: int = 0

    @staticmethod
    def fingerprint(tool_name: str, arguments: dict) -> str:
        canonical = json.dumps(
            {"tool": tool_name, "args": arguments},
            sort_keys=True,
            separators=(",", ":"),
        )
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]

    def evaluate_pre_call(self, tool_name: str, arguments: dict) -> tuple[str, str | None]:
        """
        Returns (verdict, synthetic_intervention_message).
        verdict in {'ALLOW', 'INJECT_WARNING', 'ABORT_CIRCUIT'}.
        """
        self.step_count += 1
        if self.step_count > self.max_total_steps:
            return (
                "ABORT_CIRCUIT",
                f"CIRCUIT_OPEN: Step budget ({self.max_total_steps}) exhausted without convergence.",
            )

        fp = self.fingerprint(tool_name, arguments)
        self.call_counts[fp] += 1
        seen = self.call_counts[fp]

        if seen == self.max_identical_calls:
            # Intercept BEFORE wasting execution: block duplicate & force strategy shift
            return (
                "INJECT_WARNING",
                f"LOOP_BREAKER_INTERCEPT: You already invoked '{tool_name}' with these exact "
                f"arguments ({seen}x). Do NOT repeat this call. Inspect surrounding context with "
                "code_read_range or choose a different diagnostic approach.",
            )
        if seen > self.max_identical_calls:
            return (
                "ABORT_CIRCUIT",
                f"CIRCUIT_OPEN: Agent repeated identical '{tool_name}' call {seen} times.",
            )

        return ("ALLOW", None)

    def record_outcome(self, is_error: bool) -> tuple[bool, float]:
        """
        Track consecutive tool errors; returns (should_abort, recommended_temperature).
        """
        if is_error:
            self.consecutive_errors += 1
        else:
            self.consecutive_errors = 0

        if self.consecutive_errors >= self.max_consecutive_errors:
            return (True, 0.0)

        # Temporarily bump sampling temperature slightly after 2 errors to escape local minima
        next_temp = 0.35 if self.consecutive_errors >= 2 else 0.05
        return (False, next_temp)
```

Look at the two-stage escalation inside `ToolCircuitBreaker`:

1. On the **second identical tool fingerprint** (`seen == 2`), the host intercepts the call *before* executing the MCP server, injects a `LOOP_BREAKER_INTERCEPT` tool result directly into the message stream, and bumps sampling temperature from `0.05` to `0.35` for the recovery turn so token sampling breaks out of the greedy local minimum.
2. If the model still emits the identical call a third time (`seen == 3`) or hits `4` consecutive `isError=True` failures without progress, `ABORT_CIRCUIT` terminates the session cleanly, preserving the isolated [Git worktree](/agent-systems/parallel-agent-workflows-git-worktrees-merge-gates/) diff for inspection instead of thrashing the GPU for thirty minutes.

## Before-and-After Reliability Results Across 8B, 14B, and 32B Checkpoints

We re-ran our 80-task multi-step repository bug-fix suite (tasks requiring `6` to `18` sequential MCP tool calls including [hybrid SQLite-vec AST search](/agent-systems/local-codebase-rag-sqlite-vec-ast-chunking/), ranged file reads, span edits, and [`bwrap`-sandboxed `pytest` verification](/agent-systems/sandboxing-coding-agents-linux-bubblewrap-namespaces/)) comparing an unguarded OpenAI-compatible client loop against the full stack (`--jinja` + `q8_0` KV cache + `repeat_penalty=1.0` + 4-turn output compaction + `ToolCircuitBreaker`):

| Local GGUF Checkpoint (`Q4_K_M`) | Baseline Unattended Pass Rate | Hardened Stack Pass Rate | Median Context Peak (Tokens) | Infinite Loops Reaching Hard Timeout |
| :--- | :--- | :--- | :--- | :--- |
| **`Llama-3.1-8B-Instruct`** | `23.8%` (`19/80`) | **`52.5%` (`42/80`)** | `21,400` -> **`6,800`** | `28` -> **`0`** (3 early circuit aborts) |
| **`Qwen2.5-Coder-14B-Instruct`** | `45.0%` (`36/80`) | **`77.5%` (`62/80`)** | `19,800` -> **`6,450`** | `17` -> **`0`** (2 early circuit aborts) |
| **`Qwen2.5-Coder-32B-Instruct`** | `51.3%` (`41/80`) | **`86.3%` (`69/80`)** | `18,900` -> **`6,120`** | `14` -> **`0`** (1 early circuit abort) |

Two operational lessons stood out across all three parameter scales:

First, **a well-engineered harness around a `14B` local coder (`77.5%`) decisively outperforms an unguarded harness around a `32B` coder (`51.3%`)** while running more than twice as fast on a single `16 GB` consumer GPU. When engineers complain that local models "cannot use tools reliably," nine times out of ten they are running `repeat_penalty=1.1`, feeding `19,000` tokens of unpruned OpenAPI schemas, omitting `--jinja`, and letting historical `pytest` dumps bloat the context window past `20K` tokens.

Second, **know where the `8B` floor actually sits**. Even with zero JSON syntax errors, `q8_0` KV caches, and clean circuit breakers, an `8B` `Q4_K_M` model plateaus around `52.5%` on cross-file refactors requiring multi-hop invariant tracking, whereas `14B` (`77.5%`) and `32B` (`86.3%`) cross the threshold into dependable daily drivers. Size your checkpoint and `q8_0` KV-cache allocation accurately with our [VRAM Calculator](/vram-calculator/), review our [GGUF quantization & serving benchmarks](/local-llms/), and treat your MCP tool loop as a bounded state machine rather than an open-ended chat transcript.
