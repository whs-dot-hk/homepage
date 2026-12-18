+++
title = "About Wong Heung Sang & WHS Lab"
description = "Background, engineering focus, and local Linux GPU testbed hardware used to verify every benchmark and tutorial on WHS Lab (whs.hk)."
template = "trust-page.html"
+++

**WHS Lab** (`whs.hk`) is an independent technical publication written and maintained by **Wong Heung Sang**, a software and systems engineer based in **Hong Kong**.

The site documents practical, reproducible engineering workflows for running modern AI models locally—covering C/C++ `ggml` inference (`llama.cpp` and `stable-diffusion.cpp`), quantized weight formats, Model Context Protocol (MCP) agent tooling, deterministic 3D-to-diffusion media pipelines, and headless Debian GPU infrastructure.

## Why WHS Lab Exists

Most online documentation for local AI falls into one of two extremes: dense academic preprints that omit systems-level memory bottlenecks, or shallow "copy-paste" blog posts that break the moment context length scales past 8,192 tokens or VRAM fills up.

As a practicing engineer building local inference pipelines and developer tooling in Hong Kong, I started WHS Lab to publish the exact systems notes I wished existed when debugging real workloads:

- **Byte-accurate memory planning:** Accounting not just for GGUF checkpoint file size, but for Grouped-Query Attention (GQA) KV-cache growth, compute scratch buffers, and multi-slot concurrency.
- **Pure C/C++ & Linux-native deployments:** Eliminating fragile 15 GB Python virtual environments wherever compiled `llama-server` or `sd-cli` binaries, `systemd` service units, and rootless containers provide cleaner operational reliability.
- **Failure-mode transparency:** Documenting actual Out-of-Memory (OOM) failure boundaries, NaN precision artifacts in quantized VAEs, PCIe host-to-device transfer bottlenecks, and MCP sandbox security risks.

## Hardware & Software Testbed

To keep benchmarks and CLI flags grounded in reality, guides published on WHS Lab are tested across three distinct local hardware profiles rather than synthetic cloud marketing numbers:

| Testbed Profile | Architecture & Memory | Primary Workloads Verified |
| :--- | :--- | :--- |
| **Node A — Discrete Linux GPU Server** | Debian 13 (Trixie), Linux 6.12 LTS, x86_64 PCIe 4.0 workstation with 24 GB discrete NVIDIA CUDA / Vulkan VRAM + 64 GB DDR5 system RAM | `llama-server` multi-slot production serving, Flash Attention KV-cache quantization, `stable-diffusion.cpp` tiled DiT generation, NVML power capping |
| **Node B — Budget 12 GB / 16 GB VRAM Profile** | Constrained VRAM ceilings (`CUDA_VISIBLE_DEVICES` & `systemd` memory caps simulating 12 GB–16 GB consumer cards) | Low-VRAM survival strategies, partial MoE expert CPU offloading (`--n-cpu-moe`), tiled VAE decoding, Q4_K_M vs. IQ4_XS perplexity trade-offs |
| **Node C — Unified Memory Workstation** | ARM64 unified-memory system (64 GB shared high-bandwidth LPDDR5X pool, Metal / Vulkan backend) | Large Mixture-of-Experts (MoE) inference (30B–109B total parameters with small active expert footprints) and Blender pre-visualization workflows |

Every article header explicitly lists the software runtime and test environment pill (for example, `llama.cpp` + `Debian 13 · CUDA / Vulkan`) used during verification.

## About the Author

**Wong Heung Sang** is a Hong Kong software and systems engineer working across Linux infrastructure, C/C++ and Python developer tooling, local inference servers, and programmatic 3D/media pipelines.

- **Location:** Hong Kong SAR
- **Editorial Contact:** [contact@whs.hk](mailto:contact@whs.hk)
- **Companion Video Demos:** [@swimming-bookstore on YouTube](https://www.youtube.com/@swimming-bookstore)
- **Editorial Standards:** Read our [Editorial & Testing Policy](/editorial-policy/) for full details on how benchmarks, updates, and technical errata are managed.
