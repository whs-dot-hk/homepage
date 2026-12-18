+++
title = "Generative Media"
description = "Engineering guides for C/C++ stable-diffusion.cpp inference, quantized Diffusion Transformers (DiT), low-VRAM VAE tiling, deterministic Blender 3D camera pre-vis, and FFmpeg mastering."
sort_by = "date"
template = "section.html"
page_template = "article.html"

[extra]
eyebrow = "Diffusion & 3D Pipelines"
+++

Treating local image and video diffusion as pure prompt-roulette wastes GPU cycles and collapses the moment a sequence requires shot-to-shot continuity. On our Hong Kong Linux workstations, we treat diffusion backbones not as magic black boxes, but as deterministic surface renderers bolted onto classical 3D layout, compiled C/C++ memory management, and broadcast-grade color pipelines. Replacing sprawling 20 GB Python node graphs with `stable-diffusion.cpp`, headless Blender passes, and scripted FFmpeg mastering turns fragile experiments into repeatable engineering runs that fit inside 12 GB to 24 GB of consumer VRAM.

If you are building a local media pipeline from the ground up, follow this six-part engineering sequence:

1. **Memory & Runtime Architecture:** Start with [Surviving 12 GB–16 GB VRAM in stable-diffusion.cpp](/generative-media/stable-diffusion-cpp-vram-tiling-guide/) to decouple text-encoder allocations, Flash Attention scratch buffers, and tiled VAE spatial upsampling without Out-of-Memory crashes.
2. **Weight Quantization Trade-Offs:** Read [Quantizing Diffusion Transformers (DiT) to GGUF](/generative-media/quantizing-diffusion-transformers-dit-gguf-quality/) to choose between `Q8_0`, `Q5_K`, and `Q4_K` checkpoints while protecting cross-attention text projections and typography.
3. **3D Spatial & Camera Locking:** Move beyond text guessing in [Deterministic Shot Blocking with Blender Workbench Passes](/generative-media/blender-previs-camera-depth-control-diffusion/), exporting two-second Z-depth and line-art buffers to lock focal length and parallax.
4. **Adapter Signal Hygiene:** Debug burned latents and identity bleed in [Fixing LoRA Oversaturation, Identity Drift, and Rank Collisions](/generative-media/character-consistency-lora-weight-stacking-pitfalls/).
5. **Headless CLI Reproducibility:** Automate repeatable renders with JSON manifests and SHA-256 checkpoint verification in [Building a Deterministic Batch Pipeline with sd-cli and Makefiles](/generative-media/reproducible-headless-batch-rendering-sd-cli/).
6. **Color & Temporal Mastering:** Finish sequences cleanly in [Post-Processing Local AI Video with FFmpeg](/generative-media/ffmpeg-color-space-temporal-mastering-local-video/), preserving BT.709 gamma accuracy, natural 24 fps cadence, and archival FFV1 masters.
