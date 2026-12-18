+++
title = "Linux & GPU"
description = "Systems engineering runbooks and hardware benchmarks for headless Debian GPU nodes, ggml CUDA vs. Vulkan backends, PCIe multi-GPU scaling, and 24/7 thermal/power management."
sort_by = "date"
template = "section.html"
page_template = "article.html"

[extra]
eyebrow = "Self-Hosted Infrastructure"
+++

Running local language and diffusion models reliably is less about choosing a wrapper UI and more about disciplined Linux systems engineering. Once an inference box graduates from terminal experiments to a 24/7 LAN service, failure modes move straight to the operating system and hardware bus: a dormant Wayland greeter pinning 900 MiB of primary VRAM, missing `nvidia-persistenced` state adding 2.5 seconds of cold-init latency, a secondary GPU on a chipset PCIe `x4` slot choking tensor-parallel collectives, or Linux page-cache eviction stalling checkpoint reloads across NVMe storage.

This desk documents how **WHS Lab** builds, benchmarks, and operates headless **Debian 13 (Trixie)** GPU nodes on consumer and workstation silicon—covering kernel hygiene, `ggml` compute backends, PCIe topologies, board power limits, unprivileged CDI container isolation, and virtual memory tuning. Pair these runbooks with the [VRAM & KV-Cache Calculator](/vram-calculator/) to verify byte-accurate memory budgets before deploying.

### Curated Reading Path

1. **OS & VRAM Hygiene:** [Provisioning a Headless Debian 13 (Trixie) GPU Server](/linux-gpu/headless-debian-13-gpu-inference-server-setup/) — strip compositor VRAM, pin DKMS modules, and eliminate cold driver delays.
2. **Backend Benchmarks:** [CUDA vs. Vulkan vs. ROCm on ggml](/linux-gpu/ggml-backend-benchmarks-cuda-vs-vulkan-vs-rocm/) — why `tg128` decode converges on memory bandwidth while `pp2048` prefill diverges.
3. **Multi-GPU Topologies:** [Multi-GPU Local Inference on Consumer Motherboards](/linux-gpu/pcie-lanes-multi-gpu-tensor-vs-layer-split/) — layer split vs. row split across asymmetric `x16`/`x4` slots.
4. **24/7 Thermals & Power:** [GPU Power Capping for 24/7 Local AI Nodes](/linux-gpu/gpu-power-capping-thermal-efficiency-24-7-home-lab/) — cut heat and wattage by 30% for a ~6% decode trade-off.
5. **Rootless Isolation:** [Running Isolated Local AI Services in Rootless Containers with CDI](/linux-gpu/rootless-podman-docker-gpu-containers-cdi/) — Podman 5 Quadlets without privileged daemons.
6. **Storage & Page Cache:** [Understanding mmap, Linux Page Cache, and NVMe Cold-Start Latency](/linux-gpu/nvme-mmap-page-cache-model-loading-latency/) — prevent `kswapd` and ZFS ARC thrashing across 20 GB+ model switches.
