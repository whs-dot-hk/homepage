+++
title = "Run Ideogram 4.6 dev locally with stable-diffusion.cpp"
description = "Step-by-step guide from downloading stable-diffusion.cpp (master-1218-1f84309) on GitHub to running Ideogram 4.6 dev locally with GGUF, INT8 ConvRot, or FP8 weights for text-to-image generation and reference-image editing."
date = 2026-12-10T05:30:00Z
updated = 2026-12-10T05:30:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/sdcpp-ideogram-4-6-dev/04-ideogram-46-dev-model-card.png"
+++

**Ideogram 4.6 dev** (`ideogram-ai/Ideogram-4.6-dev`) is the latest open-weight release in the Ideogram 4 family, adding reference-image editing (`--ref-image`) alongside text-to-image generation while running at **CFG scale 1** without a separate unconditional transformer. Through [`leejet/stable-diffusion.cpp`](https://github.com/leejet/stable-diffusion.cpp), you can run it locally in pure C/C++ without Python using quantized GGUF weights from [`leejet/Ideogram-4.6-dev-GGUF`](https://huggingface.co/leejet/Ideogram-4.6-dev-GGUF), INT8 ConvRot/BF16 weights from [`ideogram-ai/Ideogram-4.6-dev-Comfy`](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy), or sharded FP8 weights from [`ideogram-ai/Ideogram-4.6-dev-fp8`](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-fp8).

This walkthrough covers the full local setup from scratch (click any screenshot to zoom in):

1. Exploring `leejet/stable-diffusion.cpp` and picking a prebuilt release (`master-1218-1f84309`) on GitHub
2. Downloading, extracting, and verifying `sd-cli` in your terminal
3. Checking the Ideogram 4.6 dev component requirements (`--diffusion-model`, `--llm`, and `--vae`)
4. Picking GGUF, INT8 ConvRot, or FP8 weights on Hugging Face
5. Running text-to-image generation and reference-image editing locally with `sd-cli`

## 1. Grab stable-diffusion.cpp on GitHub

Start at the [`leejet/stable-diffusion.cpp`](https://github.com/leejet/stable-diffusion.cpp) repository, which provides pure C/C++ inference built on `ggml` for image and video diffusion models including Ideogram 4 and Ideogram 4.6 dev.

![GitHub repository page for leejet/stable-diffusion.cpp](/media/sdcpp-ideogram-4-6-dev/01-sdcpp-repo.png)

Open [the `master-1218-1f84309` release page](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1218-1f84309) (or the latest release) to download the prebuilt archive matching your OS and GPU backend (CPU, Vulkan, CUDA 12, ROCm, or macOS Apple Silicon).

![GitHub release page for master-1218-1f84309 in leejet/stable-diffusion.cpp](/media/sdcpp-ideogram-4-6-dev/02-sdcpp-releases.png)

Common binary archives in `master-1218-1f84309`:

- **Linux x64 (CPU)**: `sd-master-1f84309-bin-Linux-Ubuntu-24.04-x86_64.zip` (33.6 MB)
- **Linux x64 (Vulkan)**: `sd-master-1f84309-bin-Linux-Ubuntu-24.04-x86_64-vulkan.zip` (43.7 MB)
- **Linux x64 (ROCm)**: `sd-master-1f84309-bin-Linux-Ubuntu-24.04-x86_64-rocm-10.1.0.zip` (323.9 MB)
- **macOS Apple Silicon**: `sd-master-1f84309-bin-Darwin-macOS-26.7.2-arm64.zip` (46.2 MB)
- **Windows x64 (CUDA 12)**: `sd-master-1f84309-bin-win-cuda12-x64.zip` (421.3 MB)
- **Windows x64 (Vulkan)**: `sd-master-1f84309-bin-win-vulkan-x64.zip` (31.1 MB)

## 2. Download and verify sd-cli in the terminal

Create a working folder, download and unzip the archive for your platform (swap the filename for `vulkan`, `cuda12`, or `arm64` as needed), and verify `sd-cli` and `sd-server`:

```bash
mkdir -p ~/ai/sdcpp && cd ~/ai/sdcpp

# Download and extract build master-1218-1f84309
curl -LO https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1218-1f84309/sd-master-1f84309-bin-Linux-Ubuntu-24.04-x86_64.zip
unzip -q sd-master-1f84309-bin-Linux-Ubuntu-24.04-x86_64.zip

# Verify the binaries and CLI options
ls -lh sd-cli sd-server
./sd-cli -h | head -n 10
```

![Terminal showing curl download, unzip, and sd-cli -h options](/media/sdcpp-ideogram-4-6-dev/07-terminal-sdcpp-install.png)

## 3. Review the Ideogram 4.6 dev component layout

Before downloading weights, check [the official Ideogram 4 & 4.6 dev documentation](https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/ideogram4.md#ideogram-46-dev) in the repository. Unlike Ideogram 4.0—which requires a separate `--uncond-diffusion-model` for CFG—**Ideogram 4.6 dev runs at CFG scale 1** and only needs three model files:

- `--diffusion-model`: Ideogram 4.6 dev transformer in **GGUF** (`leejet/Ideogram-4.6-dev-GGUF`), **INT8 ConvRot** / **BF16** (`ideogram-ai/Ideogram-4.6-dev-Comfy`), or **FP8** (`ideogram-ai/Ideogram-4.6-dev-fp8`). For sharded safetensors, pass the `.safetensors.index.json` file and keep all shards beside it.
- `--llm`: `Qwen3-VL-8B-Instruct` text encoder (`unsloth/Qwen3-VL-8B-Instruct-GGUF`, or `text_encoders/qwen3vl_8b_int8_convrot.safetensors` from `Ideogram-4.6-dev-Comfy`).
- `--vae`: FLUX.2 VAE (`ae.safetensors` from [`black-forest-labs/FLUX.2-dev`](https://huggingface.co/black-forest-labs/FLUX.2-dev/tree/main), or `vae/diffusion_pytorch_model.safetensors` from the 4.6 model repository).

> Note: Accept the **Ideogram Non-Commercial Model Agreement** on Hugging Face before downloading the official `ideogram-ai` weights or `FLUX.2-dev` VAE. Official NF4 checkpoints are unsupported.

![GitHub documentation page for Ideogram 4.6 dev in leejet/stable-diffusion.cpp](/media/sdcpp-ideogram-4-6-dev/03-sdcpp-ideogram4-docs.png)

## 4. Pick GGUF, INT8 ConvRot, or FP8 weights on Hugging Face

Open [`leejet/Ideogram-4.6-dev-GGUF`](https://huggingface.co/leejet/Ideogram-4.6-dev-GGUF) on Hugging Face for ready-to-run GGUF quantizations of the 9B-parameter Ideogram 4.6 dev diffusion transformer.

![Hugging Face model card for leejet/Ideogram-4.6-dev-GGUF](/media/sdcpp-ideogram-4-6-dev/04-ideogram-46-dev-model-card.png)

Switch to **Files and versions** to choose between `Q4_K_M` (5.41 GiB) and `Q8_0` (9.44 GiB), or grab the official Comfy-packaged INT8 ConvRot / BF16 single-file checkpoints from [`ideogram-ai/Ideogram-4.6-dev-Comfy`](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/tree/main):

| Component | Repository | File | Size | Notes |
| --- | --- | --- | --- | --- |
| **DiT (GGUF Q4_K_M)** | `leejet/Ideogram-4.6-dev-GGUF` | `ideogram_4.6-Q4_K_M.gguf` | 5.41 GiB | Smallest GGUF for lower VRAM |
| **DiT (GGUF Q8_0)** | `leejet/Ideogram-4.6-dev-GGUF` | `ideogram_4.6-Q8_0.gguf` | 9.44 GiB | Near-lossless GGUF quantization |
| **DiT (INT8 ConvRot)** | `ideogram-ai/Ideogram-4.6-dev-Comfy` | `diffusion_models/ideogram_4.6_int8_convrot.safetensors` | 8.93 GiB | Official INT8 ConvRot checkpoint |
| **DiT (BF16)** | `ideogram-ai/Ideogram-4.6-dev-Comfy` | `diffusion_models/ideogram_4.6_bf16.safetensors` | 17.29 GiB | Full BF16 single-file checkpoint |
| **DiT (FP8 Sharded)** | `ideogram-ai/Ideogram-4.6-dev-fp8` | `transformer/diffusion_pytorch_model.safetensors.index.json` | 8.66 GiB | Pass `.index.json` with both shards beside it |
| **Text Encoder (GGUF)** | `unsloth/Qwen3-VL-8B-Instruct-GGUF` | `Qwen3-VL-8B-Instruct-Q4_K_M.gguf` / `Q8_0` | 4.68 GiB / 8.11 GiB | Shared `Qwen3-VL-8B-Instruct` encoder |
| **VAE (FLUX.2-dev)** | `black-forest-labs/FLUX.2-dev` | `ae.safetensors` | 320.6 MiB | Or `vae/diffusion_pytorch_model.safetensors` (160.3 MiB) |

![Hugging Face Files and versions tab for leejet/Ideogram-4.6-dev-GGUF](/media/sdcpp-ideogram-4-6-dev/05-ideogram-46-dev-files.png)

![Hugging Face Files and versions tab for ideogram-ai/Ideogram-4.6-dev-Comfy](/media/sdcpp-ideogram-4-6-dev/06-ideogram-46-dev-comfy-files.png)

## 5. Download weights and run text-to-image or editing

Use the Hugging Face CLI (`hf download`) to pull the diffusion model, `Qwen3-VL-8B-Instruct` text encoder, and FLUX.2 VAE, then run `sd-cli`. Ideogram 4.6 dev defaults to **12 Euler steps**, the `logit_normal` scheduler, and **CFG scale 1**:

```bash
mkdir -p models/diffusion_models models/text_encoders models/vae

# Download the Q4_K_M GGUF diffusion model
hf download leejet/Ideogram-4.6-dev-GGUF \
  ideogram_4.6-Q4_K_M.gguf \
  --local-dir models/diffusion_models

# Download the Qwen3-VL-8B-Instruct text encoder
hf download unsloth/Qwen3-VL-8B-Instruct-GGUF \
  Qwen3-VL-8B-Instruct-Q4_K_M.gguf \
  --local-dir models/text_encoders

# Download the FLUX.2-dev VAE
hf download black-forest-labs/FLUX.2-dev \
  ae.safetensors \
  --local-dir models/vae

# Generate a 1024x1024 image in 12 steps
./sd-cli \
  --diffusion-model models/diffusion_models/ideogram_4.6-Q4_K_M.gguf \
  --llm models/text_encoders/Qwen3-VL-8B-Instruct-Q4_K_M.gguf \
  --vae models/vae/ae.safetensors \
  -p 'A ginger cat in a tiny wizard hat reading a spellbook' \
  --steps 12 -W 1024 -H 1024 --offload-to-cpu -s 42 -o ideogram4-6.png
```

To edit an existing image, pass `--ref-image` (repeat `--ref-image` to supply multiple reference images), describe the edit in `-p`, and choose a new output filename:

```bash
./sd-cli \
  --diffusion-model models/diffusion_models/ideogram_4.6-Q4_K_M.gguf \
  --llm models/text_encoders/Qwen3-VL-8B-Instruct-Q4_K_M.gguf \
  --vae models/vae/ae.safetensors \
  --ref-image ideogram4-6.png \
  -p 'Change the wizard hat to deep emerald green with gold stars' \
  --steps 12 -W 1024 -H 1024 --offload-to-cpu -s 42 -o ideogram4-6-edit.png
```

![Terminal showing hf download and sd-cli commands for Ideogram 4.6 dev text-to-image and editing](/media/sdcpp-ideogram-4-6-dev/08-terminal-ideogram-46-dev-run.png)

### Notes and limitations

- **Defaults**: 12 Euler steps with the `logit_normal` scheduler and CFG scale `1` (one conditional prediction per step). Override with `--steps` and `--cfg-scale` if needed.
- **Resolution & aspect ratio**: Width and height must be divisible by `16`, with each side between `256` and `8192` pixels, a maximum total area of `4096 × 4096` pixels, and an aspect ratio up to `6:1`.
- **Reference images**: CLI `--ref-image` inputs are resized to multiples of `32` on each side, with a combined reference budget of `20,480` tokens (one token per `32 × 32` pixels).
- **Prompts & unsupported features**: Accepts both natural-language prompts and structured JSON captions directly; official Magic Prompt and Snapback features are not available in `stable-diffusion.cpp`, and official NF4 checkpoints are unsupported.

