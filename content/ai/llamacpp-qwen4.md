+++
title = "Run Qwen 4 locally with llama.cpp"
description = "Step-by-step guide from downloading a Qwen4-compatible llama.cpp build (b12977) on GitHub to downloading and running ggml-org/Qwen4-35B-A3B-GGUF with MTP speculative decoding and vision support."
date = 2026-12-07T06:40:00Z
updated = 2026-12-07T06:40:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/llamacpp-qwen4/05-terminal-llamacpp-install.png"
+++

**Qwen 4** (`Qwen/Qwen4-35B-A3B`) is an open-weight, natively multimodal Mixture-of-Experts (MoE) model released under the Apache 2.0 license. It combines a `35B` MoE backbone (~`3B` active parameters per token across `256` routed experts plus `1` shared expert per layer, and `1` Multi-Token Prediction layer) with a `20B` Per-Layer Embedding (PLE) n-gram table (`56B` total parameters). Native support for the `qwen4exp` (`qwen4_moe`) architecture landed in `llama.cpp` via [PR #33626](https://github.com/ggml-org/llama.cpp/pull/33626).

This walkthrough covers the full local setup from scratch (click any screenshot to zoom in):

1. Checking Qwen 4 support in `llama.cpp` (PR `#33626`) and picking a recent prebuilt release (`b12977`) on GitHub
2. Downloading, extracting, and verifying the `llama` CLI in your terminal
3. Picking a quantization, vision projector (`mmproj`), and MTP sidecar on Hugging Face (`ggml-org/Qwen4-35B-A3B-GGUF`)
4. Downloading and running Qwen 4 locally with `llama download`, `llama cli`, and `llama serve`

## 1. Check Qwen 4 support and download llama.cpp on GitHub

Qwen 4 requires a `llama.cpp` build that includes [PR #33626](https://github.com/ggml-org/llama.cpp/pull/33626) (`model: qwen4`), which added `qwen4exp` model and conversion support, the `Qwen4-35B-A3B.jinja` chat template, `<think></think>` reasoning and tool-call parsing, and PLE/MTP handling.

![GitHub pull request #33626 adding Qwen4 model support to ggml-org/llama.cpp](/media/llamacpp-qwen4/01-llamacpp-pr-33626.png)

Open [the b12977 release page](https://github.com/ggml-org/llama.cpp/releases/tag/b12977) (linked from `v1.1.1`, or grab a newer build) to download the prebuilt archive matching your OS and accelerator (CPU, CUDA, ROCm, Vulkan, or macOS Apple Silicon).

![GitHub b12977 release assets for ggml-org/llama.cpp](/media/llamacpp-qwen4/02-llamacpp-b12977-binaries.png)

Common binary archives in `b12977`:

- **Linux x64 (CPU)**: `llama-b12977-bin-ubuntu-x64.tar.gz` (22.7 MB)
- **Linux arm64 (CPU)**: `llama-b12977-bin-ubuntu-arm64.tar.gz` (18.4 MB)
- **Linux x64 (CUDA 12.8 / 13.5)**: `llama-b12977-bin-ubuntu-cuda-12.8-x64.tar.gz` (219 MB) / `llama-b12977-bin-ubuntu-cuda-13.5-x64.tar.gz` (223 MB)
- **macOS Apple Silicon**: `llama-b12977-bin-macos-arm64.tar.gz` (16.3 MB)
- **Windows x64 (CPU)**: `llama-b12977-bin-win-cpu-x64.zip` (24.4 MB)

## 2. Download and verify llama.cpp in the terminal

Create a working folder, download the archive for your platform (the example below uses `ubuntu-arm64`; swap the filename for `ubuntu-x64`, `ubuntu-cuda-12.8-x64`, or `macos-arm64` as needed), extract it, and verify the binary version:

```bash
mkdir -p ~/ai && cd ~/ai

# Download and extract build b12977
curl -LO https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-ubuntu-arm64.tar.gz
tar -xzf llama-b12977-bin-ubuntu-arm64.tar.gz && cd llama-b12977

# Verify the installation
./llama version
./llama --help
```

Running `./llama version` prints `version: 1.1.1 (build 12977, commit 1579b02)`, and `./llama --help` lists the unified subcommands (`serve`, `cli`, `download`, `version`).

![Terminal screenshot showing curl download, tar extraction, llama version, and llama --help output](/media/llamacpp-qwen4/05-terminal-llamacpp-install.png)

## 3. Pick a quantization of Qwen4-35B-A3B-GGUF on Hugging Face

Next, open [ggml-org/Qwen4-35B-A3B-GGUF](https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF) on Hugging Face. The model card highlights a few key details about how this quant set is built:

- **Lazy-loaded PLE n-gram table**: The `20B` PLE n-gram table is quantized at `IQ4_NL` and lazy-loaded from disk under the default `--lazy-mode auto`, so it does not stay resident in RAM or VRAM.
- **High-precision non-expert tensors**: Embeddings, attention, shared experts, and PLE layers are kept at `Q8_0`, with hyper-connections at `BF16`.
- **Multimodal + MTP**: Includes a `Q8_0` vision projector (`mmproj`) and Multi-Token Prediction (`mtp`) sidecars for speculative decoding.

![Hugging Face model card notes for ggml-org/Qwen4-35B-A3B-GGUF](/media/llamacpp-qwen4/03-qwen4-model-card.png)

Switch to the **Files** tab to inspect the split `.gguf` shards, vision projector, and MTP sidecar files:

| Variant / Component | Files | Total Size | Notes |
| --- | --- | --- | --- |
| **Q2_K** (imatrix) | `Qwen4-35B-A3B-Q2_K-00001..00003.gguf` | ~27.9 GB | Gate/up experts at `Q2_K` (imatrix-calibrated); down experts at `Q4_K` |
| **Q4_K_M** | `Qwen4-35B-A3B-Q4_K_M-00001..00003.gguf` | ~32.9 GB | Recommended balanced 4-bit quant (`10.9 MB` + `28 GB` + `4.9 GB`) |
| **Q8_0** | `Qwen4-35B-A3B-Q8_0-00001..00003.gguf` | ~49.0 GB | Near-lossless 8-bit weights (`10.9 MB` + `42.6 GB` + `6.37 GB`) |
| **Vision (`mmproj`)** | `mmproj-Qwen4-35B-A3B-Q8_0.gguf` | 614 MB | Multimodal image/vision encoder projector |
| **MTP sidecar** | `mtp-Qwen4-35B-A3B-Q4_0.gguf` / `Q8_0` / `BF16` | 1.09–3.76 GB | Optional Multi-Token Prediction draft weights for speculative decoding |

![Hugging Face Files tab listing Qwen4-35B-A3B-GGUF shards](/media/llamacpp-qwen4/04-qwen4-files.png)

## 4. Download and run Qwen 4 from the terminal

Use `./llama download -hf` to pull the `Q4_K_M` shards into your local cache, then run a prompt in the CLI or start the local HTTP server with MTP speculative decoding enabled:

```bash
# Download the Q4_K_M quant (or :Q2_K / :Q8_0)
./llama download -hf ggml-org/Qwen4-35B-A3B-GGUF:Q4_K_M

# Run a one-off prompt in the terminal
./llama cli -hf ggml-org/Qwen4-35B-A3B-GGUF:Q4_K_M --temp 0.7 --top-p 0.8 --top-k 20 \
  -p "Explain in two sentences why Qwen4 stays fast despite 56B total parameters."

# Or start the local HTTP server and Llama Chat web UI with MTP speculative decoding
./llama serve -hf ggml-org/Qwen4-35B-A3B-GGUF:Q4_K_M --spec-type draft-mtp --spec-draft-n-max 3 --port 8080
```

![Terminal screenshot downloading Qwen4-35B-A3B-Q4_K_M and running llama cli and llama serve](/media/llamacpp-qwen4/06-terminal-qwen4-download-run.png)

Once `llama serve` reports `Web UI ready at http://127.0.0.1:8080`, open that URL in your browser to chat with Qwen 4 locally (including image inputs when `mmproj` is loaded) or point any OpenAI-compatible client at `http://127.0.0.1:8080/v1`.
