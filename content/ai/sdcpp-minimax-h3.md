+++
title = "Run MiniMax-H3 locally with stable-diffusion.cpp"
description = "Step-by-step guide from downloading stable-diffusion.cpp (master-1158-b3319c0) on GitHub to downloading and running leejet/MiniMax-H3-GGUF from Hugging Face."
date = 2026-11-30T03:00:00Z
updated = 2026-11-30T03:00:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/sdcpp-minimax-h3/06-terminal-sdcpp-install.png"
+++

**MiniMax-H3** (`MiniMaxAI/MiniMax-H3`) is a packed diffusion transformer that jointly generates video and stereo audio at 24 fps. Through [`leejet/stable-diffusion.cpp`](https://github.com/leejet/stable-diffusion.cpp) and quantized GGUF weights in [`leejet/MiniMax-H3-GGUF`](https://huggingface.co/leejet/MiniMax-H3-GGUF), you can run text-to-audio-video (T2VA), first/last-frame conditioning (I2VA / FL2VA), and reference-to-audio-video (Ref2VA) locally in pure C/C++ without a Python runtime.

This walkthrough covers the full local setup from scratch (click any screenshot to zoom in):

1. Exploring `leejet/stable-diffusion.cpp` and picking a prebuilt release (`master-1158-b3319c0`) on GitHub
2. Downloading, extracting, and verifying `sd-cli` in your terminal
3. Checking the MiniMax-H3 component requirements (`diffusion-model`, `llm`, `vae`, and `audio-vae`)
4. Picking a quantization on Hugging Face (`leejet/MiniMax-H3-GGUF`)
5. Downloading the weights and generating video + audio locally with `sd-cli`

## 1. Grab stable-diffusion.cpp on GitHub

Start at the [`leejet/stable-diffusion.cpp`](https://github.com/leejet/stable-diffusion.cpp) repository, which provides pure C/C++ inference built on `ggml` for image and video diffusion models including MiniMax-H3.

![GitHub repository page for leejet/stable-diffusion.cpp](/media/sdcpp-minimax-h3/01-sdcpp-repo.png)

Open [the `master-1158-b3319c0` release page](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1158-b3319c0) (or the latest release) to download the prebuilt archive matching your OS and GPU backend (CPU, Vulkan, CUDA 12, ROCm, or macOS Apple Silicon).

![GitHub release page for master-1158-b3319c0 in leejet/stable-diffusion.cpp](/media/sdcpp-minimax-h3/02-sdcpp-releases.png)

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

![Terminal screenshot showing curl download, unzip, and sd-cli -h output](/media/sdcpp-minimax-h3/06-terminal-sdcpp-install.png)

## 3. Review the MiniMax-H3 component layout

Before downloading weights, check [the official MiniMax-H3 documentation](https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3.md) in the repository. Unlike single-file text LLMs, MiniMax-H3 expects four separate model files passed to `sd-cli`:

- `--diffusion-model`: MiniMax-H3 diffusion transformer (`fl2va` for text/first-last-frame, or `ref2va` for reference conditioning)
- `--llm`: MiniMax-H3 `Qwen3-VL-32B` text encoder GGUF (or a 4B/8B encoder with connector)
- `--vae`: MiniMax-H3 video VAE (`minimax_h3_video_vae_fp16.safetensors`)
- `--audio-vae`: MiniMax-H3 audio VAE (`minimax_h3_audio_vae_fp32.safetensors`, omit if you only want silent video)

![GitHub documentation page for MiniMax-H3 in leejet/stable-diffusion.cpp](/media/sdcpp-minimax-h3/03-sdcpp-minimax-h3-docs.png)

## 4. Pick GGUF weights on Hugging Face

Open [`leejet/MiniMax-H3-GGUF`](https://huggingface.co/leejet/MiniMax-H3-GGUF) on Hugging Face. The model card links to the `MiniMaxAI/MiniMax-H3` license, `stable-diffusion.cpp` docs, and a ComfyUI workflow (`minimax_h3_fl2v_gguf.json`) for `leejet/ComfyUI-GGUF`.

![Hugging Face model card for leejet/MiniMax-H3-GGUF](/media/sdcpp-minimax-h3/04-minimax-h3-model-card.png)

Switch to the **Files and versions** tab to pick the diffusion model and text encoder quantizations that fit your VRAM/RAM budget. Pair them with the matching video and audio VAEs from [`Comfy-Org/MiniMax-H3`](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae).

| Component | File | Size | Notes |
| --- | --- | --- | --- |
| **FL2VA DiT (Pruned Q4_K_M)** | `minimax_h3_fl2va_pruned-Q4_K_M.gguf` | 11.4 GB | Recommended for text-to-AV and first/last-frame video |
| **FL2VA DiT (Full Q4_K_M)** | `minimax_h3_fl2va-Q4_K_M.gguf` | 18.8 GB | Unpruned FL2VA transformer |
| **Ref2VA DiT (Pruned Q2_K_M / Q4_K_M)** | `minimax_h3_ref2va_pruned-Q2_K_M.gguf` / `Q4_K_M` | 6.72 GB / 11.4 GB | For image, video, and audio reference conditioning |
| **Text Encoder (Q2_K_M / Q4_K_M)** | `qwen3vl_32b_minimax_h3-Q2_K_M.gguf` / `Q4_K_M` | 13.1 GB / 18.2 GB | MiniMax-H3 Qwen3-VL-32B text encoder |

![Hugging Face Files and versions tab listing MiniMax-H3 GGUF files](/media/sdcpp-minimax-h3/05-minimax-h3-files.png)

## 5. Download weights and generate video + audio

Use the Hugging Face CLI (`hf download`) to pull the diffusion model and text encoder from `leejet/MiniMax-H3-GGUF`, plus the video and audio VAEs from `Comfy-Org/MiniMax-H3`, then run `sd-cli` in `vid_gen` mode:

```bash
mkdir -p models/diffusion_models models/text_encoders models/vae

# Download the FL2VA pruned Q4_K_M transformer and Qwen3-VL-32B text encoder
hf download leejet/MiniMax-H3-GGUF \
  minimax_h3_fl2va_pruned-Q4_K_M.gguf \
  qwen3vl_32b_minimax_h3-Q4_K_M.gguf \
  --local-dir models

# Download the matching video and audio VAEs
hf download Comfy-Org/MiniMax-H3 \
  vae/minimax_h3_video_vae_fp16.safetensors \
  vae/minimax_h3_audio_vae_fp32.safetensors \
  --local-dir models

# Generate a 56-frame (24 fps) 864x480 clip with synchronized stereo audio
./sd-cli -M vid_gen \
  --diffusion-model models/minimax_h3_fl2va_pruned-Q4_K_M.gguf \
  --vae models/vae/minimax_h3_video_vae_fp16.safetensors \
  --audio-vae models/vae/minimax_h3_audio_vae_fp32.safetensors \
  --llm models/qwen3vl_32b_minimax_h3-Q4_K_M.gguf \
  -p "A silver tabby kitten surfs on a tropical ocean wave, upbeat surf-rock music" \
  --cfg-scale 1.0 -W 864 -H 480 --fps 24 --video-frames 56 \
  --rng cpu --offload-to-cpu -v -o output.avi
```

![Terminal screenshot downloading MiniMax-H3 GGUF weights and running sd-cli vid_gen](/media/sdcpp-minimax-h3/07-terminal-minimax-h3-run.png)

Notes for running smoothly:

- **Offloading on smaller GPUs**: `--offload-to-cpu` keeps weights in system RAM and streams active blocks to VRAM; add `--vae-tiling` if VAE decoding runs short on memory.
- **Resolution and frame alignment**: Width and height align upward to multiples of `32`, frame count aligns to `17k + 5` (minimum `5`), and MiniMax-H3 always outputs at `24` fps.
- **First-frame / reference conditioning**: Add `-i first_frame.png` (and `--end-img last_frame.png`) with `fl2va`, or switch to `minimax_h3_ref2va_pruned-Q4_K_M.gguf` with `-r reference.png` for Ref2VA.
