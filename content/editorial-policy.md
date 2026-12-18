+++
title = "Editorial & Benchmarking Policy"
description = "How WHS Lab tests commands, measures VRAM and token throughput, maintains independence, and processes technical errata."
template = "trust-page.html"
+++

*Last updated: December 15, 2026*

WHS Lab (`whs.hk`) is committed to publishing accurate, reproducible systems engineering documentation. Because local AI runtimes (`llama.cpp`, `stable-diffusion.cpp`, Linux GPU drivers, and MCP SDKs) evolve rapidly, every guide follows four strict editorial rules.

## 1. Hands-On Verification Standard

No CLI flag, `systemd` unit, configuration file, or memory formula is published unless its behavior has been verified against real upstream source code and tested in a clean Linux or workstation environment:

1. **Explicit Environment Metadata:** Every guide displays the target runtime and operating environment in its header bar so readers know which build generation and backend (`CUDA`, `Vulkan`, `ROCm`, or `CPU`) apply.
2. **Clean-State Reproducibility:** Configuration walkthroughs assume non-root operational best practices—dedicated service users, explicit file permissions, deterministic quantization identifiers, and pinned configuration flags rather than undocumented global state.
3. **Honest Bottleneck Reporting:** When a technique degrades output quality or throughput—such as aggressive 4-bit `Q4_0` V-cache quantization on long-context retrieval or PCIe 4.0 x4 riser bottlenecks during prompt ingestion—we document the exact trade-off and failure threshold.

## 2. Memory & Benchmark Methodology

Whenever WHS Lab reports memory usage (GiB / GB) or generation speed (tokens/second or seconds/step):

- **Prompt Evaluation vs. Token Generation:** We always separate prefill/prompt-processing throughput (`pp512` / `pp2048`, which is compute-bound) from autoregressive token generation (`tg128`, which is memory-bandwidth-bound).
- **Full Allocation Accounting:** Reported VRAM figures measure actual device allocation (`nvidia-smi` / `ggml` buffer logs), including model weights, KV cache at the stated context window, and compute scratch buffers—never checkpoint disk size alone.
- **Steady-State Thermal Runs:** Sustained server benchmarks are measured after thermal warm-up rather than single cold-boost bursts.

## 3. Editorial Independence & Monetization Disclosure

- **Zero Paid Placements:** WHS Lab does not accept payment, free hardware with editorial strings attached, or affiliate bounties in exchange for covering specific AI models, cloud providers, or developer tools.
- **Advertising Separation:** To keep all guides and interactive calculators free without paywalls or account sign-ups, WHS Lab displays contextual advertising served via **Google AdSense** on editorial and reference pages. Advertisers have zero influence over technical conclusions or benchmark rankings.

## 4. Corrections & Version Updates

Upstream tools occasionally rename CLI flags or change default behaviors (for example, `llama.cpp` enabling Flash Attention enhancements or MCP updating transport headers).

- Minor syntax fixes are applied in place with an updated `Verified` timestamp in the article header.
- Substantive architectural corrections include an explicit **Errata / Update Note** inside the guide crediting the issue report.
- To report an outdated command or benchmark discrepancy, email **[contact@whs.hk](mailto:contact@whs.hk)** with the article URL and terminal output.
