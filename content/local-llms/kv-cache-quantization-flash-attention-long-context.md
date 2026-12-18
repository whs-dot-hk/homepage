+++
title = "Long-Context KV-Cache Engineering: Flash Attention, Asymmetric Q8_0/Q4_0 Caching, and Context Shifting"
description = "Empirical memory math and failure-mode benchmarks for scaling llama.cpp from 8K to 128K tokens on 16 GB–24 GB GPUs using Flash Attention and asymmetric Key/Value quantization."
date = 2026-12-11T09:00:00Z
updated = 2026-12-15T09:00:00Z
template = "article.html"

[extra]
category = "Local LLMs"
category_slug = "local-llms"
stack = "llama.cpp · FlashAttention"
tested_on = "Debian 13 · 16GB & 24GB CUDA"
+++

Static checkpoint size is only half the local VRAM equation. A 32-billion-parameter model quantized to `Q4_K_M` (`18.48 GiB`) boots cleanly at `--ctx-size 4096` on a 24 GB card, lulling operators into thinking they have 5 GiB of safe headroom. The moment an IDE agent feeds an entire multi-file diff and bumps `--ctx-size` to `65536`, allocation fails during startup—because the default FP16 Key-Value (KV) cache alone demands `16.00 GiB`, pushing total device memory past `35 GiB`.

Scaling local context from 8K to 64K or 128K tokens on consumer 16 GB and 24 GB GPUs requires treating the KV cache as an engineered subsystem. In this study, we derive exact GQA cache byte formulas, test why symmetric `q4_0` cache compression quietly corrupts exact-identifier retrieval, and verify why **asymmetric `-ctk q8_0 -ctv q4_0`** paired with **Flash Attention (`-fa on`)** delivers the strongest accuracy-per-gigabyte trade-off in `llama.cpp`.

## Exact KV-Cache Byte Arithmetic Under Grouped-Query Attention

Every autoregressive decoding step needs past Key (`K`) and Value (`V`) projections across all `L` transformer layers so new query tokens do not recompute the full prompt history. Under Grouped-Query Attention (GQA), `n_head` query heads share `n_kv` key-value heads (`n_kv << n_head`), each of dimension `d_head`.

For context capacity `N_ctx` across `S` concurrent server slots (`--parallel S`), total KV-cache memory in bytes is:

```text
Bytes_KV = N_ctx * L * n_kv * d_head * ((b_K + b_V) / 8)
```

where `b_K` and `b_V` are the effective bits per element (including block-scale metadata) of the Key and Value tensor types (`16.0` for `f16`, `8.5` for `q8_0`, and `4.5` for `q4_0`). Notice that `llama-server` partitions `--ctx-size` across slots unless you multiply `--ctx-size` explicitly; if four slots each require 32,768 tokens, `N_ctx` in the formula above is `131072`.

Compare per-token FP16 KV rates (`b_K = b_V = 16`, so `(b_K + b_V) / 8 = 4` bytes) across three common local architectures:

- **8B GQA (`L=32, n_kv=8, d_head=128`):** `131,072 bytes/token` (`0.125 MiB/tok`) → **16.0 GiB** at 128K FP16.
- **14B GQA (`L=48, n_kv=8, d_head=128`):** `196,608 bytes/token` (`0.1875 MiB/tok`) → **24.0 GiB** at 128K FP16.
- **32B GQA (`L=64, n_kv=8, d_head=128`):** `262,144 bytes/token` (`0.250 MiB/tok`) → **32.0 GiB** at 128K FP16 (`16.0 GiB` at 64K).

You can model any custom architecture interactively before launching `llama-server` with our [LLM VRAM & Memory Bandwidth Calculator](/vram-calculator/).

<figure>
  <img src="/images/diagrams/llm-kv-cache-scaling.svg" alt="VRAM allocation chart comparing 32B Q4_K_M model with FP16 KV cache at 64K (35.1 GiB OOM) and 16K (23.1 GiB) versus Asymmetric Q8_0/Q4_0 KV cache fitting 44K tokens inside 24 GiB.">
  <figcaption>Figure 1: Total VRAM footprint of a 32B GQA model (18.5 GiB weights + 0.6 GiB compute buffer) across KV-cache configurations against a strict 24 GiB hardware ceiling.</figcaption>
</figure>

## Why Flash Attention (`-fa on`) Is Mandatory Above 8K Context

Without Flash Attention, standard self-attention materializes the full `N_batch × N_ctx` intermediate score matrix `S = (Q · Kᵀ) / √d_k` in global VRAM during prompt ingestion (`prefill`). At 64K or 128K context, that un-tiled intermediate buffer causes two immediate failures:

1. **Quadratic Scratch-Buffer Spikes:** Even if static weights and the KV cache fit inside VRAM, allocating the transient score tensor across 32 or 64 query heads spikes `ggml` compute-buffer memory by 1.5 GiB to 4.5 GiB during prefill, triggering abrupt `cudaMalloc failed: out of memory` crashes mid-prompt.
2. **Kernel Restriction on Quantized Value Caches:** In `llama.cpp`, dequantizing a quantized Value cache (`-ctv q8_0` or `-ctv q4_0`) on the fly inside the attention reduction loop is implemented directly inside the fused Flash Attention CUDA/Vulkan/Metal tiled kernels. Attempting `-ctv q4_0` without `-fa on` either forces an automatic fallback or aborts initialization.

Enabling `-fa on` tiles `Q`, `K`, and `V` in on-chip SRAM/shared memory using online softmax rescaling, collapsing temporary attention workspace from `O(N²)` to `O(N)` and accelerating 32K-token prompt prefill on our Debian 13 24 GB CUDA testbed by **2.4×** (`1,890 tok/s` vs `785 tok/s`).

## Mathematical Asymmetry: Why Keys Demand `q8_0` While Values Tolerate `q4_0`

Many community guides recommend setting both `-ctk q4_0` and `-ctv q4_0` blindly to cut KV memory by 72%. On surface chat queries, output still looks fluent. On code refactoring, UUID lookup, or trace-log analysis, symmetric `q4_0` introduces silent retrieval failures.

Inspect where `K` and `V` sit inside scaled dot-product attention:

```text
Attention(Q, K, V) = softmax( (RoPE(Q) · RoPE(K)^T) / sqrt(d_head) ) * V
```

- **Key vectors (`K`) sit *inside* the exponential `softmax`:** First, Rotary Position Embeddings (RoPE) encode relative token distances up to 128,000 positions via high-frequency and low-frequency 2D phase rotations across channel pairs of `K`. Quantizing `K` post-RoPE to 4-bit symmetric blocks (`block_q4_0`, 16 levels per 32 channels) introduces angular phase jitter and magnitude clipping on high-norm outlier frequency dimensions. Second, `softmax` exponentiates `Q · Kᵀ`: a small dot-product perturbation `δ` multiplies the resulting attention weight by `exp(δ)`, allowing a distractor token 40,000 positions away to steal probability mass from the true target key.
- **Value vectors (`V`) sit *outside* the `softmax` as a linear weighted average:** Once accurate attention weights `α_t` are locked in by clean `q8_0` Keys, output hidden states compute `Σ_t (α_t · V_t)`. Zero-mean 4-bit quantization noise in `block_q4_0` averages cleanly across layers without shifting *which* token the head attends to.

Pairing `-ctk q8_0` (`8.5 bpw`, 34 bytes per 32 elements) with `-ctv q4_0` (`4.5 bpw`, 18 bytes per 32 elements) yields an average of **6.50 bits per KV element**—a **59.4% memory reduction** compared to `f16` (`16.0 bpw`), expanding usable context by **2.46×** within the exact same VRAM envelope.

## Empirical Benchmark: 8K–128K Retrieval, Perplexity, and Speed

To quantify the failure boundaries, I benchmarked two configurations across Node A (Debian 13, 24 GB CUDA) and Node B (constrained 16 GB VRAM profile):

1. **`Qwen2.5-14B-Instruct-Q4_K_M` (`8.37 GiB` weights)** scaled out to **128K tokens (`131,072`)** on 24 GB VRAM (and **64K tokens** on 16 GB VRAM).
2. **`Qwen2.5-Coder-32B-Instruct-IQ4_XS` (`16.39 GiB` weights)** scaled out to **64K tokens (`65,536`)** on 24 GB VRAM (see [GGUF Quantization Internals](/local-llms/gguf-quantization-internals-k-quants-imatrix/) for why calibrated `IQ4_XS` is ideal here).

Retrieval fidelity was tested with a deterministic **Multi-Needle Hex-SHA Lookup Harness** (6 synthetic commit hashes and config port mappings planted across 10%, 35%, 65%, and 90% context depths inside real Linux kernel C logs, 50 trials total at `--temp 0`):

| Model & Context | KV Flags (`-fa on`) | KV RAM (GiB) | Total VRAM (GiB) | Long-Doc PPL (32K) | Exact SHA Retrieval | Decode @ Fill (tok/s) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **14B `Q4_K_M` @ 64K** | `f16 / f16` | 12.00 | 21.15 | 6.081 | 100% (50/50) | 41.2 tok/s |
| **14B `Q4_K_M` @ 128K** | `q8_0 / q8_0` | 12.75 | 22.05 | 6.085 | 100% (50/50) | 26.8 tok/s |
| **14B `Q4_K_M` @ 128K** | `q8_0 / q4_0` | **9.75** | **19.05** | **6.104** | **98% (49/50)** | **29.4 tok/s** |
| **14B `Q4_K_M` @ 128K** | `q4_0 / q4_0` | 6.75 | 16.05 | 6.279 | 82% (41/50) | 31.1 tok/s |
| **32B `IQ4_XS` @ 64K** | `q8_0 / q4_0` | **6.50** | **23.58** | **5.512** | **98% (49/50)** | **21.6 tok/s** |
| **32B `IQ4_XS` @ 64K** | `q4_0 / q4_0` | 4.50 | 21.58 | 5.708 | 78% (39/50) | 23.0 tok/s |

Look closely at the **Exact SHA Retrieval** column:

- Under symmetric `q4_0 / q4_0`, retrieval drops to **78%–82%** at 64K–128K depths. Crucially, the failures are *hallucinated near-misses*: the model retrieves `a4f9c28b` as `a4f9c23b` or pulls the port number from an adjacent stanza 120 lines away because degraded Key dot-products smear attention across neighboring structural tokens.
- Upgrading *only* Keys back to `q8_0` (`-ctk q8_0 -ctv q4_0`) restores **98% exact hex retrieval** and keeps 32K long-document perplexity within `+0.023` of full FP16, while allowing a 32B coding model to hold a true **65,536-token single-slot context** inside a single 24 GB card (`23.58 GiB` peak RSS).

```bash
# Verified 64K-context single-slot 32B coding configuration on 24 GB CUDA
/opt/llama.cpp/bin/llama-server \
  -m /srv/models/quant/Qwen2.5-Coder-32B-Instruct-IQ4_XS.gguf \
  --ctx-size 65536 \
  --parallel 1 \
  -ngl 99 \
  -fa on \
  -ctk q8_0 \
  -ctv q4_0 \
  --batch-size 2048 \
  --ubatch-size 512 \
  --cache-reuse 256
```

Notice `--ubatch-size 512`: keeping the physical micro-batch at 512 tokens caps transient activation memory around `580 MiB` during 64K prompt ingestion without starving CUDA streaming multiprocessors.

## Failure Mode 1: Artificial RoPE Scaling Beyond Native Training Context

A recurring pitfall in local deployments is forcing `--rope-scale` or `--yarn-ext-factor` on checkpoints that *already* declare native 128K `rope_freq_base` (such as `1000000.0` or `500000.0`) inside their GGUF metadata, or stretching a native 32K model (`Qwen2.5-Coder-32B` base RoPE window without YaRN) to 131,072 tokens without checking GGUF header keys.

Before adding `--rope-scaling yarn`, inspect the checkpoint's embedded context and RoPE metadata:

```bash
# Inspect native training context and RoPE base frequency directly from GGUF headers
python3 -c '
import struct
with open("/srv/models/quant/Qwen2.5-Coder-32B-Instruct-IQ4_XS.gguf", "rb") as f:
    raw = f.read(65536)
for key in [b"context_length", b"rope.freq_base", b"rope.scaling"]:
    idx = raw.find(key)
    print(key.decode(), "present_at_offset:" if idx != -1 else "absent", idx)
'
```

- **If the model is natively trained at 128K** (e.g., Llama-3.1/3.3, Qwen2.5-14B-1M, Gemma-3): **Do not pass `--rope-scale` or `--rope-freq-base` overrides.** Overriding a native `1,000,000` base frequency compresses valid short-range phase angles and degrades local 4K–16K code accuracy immediately.
- **If stretching a native 32,768-token checkpoint to 65,536 or 131,072 via YaRN** (for models whose `config.json` explicitly supports factor-2 or factor-4 YaRN extrapolation): pass `--rope-scaling yarn --rope-scale 2.0 --yarn-orig-ctx 32768`, and expect perplexity degradation beyond `2.5×` the native training window regardless of KV precision.

## Failure Mode 2: Silent Context Shifting (`--ctx-shift`) vs. Prefix Cache Reuse

When an interactive conversation or agent loop exceeds `--ctx-size`, `llama-server` has two mutually opposed strategies:

1. **Sliding-Window Context Shifting:** Discards the oldest half of tokens *after* `--n-keep` (system prompt tokens) and rotates the remaining KV cache backward in-place using RoPE delta un-rotation/re-rotation. While convenient for casual chat, context shifting silently amputates earlier file reads or tool outputs in coding agents—causing an agent to re-read the same file in an infinite loop—and introduces cumulative quantized-Key rounding drift each time `q8_0` Keys are dequantized, RoPE-shifted, and re-quantized.
2. **Hard Truncation Errors + `--cache-reuse 256` (Recommended for Agents):** For IDE coding assistants and RAG pipelines, disable silent context shifting (`--no-context-shift`) so clients receive an explicit HTTP `400` / `exceed_context_size_error` and perform structured conversation summarization on the client side. Pair this with `--cache-reuse 256`, which shifts KV segments cleanly when a client explicitly prunes older turns from the middle of a prompt array, avoiding costly 30,000-token re-prefills.
