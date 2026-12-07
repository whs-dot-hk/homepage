+++
title = "Step-by-step guide to stable-diffusion.cpp WebUI (sdcpp-webui): LoRAs, character generation, and all features"
description = "Complete walkthrough of leejet/stable-diffusion.cpp's built-in Web UI (sdcpp-webui): setting up model folders, launching sd-server, stacking character and style LoRAs, tuning samplers, img2img, VAE tiling, DGL, and generating a character image."
date = 2026-12-07T06:20:00Z
updated = 2026-12-07T06:20:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/sdcpp-webui/08-character-generated.png"
+++

[`stable-diffusion.cpp`](https://github.com/leejet/stable-diffusion.cpp) is best known for its fast, zero-Python C/C++ CLI (`sd-cli`), but its release archives also ship **`sd-server`**—an HTTP server with an embedded, lightweight Vue + Vite browser interface called **[`sdcpp-webui`](https://github.com/leejet/sdcpp-webui)**. You get a clean web workspace for text-to-image, img2img, inpainting, ControlNet, LoRA stacking, Hires Fix, VAE tiling, and DGL scripting without installing PyTorch or Conda.

This step-by-step tutorial walks through every part of `sdcpp-webui` to generate an anime-style cyberpunk character using stacked LoRAs (click any screenshot to zoom in):

1. Organizing your `models/` and `loras/` directories
2. Starting `sd-server` and opening the Web UI
3. Selecting a recipe and model components
4. Stacking character and style LoRAs
5. Writing the character prompt, negative prompt, and media inputs (`Init Image`, `Mask Image`, `Control Image`)
6. Configuring aspect ratio, resolution, sampling method, scheduler, and CFG
7. Using Settings, Prompt Enhancement, Live Preview, VAE Tiling, Hires Fix, and DGL
8. Generating and downloading the final character image

---

## 1. Organize your `models/` directory

`sd-server` scans a root directory (defaulting to `./models`) and groups files by subfolder name, matched case-insensitively. It also recognizes Automatic1111/Forge folder names so you can point `--model-dir` at an existing collection without duplicating weights:

| Component | Primary folder | A1111/Forge alias |
| --- | --- | --- |
| Checkpoints | `checkpoints/` | `Stable-diffusion/` |
| Diffusion models (FLUX, Wan, etc.) | `diffusion_models/` | — |
| Text encoders (CLIP-L, T5-XXL, LLM) | `text_encoders/` | — |
| VAE / TAE | `vae/` | `VAE/` |
| LoRAs | `loras/` | `Lora/` |
| ControlNet | `controlnet/` | `ControlNet/` |

For an SDXL character workflow with LoRAs, a minimal layout looks like this:

```text
models/
├── checkpoints/
│   └── illustriousXL_v20.safetensors
├── vae/
│   └── sdxl_vae.safetensors
├── loras/
│   ├── cyberpunk_courier_char.safetensors
│   └── cel_shading_style.safetensors
└── controlnet/
    └── control_v11p_sd15_openpose.safetensors
```

---

## 2. Start `sd-server` and open the Web UI

Extract the `stable-diffusion.cpp` release archive (or your local build) and launch `sd-server` pointing at your model directory:

```bash
# Linux / macOS
./sd-server --model-dir ./models

# Optional: point to a separate LoRA directory or expose on LAN with an API key
./sd-server --model-dir ./models --lora-model-dir ./loras --listen-ip 0.0.0.0 --port 1234 --api-key my-secret-key
```

On Windows, run `.\start-server.bat` or `.\sd-server.exe --model-dir .\models`. Once the server prints that it is listening, open **`http://127.0.0.1:1234/`** in your browser.

![sdcpp-webui main workspace overview showing prompt box, media inputs, and toolbar pills](/media/sdcpp-webui/01-webui-overview.png)

The top bar shows the **Online** status indicator, theme toggle, **DGL** editor button, and **Settings**. The main card holds your **Media inputs** (`Init Image`, `Mask Image`, `Control Image`), **Prompt**, **Negative prompt**, and the bottom toolbar pills (**Model**, **LoRA**, **Resolution**, **Sampling**, **Batch & Seed**, **More**, and **Generate**).

---

## 3. Select a Recipe and Model Components

Click the **Model** pill at the bottom left of the prompt card to open the **Model** modal.

1. Choose a **Recipe** (for example, `SDXL Checkpoint · builtin`, `SD 1.5 Checkpoint`, or `FLUX.1-dev`).
2. Keep **Apply recipe defaults** checked if you want the UI to populate recommended steps, sampler, scheduler, and resolution for that architecture.
3. Pick your **Checkpoint \*** (required fields are marked with `*`), and optionally choose an external **VAE** or **ControlNet**.
4. If you add new `.safetensors` or `.gguf` files while the server is running, click **Refresh files & recipes** to rescan without restarting `sd-server`.

![Model and recipe selection dialog in sdcpp-webui](/media/sdcpp-webui/02-model-recipe-selector.png)

Click **Done** when your model components are selected.

---

## 4. Stack Character and Style LoRAs

Unlike AUTOMATIC1111, **`sdcpp-webui` does not parse inline `<lora:name:weight>` tags in the prompt box** when talking to the native `/sdcpp/v1/img_gen` endpoint. Instead, LoRAs are managed cleanly through the **LoRA** modal:

1. Click the **LoRA** pill next to the model selector.
2. Click **Add LoRA**, pick your character LoRA (e.g., `cyberpunk_courier_char.safetensors`), and set its **Strength** (e.g., `0.85`).
3. Click **Add LoRA** again to stack a style LoRA (e.g., `cel_shading_style.safetensors`) at `0.60`.

![LoRA selection modal with two stacked LoRAs and individual strength controls](/media/sdcpp-webui/03-lora-selector.png)

LoRA selections and weights are saved per recipe in your browser and applied dynamically on generation **without reloading the base checkpoint**. Once closed, the toolbar pill updates to `LoRA · 2`.

---

## 5. Write Your Character Prompt, Negative Prompt, and Media Inputs

Back in the main composer, enter your positive prompt and expand **Negative prompt**:

- **Prompt:**
  `1girl, solo, cyberpunk street courier, silver-white bob-cut hair, subtle freckles, cropped slate-blue techwear jacket with glowing cyan trim, sleek messenger satchel, rain-slicked neon alley rooftop at dusk, soft rim lighting, cel-shaded, masterpiece, best quality`
- **Negative prompt:**
  `lowres, bad anatomy, bad hands, text, watermark, blurry, extra fingers`

### Optional Media Inputs (Img2Img, Inpainting, ControlNet)

Above the prompt area, **Media inputs** gives you one-click upload slots depending on your active recipe:

- **Init Image**: Turns the run into **Image-to-Image (img2img)**, letting you upload a rough character sketch or pose and control how much it changes via `strength`.
- **Mask Image**: Enables **inpainting** over a specific region of the `Init Image` (such as fixing hands, changing outfits, or swapping expressions).
- **Control Image**: Appears when a ControlNet model is loaded (or with Flux Canny/Depth recipes) to lock character pose, edges, or depth.

If you configured an OpenAI-compatible LLM in Settings, clicking **Enhance** in the bottom-right of the prompt box will expand a short character idea into a detailed visual description.

---

## 6. Configure Aspect Ratio, Resolution, Sampling, and Seed

### Aspect Ratio & Resolution

Click the resolution pill (e.g., `1:1 · 1024 × 1024`) to open **Aspect Ratio & Resolution**. For a vertical character portrait:

1. Select **`3:4`** under **Aspect Ratio** (or **`2:3`** for a taller framing).
2. Pick a pixel budget tier such as **`1 MP · ~1K`** (`768 × 1024` at 3:4) or enter exact multiples of 8 px in **Width (px)** and **Height (px)**.
3. Use **Swap width & height** to flip between portrait and landscape at any time.

![Aspect Ratio and Resolution modal in sdcpp-webui](/media/sdcpp-webui/04-aspect-ratio-resolution.png)

### Sample & Guidance

Click the sampling pill (`karras · euler_a · CFG 7 · 28 steps`) to open **Sample & Guidance**:

- **Scheduler**: `karras` (great for SDXL/SD 1.5; use `discrete` or `simple` for FLUX).
- **Method**: `euler_a` (or `dpm++2m` for sharper details).
- **Steps**: `28`
- **Guidance → CFG Scale**: `7` (for distilled models like FLUX.1-dev, set CFG to `1.0` and adjust **Distilled Guidance** under **Show extras**).

Click **Show extras** inside this dialog when you need **CLIP Skip** (common for anime checkpoints, e.g., `2`), **Eta**, **Flow Shift**, **Shifted Timestep**, or **Skip-Layer Guidance (SLG)**.

![Sample and Guidance modal showing Scheduler, Method, Steps, and CFG Scale](/media/sdcpp-webui/05-sample-and-guidance.png)

### Batch Count, Seed, and More (`...`)

- Click **`1 image · Random`** to set **Batch Count** (generate multiple variations at once) or lock a specific **Seed** to iterate on the same character composition.
- Click **`More ...`** to access **Hires Fix** (two-pass latent or model-backed upscaling with `4x-UltraSharp`, `Lanczos`, or `Latent`), **Cache** acceleration (`DBCache`, `TaylorSeer`, `Cache-DIT`), and recipe-specific options.

---

## 7. Explore Settings, Prompt Enhancement, Live Preview, and VAE Tiling

Click **Settings** in the top-right header to configure global server and quality-of-life features:

- **Theme & Connection**: Switch between Light, Dark, or Device theme; set **Base URL** (if connecting to a remote `sd-server`) and **Server API Key** (for `--api-key` protected servers).
- **Output & Queue**: Choose **Output Format** (`png`, `jpeg`, or `webp`), **Output Compression**, **Queue Limit**, and **Job Poll Interval (ms)**.
- **Prompt Enhancement**: Point `sdcpp-webui` at any OpenAI-compatible `/v1` endpoint (such as a local `llama.cpp` server) to power the **Enhance** button with custom system prompt presets.

![Settings page in sdcpp-webui showing connection, output format, and prompt enhancement options](/media/sdcpp-webui/06-settings-and-features.png)

Scroll down in **Settings** for two essential performance and monitoring controls:

- **Live Preview**: Set **Preview Mode** (`none`, `proj`, `tae`, or `vae`) and **Interval (steps)** to watch your character emerge step by step during sampling.
- **Notifications**: Enable **Notify me when generation finishes** to get a browser alert when a long render completes in a background tab.
- **VAE Tiling**: Enable **Enabled** (and tune **Tile Width/Height (px)** and **Target Overlap**) to decode high-resolution images in tiles and prevent out-of-memory errors on lower-VRAM GPUs.

![Settings lower section showing Prompt Enhancement presets, Live Preview, Notifications, and VAE Tiling](/media/sdcpp-webui/07-vae-tiling-and-preview.png)

### Bonus: Built-in DGL Editor

Click **DGL** in the top bar to open the **Diffusion Graph Language** script editor. You can write, save, and run multi-stage pipelines (loading models, running LoRAs, chaining upscalers, and saving outputs to `output/`) directly from the browser while sharing cached weights with the Web UI.

---

## 8. Generate and Inspect Your Character Image

With your recipe, checkpoint, stacked LoRAs, prompt, `3:4` (`768 × 1024`) resolution, and sampling settings ready, click **Generate** (or press `Ctrl + Enter` / `Cmd + Enter`).

During generation, the status bar displays the active stage (prompt encoding, sampling step progress, and VAE decoding) and elapsed time. When finished, your character appears in the central canvas with **Details** (to inspect all effective generation metadata) and **Download** buttons:

![Completed cyberpunk street courier character generated inside sdcpp-webui](/media/sdcpp-webui/08-character-generated.png)
