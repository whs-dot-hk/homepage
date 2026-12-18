+++
title = "Running Isolated Local AI Services in Rootless Containers with Container Device Interface (CDI)"
description = "Eliminating privileged root Docker daemons on local AI servers—injecting NVIDIA CUDA and Vulkan/ROCm render nodes via CDI into rootless Podman, sharing read-only GGUF pools safely, and managing services with systemd Quadlets."
date = 2026-12-09T09:30:00Z
updated = 2026-12-15T07:20:00Z
template = "article.html"

[extra]
category = "Linux & GPU"
category_slug = "linux-gpu"
stack = "Podman 5 · CDI · systemd Quadlet"
tested_on = "Debian 13 Rootless (CUDA & Vulkan)"
+++

Browse almost any popular local AI repository's "Quick Start" README and you will spot a chilling line inside its Docker instructions: `sudo docker run --privileged --gpus all -v /:/host ...` or a root-owned Docker socket bind-mounted into an HTTP web UI exposed across the LAN.

Running an HTTP-accessible C/C++ inference engine, Python RAG parser, or Model Context Protocol (MCP) tool host inside a rootful or `--privileged` container completely defeats container isolation. If a malformed GGUF metadata parser, untrusted Jinja chat template, or prompt-injected tool endpoint achieves code execution inside a privileged container, the attacker immediately owns `CAP_SYS_ADMIN` over your host kernel, every raw NVMe block device, and your private SSH keys.

On **Debian 13 (Trixie)**, **Podman 5** paired with the **Container Device Interface (CDI)** specification and **systemd Quadlets** lets us run `llama-server`, `sd-cli` workers, and API gateways inside **unprivileged rootless user namespaces** (`UID 1000`, zero root daemon, read-only root filesystem, `NoNewPrivileges=true`) with zero measurable GPU throughput penalty. Here is the complete architecture and configuration we run on WHS Lab nodes.

## Why Container Device Interface (CDI) Replaces Legacy Runtime Hooks

Historically, exposing an NVIDIA GPU inside a container required patching the OCI runtime (`nvidia-container-runtime`) with prestart hooks that assumed root privileges to mount host driver `.so` libraries and `mknod` `/dev/nvidia*` character devices. In rootless mode, `mknod` fails inside an unprivileged user namespace, causing cryptic `nvidia-container-cli: mount error: file creation failed` errors unless fragile workarounds were hacked into `/etc/nvidia-container-runtime/config.toml`.

**Container Device Interface (CDI)** replaces opaque runtime wrapper binaries with a declarative, vendor-neutral YAML manifest (`/etc/cdi/nvidia.yaml` or `/etc/cdi/*.json`) natively understood by Podman (`crun`) and modern Docker/containerd:

<figure>
  <img src="/images/diagrams/gpu-cdi-rootless-stack.svg" alt="Rootless GPU container stack showing Debian 13 host kernel render nodes and /srv/models/gguf bridged via /etc/cdi/nvidia.yaml and crun user namespaces into an unprivileged UID 1000 container managed by systemd Quadlet">
  <figcaption>Figure 1: Rootless GPU service architecture on Debian 13. Host character devices (<code>/dev/nvidia0</code> or <code>/dev/dri/renderD128</code>), read-only user-space ICD libraries, and shared <code>/srv/models/gguf</code> checkpoints are bind-mounted into an unprivileged user namespace via CDI and supervised by user-level <code>systemd</code> Quadlets.</figcaption>
</figure>

Instead of calling `mknod`, CDI instructs `crun` to **bind-mount** existing host device nodes (`/dev/nvidia0`, `/dev/nvidiactl`, `/dev/nvidia-uvm`, `/dev/dri/renderD128`) and read-only host driver shared objects (`libcuda.so`, `libnvidia-ml.so`, Vulkan ICD manifests) directly into the container's mount namespace. Because our [headless Debian 13 base setup](/linux-gpu/headless-debian-13-gpu-inference-server-setup/) already enforces `nvidia-persistenced` and `0660` `render`-group device nodes at boot, rootless containers bind-mount the GPU cleanly without ever elevating to `root`.

## Step 1: Preparing Rootless User Namespaces & Supplementary Groups

Install rootless Podman 5 along with `pasta` (`passt`, the modern zero-overhead rootless network stack that replaced `slirp4netns` in Podman 5) and `uidmap`:

```bash
sudo apt update
sudo apt install -y podman passt uidmap dbus-user-session
```

Create or verify a dedicated unprivileged service account (or use your operator account, e.g., `llm` with UID `1001`) that belongs to the `render` and `video` host groups and owns a clean subordinate UID/GID range in `/etc/subuid` and `/etc/subgid`:

```bash
# Confirm render & video group membership
id -nG
# Expected: llm video render

# Verify 65,536 subordinate IDs exist for user namespaces
grep "^$(whoami):" /etc/subuid /etc/subgid
# Expected:
# /etc/subuid:llm:100000:65536
# /etc/subgid:llm:100000:65536
```

Enable systemd user lingering so your rootless user's inference containers start automatically at boot without requiring an interactive SSH login, and continue running after you log out:

```bash
sudo loginctl enable-linger "$(whoami)"
```

### Critical Detail: Preserving Host `render` Group Access (`keep-groups`)

Inside a default rootless user namespace, your host UID (`1001`) maps to container UID `0` (or `1001` with `--userns=keep-id`), **but supplementary host group memberships like `render` (GID `109`) are dropped unless explicitly retained**. Without GID `render` mapped or retained, opening `/dev/dri/renderD128` or `/dev/nvidiactl` inside the container returns `EACCES (Permission denied)`.

When launching rootless GPU containers, pass `--group-add keep-groups` (or `GroupAdd=keep-groups` in a systemd Quadlet), which passes your unprivileged user's supplementary `render` and `video` GIDs across `crun` into the container process without granting any host root GIDs.

## Step 2: Generating and Verifying CDI Specifications

### Path A: NVIDIA CUDA & Vulkan via `nvidia-ctk` CDI

With `nvidia-container-toolkit` installed on Debian 13, generate the declarative CDI manifest once (and regenerate whenever your pinned NVIDIA driver version updates):

```bash
sudo mkdir -p /etc/cdi
sudo nvidia-ctk cdi generate --output=/etc/cdi/nvidia.yaml
sudo chmod 0644 /etc/cdi/nvidia.yaml

# List discovered CDI device identifiers as an unprivileged user:
nvidia-ctk cdi list
# Output:
# INFO[0000] Found 3 CDI devices
# nvidia.com/gpu=0
# nvidia.com/gpu=GPU-8a3f...
# nvidia.com/gpu=all
```

Also verify inside `/etc/nvidia-container-runtime/config.toml` that `no-cgroups = true` is set under `[nvidia-container-cli]` if you ever invoke legacy hooks, though pure `--device nvidia.com/gpu=0` CDI bypasses legacy cgroup mutations entirely!

Test rootless CUDA/NVML injection immediately as your unprivileged user—notice **no `sudo`** and **no `--privileged`**:

```bash
podman run --rm \
  --device nvidia.com/gpu=0 \
  --group-add keep-groups \
  --security-opt=no-new-privileges \
  --cap-drop=ALL \
  debian:trixie-slim \
  nvidia-smi -L
```

Seeing `GPU 0: NVIDIA ... (UUID: GPU-...)` print inside a `debian:trixie-slim` container that has **zero Linux capabilities (`--cap-drop=ALL`)** and **no CUDA packages installed inside the image** confirms CDI bind-mounted both the device nodes and the exact matching host `libnvidia-ml.so` cleanly.

### Path B: Portable Vulkan & AMD ROCm via `/dev/dri` and `/dev/kfd`

If your container runs a [Vulkan 1.3 or ROCm `ggml` build](/linux-gpu/ggml-backend-benchmarks-cuda-vs-vulkan-vs-rocm/) on AMD or Intel GPUs, upstream Linux DRM/KFD requires no proprietary toolkit at all. Simply pass the specific render node (`/dev/dri/renderD128`—avoid passing `/dev/dri/card0` modesetting master nodes to headless compute containers!) plus `/dev/kfd` for ROCm:

```bash
# Rootless Vulkan device smoke test (Mesa RADV inside container)
podman run --rm \
  --device /dev/dri/renderD128 \
  --group-add keep-groups \
  --security-opt=no-new-privileges \
  --cap-drop=ALL \
  ghcr.io/ggml-org/llama.cpp:server-vulkan \
  --list-devices
```

*(If you run Docker Engine in rootless mode (`dockerd-rootless.sh`) instead of Podman, enable `"features": { "cdi": true }` inside `~/.config/docker/daemon.json` and pass the exact same `--device nvidia.com/gpu=0` or `--device /dev/dri/renderD128` flags.)*

## Step 3: Shared Read-Only GGUF Pools, Shader Caches, and MAC Labels

Never bake 20 GiB `.gguf` or `.safetensors` files inside container layers—doing so duplicates tens of gigabytes into `~/.local/share/containers/storage` and slows image pulls to a crawl. Instead, maintain one canonical host directory on fast NVMe storage (`/srv/models/gguf`) owned `root:render` with `0755` directory and `0644` file permissions:

```bash
sudo mkdir -p /srv/models/gguf
sudo chown -R root:render /srv/models/gguf
sudo chmod -R u=rwX,go=rX /srv/models/gguf
```

When mounting `/srv/models/gguf` into multiple isolated containers (`llama-server` for chat, an embedding container on port 8081, and `sd-cli` for diffusion):

1. **Always mount `:ro` (Read-Only):** An inference engine has zero legitimate reason to modify weight checkpoints at runtime. Read-only bind mounts guarantee a compromised service cannot corrupt or backdoor shared models—and allow the Linux kernel to share a **single unified page-cache mapping** across containers (see [our `mmap` & Linux page-cache postmortem](/linux-gpu/nvme-mmap-page-cache-model-loading-latency/)).
2. **MAC Labeling (AppArmor on Debian vs. SELinux `:z`):** Debian 13 uses **AppArmor** by default (`containers-default` profile), which confines `/proc`, `/sys`, and mount escapes automatically while allowing explicit bind mounts cleanly. If you enforce **SELinux** on hardened Debian or RHEL-derivative hosts, append the lowercase shared label `:ro,z` (never uppercase `:Z`, which relabels exclusively for one single container and locks out sibling inference containers!).
3. **Mount a dedicated writable shader cache volume:** As documented in our `ggml` backend study, mount a small persistent host cache directory (`/var/tmp/llm-shader-cache` or a named Podman volume) so Vulkan/CUDA JIT caches survive `--read-only` root filesystem restarts.

## Step 4: Production `systemd` Quadlet (`llama-qwen32b.container`)

Forget `docker-compose.yml` wrappers or fragile `podman generate systemd` scripts (deprecated in Podman 5). **Podman Quadlets** let `systemd --user` natively compile a concise `.container` file into a first-class systemd service on `daemon-reload`, complete with journald logging, automatic crash restarts, cgroup memory bounds, and clean boot ordering.

Create `~/.config/containers/systemd/llama-qwen32b.container`:

```ini
[Unit]
Description=Rootless llama-server (Qwen2.5-32B Q4_K_M via CDI)
After=network-online.target

[Container]
Image=ghcr.io/ggml-org/llama.cpp:server-cuda
ContainerName=llama-qwen32b

# Rootless namespace & zero-capability lockdown
UserNS=keep-id
GroupAdd=keep-groups
DropCapability=ALL
NoNewPrivileges=true
ReadOnly=true
Tmpfs=/tmp:rw,noexec,nosuid,size=256m

# CDI GPU device injection (use AddDevice=/dev/dri/renderD128 for Vulkan)
AddDevice=nvidia.com/gpu=0

# Bind strictly to loopback (or WireGuard IP), never 0.0.0.0
Network=pasta
PublishPort=127.0.0.1:8080:8080

# Read-only shared GGUF weights + persistent JIT shader cache
Volume=/srv/models/gguf:/models:ro
Volume=%h/.cache/llm-shaders:/cache:rw
Environment=CUDA_CACHE_PATH=/cache/cuda
Environment=MESA_SHADER_CACHE_DIR=/cache/mesa

Exec=-m /models/Qwen2.5-32B-Instruct-Q4_K_M.gguf \
  --host 0.0.0.0 --port 8080 \
  --n-gpu-layers 99 \
  --flash-attn \
  --cache-type-k q8_0 --cache-type-v q8_0 \
  --ctx-size 32768 \
  --parallel 2 \
  --metrics

[Service]
Restart=on-failure
RestartSec=5s
TimeoutStartSec=120s
# Optional RAM ceiling to prevent runaway host OOM if layers spill to CPU
MemoryMax=16G

[Install]
WantedBy=default.target
```

Activate and verify the rootless Quadlet service:

```bash
systemctl --user daemon-reload
systemctl --user start llama-qwen32b.service
systemctl --user status llama-qwen32b.service
journalctl --user -u llama-qwen32b.service -f
```

## Security Posture & Performance Audit

Compare what an attacker or runaway process sees inside this Quadlet versus a typical `--privileged` Docker deployment:

| Security / Performance Dimension | Legacy `sudo docker run --privileged` | Rootless Podman 5 + CDI Quadlet |
| :--- | :--- | :--- |
| **Host Process Privilege** | `root` (`UID 0`) with full `CAP_SYS_ADMIN` | Unprivileged `UID 1001`, **`CapEff: 0000000000000000`** |
| **Root Filesystem & Model Weights** | Writable container layer + often `:rw` host mounts | `ReadOnly=true` rootfs + `:ro` immutable GGUF bind mount |
| **Network Exposure** | Manipulates root `iptables` / `0.0.0.0` | Isolated `pasta` netns bound strictly to `127.0.0.1:8080` |
| **`pp2048` / `tg128` Throughput (`llama-bench`)** | 1,540 tok/s / 42.8 tok/s | **1,538 tok/s / 42.8 tok/s (100.0% parity)** |

Because CDI bind-mounts the genuine `/dev/nvidia0` or `/dev/dri/renderD128` kernel character device directly into the container's file descriptor table, ioctl submissions and DMA transfers bypass any virtualization layer completely—delivering **100.0% bare-metal inference speed** with strict least-privilege containment.
