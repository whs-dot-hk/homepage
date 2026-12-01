+++
title = "Run MiniMax-H3-Image locally with stable-diffusion.cpp"
description = "Step-by-step guide from downloading stable-diffusion.cpp (master-1158-b3319c0) on GitHub to downloading and running MiniMax-H3-Image with GGUF or safetensors weights."
date = 2026-11-30T06:20:00Z
updated = 2026-11-30T06:20:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/sdcpp-minimax-h3-image/06-terminal-sdcpp-install.png"
+++

**MiniMax-H3-Image** (`MiniMaxAI/MiniMax-H3-Image`) is a 6-step distilled diffusion transformer that handles both text-to-image generation and multi-reference image editing (up to 16 reference images) at resolutions up to 4K. Through [`leejet/stable-diffusion.cpp`](https://github.com/leejet/stable-diffusion.cpp), you can run it locally in pure C/C++ without Python using quantized GGUF weights from [`Hearthscale/MiniMax-H3-Image-GGUF`](https://huggingface.co/Hearthscale/MiniMax-H3-Image-GGUF) or safetensors weights from [`Comfy-Org/MiniMax-H3-Image`](https://huggingface.co/Comfy-Org/MiniMax-H3-Image).

This walkthrough covers the full local setup from scratch (click any screenshot to zoom in):

1. Exploring `leejet/stable-diffusion.cpp` and picking a prebuilt release (`master-1158-b3319c0`) on GitHub
2. Downloading, extracting, and verifying `sd-cli` in your terminal
3. Checking the MiniMax-H3-Image component requirements (`diffusion-model`, `llm`, and `vae`)
4. Picking GGUF or safetensors weights on Hugging Face
5. Downloading the weights and running text-to-image or reference-image editing locally with `sd-cli`

## 1. Grab stable-diffusion.cpp on GitHub

Start at the [`leejet/stable-diffusion.cpp`](https://github.com/leejet/stable-diffusion.cpp) repository, which provides pure C/C++ inference built on `ggml` for image and video diffusion models including MiniMax-H3-Image.

![GitHub repository page for leejet/stable-diffusion.cpp](/media/sdcpp-minimax-h3-image/01-sdcpp-repo.png)

Open [the `master-1158-b3319c0` release page](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1158-b3319c0) (or the latest release) to download the prebuilt archive matching your OS and GPU backend (CPU, Vulkan, CUDA 12, ROCm, or macOS Apple Silicon).

![GitHub release page for master-1158-b3319c0 in leejet/stable-diffusion.cpp](/media/sdcpp-minimax-h3-image/02-sdcpp-releases.png)

Common binary archives in `master-1158-b3319c0`:

- **Linux x64 (CPU)**: `sd-master-b3319c0-bin-Linux-Ubuntu-26.04-x86_64.zip` (29.5 MB)
- **Linux x64 (Vulkan)**: `sd-master-b3319c0-bin-Linux-Ubuntu-26.04-x86_64-vulkan.zip` (42.1 MB)
- **Linux x64 (ROCm)**: `sd-master-b3319c0-bin-Linux-Ubuntu-24.04-x86_64-rocm-10.1.0.zip` (317.4 MB)
- **macOS Apple Silicon**: `sd-master-b3319c0-bin-Darwin-macOS-26.7.2-arm64.zip` (38.1 MB)
- **Windows x64 (CUDA 12)**: `sd-master-b3319c0-bin-win-cuda12-x64.zip` (408.3 MB)
- **Windows x64 (Vulkan)**: `sd-master-b3319c0-bin-win-vulkan-x64.zip` (29.7 MB)

## 2. Download and verify sd-cli in the terminal

Create a working folder, download and unzip the archive for your platform (swap the filename for `vulkan`, `cuda12`, or `arm64` as needed), and verify `sd-cli` and `sd-server`:

```bash
mkdir -p ~/ai/sdcpp && cd ~/ai/sdcpp

# Download and extract build master-1158-b3319c0
curl -LO https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1158-b3319c0/sd-master-b3319c0-bin-Linux-Ubuntu-26.04-x86_64.zip
unzip -q sd-master-b3319c0-bin-Linux-Ubuntu-26.04-x86_64.zip

# Verify the binaries and CLI options
ls -lh sd-cli sd-server
./sd-cli -h | head -n 14
```

![Terminal screenshot showing curl download, unzip, and sd-cli -h output](/media/sdcpp-minimax-h3-image/06-terminal-sdcpp-install.png)

## 3. Review the MiniMax-H3-Image component layout

Before downloading weights, check [the official MiniMax-H3-Image documentation](https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3_image.md) in the repository. MiniMax-H3-Image expects three separate model files passed to `sd-cli`:

- `--diffusion-model`: MiniMax-H3-Image pruned diffusion transformer (with six-step PDD output heads included)
- `--llm`: MiniMax-H3 `Qwen3-VL-32B` text encoder (`qwen3vl_32b_minimax_h3-Q4_K_M.gguf` from `leejet/MiniMax-H3-GGUF`, or a smaller `P-H3-Image` / `ClipProj` Qwen3-VL-4B/8B encoder)
- `--vae`: MiniMax-H3-Image VAE (`minimax_h3_image_vae_fp16.safetensors`)

> Note: Use the dedicated **MiniMax-H3-Image VAE**—the MiniMax-H3 video VAE and P-H3-Image VAE are incompatible, and no `--audio-vae` is needed.

![GitHub documentation page for MiniMax-H3-Image in leejet/stable-diffusion.cpp](/media/sdcpp-minimax-h3-image/03-sdcpp-minimax-h3-image-docs.png)

## 4. Pick GGUF or safetensors weights on Hugging Face

Open [`Hearthscale/MiniMax-H3-Image-GGUF`](https://huggingface.co/Hearthscale/MiniMax-H3-Image-GGUF) on Hugging Face for quantized GGUF builds of the pruned MiniMax-H3-Image diffusion transformer (compatible with `stable-diffusion.cpp` from `master-1088` onward).

![Hugging Face model card for Hearthscale/MiniMax-H3-Image-GGUF](/media/sdcpp-minimax-h3-image/04-minimax-h3-image-model-card.png)

Switch to the **Files and versions** tab to pick the quantization that fits your VRAM/RAM budget, and pair it with the `Qwen3-VL-32B` text encoder from [`leejet/MiniMax-H3-GGUF`](https://huggingface.co/leejet/MiniMax-H3-GGUF) and the image VAE from [`Comfy-Org/MiniMax-H3-Image`](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/tree/main/vae).

| Component | File | Size | Notes |
| --- | --- | --- | --- |
| **DiT (Pruned Q3_K_M)** | `minimax_h3_image_pruned-Q3_K_M.gguf` | 8.77 GB | Smallest GGUF quantization for tight VRAM |
| **DiT (Pruned Q4_K_M)** | `minimax_h3_image_pruned-Q4_K_M.gguf` | 11.4 GB | Recommended quality/size balance |
| **DiT (Pruned Q5_K_M / Q8_0)** | `minimax_h3_image_pruned-Q5_K_M.gguf` / `Q8_0` | 13.9 GB / 21.4 GB | Higher-precision GGUF variants |
| **Text Encoder (Q2_K_M / Q4_K_M)** | `qwen3vl_32b_minimax_h3-Q2_K_M.gguf` / `Q4_K_M` | 13.1 GB / 18.2 GB | Reused MiniMax-H3 Qwen3-VL-32B encoder |
| **Image VAE (FP16)** | `vae/minimax_h3_image_vae_fp16.safetensors` | 1.17 GB | Dedicated MiniMax-H3-Image VAE |

![Hugging Face Files and versions tab listing MiniMax-H3-Image GGUF files](/media/sdcpp-minimax-h3-image/05-minimax-h3-image-files.png)

## 5. Download weights and generate images

Use the Hugging Face CLI (`hf download`) to pull the diffusion model from `Hearthscale/MiniMax-H3-Image-GGUF`, the text encoder from `leejet/MiniMax-H3-GGUF`, and the VAE from `Comfy-Org/MiniMax-H3-Image`, then run `sd-cli` with `--steps 6`, `--cfg-scale 1.0`, and `--sigmas minimax-h3-image`:

```bash
mkdir -p models/diffusion_models models/text_encoders models/vae

# Download the pruned Q4_K_M diffusion transformer
hf download Hearthscale/MiniMax-H3-Image-GGUF \
  minimax_h3_image_pruned-Q4_K_M.gguf \
  --local-dir models/diffusion_models

# Download the MiniMax-H3 Qwen3-VL-32B text encoder
hf download leejet/MiniMax-H3-GGUF \
  qwen3vl_32b_minimax_h3-Q4_K_M.gguf \
  --local-dir models/text_encoders

# Download the MiniMax-H3-Image VAE
hf download Comfy-Org/MiniMax-H3-Image \
  vae/minimax_h3_image_vae_fp16.safetensors \
  --local-dir models

# Generate a 1024x1024 image in 6 steps
./sd-cli \
  --diffusion-model models/diffusion_models/minimax_h3_image_pruned-Q4_K_M.gguf \
  --vae models/vae/minimax_h3_image_vae_fp16.safetensors \
  --llm models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf \
  -p "A silver tabby kitten holding a sign reading 'sd.cpp', natural daylight" \
  --cfg-scale 1.0 --steps 6 --sampling-method euler --sigmas minimax-h3-image \
  -W 1024 -H 1024 --rng cpu --offload-to-cpu --diffusion-fa --vae-tiling \
  -v -o output.png
```

![Terminal screenshot downloading MiniMax-H3-Image weights and running sd-cli](/media/sdcpp-minimax-h3-image/07-terminal-minimax-h3-image-run.png)

### Reference-image editing and memory tips

- **Reference-image editing**: Pass one or more `-r` (`--ref-image`) flags and reference them in the prompt as `<Picture 1>`, `<Picture 2>`, etc. (up to 16 references):

```bash
./sd-cli \
  --diffusion-model models/diffusion_models/minimax_h3_image_pruned-Q4_K_M.gguf \
  --vae models/vae/minimax_h3_image_vae_fp16.safetensors \
  --llm models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf \
  -p "Edit <Picture 1>. Put a red scarf on the cat, preserving its face and the background." \
  -r input.png \
  --cfg-scale 1.0 --steps 6 --sampling-method euler --sigmas minimax-h3-image \
  -W 1024 -H 1024 --rng cpu --offload-to-cpu --diffusion-fa --vae-tiling \
  -v -o edited.png
```

- **Lower-VRAM text encoder**: If the 32B `Qwen3-VL` encoder is too large, you can swap `--llm` for the `P-H3-Image` Qwen3-VL-4B text encoder from [`PrunaAI/P-H3-Image-Comfy`](https://huggingface.co/PrunaAI/P-H3-Image-Comfy/tree/main/text_encoders) (~5 GB INT8 ConvRot) or pair a plain Qwen3-VL-4B/8B encoder with `--embeddings-connectors` from [`NicoLab28/ClipProj-MiniMax-H3`](https://huggingface.co/NicoLab28/ClipProj-MiniMax-H3).
- **Resolution alignment**: Width and height align upward to multiples of `32`; starting at `1024 x 1024` keeps memory usage manageable before scaling up.
