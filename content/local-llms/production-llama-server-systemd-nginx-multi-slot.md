+++
title = "Deploying a Hardened Multi-Slot llama-server Daemon on Debian with systemd and Nginx Rate Limiting"
description = "Production Linux runbook for running an unprivileged, sandboxed llama-server daemon on Debian 13 with continuous batching, NVMe prefix caching, and zero-stall Nginx SSE streaming."
date = 2026-12-02T09:00:00Z
updated = 2026-12-15T09:00:00Z
template = "article.html"

[extra]
category = "Local LLMs"
category_slug = "local-llms"
stack = "llama-server · systemd · Nginx"
tested_on = "Debian 13 (Trixie) · 24GB CUDA"
+++

Running `llama-server --host 0.0.0.0` inside an interactive `tmux` pane as your regular sudo-capable user is fine for a ten-minute benchmark, and reckless for an always-on LAN or Tailscale inference endpoint. Unsandboxed C++ HTTP servers parsing untrusted JSON, GBNF grammars, and Jinja templates should never hold write permissions to `$HOME` or `/etc`. Worse, exposing raw `llama-server` directly to multiple IDE agents without slot-aligned concurrency limits and SSE proxy tuning leads to proxy-buffered token stalls, evicted system-prompt caches, and uncontrolled queue pileups.

This runbook documents the exact production stack running on **Node A** (Debian 13 Trixie, Linux 6.12 LTS, 24 GB CUDA GPU): an unprivileged `llama` service account, 4-slot continuous batching with NVMe prompt-cache persistence, strict `systemd` namespace sandboxing, and an Nginx TLS edge proxy engineered for real-time Server-Sent Events (SSE).

<figure>
  <img src="/images/diagrams/llm-multi-slot-batching.svg" alt="Architecture diagram of four concurrent clients connecting through Nginx TLS rate limiting and unbuffered SSE proxying into a systemd-sandboxed llama-server multiplexing 4 KV-cache slots into unified ubatch GPU kernels.">
  <figcaption>Figure 1: Request lifecycle across the Nginx TLS rate-limiting proxy, <code>systemd</code> filesystem/capability sandbox, and <code>llama-server</code> continuous-batching scheduler.</figcaption>
</figure>

## Step 1: Dedicated Service Account, Device Groups, and Directory Layout

Isolate binaries, read-only GGUF checkpoints, and writable KV-slot cache dumps into separate filesystem trees so `systemd` can mount checkpoints immutable (`ReadOnlyPaths`) while confining disk writes strictly to `/var/cache/llama`:

```bash
# Create a locked, shell-less system account with GPU device access (video + render)
sudo groupadd --system llama
sudo useradd --system \
  --gid llama \
  --groups video,render \
  --home-dir /nonexistent \
  --no-create-home \
  --shell /usr/sbin/nologin \
  llama

# Provision read-only binary/model paths and a dedicated NVMe slot-cache directory
sudo install -d -m 0755 -o root -g root /opt/llama.cpp/bin /srv/models/quant
sudo install -d -m 0750 -o llama -g llama /var/cache/llama/slots
sudo install -d -m 0750 -o root -g llama /etc/llama

# Generate a 256-bit API bearer key readable only by root and group llama
openssl rand -hex 32 | sudo tee /etc/llama/api.key >/dev/null
sudo chown root:llama /etc/llama/api.key
sudo chmod 0640 /etc/llama/api.key
```

Verify that `/dev/nvidia*` (for CUDA) or `/dev/dri/renderD128` (for Vulkan/ROCm) grants group access to `video` or `render` via `ls -l /dev/nvidia* /dev/dri`. Never run `llama-server` as `root` merely to fix a missing `usermod -aG render` permission.

## Step 2: Slot Partitioning, Continuous Batching, and Prefix Persistence Math

Before writing the service unit, size `--parallel` (`-np`) and `--ctx-size` (`-c`) deliberately. A critical operational detail in `llama-server` is that **`--ctx-size` defines the *total* KV-cache pool across all slots**, divided evenly among `--parallel N` slots:

- If you configure `--parallel 4 --ctx-size 65536`, each concurrent client slot receives **`16,384` tokens** of private KV window (`65536 / 4`).
- Under `--cont-batching` (enabled by default in modern `llama-server`), slots do not block each other at request boundaries. If Slot 0 and Slot 2 are mid-generation (`1 token` each) when Slot 1 submits a `2,048-token` RAG prompt, the scheduler slices Slot 1's prefill into `--ubatch-size 512` micro-batches (`510` prefill tokens + `2` active decode tokens = `512` unified tokens per GPU forward pass). Slot 0 and Slot 2 continue streaming smoothly at ~12–18 tok/s during Slot 1's prefill rather than freezing for two full seconds.

Pairing `--cache-ram 4096` (or `--slot-save-path /var/cache/llama/slots` coupled with `--slot-prompt-similarity 0.50`) prevents costly system-prompt re-evaluation when different IDE agents carrying shared 4,000-token tool definitions rotate across slots. Confirm your total multi-slot VRAM footprint with our [VRAM & Memory Bandwidth Calculator](/vram-calculator/)—and see [Long-Context KV-Cache Engineering](/local-llms/kv-cache-quantization-flash-attention-long-context/) for why `-fa on -ctk q8_0 -ctv q4_0` keeps this entire 64K 4-slot pool inside `6.50 GiB` on a 32B `IQ4_XS` checkpoint.

## Step 3: Hardened `systemd` Unit (`/etc/systemd/system/llama-server.service`)

Bind `llama-server` strictly to loopback (`127.0.0.1:8080`) so all external traffic must traverse Nginx TLS and rate controls, and lock down kernel attack surfaces with `systemd` sandboxing directives:

```ini
[Unit]
Description=Hardened Multi-Slot llama.cpp Inference Server
Documentation=https://whs.hk/local-llms/
After=network-online.target nvidia-persistenced.service
Wants=network-online.target

[Service]
Type=simple
User=llama
Group=llama
SupplementaryGroups=video render

# Bind strictly to localhost; enable 4 continuous-batching slots (16K ctx/slot = 64K total)
ExecStart=/opt/llama.cpp/bin/llama-server \
  --host 127.0.0.1 \
  --port 8080 \
  --api-key-file /etc/llama/api.key \
  --model /srv/models/quant/Qwen2.5-Coder-32B-Instruct-IQ4_XS.gguf \
  --alias qwen2.5-coder-32b \
  --ctx-size 65536 \
  --parallel 4 \
  --cont-batching \
  --batch-size 2048 \
  --ubatch-size 512 \
  --n-gpu-layers 99 \
  --flash-attn on \
  --cache-type-k q8_0 \
  --cache-type-v q4_0 \
  --cache-reuse 256 \
  --slot-save-path /var/cache/llama/slots \
  --threads 10 \
  --threads-batch 16 \
  --timeout 300 \
  --metrics \
  --no-webui

Restart=on-failure
RestartSec=5s
TimeoutStopSec=20s
LimitNOFILE=65536
LimitMEMLOCK=infinity

# Filesystem & Privilege Hardening
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
LockPersonality=yes
CapabilityBoundingSet=
AmbientCapabilities=

# Explicit path whitelist (everything else is read-only or inaccessible)
ReadOnlyPaths=/opt/llama.cpp /srv/models /etc/llama
ReadWritePaths=/var/cache/llama

# Permit only character devices needed for CUDA / Vulkan DRM execution
DevicePolicy=closed
DeviceAllow=/dev/nvidiactl rw
DeviceAllow=/dev/nvidia-uvm rw
DeviceAllow=/dev/nvidia-uvm-tools rw
DeviceAllow=/dev/nvidia-modeset rw
DeviceAllow=/dev/nvidia0 rw
DeviceAllow=/dev/dri/renderD128 rw
DeviceAllow=/dev/urandom r

[Install]
WantedBy=multi-user.target
```

Enable the unit and audit its live security posture immediately with `systemd-analyze`:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now llama-server.service
systemd-analyze security llama-server.service | tail -n 3
```

With empty `CapabilityBoundingSet=`, `ProtectSystem=strict`, `ProtectHome=yes`, and `DevicePolicy=closed`, the exposure score drops from `9.6 UNSAFE` down below `2.1 OK`—even a hypothetical memory-corruption exploit inside a malformed GBNF request cannot read user SSH keys, spawn setuid binaries, or modify system files. *(Note: omit `MemoryDenyWriteExecute=yes` on CUDA deployments, as NVIDIA's CUDA driver runtime `libcuda.so` dynamically JIT-compiles PTX kernels requiring `PROT_EXEC` mappings).*

## Step 4: Zero-Stall Nginx TLS & SSE Streaming Reverse Proxy

OpenAI-compatible `/v1/chat/completions` streaming relies on HTTP `text/event-stream` (Server-Sent Events). Default Nginx reverse-proxy settings silently ruin LLM token streaming in three ways:

1. **`proxy_buffering on` (Nginx default):** Buffers upstream chunks in `4 KB` or `8 KB` RAM pages—meaning ~800 characters of generated tokens sit frozen inside Nginx for 15 seconds before dumping onto the client's screen in jerky bursts.
2. **Short `proxy_read_timeout` (`60s` default):** If all 4 slots are busy prefilling 32K-token prompts or executing a deep reasoning chain prior to the first emitted token, Nginx drops the socket with `504 Gateway Time-out` while the GPU finishes computing into thin air.
3. **Unbounded Concurrent Connections:** Allowing 40 parallel requests to slam a 4-slot GPU server blows up memory queues and causes cascading client timeouts.

Create `/etc/nginx/conf.d/llama-upstream.conf` and the virtual host configuration:

```nginx
# Rate limit per client IP: steady 2 req/sec with burst queue of 6,
# plus a strict cap of 4 simultaneous active streaming connections per client IP
limit_req_zone  $binary_remote_addr zone=llm_req:10m rate=2r/s;
limit_conn_zone $binary_remote_addr zone=llm_stream:10m;

upstream llama_backend {
    server 127.0.0.1:8080 max_fails=2 fail_timeout=10s;
    keepalive 16;
}

server {
    listen 443 ssl http2;
    server_name llm.internal.whs.hk;

    ssl_certificate     /etc/ssl/private/llm-fullchain.pem;
    ssl_certificate_key /etc/ssl/private/llm-privkey.pem;
    ssl_protocols       TLSv1.3;

    # Cap JSON payload size (e.g., 16 MiB allows full 64K-token code context, blocks abuse)
    client_max_body_size 16m;

    # Unauthenticated internal liveness probe for monitoring / systemd watchdogs
    location = /health {
        access_log off;
        proxy_pass http://llama_backend/health;
    }

    # Restrict Prometheus /metrics and slot inspection strictly to localhost / WireGuard admin subnet
    location ~ ^/(metrics|slots)$ {
        allow 127.0.0.1;
        allow 10.66.0.0/24;
        deny all;
        proxy_pass http://llama_backend;
    }

    location /v1/ {
        limit_req  zone=llm_req burst=6 nodelay;
        limit_conn llm_stream 4;
        limit_req_status 429;
        limit_conn_status 429;

        proxy_pass http://llama_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;

        # CRITICAL for real-time SSE token-by-token streaming
        proxy_buffering off;
        proxy_cache off;
        proxy_request_buffering on;
        chunked_transfer_encoding on;
        tcp_nodelay on;
        add_header X-Accel-Buffering "no" always;

        # Allow long prefill / reasoning time-to-first-token without premature 504 drops
        proxy_connect_timeout 5s;
        proxy_send_timeout    300s;
        proxy_read_timeout    300s;
    }
}
```

 Notice `proxy_set_header Connection "";` paired with `proxy_http_version 1.1`: when a client disconnects mid-generation (for instance, pressing `Esc` in an IDE chat pane), Nginx propagates the TCP `FIN` cleanly to `llama-server`, which immediately halts generation on that KV slot and frees GPU cycles within milliseconds instead of burning another 1,500 tokens into a dead socket.

## Step 5: Verifying Health, Prometheus Metrics, and Slot Utilization

Reload Nginx (`sudo nginx -t && sudo systemctl reload nginx`) and verify end-to-end streaming latency, HTTP `200`/`503` readiness semantics, and Prometheus metrics:

```bash
# 1. Liveness & model-load check (returns 503 while loading GGUF, 200 {"status":"ok"} once ready)
curl -fsS https://llm.internal.whs.hk/health

# 2. Inspect real-time KV cache pressure and queue depth via built-in Prometheus exporter
curl -fsS -H "Authorization: Bearer $(sudo cat /etc/llama/api.key)" \
  http://127.0.0.1:8080/metrics | grep -E 'llamacpp:(kv_cache_usage_ratio|requests_processing|requests_deferred)'
```

Track two specific metrics in your node monitoring alerts:

- **`llamacpp:requests_deferred > 0` sustained for > 30s:** Means incoming concurrency exceeds `--parallel 4` or a client is submitting oversized contexts that fragment available KV blocks.
- **`llamacpp:kv_cache_usage_ratio > 0.92`:** Signals imminent context-full HTTP `400` rejections or cache thrashing—review our [Local Inference Failure Debugging Postmortem](/local-llms/debugging-local-llm-oom-nan-token-loops/) if prefill micro-batches begin hitting memory errors under peak 4-slot load.
