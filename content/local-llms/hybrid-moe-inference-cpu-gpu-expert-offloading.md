+++
title = "Running 30B–100B+ Mixture-of-Experts Models on Single-GPU Workstations with Selective Expert Offloading"
description = "How to use tensor-regex overrides (--n-cpu-moe and -ot) in llama.cpp to pin attention and KV caches in VRAM while streaming sparse MoE experts from dual-channel DDR5."
date = 2026-12-08T09:00:00Z
updated = 2026-12-15T09:00:00Z
template = "article.html"

[extra]
category = "Local LLMs"
category_slug = "local-llms"
stack = "llama.cpp · MoE Offload"
tested_on = "Debian 13 · 16GB/24GB GPU + 64GB DDR5"
+++

Offloading a *dense* 70-billion-parameter model across a single 16 GB or 24 GB GPU and system DDR5 RAM is a painful experience. Every single generated token must stream all 40 GiB of `Q4_K_M` weights—and whatever layers spilled into host DDR5 drag the entire forward pass down to DDR5's ~65–75 GB/s effective bandwidth, yielding a sluggish `1.8` to `2.4 tok/s`.

Sparse **Mixture-of-Experts (MoE)** architectures—such as `Qwen3-30B-A3B` (30.5B total parameters, 3.3B active per token), `Llama-4-Scout-109B-A17B`, and `DeepSeek-V2.5 / Lite` variants—fundamentally alter that arithmetic. Yet if you use `llama.cpp`'s naive layer-by-layer `-ngl` flag on an MoE checkpoint that exceeds VRAM, you throw away up to **60% of achievable hybrid throughput**.

Here is why naive layer splitting fails on MoE models, how selective tensor-regex offloading (`--n-cpu-moe` and `-ot`) restructures the PCIe/DDR5 data path, and the exact throughput numbers verified across our Debian 13 discrete GPU workstation (Node A/B) and 64 GB ARM64 unified-memory testbed (Node C).

## Why Layer-Based `-ngl` Splitting Wastes GPU VRAM on Sparse MoE Models

In a modern fine-grained MoE transformer (for example, 48 layers, 128 routed FFN experts per layer with top-`k = 8` active per token), parameter mass and compute density are wildly asymmetrical within every single layer:

- **Routed FFN Expert Tensors (`blk.N.ffn_gate_exps.weight`, `ffn_up_exps.weight`, `ffn_down_exps.weight`):** Account for **88% to 94% of total checkpoint bytes**, yet during batch-1 generation (`decode`), **93.75% of those expert weights sit completely untouched** (`120` of `128` experts inactive per token).
- **Shared Attention, Router Gate, Shared Expert, and KV Cache (`attn_qkv`, `attn_output`, `ffn_gate_inp`, `ffn_shared`, KV buffers):** Account for only **6% to 12% of total checkpoint bytes**, yet execute **100% of the time on every token**—and crucially, attention over a 32K–64K KV cache reads gigabytes of historical Keys and Values *every step*.

When you pass `-ngl 24` on a 48-layer MoE model to fit inside 16 GB of VRAM:

1. Layers `0..23` pack all 128 cold experts into precious GDDR6X VRAM—wasting 12+ GiB of 1,008 GB/s memory on dormant FFN slices that fire only 6.25% of the time.
2. Layers `24..47` dump their **100%-active attention projections *and* half of the entire 32K KV cache onto the CPU**. During long-context decoding, the CPU must scan gigabytes of KV cache across DDR5 on layers `24..47`, collapsing generation speed as context grows.

## Bandwidth Arithmetic: What Selective Expert Offloading Actually Reads Per Token

Suppose we instead invert the split **horizontally across tensor roles** rather than vertically across layer indices:

- **100% on GPU VRAM:** Token embeddings, output head (`output.weight`), all 48 layers of `attn_*`, router gates (`ffn_gate_inp`), always-on shared experts (`ffn_.*_shexp`), RMSNorms, and **100% of the 32K–64K KV cache**.
- **Selective Routed Experts in Dual-Channel DDR5:** `ffn_*_exps.weight` tensors across all (or the upper `M`) layers live in host RAM and are evaluated in parallel by AVX-512 / AVX2 CPU threads on *only* the `k` routed expert slices per layer.

Let us run the real bandwidth math for a `30B-A3B` MoE quantized to `Q4_K_M` (`~17.8 GiB` total checkpoint, constrained onto a **12 GB or 16 GB VRAM budget** with a 32K KV cache) and a larger `70B–109B` MoE (`~56 GiB` in `IQ4_XS`) on a **24 GB GPU + 64 GB DDR5-5600** workstation:

1. **CPU Active Read Footprint (`30B-A3B`, all routed experts on CPU):** Out of `3.3B` active parameters per token, roughly `0.7B` are shared attention/embedding parameters resident in GPU VRAM, leaving only **`2.6B` active routed-expert weights** read from DDR5 per token. At `4.85 bpw` (`0.606 bytes/weight`), the CPU reads just **`1.58 GB` of DDR5 memory per generated token**—not `17.8 GB`!
2. **Dual-Channel DDR5-5600 Roofline:** Theoretical peak bandwidth of dual-channel DDR5-5600 is `89.6 GB/s`; real sustained `ggml` multi-threaded GEMV bandwidth on consumer 2-channel desktop platforms typically lands around **`66–74 GB/s`**. Dividing `70 GB/s` by `1.58 GB/token` places the pure CPU expert bandwidth ceiling around **`44 tok/s`**—even with *zero* routed experts in VRAM!
3. **PCIe Synchronization Overhead per Layer:** Because each layer computes attention on the GPU, sends the hidden-state vector (`1 × 2048` or `1 × 4096` floats = **8 to 16 KB**) + router indices across PCIe 4.0 x16 to the CPU, evaluates the `k` active experts in DDR5, and returns 8–16 KB back to the GPU, payload transfer time is negligible (`< 2 µs`). What matters is **host-device synchronization latency**: `48 layers × ~35–55 µs` adds roughly `1.8–2.6 ms` per token. Keeping as many full layers' experts on the GPU as remaining VRAM allows eliminates synchronization hops for those GPU-resident layers too.

## Exact `llama.cpp` Tensor-Override Commands (`--n-cpu-moe` vs. `-ot`)

Recent `llama.cpp` builds expose two complementary mechanisms for horizontal MoE placement: the ergonomic `--n-cpu-moe N` shorthand (which places the routed expert tensors of the first/top `N` layers onto CPU RAM while keeping all attention and KV caches on GPU when `-ngl 99` is passed) and explicit `--override-tensor` (`-ot`) PCRE-style regex mappings for surgical layer-range control.

### Pattern 1: Fitting a 30B-A3B MoE + 64K Context comfortably on a 12 GB / 16 GB GPU

On **Node B** (16 GB VRAM ceiling + 64 GB DDR5), `Qwen3-30B-A3B-Q4_K_M.gguf` (`18.1 GiB`) plus a 64K quantized KV cache (`~3.1 GiB`) totals `21.8 GiB`—impossible with standard `-ngl 99`. Offloading just `20` of the `48` layers' routed experts to DDR5 sheds `~7.2 GiB` of VRAM while keeping **all 48 layers of attention, all 48 KV-cache layers, and 28 layers of routed experts 100% on the GPU**:

```bash
# Keep 100% of attention & 64K KV cache on GPU (-ngl 99),
# while pinning 20 layers of sparse routed experts in DDR5 RAM
/opt/llama.cpp/bin/llama-server \
  -m /srv/models/quant/Qwen3-30B-A3B-Q4_K_M.gguf \
  -ngl 99 \
  --n-cpu-moe 20 \
  --ctx-size 65536 \
  -fa on \
  -ctk q8_0 \
  -ctv q4_0 \
  --threads 12 \
  --threads-batch 16 \
  --ubatch-size 512
```

### Pattern 2: Surgical Regex Overrides (`-ot`) for 70B–109B MoEs on 24 GB VRAM + 64 GB DDR5

For massive checkpoints where `--n-cpu-moe` alone isn't granular enough—such as models that mix dense early layers, shared always-active experts (`shexp`), and 3D packed expert tensors (`ffn_gate_exps`, `ffn_up_exps`, `ffn_down_exps`)—use `-ot` regex rules. `llama.cpp` evaluates `-ot` rules in order:

```bash
# Pin layers 0..11 completely in CUDA0 (including experts),
# keep ALL attention, norms, router gates, and shared experts on CUDA0 across all layers,
# and place ONLY routed expert 3D tensors for layers 12..47 into host CPU DDR5:
/opt/llama.cpp/bin/llama-server \
  -m /srv/models/quant/Llama-4-Scout-109B-A17B-IQ3_M.gguf \
  -ngl 99 \
  -ot "blk\.(1[2-9]|[2-4][0-9])\.ffn_(gate|up|down)_exps\.weight=CPU" \
  --ctx-size 32768 \
  -fa on \
  -ctk q8_0 \
  -ctv q4_0 \
  --no-mmap \
  --threads 12 \
  --threads-batch 16
```

> **Verify placement in startup logs:** Always grep `llama-server` stderr for `offloaded` and `buffer size` before benchmarking. You should see `CUDA0 model buffer size = 19840.xx MiB`, `CPU_Mapped model buffer size = 31420.xx MiB`, and **`CUDA0 KV buffer size`** holding 100% of the KV cache (`CPU KV buffer size = 0.00 MiB`). If *any* KV layers spilled to CPU, you forgot `-ngl 99`.

## Benchmark Comparison: Naive `-ngl` vs. `--n-cpu-moe` vs. Unified Memory

The table below shows measured prompt ingestion (`pp2048`, 2,048-token prefill) and single-stream autoregressive decoding at **32,768 tokens active context depth** (`tg128 @ 32K`) across our three WHS Lab hardware nodes:

| Hardware Profile & Model | Placement Strategy | VRAM Used | RAM Used | Prefill (`pp2048`) | Decode @ 32K (`tg128`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Node B (16 GB CUDA + DDR5)**<br>`30B-A3B Q4_K_M` | Naive layer split (`-ngl 31`) | 15.2 GiB | 6.8 GiB | 412 tok/s | 16.4 tok/s |
| **Node B (16 GB CUDA + DDR5)**<br>`30B-A3B Q4_K_M` | Selective MoE (`-ngl 99 --n-cpu-moe 20`) | **15.1 GiB** | **6.9 GiB** | **1,180 tok/s** | **39.8 tok/s (+143%)** |
| **Node A (24 GB CUDA + DDR5)**<br>`109B-A17B IQ3_M` (`48.6 GiB`) | Naive layer split (`-ngl 18`) | 22.9 GiB | 29.8 GiB | 118 tok/s | 4.9 tok/s |
| **Node A (24 GB CUDA + DDR5)**<br>`109B-A17B IQ3_M` (`48.6 GiB`) | Regex `-ot` (`attn+KV+12 exp` on GPU) | **23.1 GiB** | **29.5 GiB** | **394 tok/s** | **12.7 tok/s (+159%)** |
| **Node C (64 GB ARM64 Unified)**<br>`109B-A17B IQ3_M` (`48.6 GiB`) | Zero-copy unified memory (`-ngl 99`) | *52.4 GiB shared* | — | 540 tok/s | 24.6 tok/s |

### Why Prefill Caution Is Needed on Large Prompts

Notice a critical distinction between `decode` (batch = 1 token) and `prefill` (batch = 512 tokens):

- During **batch-1 decode**, only `k = 8` experts out of `128` fire (`6.25%` of expert weights touched).
- During **512-token prefill**, the union of tokens across a 512-token chunk hits nearly **100% of all 128 experts** in every CPU-offloaded layer! However, because 512 tokens reuse those expert matrices simultaneously in a dense Matrix-Matrix (`GEMM`) operation rather than a bandwidth-starved Matrix-Vector (`GEMV`) pass, a 12-core/16-core AVX-512 or AVX2 CPU sustains decent prefill throughput (`394–1,180 tok/s`) provided `--threads-batch` is tuned properly.

## Three Linux Systems Traps That Cut Hybrid MoE Speed in Half

1. **Hyperthreading / SMT Contention on `--threads` (`decode`):** Memory-bandwidth-bound `GEMV` kernels saturate DDR5 controllers before all logical SMT threads are utilized. Adding logical hyperthreads (`--threads 24` on a 12-core/24-thread Ryzen or Xeon) causes L2/L3 cache thrashing and OpenMP barrier jitter across 48 layer synchronizations per token. Always pin `--threads` strictly to **physical performance cores** (`--threads 12`) for batch-1 decoding, and reserve all logical threads (`--threads-batch 24`) only for compute-bound prefill (`GEMM`).
2. **Dual-Socket / Multi-CCD NUMA Cross-Traffic:** On dual-CCD Ryzen (`7950X` / `9950X`) or dual-socket EPYC systems, ensure memory pages for `CPU` expert buffers interleave cleanly across all memory channels rather than crowding a single NUMA node's controller. Passing `--no-mmap` forces `llama.cpp` to allocate aligned heap buffers directly at startup, allowing `numactl --interleave=all` to stripe expert weights evenly across every populated DDR5 channel.
3. **Never Enable `GGML_CUDA_ENABLE_UNIFIED_MEMORY=1` as a Substitute for `-ot`:** Relying on CUDA driver Managed/Unified Memory oversubscription (`-ngl 99` on a 48 GiB checkpoint with `GGML_CUDA_ENABLE_UNIFIED_MEMORY=1`) forces the GPU to demand-page 4-KB/64-KB chunks across PCIe 4.0 (`~26 GB/s` practical unidirectional throughput)—which is **nearly 3× slower** than evaluating those experts locally on the CPU against `70 GB/s` dual-channel DDR5 and sending only a 16-KB output vector over PCIe. Use our [VRAM & Memory Bandwidth Calculator](/vram-calculator/) to size your exact GPU/DDR5 split cleanly before deployment.
