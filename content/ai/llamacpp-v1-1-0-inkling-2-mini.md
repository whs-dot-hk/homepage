+++
title = "Run Inkling 2 Mini locally with llama.cpp v1.1.0"
description = "Step-by-step guide from downloading llama.cpp v1.1.0 (build b12774) on GitHub to downloading and running ggml-org/Inkling-2-Mini-GGUF from Hugging Face."
date = 2026-11-29T02:35:00Z
updated = 2026-11-29T02:35:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/llamacpp-inkling-2-mini/05-terminal-llamacpp-install.png"
+++

`llama.cpp` **v1.1.0** adds native support for the **Inkling 2** family—including **Inkling 2 Mini**, a 26B looped Mixture-of-Experts (MoE) vision-language model (`128` experts, `8` active per token, `24` layers where layers `6–17` loop 3 times per token).

This walkthrough covers the full local setup from scratch (click any screenshot to zoom in):

1. Locating the `llama.cpp` **v1.1.0** release and its prebuilt **b12774** binaries on GitHub
2. Downloading, extracting, and verifying the `llama` CLI in your terminal
3. Picking a quantization on Hugging Face (`ggml-org/Inkling-2-Mini-GGUF`)
4. Downloading and running the model locally with `llama download`, `llama serve`, and `llama cli`

## 1. Check the llama.cpp v1.1.0 release on GitHub

Open the [llama.cpp v1.1.0 release page](https://github.com/ggml-org/llama.cpp/releases/tag/v1.1.0). The release notes highlight Inkling 2 support, `ggml` v1.1.1, and the redesigned Llama Chat web UI.

![GitHub release page for ggml-org/llama.cpp v1.1.0](/media/llamacpp-inkling-2-mini/01-llamacpp-v1.1.0-release.png)

In the **Assets** section of `v1.1.0`, `nightly-tag.txt` points to the corresponding prebuilt binary release **`b12774`**. Open [the b12774 release page](https://github.com/ggml-org/llama.cpp/releases/tag/b12774) to pick the archive that matches your OS and accelerator (CPU, CUDA, Vulkan, ROCm, or macOS Apple Silicon).

![GitHub b12774 prebuilt binary downloads for macOS, Linux, and Windows](/media/llamacpp-inkling-2-mini/02-llamacpp-b12774-binaries.png)

Common binary archives in `b12774`:

- **Linux x64 (CPU)**: `llama-b12774-bin-ubuntu-x64.tar.gz` (22.4 MB)
- **Linux arm64 (CPU)**: `llama-b12774-bin-ubuntu-arm64.tar.gz` (18.1 MB)
- **Linux x64 (CUDA 12.8)**: `llama-b12774-bin-ubuntu-cuda-12.8-x64.tar.gz` (210.1 MB)
- **macOS Apple Silicon**: `llama-b12774-bin-macos-arm64.tar.gz` (16.1 MB)
- **Windows x64 (CPU)**: `llama-b12774-bin-win-cpu-x64.zip` (24.1 MB)

## 2. Download and verify llama.cpp in the terminal

Create a working folder, download the archive for your platform (the example below uses `ubuntu-arm64`; swap the filename for `ubuntu-x64` or `macos-arm64` if needed), extract it, and verify the binary version:

```bash
mkdir -p ~/ai && cd ~/ai

# Confirm the build tag linked from v1.1.0
curl -sL https://github.com/ggml-org/llama.cpp/releases/download/v1.1.0/nightly-tag.txt

# Download and extract build b12774
curl -LO https://github.com/ggml-org/llama.cpp/releases/download/b12774/llama-b12774-bin-ubuntu-arm64.tar.gz
tar -xzf llama-b12774-bin-ubuntu-arm64.tar.gz && cd llama-b12774

# Verify the installation
./llama version
./llama --help
```

Running `./llama version` prints `version: 1.1.0-dev (build 12774, commit 171527522)`, and `./llama --help` lists the unified subcommands (`serve`, `cli`, `download`, `version`).

![Terminal screenshot showing curl download, tar extraction, llama version, and llama --help output](/media/llamacpp-inkling-2-mini/05-terminal-llamacpp-install.png)

## 3. Pick a quantization of Inkling-2-Mini-GGUF on Hugging Face

Next, open [ggml-org/Inkling-2-Mini-GGUF](https://huggingface.co/ggml-org/Inkling-2-Mini-GGUF) on Hugging Face. The model card shows the architecture (`inkling2_loop`, 26B parameters), the quick-start command (`llama serve -hf ggml-org/Inkling-2-Mini-GGUF:NVFP4`), and the available quantizations.

![Hugging Face model card for ggml-org/Inkling-2-Mini-GGUF](/media/llamacpp-inkling-2-mini/03-inkling-2-mini-model-card.png)

Switch to the **Files and versions** tab to inspect the individual `.gguf` files and sizes:

| Quant | File | Size | Notes |
| --- | --- | --- | --- |
| **NVFP4** | `Inkling-2-Mini-NVFP4.gguf` | 17.6 GB | Preserves original NVFP4 experts in layers 0–19; rest at Q8_0 |
| **IQ4_NL** | `Inkling-2-Mini-IQ4_NL.gguf` | 17.6 GB | imatrix-calibrated 4-bit experts; good general CPU/GPU choice |
| **Q8_0** | `Inkling-2-Mini-Q8_0.gguf` | 27.8 GB | Near-lossless 8-bit weights |
| **BF16** | `Inkling-2-Mini-BF16.gguf` | 52.2 GB | Full 16-bit precision |
| **mmproj** | `mmproj-Inkling-2-Mini-Q8_0.gguf` | 346 MB | Vision encoder (downloaded automatically with `--mmproj-auto`) |

![Hugging Face Files and versions tab listing Inkling-2-Mini GGUF and mmproj files](/media/llamacpp-inkling-2-mini/04-inkling-2-mini-files.png)

## 4. Download and run the model from the terminal

Use `./llama download -hf` to pull both the GGUF weights and the matching `mmproj` vision projector into your local cache, then launch the built-in web UI / OpenAI-compatible API server or run a one-off prompt in the CLI:

```bash
# Download the IQ4_NL quant (or :NVFP4 / :Q8_0) plus the mmproj vision file
./llama download -hf ggml-org/Inkling-2-Mini-GGUF:IQ4_NL

# Start the local HTTP server and Llama Chat web UI on port 8080
./llama serve -hf ggml-org/Inkling-2-Mini-GGUF:IQ4_NL --port 8080

# Or run a prompt directly in the terminal
./llama cli -hf ggml-org/Inkling-2-Mini-GGUF:IQ4_NL -p "Summarize local GGUF inference in one sentence."
```

> If you only need text generation and want to skip downloading the 346 MB vision projector, pass `--no-mmproj` to `llama download`, `llama serve`, or `llama cli`.

![Terminal screenshot downloading Inkling-2-Mini-IQ4_NL.gguf and starting llama serve and llama cli](/media/llamacpp-inkling-2-mini/06-terminal-inkling-download-run.png)

Once `llama serve` reports `Web UI ready at http://127.0.0.1:8080`, open that URL in your browser to chat with Inkling 2 Mini locally or point any OpenAI-compatible client at `http://127.0.0.1:8080/v1`.
