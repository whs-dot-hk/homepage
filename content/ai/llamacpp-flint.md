+++
title = "Run Flint locally with llama.cpp"
description = "Step-by-step guide from downloading a Flint-compatible llama.cpp build (b12854) on GitHub to downloading and running ggml-org/Flint-GGUF from Hugging Face."
date = 2026-11-30T00:20:00Z
updated = 2026-11-30T00:20:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/llamacpp-flint/05-terminal-llamacpp-install.png"
+++

**Flint** (`RecursiveSI/flint`) is an open-weight 39.8B Mixture-of-Experts (MoE) coding model (~2.5B active parameters per token, `49` layers with `2` dense + `47` MoE, `256` routed experts with `6` active per token plus a shared expert, and a `262K` context window) released under the Apache 2.0 license. Support for the `flint` architecture (`FlintForCausalLM`) landed in `llama.cpp` via [PR #30928](https://github.com/ggml-org/llama.cpp/pull/30928).

This walkthrough covers the full local setup from scratch (click any screenshot to zoom in):

1. Checking Flint support in `llama.cpp` (PR `#30928`) and picking a recent prebuilt release (`b12854`) on GitHub
2. Downloading, extracting, and verifying the `llama` CLI in your terminal
3. Picking a quantization on Hugging Face (`ggml-org/Flint-GGUF`)
4. Downloading and running Flint locally with `llama download`, `llama cli`, and `llama serve`

## 1. Check Flint support and download llama.cpp on GitHub

Flint requires a `llama.cpp` build that includes [PR #30928](https://github.com/ggml-org/llama.cpp/pull/30928), which added `FlintForCausalLM` tensor conversion, tokenizer handling, and adaptive expert-activation scaling.

![GitHub pull request #30928 adding Flint model support to ggml-org/llama.cpp](/media/llamacpp-flint/01-llamacpp-pr-30928.png)

Open [the b12854 release page](https://github.com/ggml-org/llama.cpp/releases/tag/b12854) (or a newer build) to grab the prebuilt archive matching your OS and accelerator (CPU, CUDA, Vulkan, ROCm, or macOS Apple Silicon).

![GitHub b12854 release page for ggml-org/llama.cpp](/media/llamacpp-flint/02-llamacpp-b12854-binaries.png)

Common binary archives in `b12854`:

- **Linux x64 (CPU)**: `llama-b12854-bin-ubuntu-x64.tar.gz` (22.5 MB)
- **Linux arm64 (CPU)**: `llama-b12854-bin-ubuntu-arm64.tar.gz` (18.3 MB)
- **Linux x64 (CUDA 12.8)**: `llama-b12854-bin-ubuntu-cuda-12.8-x64.tar.gz` (216.9 MB)
- **macOS Apple Silicon**: `llama-b12854-bin-macos-arm64.tar.gz` (16.2 MB)
- **Windows x64 (CPU)**: `llama-b12854-bin-win-cpu-x64.zip` (24.2 MB)

## 2. Download and verify llama.cpp in the terminal

Create a working folder, download the archive for your platform (the example below uses `ubuntu-arm64`; swap the filename for `ubuntu-x64` or `macos-arm64` if needed), extract it, and verify the binary version:

```bash
mkdir -p ~/ai && cd ~/ai

# Download and extract build b12854
curl -LO https://github.com/ggml-org/llama.cpp/releases/download/b12854/llama-b12854-bin-ubuntu-arm64.tar.gz
tar -xzf llama-b12854-bin-ubuntu-arm64.tar.gz && cd llama-b12854

# Verify the installation
./llama version
./llama --help
```

Running `./llama version` prints `version: 1.1.0-dev (build 12854, commit 9fcc40d3d)`, and `./llama --help` lists the unified subcommands (`serve`, `cli`, `download`, `version`).

![Terminal screenshot showing curl download, tar extraction, llama version, and llama --help output](/media/llamacpp-flint/05-terminal-llamacpp-install.png)

## 3. Pick a quantization of Flint-GGUF on Hugging Face

Next, open [ggml-org/Flint-GGUF](https://huggingface.co/ggml-org/Flint-GGUF) on Hugging Face. The model card shows the architecture (`flint`, 40B params), hardware compatibility estimates, and the quick-start command (`llama serve -hf ggml-org/Flint-GGUF`).

![Hugging Face model card for ggml-org/Flint-GGUF](/media/llamacpp-flint/03-flint-model-card.png)

Switch to the **Files and versions** tab to inspect the available `.gguf` files and sizes. Since Flint is a text-only model, there is no `mmproj` vision sidecar to download.

| Quant | File | Size | Notes |
| --- | --- | --- | --- |
| **Q4_K_M** | `Flint-Q4_K_M.gguf` | 23.4 GB | 4-bit experts with non-expert tensors (embeddings, attention, shared expert) kept at Q8_0 |
| **Q8_0** | `Flint-Q8_0.gguf` | 42.4 GB | Near-lossless 8-bit weights |
| **BF16** | `Flint-BF16.gguf` | 79.6 GB | Full 16-bit precision |

![Hugging Face Files and versions tab listing Flint GGUF files](/media/llamacpp-flint/04-flint-files.png)

## 4. Download and run Flint from the terminal

Use `./llama download -hf` to pull the `Q4_K_M` quant into your local cache, then run a prompt in the CLI or start the local OpenAI-compatible API server and web UI. Recursive recommends sampling parameters of `temp = 1.0`, `top_p = 0.95`, and `top_k = 20`:

```bash
# Download the Q4_K_M quant (or :Q8_0 / :BF16)
./llama download -hf ggml-org/Flint-GGUF:Q4_K_M

# Run a one-off prompt in the terminal
./llama cli -hf ggml-org/Flint-GGUF:Q4_K_M --temp 1.0 --top-p 0.95 --top-k 20 \
  -p "Write a concise Python function to check if a string is a palindrome."

# Or start the local HTTP server and Llama Chat web UI on port 8080
./llama serve -hf ggml-org/Flint-GGUF:Q4_K_M --port 8080
```

![Terminal screenshot downloading Flint-Q4_K_M.gguf and running llama cli and llama serve](/media/llamacpp-flint/06-terminal-flint-download-run.png)

Once `llama serve` reports `Web UI ready at http://127.0.0.1:8080`, open that URL in your browser to chat with Flint locally or point any OpenAI-compatible coding client at `http://127.0.0.1:8080/v1`.
