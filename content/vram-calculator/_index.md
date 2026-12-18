+++
title = "Local LLM VRAM, KV-Cache & Memory Bandwidth Calculator"
description = "Compute exact GPU VRAM allocations for GGUF quantized models, Grouped-Query Attention (GQA) KV caches, and multi-slot llama-server deployments—with full engineering derivations."
template = "vram-calculator.html"
+++

## How Local LLM Memory Allocation Actually Works

When a local inference process such as `llama-server` or `llama-cli` crashes with `cudaMalloc failed: out of memory` or `vk::Device::allocateMemory: ErrorOutOfDeviceMemory`, the culprit is almost never the GGUF file size alone. On any modern GPU or unified-memory system, total runtime memory consists of **three distinct allocations** that must coexist in device memory simultaneously:

```text
M_total = M_weights + M_kv_cache + M_compute_scratch
```

Understanding how each term scales lets you pick the highest-precision quantization that survives your target context window without unexpected latency cliffs from PCIe host-memory spilling.

### 1. Model Weights (`M_weights`) and Effective Bits per Weight

A raw 32-billion-parameter model stored in 16-bit `BF16` occupies `32 × 10^9 × 2 bytes ≈ 59.6 GiB`. Quantization compresses weight matrices into fixed-size blocks (32 or 256 weights per super-block) with shared floating-point scale and min factors.

Because each block carries metadata overhead—and because sensitive tensors such as `token_embd.weight`, RMSNorm vectors, and often the final `output.weight` classifier head remain at higher precision (`Q6_K`, `Q8_0`, or `FP16`)—a "4-bit" GGUF checkpoint always averages **more than 4.00 bits per weight (bpw)**:

| GGUF Quantization | Block Architecture | Avg. Bits / Weight | 8B Dense Weights | 32B Dense Weights | Recommended Engineering Use Case |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **IQ3_M** | Non-linear importance lookup grids | ~3.30 bpw | ~3.3 GiB | ~12.6 GiB | Emergency fit for 70B on 32 GB or 32B on 16 GB; **mandatory** `imatrix` calibration |
| **IQ4_XS** | 256-weight super-block + non-linear 4-bit grid | ~4.25 bpw | ~4.2 GiB | ~16.1 GiB | Best perplexity-per-GiB when `Q4_K_M` misses your VRAM ceiling by 1.5–2 GiB |
| **Q4_K_M** | Type-1/Type-0 K-quant super-blocks (`Q6_K` on key attention/FFN tensors) | ~4.85 bpw | ~4.8 GiB | ~18.3 GiB | **Primary production baseline** for 16 GB–24 GB discrete GPUs |
| **Q5_K_M** | 5-bit K-quant with promoted `wv` / `ffn_down` | ~5.69 bpw | ~5.6 GiB | ~21.4 GiB | Noticeably tighter multi-file coding and math reasoning stability |
| **Q6_K** | 6-bit super-blocks + 8-bit block scales | ~6.56 bpw | ~6.4 GiB | ~24.7 GiB | Near-indistinguishable from `BF16` on downstream benchmarks |
| **Q8_0** | 32-weight uniform 8-bit blocks + `FP16` scale | ~8.50 bpw | ~8.2 GiB | ~31.9 GiB | Reference evaluation & draft models for speculative decoding |

To convert parameter count `P` (in billions) and effective `bpw` into binary gibibytes (`GiB`, where `1 GiB = 1024^3 bytes`, matching `nvidia-smi`):

```text
M_weights (GiB) ≈ (P × 10^9 × (bpw / 8)) / 1,073,741,824 + 0.25 GiB
```

### 2. Grouped-Query Attention (GQA) KV-Cache Scaling (`M_kv_cache`)

Every token inside your active context window must store its projected **Key (`K`)** and **Value (`V`)** vectors across every transformer layer so subsequent tokens can attend backward without recomputing history.

In early Multi-Head Attention (MHA) models where `H_kv = H_q`, long context windows caused catastrophic VRAM consumption. Modern architectures (Qwen, Llama 3, Mistral, Gemma) use **Grouped-Query Attention (GQA)**, reducing KV heads (`H_kv`, typically `4` or `8`) relative to query heads (`H_q`, typically `32` to `64`). The exact byte formula is:

```text
M_kv_bytes = 2 × L × H_kv × d_head × N_ctx × B_kv × N_slots
```

Where:

- `2` accounts for both Key and Value tensors
- `L` is the number of transformer blocks (`n_layer`)
- `H_kv` is the number of KV heads per layer (`n_head_kv`)
- `d_head` is the dimension per head (typically `d_model / H_q = 128`)
- `N_ctx` is the allocated context window per slot (`--ctx-size` divided across slots, or per-slot context depending on server flags)
- `B_kv` is bytes per cached element (`2.0` for `FP16`, `~1.0625` for `Q8_0`, `~0.5625` for `Q4_0`)
- `N_slots` is the number of concurrent sequences (`--parallel`)

#### Worked Example: 32B Dense Model on a 24 GB GPU

Consider a 64-layer 32B model (`L = 64`, `H_kv = 8`, `d_head = 128`) quantized to `Q4_K_M` (`18.3 GiB` weights):

- **At `16,384` context (`FP16` KV, 1 slot):** `2 × 64 × 8 × 128 × 16,384 × 2 bytes = 4,294,967,296 bytes = 4.00 GiB`. Combined with `18.32 GiB` of `Q4_K_M` weights and `0.82 GiB` of compute scratch buffers, total device allocation reaches **`23.14 GiB`**—fitting on a headless 24 GB card with less than 1 GiB to spare.
- **At `65,536` context (`FP16` KV):** The KV cache alone balloons to `8.0–16.0 GiB`, causing immediate OOM on a 24 GB card unless you enable Flash Attention (`-fa on`) and quantize the KV cache (`-ctk q8_0 -ctv q8_0`), cutting KV memory nearly in half.

> **Engineering Caution on Asymmetric KV Quantization:** If `Q8_0` KV cache still exceeds VRAM at 64K–128K context, prefer asymmetric `-ctk q8_0 -ctv q4_0` before dropping Keys (`K`) to `q4_0`. Attention dot-product scores (`Q · K^T`) are far more sensitive to angular quantization noise in Keys than weighted Value (`V`) aggregation.

### 3. Mixture-of-Experts (MoE): Capacity Bound vs. Bandwidth Bound

Sparse Mixture-of-Experts models (such as `30B-A3B` or `109B-A17B` designs) decouple **memory capacity** from **token generation latency**:

1. **VRAM Capacity (`M_weights`) depends on TOTAL parameters:** Because router gates can select any combination of experts across consecutive tokens, all routed expert matrices must reside in fast memory (or be pinned in high-channel DDR5 via `--n-cpu-moe`) to avoid SSD page faults. A `30B-A3B` model at `Q4_K_M` still occupies ~17.2 GiB of weight storage.
2. **Generation Speed (`tok/s`) depends on ACTIVE parameters:** During batch-size-1 autoregressive decoding, each generated token is strictly **memory-bandwidth-bound**. The GPU only streams the shared attention projections plus the active routed experts (~3B parameters ≈ 1.9 GiB) from VRAM into SRAM/registers per token:

```text
Estimated Generation Speed (tok/s) ≈ (Effective_Memory_Bandwidth_GB_s) / (Active_Weights_GB + Active_KV_Read_GB)
```

This explains why a `30B-A3B` MoE model on an Apple unified-memory workstation (`546 GB/s` bandwidth) generates at **120–160 tokens/sec**, whereas a `32B` dense model on the exact same machine runs at **18–22 tokens/sec**.

### 4. Compute Scratch Buffers & Desktop Compositor Overhead

Even when `M_weights + M_kv_cache` equals `23.6 GiB` on a `24.0 GiB` GPU, allocation can still fail:

- **CUDA / Vulkan Driver Context & Graph Scratch (`0.5–1.1 GiB`):** `ggml` allocates temporary activation buffers for prompt batch evaluation (`--ubatch-size`, default `512`). Lowering `-ub 256` or `-ub 128` trims peak scratch memory by `200–450 MiB` at a modest cost to prompt-ingestion throughput.
- **Display Server Reservation:** If your Linux machine runs Wayland/X11 or dual 4K monitors on the same GPU, desktop compositors reserve `450 MiB–1.2 GiB` of VRAM. Headless Debian servers (`multi-user.target` without a GUI session) reclaim almost the entire physical framebuffer for inference.

For deeper tuning runbooks, see our companion guides in [Local LLMs](/local-llms/) and [Linux & GPU Infrastructure](/linux-gpu/).
