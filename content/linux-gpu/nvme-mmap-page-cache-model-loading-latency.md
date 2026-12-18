+++
title = "Understanding mmap, Linux Page Cache, and NVMe Cold-Start Latency When Switching 20 GB+ GGUF Checkpoints"
description = "Linux virtual-memory postmortem explaining why switching between multiple 20 GB+ GGUF models on a 64 GB RAM server triggers page-cache eviction stalls, kswapd thrashing, and ZFS ARC double-caching—and when --no-mmap beats default mmap()."
date = 2026-12-12T13:15:00Z
updated = 2026-12-15T08:10:00Z
template = "article.html"

[extra]
category = "Linux & GPU"
category_slug = "linux-gpu"
stack = "Linux 6.12 VM · ext4 / ZFS · PCIe 4.0 NVMe"
tested_on = "64GB DDR5 · 7.1GB/s NVMe · 24GB GPU"
+++

## Incident Summary: The Mysterious 19-Second Model Switch Stall

On our primary **WHS Lab** workstation (`Node A`: 24 GB GDDR6X GPU, **64 GB DDR5-5600 system RAM**, and a high-end **7.1 GB/s PCIe 4.0 x4 TLC NVMe SSD**), loading a single 19.8 GiB `Qwen2.5-32B-Instruct-Q4_K_M.gguf` checkpoint into VRAM normally takes **1.4 seconds** when warm in RAM, or roughly **3.2 seconds** from cold NVMe flash.

Yet once we deployed an automated workflow router that rotated the 24 GB GPU between **three** specialized 18–22 GiB checkpoints throughout the afternoon—a 32B coding LLM (`19.8 GiB`), a 27B vision-language model (`17.6 GiB`), and a quantized FLUX/DiT diffusion transformer (`18.4 GiB`, **55.8 GiB combined on disk**)—model-switch latency suddenly degraded from **3.2 seconds to 18.7 seconds**. Even stranger:

- `vmstat 1` showed `kswapd0` burning 90% of a CPU core and swapping out active developer processes (`swap out` spikes) *even though `llama-server` unloaded cleanly and 100% of layers (`-ngl 99`) ran on the GPU!*
- On a second test pool formatted with **OpenZFS**, switching those exact same three models pushed cold reload latency past **24 seconds** and starved system memory despite `free -h` reporting zero traditional `buff/cache` pressure.

Dissecting this slowdown exposed four interlocking behaviors between **`llama.cpp`'s default `mmap()` loader**, the **Linux 6.12 virtual memory page cache**, **CUDA pinned host staging**, and **ZFS ARC vs. `ext4` filesystem caching**. If your local AI server rotates checkpoints on demand, understanding these mechanics is the difference between 3-second hot swaps and 20-second disk thrashing.

## How `llama.cpp` Uses `mmap()` by Default—Even at `--n-gpu-layers 99`

A widespread misconception among local AI engineers is: *"If I offload 100% of layers to VRAM (`-ngl 99`), system RAM isn't used to hold the model."*

Let us trace what actually happens inside Linux virtual memory when `llama-server` opens a 19.8 GiB `.gguf` file with default flags (`mmap` enabled):

1. **Virtual Address Mapping (`mmap(PROT_READ, MAP_SHARED)`):** `llama.cpp` calls `mmap()` over the entire 19.8 GiB GGUF file descriptor. At that microsecond, zero bytes are read from NVMe; the kernel simply creates Virtual Memory Area (VMA) page-table entries backed by the filesystem's **Linux Page Cache**.
2. **4 KiB Page Fault Cascade or `POSIX_FADV_WILLNEED` Prefetch:** As the loader iterates over tensor blocks to copy weights via `cudaMemcpy` / Vulkan staging buffers into GPU VRAM, touching unmapped virtual addresses triggers page faults (assisted by `madvise`/`fadvise` read-ahead windows). The Linux kernel reads 19.8 GiB from the NVMe drive **into host DDR5 Page Cache first**, and only then copies those pages across PCIe DMA into the GPU's 24 GB VRAM!
3. **Host Pages Stay Resident in DDR5 After VRAM Upload Completes:** Once all 19.8 GiB of tensors sit safely inside GPU GDDR6X memory, `llama-server` keeps the `mmap` file mapping open (or the kernel retains the clean file-backed pages in the active/inactive file LRU lists). Look at `RES` and `SHR` in `htop` or `/proc/<pid>/smaps_rollup`: **`SHR` (Shared/File-backed RSS) sits at ~20.1 GiB inside your 64 GB host DDR5**, duplicating the 19.8 GiB already sitting in VRAM!

You can verify exact page-cache residency of every `.gguf` file on Debian 13 using `fincore` (shipped in `util-linux`—no third-party tools required):

```bash
fincore --pages=false --human /srv/models/gguf/*.gguf
```

After running our first two models (`19.8 GiB` + `17.6 GiB`), `fincore` revealed the trap immediately:

```text
RES     SIZE   FILE
19.8G   19.8G  /srv/models/gguf/Qwen2.5-32B-Instruct-Q4_K_M.gguf
17.6G   17.6G  /srv/models/gguf/Gemma-27B-Vision-Q4_K_M.gguf
  0B    18.4G  /srv/models/gguf/Flux1-Dev-Q8_0.gguf
```

## Why the Third 20 GB Model Triggers `kswapd` Thrashing on 64 GB RAM

Add up the host DDR5 memory math on a 64 GB machine right as the router terminates Model 2 and spawns Model 3 (`18.4 GiB`):

- Base Linux kernel, journald, systemd services, and MCP/IDE worker daemons: **~9.5 GiB anonymous RAM**
- CUDA/Vulkan driver context + pinned DMA bounce buffers (`cudaHostAlloc`): **~2.5 GiB unswappable RAM**
- Linux Page Cache holding Model 1 (`19.8 GiB`) + Model 2 (`17.6 GiB`): **37.4 GiB file-backed cache**
- Total committed/cached DDR5 before Model 3 starts: **~49.4 GiB of 62.6 GiB usable RAM**

When Model 3 maps `18.4 GiB` and begins faulting tensor pages in at multi-gigabyte-per-second NVMe speeds, total demand (**67.8 GiB**) breaches physical RAM (**62.6 GiB**) faster than background asynchronous reclaim watermarks (`watermark_low`) can peacefully drop old pages.

At default Debian kernel VM settings (`vm.swappiness = 60`), Linux treats anonymous application memory and clean `mmap()` file pages with nearly balanced eviction pressure! Under a sudden 5 GB/s flood of page-cache allocations:

1. **`kswapd0` enters aggressive reclaim (and sporadic direct reclaim stalls):** Instead of instantly discarding Model 1's clean GGUF file cache and leaving application heap alone, `vm.swappiness=60` pushes anonymous heap pages of idle host processes out to your NVMe swap partition *at the exact same moment* you are trying to read 18.4 GiB of Model 3 weights from that very same NVMe SSD!
2. **Small Read-Ahead Fragmentation:** Concurrent swap writes + `mmap` major page faults break clean sequential 1 MiB NVMe queues into mixed read/write 16 KiB–128 KiB I/O requests, collapsing effective NVMe read throughput from **6.4 GB/s down to 1.1 GB/s**.
3. **Working-Set FIFO Churn (Zero Cache Hit Rate):** When cycling `Model A → Model B → Model C → Model A` (55.8 GiB working set inside ~50 GiB available page cache), standard LRU evicts Model A's head tensors right while loading Model C—guaranteeing **0% full-checkpoint cache hits** on every rotation while incurring 100% of the page-reclaim CPU and swap-churn penalty!

## The OpenZFS Double-Caching Trap (`ARC` + `mmap` Page Cache)

Why did our ZFS storage pool fare even worse (24.3 seconds)? Unlike `ext4` or `XFS`—which read blocks via DMA directly from the NVMe block layer into the Linux kernel Page Cache—**OpenZFS on Linux maintains its own separate Adaptive Replacement Cache (ARC) in kernel slab memory outside the Linux Page Cache**.

By default on a 64 GB system, `zfs_arc_max` claims up to **50% of system RAM (32 GiB)**. When `llama.cpp` uses `mmap()` on a ZFS dataset:

- Linux `mmap()` **cannot** map ZFS ARC slab buffers directly into user-space page tables because ARC buffers may be compressed (LZ4/ZSTD) and live outside `struct page` page-cache radix trees.
- Consequently, reading a 19.8 GiB GGUF via `mmap()` on ZFS caches **19.8 GiB inside ZFS ARC** *AND* copies an uncompressed **19.8 GiB duplicate into the Linux Page Cache**—consuming **39.6 GiB of host RAM for a single 19.8 GiB model**!

If you store GGUF weights on a ZFS dataset, immediately disable data caching in ARC for that dedicated model dataset (leaving metadata cached) and disable compression on pre-quantized binary blobs (quantized GGUF tensors have high entropy and achieve <1.03x LZ4 compression while wasting CPU cycles):

```bash
# Dedicated ZFS dataset tuning for GGUF / Safetensors checkpoints:
sudo zfs set primarycache=metadata tank/models
sudo zfs set compression=off tank/models
sudo zfs set recordsize=1M tank/models
sudo zfs set atime=off tank/models
```

Setting `primarycache=metadata` + `recordsize=1M` stops ZFS ARC from duplicating GGUF payloads in RAM and aligns disk reads to sequential 1 MiB stripes.

## `--mmap` vs. `--no-mmap` vs. `--mlock`: Empirical Benchmark Matrix

To determine when to keep `mmap()` and when to disable it (`--no-mmap`), we benchmarked cold-cache (`echo 3 | sudo tee /proc/sys/vm/drop_caches`), warm-cache, and 3-model cyclic rotation load times for our 19.8 GiB `Qwen2.5-32B-Q4_K_M.gguf` checkpoint (`-ngl 99`, full 24 GB GPU offload) on both `ext4` and tuned `ZFS`:

| Loader Flag & Storage Configuration | Cold NVMe Load (19.8 GiB → VRAM) | Warm RAM Reload (Same Model) | 3-Model Rotation (`3 × ~19 GiB` on 64 GB RAM) | Host DDR5 Retained After Load |
| :--- | :--- | :--- | :--- | :--- |
| **Default (`mmap`) · `ext4` (`swappiness=60`)** | 3.84 s | **1.38 s** | 18.70 s (swap + reclaim stalls) | ~20.1 GiB (`SHR` page cache) |
| **Default (`mmap`) · ZFS (Untuned `ARC=all`)** | 5.12 s | 1.51 s | 24.35 s (ARC + Page Cache thrash) | ~39.4 GiB (ARC + Page Cache) |
| **Default (`mmap`) · ZFS (`primarycache=metadata`)** | 4.05 s | **1.42 s** | 14.90 s | ~20.1 GiB (Page Cache only) |
| **`--no-mmap` · `ext4` (`swappiness=10`)** | **2.96 s** | 2.89 s | **3.04 s (Consistent, zero churn!)** | **~0.42 GiB RSS** (+ clean drop) |
| **`--mlock` (`mmap` + locked RAM) · `ext4`** | 4.35 s | **1.35 s** | **OOM Kill on 3rd simultaneous lock** | 20.1 GiB **Pinned Unreclaimable** |

### Why `--no-mmap` Beat `mmap` on Cold NVMe Loads (2.96 s vs. 3.84 s)

Look at the fourth row (`--no-mmap`):

1. **Sequential Buffered `read()` Pipeline Beats 4 KiB Fault Handling:** With `--no-mmap`, `llama.cpp` allocates temporary buffers and issues large sequential `fread()` calls while overlapping host-to-GPU asynchronous DMA copies—avoiding millions of per-page PTE table walks and soft/major fault traps during initial upload.
2. **Predictable 3.0-Second Switching on Multi-Model Routers:** When your active pool of checkpoints (`55.8 GiB` or `120 GiB`) exceeds physical host RAM (`64 GiB`), page-cache hits during rotation are mathematically impossible anyway. Combining `--no-mmap` with explicit `POSIX_FADV_DONTNEED` cache release (or low swappiness) keeps every single model switch locked at a deterministic **3.0 seconds** off a 7 GB/s NVMe SSD, with **zero `kswapd` swap storms** and bare-minimum `~420 MiB` host RSS!

### When Default `mmap()` IS Superior (Keep It Enabled!)

Do **not** blindly cargo-cult `--no-mmap` everywhere. Default `mmap()` remains strictly superior in three specific scenarios:

- **Single-Model Restart Loops & Rapid Crash Recovery:** When your 64 GB host serves *one* primary 20 GiB–32 GiB model all day, keeping its clean pages warm in unused DDR5 lets `llama-server` restart or swap context flags in **1.38 seconds** at memory-bus speed (~18 GB/s) without touching NVMe flash wear.
- **Multi-Process Shared Weights (e.g., [Rootless CDI Containers](/linux-gpu/rootless-podman-docker-gpu-containers-cdi/) or Partial CPU/MoE Offload):** If two processes read the same read-only `.gguf` file on CPU/UMA (`--n-cpu-moe` expert layers kept in DDR5), `mmap()` shares the **exact same physical RAM frames** across processes. `--no-mmap` forces private anonymous heap allocations (`malloc`), duplicating RAM usage per process!
- **Constrained Host RAM Where Weights Exceed Free Anonymous Heap:** If you load a 40 GiB 70B checkpoint across [dual 24 GB + 16 GB GPUs](/linux-gpu/pcie-lanes-multi-gpu-tensor-vs-layer-split/) on a budget machine with only **32 GB of system RAM**, `mmap()` streams pages incrementally through a sliding page-cache window effortlessly, whereas `--no-mmap` configurations that stage large buffers in anonymous heap risk hitting `Out of memory` if not chunked.

### What About `--mlock` (`LimitMEMLOCK=infinity`)?

`--mlock` calls `mlock()` to pin the entire GGUF checkpoint permanently into non-pageable, un-evictable physical DDR5 RAM (`Unevictable` in `/proc/meminfo`).

- **Use `--mlock` ONLY when:** You run **CPU-resident or hybrid MoE inference** (where active expert tensors live in host DDR5 every token) and you want a hard kernel guarantee that a noisy cron job or backup rsync (`tar`/`restic` scanning terabytes of files) can never evict your live LLM weights from DDR5. Note that systemd services default to tiny locked-memory limits, so `--mlock` requires `LimitMEMLOCK=infinity` inside your `[Service]` block (and double-checking your total budget in the [VRAM & KV-Cache Calculator](/vram-calculator/)).
- **NEVER use `--mlock` when 100% of layers sit in GPU VRAM (`-ngl 99`):** Pinning 20 GiB of dead host RAM that the GPU never reads again after startup simply amputates a third of your server's DDR5 for zero runtime speedup.

## Production Linux 6.12 `sysctl` Tuning for NVMe Inference Hosts

Regardless of whether you choose `mmap` (single primary model) or `--no-mmap` (multi-model checkpoint switcher), apply three safe virtual-memory tunables in `/etc/sysctl.d/60-whs-llm-storage.conf` on every 64 GB+ headless Debian 13 node:

```ini
# Strongly prefer reclaiming clean GGUF page-cache pages over swapping out live daemon/IDE heap
vm.swappiness = 10

# Retain directory/inode dentry metadata in RAM so stat/open across large model trees stays instant
vm.vfs_cache_pressure = 50

# Wake kswapd background reclaim slightly earlier during 5+ GB/s NVMe bursts to avoid direct-reclaim stalls
vm.watermark_scale_factor = 125
```

Apply live without rebooting:

```bash
sudo sysctl --system
```

Finally, verify your NVMe block scheduler under `/sys/block/nvme0n1/queue/scheduler` sits on `[none]` (the Linux 6.12 NVMe multipathing default for high-queue-depth PCIe 4.0/5.0 SSDs) and `read_ahead_kb` is at least `1024` (`sudo blockdev --setra 2048 /dev/nvme0n1`). With `vm.swappiness = 10`, tuned ZFS `primarycache=metadata` (or bare `ext4`), and `--no-mmap` enabled on multi-checkpoint routers, our 3-model rotation p99 switch time dropped permanently from **18.7 seconds to 3.04 seconds** with zero swap activity.
