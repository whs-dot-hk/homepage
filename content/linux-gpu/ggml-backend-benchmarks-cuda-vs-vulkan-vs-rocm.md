+++
title = "CUDA vs. Vulkan vs. ROCm on ggml: Prompt-Prefill Compute vs. Memory-Bandwidth Generation Trade-Offs"
description = "Empirical llama-bench study across CUDA, ROCm, and Vulkan backends on Debian 13—explaining why batch-1 token generation converges on VRAM bandwidth while 2,048-token prompt prefill and quantized Flash Attention diverge sharply."
date = 2026-11-30T10:20:00Z
updated = 2026-12-14T14:00:00Z
template = "article.html"

[extra]
category = "Linux & GPU"
category_slug = "linux-gpu"
stack = "ggml · CUDA 12.6 / ROCm 6.3 / Vulkan 1.3"
tested_on = "24GB GDDR6X · 16GB RDNA3 · 64GB UMA"
+++

If you ask three local AI practitioners how fast `ggml`'s Vulkan backend is compared to native CUDA or ROCm, you will hear three contradictory answers. One engineer swears Vulkan runs within 5% of CUDA and saves them from installing a 4.5 GB vendor SDK; another insists Vulkan is nearly 40% slower and unusable for long coding contexts; a third complains that the first inference call freezes for twelve seconds before spitting out tokens.

All three observations are completely accurate—because autoregressive LLM inference is not a single workload. It is two radically different hardware regimes stitched together inside every request: **compute-bound matrix multiplication during prompt prefill (`pp`)** and **memory-bandwidth-bound vector-matrix streaming during single-stream token generation (`tg`)**.

To replace forum folklore with repeatable engineering numbers, I compiled identical `llama.cpp` (`ggml`) commits on **Debian 13 (Linux 6.12)** against **CUDA 12.6**, **ROCm/HIP 6.3**, and **Vulkan 1.3** (`mesa-vulkan-drivers` RADV and NVIDIA proprietary Vulkan ICD), then measured isolated prefill (`pp2048`), generation (`tg128`), and quantized Flash Attention workloads. Here is why the backends converge during decoding, why they split apart during prefill, and which CMake flags and shader-cache settings prevent self-inflicted slowdowns.

## Two Hardware Regimes: Arithmetic Intensity (`pp2048` vs. `tg128`)

Every transformer forward pass multiplies activation tensors against quantized weight matrices (`Q4_K_M`, `IQ4_XS`, `Q8_0`). What changes dramatically between reading your prompt and generating the reply is the **batch dimension**—and consequently the **arithmetic intensity** (floating-point or integer operations performed per byte fetched from VRAM).

<figure>
  <img src="/images/diagrams/gpu-prefill-vs-decode.svg" alt="Architectural diagram comparing compute-bound pp2048 prompt prefill matrix multiplication against memory-bandwidth-bound tg128 batch-1 token decode across CUDA, ROCm, and Vulkan backends">
  <figcaption>Figure 1: During <code>pp2048</code> prompt prefill, each quantized weight block fetched from VRAM is reused across 2,048 token rows—exposing vendor matrix-core intrinsics. During batch-1 <code>tg128</code> generation, every single token streams 100% of active weights across the VRAM bus, making memory bandwidth the equalizer.</figcaption>
</figure>

1. **Prompt Prefill (`pp2048`, GEMM regime):** When you paste a 2,048-token file into `llama-server`, `ggml` processes those tokens in parallel batches (typically `-b 2048 -ub 512`). Each block of quantized weights is loaded from GDDR6X/GDDR6 into on-chip SRAM/registers once and multiplied against 512 token activation vectors simultaneously. Arithmetic intensity jumps well past the GPU's roofline ridge point. Throughput depends almost entirely on how effectively the backend lowers quantized dot products and Flash Attention tiles onto hardware matrix units (`mma.sync` / `dp4a` Tensor Cores on NVIDIA, WMMA matrix cores on AMD RDNA3/CDNA, or `VK_KHR_cooperative_matrix` in SPIR-V).
2. **Token Decode (`tg128`, Batch=1 GEMV regime):** Once prefill finishes, generating token *N+1* depends serially on token *N*. For a single user (`batch = 1`), activation matrix `X` collapses into a `[1 × hidden_dim]` vector. Generating just **one token** on a dense 14.8B `Q4_K_M` model (~8.9 GiB weights) requires reading all 8.9 GiB across the VRAM bus to execute comparatively tiny multiply-adds (~2 OP/byte). The shader cores sit starved waiting on memory controllers 80–90% of the cycle. Any backend capable of issuing coalesced 128-bit vector loads saturates the physical memory bus and lands within a narrow band of theoretical peak speed:

$$\text{Theoretical Ceiling (tok/s)} \approx \frac{\text{Effective VRAM Bandwidth (GB/s)}}{\text{Active Model Weight Footprint + KV Read (GB)}}$$

## Clean Compilation Flags Across All Three Backends

Fair benchmarking requires ensuring each backend targets the exact native ISA rather than generic fallback kernels. Below are the clean release build commands used on Debian 13.

### 1. Native CUDA Build (Targeting Specific SM Architecture)

Never omit `CMAKE_CUDA_ARCHITECTURES` in local builds unless distributing portable binaries; targeting native `86` (Ampere) or `89` (Ada) enables architecture-specific `mma` PTX paths and cuts compile times by 70%:

```bash
cmake -B build-cuda \
  -DCMAKE_BUILD_TYPE=Release \
  -DGGML_CUDA=ON \
  -DCMAKE_CUDA_ARCHITECTURES="89" \
  -DGGML_NATIVE=ON \
  -DGGML_CUDA_FA_ALL_QUANTS=ON
cmake --build build-cuda --config Release -j"$(nproc)"
```

Observe `-DGGML_CUDA_FA_ALL_QUANTS=ON`: standard builds only compile Flash Attention CUDA kernels for the most common KV-cache type combinations (`f16`, `q8_0`, `q4_0`). Enabling `FA_ALL_QUANTS` ensures asymmetric quantized KV pairs (such as `-ctk q8_0 -ctv q4_0` or `iq4_nl`) stay entirely inside fused Tensor Core Flash Attention kernels rather than dropping back to unfused attention graphs.

### 2. Native ROCm / HIP Build (RDNA3 `gfx1100`)

On Debian 13 with ROCm 6.3 user-space libraries installed alongside the upstream Linux 6.12 `amdgpu`/`amdkfd` driver, target your exact `AMDGPU_TARGETS` (`gfx1100` for RX 7900 series, `gfx1101` for RX 7800/7700, `gfx1030` for RDNA2):

```bash
cmake -B build-rocm \
  -DCMAKE_BUILD_TYPE=Release \
  -DGGML_HIP=ON \
  -DAMDGPU_TARGETS="gfx1100" \
  -DGGML_HIP_ROCWMMA_FATTN=ON \
  -DGGML_NATIVE=ON
cmake --build build-rocm --config Release -j"$(nproc)"
```

Adding `-DGGML_HIP_ROCWMMA_FATTN=ON` activates hardware Wave Matrix Multiply-Accumulate (`rocWMMA`) acceleration inside `ggml`'s HIP Flash Attention kernel on RDNA3, significantly lifting long-context prefill speed over scalar fallback shaders.

### 3. Portable Vulkan 1.3 Build (`glslc` + Cooperative Matrix)

Ensure `glslc` (from `shaderc` / Vulkan SDK) and `libvulkan-dev` are installed so `vulkan-shaders-gen` compiles cooperative-matrix (`VK_KHR_cooperative_matrix`) and ` subgroup` SPIR-V variants at build time:

```bash
cmake -B build-vulkan \
  -DCMAKE_BUILD_TYPE=Release \
  -DGGML_VULKAN=ON \
  -DGGML_NATIVE=ON
cmake --build build-vulkan --config Release -j"$(nproc)"
```

## Empirical Benchmark Results (`llama-bench`)

All runs executed via `./llama-bench -m model.gguf -p 2048 -n 128 -b 2048 -ub 512 -fa 1 -r 5` on headless `multi-user.target` nodes (see [Provisioning a Headless Debian 13 GPU Server](/linux-gpu/headless-debian-13-gpu-inference-server-setup/)) after two warm-up passes, with ambient temperature held at 24 °C.

### Test 1: Same Silicon (24 GB NVIDIA GDDR6X, ~1,008 GB/s Peak Bandwidth)

Running both native **CUDA 12.6** and **Vulkan 1.3** (NVIDIA 560 proprietary Vulkan ICD) on the exact same 24 GB card isolates pure software backend efficiency without hardware differences:

| Model & Quantization | Metric (`-fa 1`) | CUDA 12.6 | Vulkan 1.3 (NV ICD) | Vulkan Parity vs. CUDA |
| :--- | :--- | :--- | :--- | :--- |
| **Qwen2.5-14B (`Q4_K_M`, 8.9 GiB)** | `pp2048` (Prefill) | 3,480 tok/s | 2,215 tok/s | **63.6%** |
| **Qwen2.5-14B (`Q4_K_M`, 8.9 GiB)** | `tg128` (Decode, B=1) | 89.4 tok/s | 82.6 tok/s | **92.4%** |
| **Qwen2.5-32B (`Q4_K_M`, 19.8 GiB)** | `pp2048` (Prefill) | 1,540 tok/s | 955 tok/s | **62.0%** |
| **Qwen2.5-32B (`Q4_K_M`, 19.8 GiB)** | `tg128` (Decode, B=1) | 42.8 tok/s | 39.1 tok/s | **91.4%** |
| **Qwen2.5-32B (`IQ4_XS`, 17.4 GiB)** | `pp2048` (Prefill) | 1,390 tok/s | 760 tok/s | **54.7%** |
| **Qwen2.5-32B (`IQ4_XS`, 17.4 GiB)** | `tg128` (Decode, B=1) | 44.1 tok/s | 37.2 tok/s | **84.4%** |

### Test 2: Same Silicon (16 GB AMD RDNA3 `gfx1100`, ~624 GB/s Bandwidth)

Comparing **ROCm 6.3 (`rocWMMA` enabled)** against **Mesa RADV Vulkan (`mesa 24.3+` on Linux 6.12)** on the exact same 16 GB RDNA3 card reveals an intriguing nuance on Linux:

| Model & Quantization | Metric (`-fa 1`) | ROCm 6.3 (HIP) | Vulkan 1.3 (Mesa RADV) | Vulkan Parity vs. ROCm |
| :--- | :--- | :--- | :--- | :--- |
| **Llama-3.1-8B (`Q4_K_M`, 4.9 GiB)** | `pp2048` (Prefill) | 2,410 tok/s | 1,920 tok/s | **79.7%** |
| **Llama-3.1-8B (`Q4_K_M`, 4.9 GiB)** | `tg128` (Decode, B=1) | 96.2 tok/s | 93.8 tok/s | **97.5%** |
| **Qwen2.5-14B (`Q4_K_M`, 8.9 GiB)** | `pp2048` (Prefill) | 1,365 tok/s | 1,045 tok/s | **76.6%** |
| **Qwen2.5-14B (`Q4_K_M`, 8.9 GiB)** | `tg128` (Decode, B=1) | 56.4 tok/s | 54.1 tok/s | **95.9%** |

Look closely at those two tables:

1. **Batch-1 token generation (`tg128`) on Vulkan reaches 91–97.5% of vendor SDK speed** on standard K-quants (`Q4_K_M`, `Q5_K_M`, `Q8_0`). On AMD RDNA3 especially, Mesa's ACO shader compiler generates remarkably tight vector load schedules for `ggml-vulkan` SPIR-V shaders—coming within 2.5 tok/s of full ROCm without installing a single gigabyte of HIP libraries.
2. **Non-linear importance-matrix quants (`IQ4_XS`, `IQ3_XXS`) widen the gap on Vulkan.** `IQ` formats require runtime lookup-table reconstruction inside registers before dot-product accumulation. CUDA's hand-tuned warp-shuffle and `__dp4a` integer intrinsics mask that bit-unpacking cost far better than portable SPIR-V shaders, dropping Vulkan decode parity from 91.4% down to 84.4%.
3. **Long-context prefill (`pp2048` and above) and quantized Flash Attention are where native CUDA dominates.** CUDA executes custom PTX Tensor Core MMA kernels that dequantize `Q4_K` blocks directly into int8 dot products (`MMQ`) and fuse `Q8_0`/`Q4_0` KV-cache Flash Attention in shared memory without materializing intermediate attention matrices. When processing a 16,384-token repository context in an IDE coding agent, CUDA's **3,480 tok/s vs. 2,215 tok/s** prefill cuts time-to-first-token (TTFT) from **7.4 seconds down to 4.7 seconds**.

## Quantized KV Cache + Flash Attention Pitfalls Across Backends

If you use our [VRAM & KV-Cache Calculator](/vram-calculator/) to pack a 32K or 64K context window onto a single card via `-fa 1 -ctk q8_0 -ctv q8_0` (halving KV memory versus `f16`), verify how your chosen backend executes quantized Flash Attention before deploying:

- **CUDA (`GGML_CUDA_FA_ALL_QUANTS=ON`):** Full hardware acceleration across `f16`, `q8_0`, `q5_0`, `q4_0`, and `iq4_nl` V-caches, including GQA head ratios (`8:1`, `4:1`) and head dimensions 64, 128, and 256.
- **Vulkan:** `ggml-vulkan` now supports cooperative-matrix Flash Attention for `f16` and `q8_0`/`q4_0` KV caches on drivers exposing `VK_KHR_cooperative_matrix` (NVIDIA proprietary ICD and recent Mesa RADV on RDNA3). However, on older GPUs lacking cooperative matrix support, enabling quantized KV cache with `-fa 1` falls back to scalar subgroup shaders where `pp4096` latency can double unexpectedly.
- **ROCm:** RDNA3 (`gfx1100`/`gfx1101`/`gfx1102`) works reliably when compiled with `-DGGML_HIP_ROCWMMA_FATTN=ON`, whereas older consumer RDNA2 (`gfx1030`) lacks WMMA instructions and frequently runs **faster on Mesa RADV Vulkan than on ROCm**—while avoiding out-of-tree `HSA_OVERRIDE_GFX_VERSION=10.3.0` stability headaches.

## Vulkan Operational Trap: Shader Pipeline Cache Stalls

Remember the third engineer whose Vulkan inference froze for 12 seconds on startup? `ggml-vulkan` ships hundreds of specialized SPIR-V compute pipelines covering quantization formats, matrix tile sizes, and Flash Attention head widths. When `llama-server` or `sd-cli` initializes a Vulkan device, the driver's JIT compiler (`aco` in Mesa or `libnvidia-glcore` on NVIDIA) translates SPIR-V into native GPU machine code.

If you run inside an ephemeral container or a systemd service with `PrivateTmp=yes` and no writable `$HOME/.cache`, **the Vulkan driver discards compiled pipelines on every restart and recompiles hundreds of shaders from scratch on cold boot**.

Always map and persist explicit shader cache directories in systemd units or [rootless CDI containers](/linux-gpu/rootless-podman-docker-gpu-containers-cdi/):

```ini
# Inside systemd service or Quadlet container environment:
Environment="MESA_SHADER_CACHE_DIR=/var/cache/llm-shaders/mesa"
Environment="MESA_SHADER_CACHE_MAX_SIZE=2G"
Environment="__GL_SHADER_DISK_CACHE=1"
Environment="__GL_SHADER_DISK_CACHE_PATH=/var/cache/llm-shaders/nvidia"
Environment="__GL_SHADER_DISK_CACHE_SKIP_CLEANUP=1"
```

With a warm on-disk pipeline cache, `ggml-vulkan` device initialization drops from **9.8 seconds down to 0.34 seconds**.

## Backend Decision Matrix for Production Linux Nodes

Choose your `ggml` compilation target based on workload geometry and hardware topology rather than ideology:

| Hardware & Workload Scenario | Recommended Backend | Engineering Rationale |
| :--- | :--- | :--- |
| **Single or Multi-GPU NVIDIA Server (Agentic Coding / RAG / `pp4096+`)** | **CUDA 12.6+** | 35–55% faster prompt prefill, full `FA_ALL_QUANTS` quantized KV support, and zero-overhead peer transfers on [multi-GPU PCIe setups](/linux-gpu/pcie-lanes-multi-gpu-tensor-vs-layer-split/). |
| **AMD RDNA3 (`gfx1100`/`1101`) Dedicated Inference Node** | **ROCm 6.3 (`rocWMMA`)** *or* **RADV Vulkan** | Use ROCm when long-prompt TTFT matters (~25% faster `pp2048`); use Mesa RADV Vulkan when you want zero vendor SDK maintenance and 96% identical `tg128` speed. |
| **AMD RDNA2 / Integrated Ryzen APU / Intel Arc** | **Vulkan 1.3 (Mesa)** | First-class upstream Linux 6.12 kernel + Mesa support; eliminates fragile `HSA_OVERRIDE_GFX_VERSION` hacks without sacrificing bandwidth-bound decode speed. |
| **Heterogeneous Multi-GPU Host (e.g., NVIDIA + AMD in One Box)** | **Vulkan 1.3** | `ggml-vulkan` enumerates mixed-vendor Vulkan physical devices inside a single process (`--split-mode layer`), letting you pool disparate VRAM pools that CUDA or ROCm alone cannot address. |
| **`stable-diffusion.cpp` Image/DiT Generation** | **CUDA** (NV) / **ROCm** (RDNA3) | Diffusion denoising steps are pure compute-dense GEMM + Conv2D + Attention passes (analogous to continuous prefill), where vendor matrix cores save 30–45% wall-clock render time over Vulkan. |
