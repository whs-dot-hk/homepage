+++
title = "GPU Power Capping for 24/7 Local AI Nodes: Cutting Wattage and Junction Temps by 30% for a 6% Speed Trade-Off"
description = "Empirical wattage, tok/Joule, and GDDR6X memory-junction study showing why power-capping discrete GPUs trims heat and wall draw by ~30% with negligible LLM decode loss—plus persistent systemd boot automation."
date = 2026-12-06T11:10:00Z
updated = 2026-12-15T06:45:00Z
template = "article.html"

[extra]
category = "Linux & GPU"
category_slug = "linux-gpu"
stack = "NVML / amdgpu · systemd · Debian 13"
tested_on = "350W–450W 24GB GDDR6X GPU (28°C Ambient)"
+++

Factory voltage-frequency curves on modern flagship consumer GPUs (350 W to 450 W TDP boards) are tuned for one marketing benchmark above all else: squeezing the final 5% of rasterization frame rates out of a gaming review chart, regardless of pushing silicon voltage way past the flat knee of its efficiency curve.

When you repurpose one or two of those 350 W–450 W cards inside an always-on headless inference server in a **Hong Kong apartment**—where May-through-October outdoor humidity sits at 85%, study ambient temperatures hover around 28 °C–30 °C whenever the inverter split-AC cycles down, and every watt dumped into the room has to be pumped back out by air conditioning at residential tiered tariff rates—running factory stock power limits is terrible systems engineering.

Fortunately, autoregressive LLM serving exploits a physical hardware asymmetry that gaming workloads do not. By applying a deterministic board power limit (`nvidia-smi -pl` or `amdgpu` `power1_cap`) persisted via a five-line `systemd` oneshot unit, you can drop continuous GPU power draw by **30% to 35%**, slash core and VRAM junction temperatures by **11 °C to 16 °C**, and retain **93% to 96%** of your single-stream token generation speed.

## The Physics: Why Memory Clocks Stay Pinned While Core Voltage Drops

Why does cutting 130 watts off a 450 W 24 GB GPU barely budge `llama-server` token decoding speed? Recall the two hardware bottlenecks we dissected in [CUDA vs. Vulkan vs. ROCm on ggml](/linux-gpu/ggml-backend-benchmarks-cuda-vs-vulkan-vs-rocm/):

1. **Autoregressive Token Generation (`tg128`, Batch=1–2) is VRAM-Bandwidth Bound:** Streaming 19.8 GiB of `Q4_K_M` weights per token saturates the GDDR6X/GDDR6 memory controllers (~1,008 GB/s) while the GPU's thousands of FP16/INT8 shader cores sit stalled on memory reads roughly 85% of every clock cycle.
2. **Dynamic Power Scales Super-Linearly With Core Boost Voltage ($P \propto C \cdot V^2 \cdot f$):** To push an Ada or Ampere core from 2,100 MHz up to its factory 2,760 MHz boost ceiling, the VRM must raise core voltage ($V_{\text{core}}$) along the steepest exponential segment of the silicon V/F curve—burning an extra 110 W–140 W of heat for clock cycles that a memory-bound GEMV kernel simply spends waiting on DRAM transactions!
3. **Hardware Power Governors Prioritize P0 Memory Clocks First:** When you lower a discrete GPU's board power envelope from 450 W down to 300 W (or from 350 W down to 240 W), the on-board microcontroller trims *core boost voltage and core frequency first* while holding the **GDDR6X / GDDR6 memory clock completely locked at full speed** (e.g., 10,501 MHz / 21 Gbps effective in `P0`/`P2` compute state). Because memory bandwidth does not drop a single gigabyte per second until you starve the board below ~50% TDP, batch-1 decode speed stays virtually flat.

Prompt prefill (`pp2048`) and diffusion image denoising (`stable-diffusion.cpp` DiT/UNet steps), by contrast, *are* compute-bound Tensor Core workloads. Trimming core clocks by 20% via a 30% power cap produces a proportional ~14–18% dip in prefill/diffusion TFLOPS—still an extraordinarily favorable trade-off on a 24/7 home or studio server.

## Empirical Efficiency Curve: 450 W Stock Down to 220 W

To map the exact efficiency frontier rather than guessing a round number, I ran sustained 15-minute thermal soak loops on our [headless Debian 13 Node A server](/linux-gpu/headless-debian-13-gpu-inference-server-setup/) (24 GB GDDR6X card rated at 450 W stock TDP, room ambient 27.5 °C) across six board power caps.

Two distinct workloads were measured at every wattage ceiling:
- **LLM Workload:** `Qwen2.5-32B-Instruct-Q4_K_M.gguf` (`llama-bench -p 2048 -n 256 -fa 1`), recording both compute-bound `pp2048` prefill, bandwidth-bound `tg256` generation, and **tokens generated per Joule** ($\text{tok/s} \div \text{Watts}$).
- **Diffusion Compute Workload:** `stable-diffusion.cpp` (`sd-cli`) rendering a 20-step `1024×1024` DiT pass (`--diffusion-fa`), representing pure sustained Tensor Core saturation.

| Power Cap (`-pl`) | Actual Mean Draw (Decode / Prefill) | Core Clock (Prefill) | VRAM Clock | `tg256` Decode (`tok/s`) | `pp2048` Prefill (`tok/s`) | DiT 20-Step Render | Decode Efficiency (`tok / kJ`) | Peak Core / GDDR6X Junction Temp |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **450 W (100% Stock)** | 348 W / 442 W | 2,730 MHz | 10,501 MHz | 42.9 tok/s | 1,545 tok/s | 11.4 s | 123.3 tok/kJ | 74 °C / **98 °C** |
| **360 W (80% TDP)** | 322 W / 358 W | 2,520 MHz | 10,501 MHz | 42.5 tok/s (-0.9%) | 1,485 tok/s (-3.9%) | 11.9 s | 132.0 tok/kJ | 68 °C / 92 °C |
| **315 W (70% TDP — Sweet Spot)** | **268 W / 314 W** | **2,340 MHz** | **10,501 MHz** | **40.5 tok/s (-5.6%)** | **1,365 tok/s (-11.7%)** | **12.8 s (+12%)** | **151.1 tok/kJ (+22.5%)** | **62 °C / 84 °C** |
| **275 W (61% TDP)** | 244 W / 274 W | 2,115 MHz | 10,501 MHz | 39.2 tok/s (-8.6%) | 1,240 tok/s (-19.7%) | 14.1 s (+24%) | **160.7 tok/kJ (+30.3%)** | 58 °C / 80 °C |
| **240 W (53% TDP)** | 226 W / 239 W | 1,845 MHz | 10,501 MHz | 36.8 tok/s (-14.2%) | 1,070 tok/s (-30.7%) | 16.3 s (+43%) | 162.8 tok/kJ | 55 °C / 78 °C |
| **200 W (44% TDP — Cliff)** | 198 W / 199 W | 1,410 MHz | 9,751 MHz | 31.1 tok/s (-27.5%) | 820 tok/s (-46.9%) | 20.8 s (+82%) | 157.1 tok/kJ | 52 °C / 74 °C |

### Three Practical Insights From the Telemetry

1. **The 70% TDP Sweet Spot (315 W on a 450 W card; 245 W on a 350 W card; 210 W on a 300 W card):** Capping peak board power at **70% of stock TDP** trims peak prefill/diffusion wall spikes by **128 W (-29%)** and continuous decode draw by **80 W**, while `tg256` generation only nudges from `42.9 tok/s` to `40.5 tok/s` (**a 5.6% trade-off** indistinguishable in interactive streaming).
2. **GDDR6X Memory Junction Longevity (`98 °C → 84 °C`):** High-density clamshell or high-clock GDDR6X modules degrade fastest when cycled repeatedly between 45 °C idle and 100 °C+ load junctions—especially in [dual-GPU consumer chassis](/linux-gpu/pcie-lanes-multi-gpu-tensor-vs-layer-split/) where cards pre-heat each other. Shedding 14 °C off the memory junction keeps fans turning at a quiet 48% PWM duty cycle instead of screaming at 82%.
3. **Never Cap Below ~50% TDP:** Notice what happens at **200 W (44% TDP)** in the bottom row. Once the VRM budget falls below what the memory controllers + minimum core rail require (~115 W memory/SOC + ~85 W core), the firmware begins throttling memory states and core clocks fall off a cliff—actually *worsening* `tok/kJ` energy efficiency because fixed board/PSU/CPU baseline power (~65 W system idle) is amortized over far fewer tokens per second.

## Querying Valid Hardware Power Bounds on Linux

Every GPU VBIOS defines hard minimum and maximum power cap bounds (`Min Power Limit` and `Max Power Limit`). Trying to pass a value outside the VBIOS range fails immediately with an invalid argument error.

### On NVIDIA GPUs (`nvidia-smi`)

Query default, minimum, and maximum allowed wattage per card index:

```bash
nvidia-smi -q -d POWER | grep -E "GPU 0000|Power Draw|Current Power Limit|Default Power Limit|Min Power Limit|Max Power Limit"
```

Test a 70% power limit interactively (requires persistence mode active so the cap is not immediately forgotten when `/dev/nvidia0` closes):

```bash
sudo nvidia-smi -pm 1
sudo nvidia-smi -i 0 -pl 315
```

### On AMD GPUs (`sysfs` `hwmon` / `rocm-smi`)

On Linux 6.12 with upstream `amdgpu`, you do not even need the full ROCm suite installed to manage board wattage—the kernel exposes microwatt limits directly under `/sys/class/drm/card*/device/hwmon/hwmon*/`:

```bash
# Inspect default and max microwatts on card0 (or card1)
for f in power1_cap_default power1_cap_min power1_cap_max power1_cap power1_average; do
  printf "%-20s: " "$f"
  cat /sys/class/drm/card0/device/hwmon/hwmon*/"$f" 2>/dev/null
done

# Apply a 215W cap (215,000,000 microwatts) on a 305W RDNA3 board:
echo 215000000 | sudo tee /sys/class/drm/card0/device/hwmon/hwmon*/power1_cap
```

*(If `rocm-smi` or `amd-smi` is installed, `sudo rocm-smi --setpoweroverdrive 215` writes to the exact same `power1_cap` sysfs attribute.)*

## Persisting Power Caps Cleanly Across Reboots with `systemd`

Both `nvidia-smi -pl` and `amdgpu` `power1_cap` reset to factory VBIOS defaults on every cold boot or PCIe bus reset. Never rely on `@reboot` cron hacks that race against DKMS module initialization.

Instead, install an idempotent `systemd` oneshot unit ordered strictly **after** `nvidia-persistenced.service` (for NVIDIA) or `systemd-udev-settle.service` (for AMD `sysfs`), and **before** your `llama-server` or [Podman Quadlet inference containers](/linux-gpu/rootless-podman-docker-gpu-containers-cdi/) start.

### Production Unit: `/etc/systemd/system/gpu-power-limit.service`

For an NVIDIA host (supports unequal caps across multi-GPU setups, e.g., 315 W on GPU 0 and 185 W on GPU 1):

```ini
[Unit]
Description=Apply Persistent 24/7 GPU Board Power Caps for Local AI Serving
After=nvidia-persistenced.service systemd-modules-load.service
Requires=nvidia-persistenced.service
Before=llama-server.service podman.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/bin/nvidia-smi -i 0 -pl 315
# Uncomment for secondary GPU on dual-card builds:
# ExecStart=/usr/bin/nvidia-smi -i 1 -pl 185

[Install]
WantedBy=multi-user.target
```

For an AMD `amdgpu` host using pure kernel `sysfs` without vendor daemon dependencies:

```ini
[Unit]
Description=Apply Persistent amdgpu Microwatt Power Cap
After=systemd-udev-settle.service
Before=llama-server.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c 'for p in /sys/class/drm/card*/device/hwmon/hwmon*/power1_cap; do [ -w "$p" ] && echo 215000000 > "$p"; done'

[Install]
WantedBy=multi-user.target
```

Enable and verify immediately:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now gpu-power-limit.service
systemctl status gpu-power-limit.service
```

## Idle Power States (`P8`) & PSU Transient Headroom

Power capping solves *peak load* heat, but on a 24/7 home server that spends 18 hours a day waiting peacefully between developer queries or MCP tool calls, **idle wattage matters even more than peak wattage**:

- **Verify `P8` Idle Drop with Loaded Weights:** Holding a 20 GiB `Q4_K_M` checkpoint resident inside VRAM does **not** prevent modern NVIDIA or AMD GPUs from dropping into their deepest `P8` idle clock state—*provided no desktop compositor or runaway polling loop is poking the 3D engine*. Check `nvidia-smi` five seconds after `llama-server` finishes a response: `Perf` must return to `P8` with power draw sitting at **11 W to 19 W**. If the card stays stuck in `P0` burning 75 W–110 W at idle, check `nvidia-smi pmon -c 1` for stray desktop processes (see [reclaiming headless compositor VRAM](/linux-gpu/headless-debian-13-gpu-inference-server-setup/)) or buggy RGB/monitoring tools polling NVML at <100 ms intervals.
- **Do Not Undersize Your ATX 3.0 / 3.1 PSU Based on Software Caps:** A software `-pl 315` limit relies on a closed-loop telemetry controller averaging board shunt current over multi-millisecond windows. Sub-millisecond transient spikes during prompt prefill onset—and full uncapped draw during BIOS POST or before `gpu-power-limit.service` runs—still occur. Size your power supply for 100% factory stock TDP + CPU + 25% headroom, then use software power caps for thermal longevity, silence, and lower monthly kWh bills.
