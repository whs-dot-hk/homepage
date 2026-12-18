+++
title = "Accelerating Batch-1 Local LLM Decoding with Draft-Model and Prompt-Lookup Speculative Execution"
description = "Analytical break-even math and workload benchmarks comparing Q8_0 draft models against zero-VRAM n-gram prompt lookup across code refactoring, JSON extraction, and prose."
date = 2026-12-05T09:00:00Z
updated = 2026-12-15T09:00:00Z
template = "article.html"

[extra]
category = "Local LLMs"
category_slug = "local-llms"
stack = "llama.cpp · Speculative Decode"
tested_on = "Debian 13 · 24GB CUDA & 64GB ARM64"
+++

Single-user local inference wastes over 95% of your GPU's arithmetic compute capacity. When a 24 GB CUDA GPU with `82.6 TFLOPS` of FP16 tensor throughput generates tokens at batch size 1 (`tg1`) on an `18.48 GiB` `Qwen2.5-Coder-32B-Q4_K_M` checkpoint, memory bandwidth (`1,008 GB/s`), not compute, dictates the wall-clock ceiling: streaming `18.48 GiB` once per token caps theoretical decoding around `51 tok/s` (`44.6 tok/s` real-world), leaving tensor cores idle while waiting on GDDR6X memory fetches.

**Speculative execution** exploits those idle FLOPs. Because evaluating *one* token and verifying *eight* candidate tokens in a single target-model forward pass read the exact same `18.48 GiB` of weights from VRAM once, verifying a small draft batch costs nearly the same wall-clock latency (`~23.5 ms` vs `~22.4 ms`) as generating a single token.

Yet speculative decoding is notorious for slowing workloads *down* when configured blindly. Below is the break-even latency math, exact `llama-server` draft and n-gram lookup configurations, and empirical speedup matrices across five real engineering workloads on Node A (24 GB CUDA) and Node C (64 GB ARM64 unified memory).

## Arithmetic Intensity and the Speculative Break-Even Equation

In a standard speculative step of draft length `γ` (`--draft-max`):

1. A lightweight drafting mechanism proposes `γ` candidate tokens sequentially in total time `γ · t_draft`.
2. The target model evaluates all `γ + 1` positions in **one parallel forward pass** taking `t_verify(γ) = β(γ) · t_target`, where `β(γ) ≈ 1.04–1.12` for `γ <= 8` on modern GPUs because `GEMM` arithmetic hides behind the single weight-streaming pass.
3. Using exact rejection sampling (or greedy equality at `--temp 0`), every accepted prefix token is mathematically **100% distributionally identical** to running the target model alone—zero quality or perplexity loss occurs, and at least one bonus/corrected token is always emitted by the target pass itself.

If each drafted token has average acceptance probability `α` in `[0, 1]` and we define the per-token draft overhead ratio `c = t_draft / t_target`, the expected tokens emitted per verification cycle is `(1 - α^(γ + 1)) / (1 - α)`, yielding net wall-clock speedup `S`:

```text
S(α, γ, c) = (1 - α^(γ + 1)) / ( (1 - α) * (β(γ) + γ * c) )
```

Two hard operational boundaries drop straight out of this equation:

- **When draft overhead is high (`c = 0.12`, e.g., a 3B draft model paired with a 32B target):** At `γ = 6` and `β = 1.08`, the denominator equals `1.80`. You need at least `1.80` expected accepted tokens (`α >= 0.48`) just to *break even* (`S = 1.0×`). On open-ended creative prose where `α ≈ 0.36`, a 3B draft model **reduces throughput by 14%**.
- **When draft overhead is tiny (`c <= 0.025` for a `0.5B–1.5B` draft model, or `c ≈ 0.001` for CPU n-gram prompt lookup):** Even modest acceptance (`α = 0.35`) yields a net win, and structured code edits (`α = 0.78`) jump to **`2.1×–2.9×` wall-clock decoding speed**.

## Strategy 1: Target + `Q8_0` Draft Model Pairing (`-md`)

Draft-model speculation pairs a heavy target checkpoint (`32B` or `70B`) with a tiny sibling from the **exact same tokenizer family** (`0.5B` or `1.5B`). Three systems rules determine whether draft-model pairing succeeds in `llama.cpp`:

1. **Vocabulary & Special-Token Identity Must Match:** `llama.cpp` compares token IDs directly across target and draft logits. Pairing `Qwen2.5-Coder-32B-Instruct` with `Qwen2.5-Coder-1.5B-Instruct` (or `0.5B-Instruct`) works seamlessly because both share the identical 151,936-entry BPE vocabulary and `<|im_start|>` control IDs. Mixing incompatible tokenizers aborts startup or yields `0%` acceptance.
2. **Quantize the Draft Model to `Q8_0`, Not `Q4_K_M`:** A `0.5B` model in `Q8_0` occupies only **`530 MiB`** (`1.62 GiB` for `1.5B Q8_0`). Below 2 billion parameters, 4-bit quantization degrades top-1 token alignment against the 32B teacher sharply, shaving `8–14` percentage points off `α` while saving barely 250 MiB of VRAM.
3. **Gate Drafting Dynamically with `--draft-p-min`:** Instead of wasting compute drafting 8 tokens after an ambiguous branching token, setting `--draft-p-min 0.65` stops the draft loop early whenever the draft model's own top-1 confidence falls below `0.65`, automatically shrinking `γ` on uncertain tokens and stretching `γ` up to `--draft-max 8` on deterministic boilerplate.

```bash
# Node A (24 GB CUDA): 32B IQ4_XS Target (16.4 GiB) + 1.5B Q8_0 Draft (1.6 GiB)
# Leaves ~5.2 GiB VRAM for 32K asymmetric KV caches across target + draft
/opt/llama.cpp/bin/llama-server \
  -m /srv/models/quant/Qwen2.5-Coder-32B-Instruct-IQ4_XS.gguf \
  -md /srv/models/quant/Qwen2.5-Coder-1.5B-Instruct-Q8_0.gguf \
  -ngl 99 \
  -ngld 99 \
  --ctx-size 32768 \
  -fa on \
  -ctk q8_0 -ctv q4_0 \
  --draft-max 8 \
  --draft-min 2 \
  --draft-p-min 0.65 \
  --temp 0.0
```

> **Don't forget `-ngld 99`:** `llama-server` tracks GPU layer offloading for the draft model separately via `--n-gpu-layers-draft` (`-ngld`). Leaving the draft model accidentally on the CPU adds ~12 ms per draft step and destroys all speculative gains.

## Strategy 2: Zero-VRAM Prompt-Lookup (N-Gram) Decoding

What if your 24 GB card is already packed to `23.6 GiB` holding a 32B checkpoint and a 64K KV cache (as configured in our [Long-Context KV-Cache guide](/local-llms/kv-cache-quantization-flash-attention-long-context/)), leaving zero room for even a 530 MiB draft checkpoint?

**Prompt-Lookup Decoding** replaces the neural draft model with an associative hash/n-gram suffix scan over tokens *already present in the prompt and generated output so far*. When the last 3 or 4 generated tokens match a span inside the input context—such as an untouched function body during a git-diff refactor, field names in a JSON schema, or direct quotes in RAG summarization—the lookup engine copies the subsequent `--draft-max` tokens from the prompt in microseconds (`c < 0.001`) for single-pass GPU verification.

In `llama-cli` / `llama-speculative` or server endpoints supporting lookup caching (`--lookup-cache-dynamic`), zero extra VRAM is allocated:

```bash
# Zero-VRAM n-gram prompt-lookup speculative execution for surgical file refactoring
/opt/llama.cpp/bin/llama-speculative \
  -m /srv/models/quant/Qwen2.5-Coder-32B-Instruct-Q4_K_M.gguf \
  -ngl 99 \
  -fa on \
  --ctx-size 32768 \
  --draft-max 12 \
  --lookup-ngram-min 3 \
  --temp 0.0 \
  -f /tmp/refactor_handler_prompt.txt
```

## Empirical Workload Matrix: Draft Model vs. N-Gram Lookup vs. Baseline

To show where each technique shines—and where it actively hurts—I ran five distinct 30-prompt benchmarks (`--temp 0 --seed 42` for deterministic output verification) across two hardware tiers:

- **Tier 1 (Node A — 24 GB CUDA, `1,008 GB/s`):** `Qwen2.5-Coder-32B-Instruct-IQ4_XS` (`46.9 tok/s` baseline).
- **Tier 2 (Node C — 64 GB ARM64 Unified Memory, `400 GB/s`):** `Llama-3.3-70B-Instruct-Q4_K_M` (`40.2 GiB` checkpoint, `8.9 tok/s` baseline—severely bandwidth-bound, making speculative gains even larger).

| Workload Category | Baseline Speed | + `0.5B/1B Q8_0` Draft (`α` / Speed) | + `1.5B/3B Q8_0` Draft (`α` / Speed) | + N-Gram Prompt Lookup (`α` / Speed) | Winning Strategy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **32B (24GB CUDA): Full-File Code Refactor** *(85% unchanged lines)* | 46.9 tok/s | 74% · 89.4 tok/s | 81% · 98.2 tok/s | **79% · 128.5 tok/s (2.74×)** | **N-Gram Lookup** *(zero VRAM, instant draft)* |
| **32B (24GB CUDA): Greenfield Rust / SQL Synthesis** | 46.9 tok/s | 64% · 76.8 tok/s | **73% · 88.6 tok/s (1.89×)** | 14% · 43.1 tok/s *(0.92×)* | **`1.5B Q8_0` Draft** |
| **32B (24GB CUDA): Strict JSON Schema Extraction** | 46.9 tok/s | 71% · 86.1 tok/s | **77% · 94.7 tok/s (2.02×)** | 58% · 83.0 tok/s | **`1.5B Q8_0` Draft** *(or N-Gram if VRAM full)* |
| **32B (24GB CUDA): High-Temp Bilingual Creative Prose** *(`--temp 0.85`)* | 46.5 tok/s | 33% · 47.2 tok/s | 39% · 45.1 tok/s *(0.97×)* | 4% · 41.8 tok/s *(0.90×)* | **Disable Speculation** |
| **70B (64GB Unified): Multi-File Architecture Review & Patch** | 8.9 tok/s | **69% · 19.8 tok/s (2.22×)** *(1B Draft)* | 74% · 18.6 tok/s *(3B Draft)* | 52% · 16.4 tok/s | **`1B Q8_0` Draft** *(lowest `c` ratio wins)* |

## Three Operational Rules Before Deploying Speculative Execution

1. **Higher Sampling Temperature Erodes Acceptance (`α`):** Greedy decoding (`--temp 0.0`) or low-temperature coding/extraction (`--temp 0.1–0.3`) aligns draft and target probability peaks tightly (`α = 0.65–0.82`). Raising `--temp` above `0.7` injects stochastic rejection events even when the draft and target distributions are fairly close, flattening net speedup toward `1.0×`.
2. **Never Combine Heavy Draft Models with High Multi-Slot Concurrency (`--parallel >= 4`):** Speculative execution trades *excess GPU FLOPs* for memory-bandwidth savings at **batch size 1**. Once a busy multi-slot production `llama-server` (covered in our [Multi-Slot systemd & Nginx Production Runbook](/local-llms/production-llama-server-systemd-nginx-multi-slot/)) is already batching 4 to 8 concurrent decoding streams plus continuous-batching prefill chunks (`--ubatch-size 512`), GPU tensor cores are *already* well utilized; adding 8 speculative verification tokens per slot multiplies active batch size toward compute saturation and increases cross-slot tail latency.
3. **Smaller Draft Checkpoints Beat Smart-but-Slow Draft Checkpoints on Unified Memory:** Notice the bottom row on Node C (`70B` target on `400 GB/s` unified memory): a `1B Q8_0` draft (`1.1 GiB`, `c = 0.028`) outperformed a smarter `3B Q8_0` draft (`3.2 GiB`, `c = 0.081`) despite 5% lower acceptance (`69%` vs `74%`), because every extra gigabyte read by the draft model competes directly for the same shared LPDDR5X memory bus. Always verify your combined target + draft + KV footprint in the [VRAM & Bandwidth Calculator](/vram-calculator/) before pinning `-md` in production.
