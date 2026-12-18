+++
title = "Provisioning a Headless Debian 13 (Trixie) GPU Server: Reclaiming Compositor VRAM, Persistence Mode, and IOMMU"
description = "Production runbook for stripping desktop compositor VRAM allocations, pinning DKMS GPU kernel modules across Linux 6.12 updates, eliminating 2.5-second cold driver initialization delays, and hardening WireGuard/SSH access."
date = 2026-11-27T09:00:00Z
updated = 2026-12-14T11:15:00Z
template = "article.html"

[extra]
category = "Linux & GPU"
category_slug = "linux-gpu"
stack = "Debian 13 · Linux 6.12 · DKMS"
tested_on = "24GB PCIe 4.0 x86_64 Node"
+++

When a 32B `Q4_K_M` language model fails to allocate its final 16-kilobyte KV-cache scratch buffer on a 24 GB card, the culprit is rarely the quantization math. Nine times out of ten on freshly repurposed Linux workstations, the missing headroom was silently consumed hours earlier by an idle GDM3 login greeter, a dormant Xwayland surface, or a forgotten desktop compositor holding 750 MiB to 1,100 MiB of primary framebuffer memory.

On a dedicated local AI server sitting in a hallway rack or study corner, every megabyte of device memory belongs to model weights, Grouped-Query Attention (GQA) KV caches, and `ggml` compute graphs. This runbook documents the exact baseline configuration I apply to every headless **Debian 13 (Trixie)** GPU node in WHS Lab—covering display target stripping, kernel command-line IOMMU hygiene, DKMS module pinning across `linux-image-amd64` upgrades, `nvidia-persistenced` and `udev` render-node permissions to kill cold-start latency, `chrony` clock discipline for WireGuard/TLS meshes, and key-only SSH hardening.

## 1. Reclaiming 600–1,100 MiB of Compositor VRAM

Even if you install Debian without unplugging your monitor during setup—or migrate an existing workstation installation into headless duty—leaving `graphical.target` active boots a display manager (`gdm3`, `sddm`, or `lightdm`) and spawns an accelerated Wayland or Xorg session on GPU 0. Worse, hardware-accelerated desktop services allocate swapchains, glyph atlases, and cursor planes directly inside non-pageable VRAM.

First, inspect what currently holds device file descriptors on a live system before changing targets:

```bash
# For NVIDIA GPUs via NVML
nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv
nvidia-smi pmon -c 1

# For AMD / Intel / NVIDIA DRM render and card nodes
sudo fuser -v /dev/dri/card* /dev/dri/renderD* /dev/nvidia*
```

On a default Debian GNOME install with nothing logged in except the login screen on a 4K EDID dummy plug, `gnome-shell` plus `Xwayland` routinely reserves **640 MiB to 980 MiB** of VRAM. When running a 32B parameter checkpoint at `Q4_K_M` (~19.85 GiB weights) on a 24,564 MiB card, losing 900 MiB drops your usable KV-cache ceiling from **32,768 tokens down to barely 12,288 tokens**—a difference you can verify directly in the [VRAM & KV-Cache Calculator](/vram-calculator/).

Switch systemd permanently to `multi-user.target` and stop the display manager immediately without rebooting:

```bash
sudo systemctl set-default multi-user.target
sudo systemctl disable --now gdm3.service 2>/dev/null || true
sudo systemctl disable --now lightdm.service sddm.service 2>/dev/null || true
```

Next, prevent the kernel console framebuffer (`efifb` / `simpledrm`) and `nouveau` fallback driver from claiming BAR memory or fighting proprietary/open-kernel GPU modules during early boot. Create `/etc/modprobe.d/whs-gpu-headless.conf`:

```ini
# Prevent nouveau from binding before nvidia-open or vfio modules
blacklist nouveau
options nouveau modeset=0

# Optional on NVIDIA nodes: avoid KMS fbdev console allocation when strictly headless
options nvidia-drm modeset=0 fbdev=0
```

After regenerating `initramfs` (`sudo update-initramfs -u`) and rebooting into `multi-user.target`, baseline idle VRAM consumption on a 24 GB card drops from ~890 MiB down to **4 MiB–18 MiB** ( strictly the GPU firmware GSP / page-table overhead).

| Boot Configuration on 24 GB Node | Idle VRAM Used | Free VRAM for `llama-server` | Max `Q8_0` GQA KV Context (32B `Q4_K_M`) |
| :--- | :--- | :--- | :--- |
| `graphical.target` (GDM3 + 4K EDID active) | 912 MiB | 23,652 MiB | ~16,384 tokens |
| `graphical.target` (Unplugged monitor, headless Xorg) | 618 MiB | 23,946 MiB | ~20,480 tokens |
| `multi-user.target` (`modeset=0`, pure console) | **14 MiB** | **24,550 MiB** | **32,768 tokens** |

## 2. Kernel Headers, DKMS Pinning, and Linux 6.12 Upgrades

Debian 13 ships the **Linux 6.12 LTS** kernel series. The single most common cause of a broken local AI server after an unattended security update is a kernel ABI bump (`6.12.x-amd64` to `6.12.y-amd64`) landing without matching `linux-headers-amd64`, leaving DKMS unable to compile `nvidia-open-kernel-dkms` or out-of-tree `amdgpu` modules. You only discover the failure the next morning when `llama-server.service` enters a crash loop and falls back to 4 tok/s CPU execution.

Always install the meta-header package—never just a specific point-release header package—so `apt` pulls headers in lockstep with every kernel image upgrade:

```bash
sudo apt update
sudo apt install -y \
  linux-image-amd64 \
  linux-headers-amd64 \
  dkms \
  build-essential \
  pkg-config \
  firmware-amd-graphics \
  vulkan-tools \
  mesa-vulkan-drivers
```

If you run NVIDIA's open GPU kernel modules (`nvidia-open-kernel-dkms`, recommended for Turing, Ampere, Ada, and newer architectures on Linux 6.12), verify that DKMS shows `installed` against the target kernel *before* rebooting after any `apt full-upgrade`:

```bash
dkms status
# Expected output format:
# nvidia-current-open/560.35.03, 6.12.6-amd64, x86_64: installed
```

To prevent `unattended-upgrades` from silently upgrading CUDA user-space libraries (`libcuda1`, `nvidia-driver`) out of sync with running container bind mounts—a major failure mode if you deploy [rootless GPU containers via CDI](/linux-gpu/rootless-podman-docker-gpu-containers-cdi/)—pin the driver major branch via APT preferences in `/etc/apt/preferences.d/pin-gpu-driver`:

```text
Package: nvidia-* libcuda* libnvidia-*
Pin: release a=trixie
Pin-Priority: 700
```

And exclude `*nvidia*` and `*rocm*` from automatic background restarts inside `/etc/apt/apt.conf.d/50unattended-upgrades` (`Unattended-Upgrade::Package-Blacklist`), while keeping base Debian OpenSSH, glibc, and kernel security patches automated during a scheduled maintenance window.

## 3. IOMMU, Resizable BAR, and PCIe ASPM Hygiene

Consumer x86_64 motherboards ship with BIOS defaults tuned for Windows gaming desktops rather than 24/7 DMA compute servers. Before sealing the chassis, enforce three firmware settings and match them on the Linux kernel command line:

1. **Above 4G Decoding & Resizable BAR (ReBAR) = Enabled:** Allows the CPU root complex to map the entire 16 GB or 24 GB VRAM aperture instead of paging through legacy 256 MiB PCIe Base Address Windows. During checkpoint ingestion and host-to-device tensor copies, full-aperture BAR mapping eliminates staged bounce-buffer overhead.
2. **PCIe ASPM (Active State Power Management) = Disabled (or L0s only):** Aggressive `L1` PCIe link sleep states on certain consumer chipsets trigger `PCIe Bus Error: severity=Corrected, type=Physical Layer` AER log floods or momentary bus hangs when a secondary card wakes up for multi-GPU layer handoffs.
3. **IOMMU Passthrough Mode (`iommu=pt`):** When IOMMU is enabled in BIOS (required for AMD virtualization or PCIe ACS verification), Linux defaults to translating every host DMA scatter-gather transaction through IOMMU page tables unless passthrough mode is set for host-owned devices.

Edit `/etc/default/grub` so bare-metal host DMA bypasses redundant IOMMU translation overhead while retaining IOMMU isolation capability if needed later:

```ini
# For AMD Ryzen / Threadripper / EPYC hosts:
GRUB_CMDLINE_LINUX_DEFAULT="quiet amd_iommu=on iommu=pt pcie_aspm=off"

# For Intel Core / Xeon hosts:
GRUB_CMDLINE_LINUX_DEFAULT="quiet intel_iommu=on iommu=pt pcie_aspm=off"
```

Apply and verify after rebooting:

```bash
sudo update-grub
sudo reboot

# Confirm IOMMU passthrough domain and full 24 GB BAR aperture
dmesg | grep -iE "iommu|Default domain type"
lspci -vv -s $(lspci | awk '/VGA|3D/{print $1; exit}') | grep -E "Region .* prefetchable"
```

When ReBAR is properly negotiated on a 24 GB GPU, `lspci -vv` displays `Region 1: Memory at ... (64-bit, prefetchable) [size=32G]` (power-of-two BAR envelope) rather than `[size=256M]`.

## 4. Eliminating the 2.5-Second Cold-Start Delay: Persistence & `udev` Nodes

On a headless Linux box without an Xorg/Wayland server holding `/dev/nvidia0` open, the NVIDIA kernel driver tears down device state whenever the last compute process exits. The next time an on-demand CLI tool (`sd-cli`, `llama-cli`, or an ephemeral container) queries CUDA or Vulkan, the kernel must re-initialize the GPU firmware processor (GSP), allocate PCIe DMA rings, and recreate `/dev/nvidia*` character devices.

On our Node A workstation, cold driver initialization adds **2.1 to 2.8 seconds** of dead wall-clock latency before a single byte of GGUF weights is even read. Worse, if an unprivileged user (rather than `root`) launches the first compute job after boot, `/dev/nvidia-uvm` (Unified Virtual Memory, required by CUDA kernels) may not exist yet because unprivileged processes lack `CAP_MKNOD` to trigger device node creation.

### Fixing NVIDIA Persistence & UVM Initialization at Boot

Enable `nvidia-persistenced` so a tiny low-privilege daemon keeps the GPU state initialized in idle `P8` low-power state (~11 W) around the clock, and force `nvidia_uvm` module loading plus `udev` node creation at boot:

```bash
# Load nvidia-uvm automatically at boot
cat <<'EOF' | sudo tee /etc/modules-load.d/nvidia-compute.conf
nvidia
nvidia_uvm
EOF

# Ensure unprivileged users in the 'render' group get immediate UVM access
cat <<'EOF' | sudo tee /etc/udev/rules.d/71-nvidia-compute-permissions.rules
KERNEL=="nvidia", RUN+="/bin/bash -c '/usr/bin/nvidia-smi -L >/dev/null 2>&1 || true'"
KERNEL=="nvidia_uvm", RUN+="/bin/bash -c '/usr/bin/nvidia-modprobe -c0 -u >/dev/null 2>&1 || true'"
SUBSYSTEM=="nvidia", MODE="0660", GROUP="render"
KERNEL=="nvidia*", MODE="0660", GROUP="render"
KERNEL=="nvidiactl", MODE="0660", GROUP="render"
KERNEL=="nvidia-uvm*", MODE="0660", GROUP="render"
EOF

sudo udevadm control --reload-rules && sudo udevadm trigger
sudo systemctl enable --now nvidia-persistenced.service
```

### Verifying AMD / Vulkan Render Group Membership

Whether you compile `ggml` against CUDA, ROCm (`/dev/kfd`), or portable Vulkan (`/dev/dri/renderD128`), your dedicated service account and operator user must belong to both `render` and `video`—never run inference services as `root` just to reach GPU nodes:

```bash
sudo useradd --system --create-home --home-dir /var/lib/llm --shell /usr/sbin/nologin llm
sudo usermod -aG render,video llm
sudo usermod -aG render,video "$USER"

# Verify clean character device ownership
ls -la /dev/dri/renderD* /dev/kfd /dev/nvidia* 2>/dev/null
```

Check cold invocation latency immediately after enabling persistence:

```bash
time nvidia-smi -L
# Before persistenced: real 0m2.418s
# After persistenced:  real 0m0.019s
```

Once persistence mode is running cleanly, it also unlocks persistent board wattage caps—see [GPU Power Capping for 24/7 Local AI Nodes](/linux-gpu/gpu-power-capping-thermal-efficiency-24-7-home-lab/) for the companion `systemd` power-limit unit that trims peak heat by 30%.

## 5. Clock Discipline (`chrony`) and Hardened Mesh/SSH Access

Headless inference boxes frequently sit on isolated VLANs accessed via **WireGuard** tunnels, mutual-TLS reverse proxies, or remote Model Context Protocol (MCP) clients. If the motherboard CMOS battery drifts or NTP stalls behind a strict firewall, skewed system timestamps break TLS certificate validation, invalidate OAuth/API HMAC signatures, and corrupt Prometheus/journald telemetry correlation.

Replace `systemd-timesyncd` with `chrony`, pointed at local low-jitter stratum pools (in Hong Kong, `hk.pool.ntp.org` plus Cloudflare's NTS-capable time service) with hardware timestamping enabled if your NIC supports it:

```bash
sudo apt install -y chrony
cat <<'EOF' | sudo tee /etc/chrony/conf.d/whs-lab.conf
pool hk.pool.ntp.org iburst maxsources 4
server time.cloudflare.com iburst nts
makestep 1.0 3
EOF

sudo systemctl restart chronyd.service
chronyc tracking && chronyc sources -v
```

Finally, lock down administrative access so your GPU node never exposes password authentication or wide-open HTTP inference ports on untrusted interfaces:

1. **Bind `llama-server` to loopback or WireGuard only:** Pass `--host 127.0.0.1` (when fronted by a local authenticated reverse proxy) or bind strictly to your WireGuard interface IP (e.g., `--host 10.77.0.2`), never `0.0.0.0` on a dual-homed machine.
2. **Drop an explicit SSH hardening snippet** into `/etc/ssh/sshd_config.d/10-headless-hardening.conf`:

```ssh-config
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
AllowUsers debian
X11Forwarding no
AllowTcpForwarding local
ClientAliveInterval 300
ClientAliveCountMax 2
```

Validate syntax before reloading `sshd` so you never lock yourself out of a monitorless machine:

```bash
sudo sshd -t && sudo systemctl reload ssh.service
```

## Final Readiness Verification Checklist

Before compiling [CUDA, ROCm, or Vulkan `ggml` backends](/linux-gpu/ggml-backend-benchmarks-cuda-vs-vulkan-vs-rocm/) on the new host, run a 30-second verification sweep:

- `systemctl get-default` outputs `multi-user.target` and idle VRAM usage sits below **25 MiB**.
- `dkms status` shows your GPU kernel module `installed` for `uname -r`, with `linux-headers-amd64` present.
- `dmesg | grep -i aer` shows zero PCIe physical-layer bus errors under load.
- `sudo -u llm vulkaninfo --summary` (or `nvidia-smi` / `rocminfo`) enumerates the discrete GPU in under **50 ms** without `root` privileges.
- `ss -tulpn` confirms only `sshd` (and `chronyd` localhost/UDP) are listening externally prior to container deployment.
