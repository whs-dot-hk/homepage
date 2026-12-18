+++
title = "Fixing LoRA Oversaturation, Identity Drift, and Rank Collisions in Local Character Pipelines"
description = "A field troubleshooting guide for diagnosing fried high-contrast latent burn, guidance-distilled LoRA clipping, multi-subject trigger-token bleed, and GGUF runtime vs. static merge drift."
date = 2026-12-04T09:45:00Z
updated = 2026-12-14T16:10:00Z
template = "article.html"

[extra]
category = "Generative Media"
category_slug = "generative-media"
stack = "stable-diffusion.cpp · Safetensors LoRA"
tested_on = "Debian 13 · 16GB / 24GB Discrete GPU"
+++

A character Low-Rank Adaptation (LoRA) adapter almost always looks clean in isolation on a studio headshot test prompt at weight `1.0`. Problems surface the moment you move into real shot production: stacking a **character identity LoRA** (`rank 32`) alongside an **analog film or lighting style LoRA** (`rank 16`) inside `stable-diffusion.cpp` on a quantized `Q4_K` or `Q5_K` Diffusion Transformer (DiT). Suddenly skin highlights clip to chalky yellow-white, jawline proportions stiffen into plastic masks, background bystanders inherit your protagonist's eyeglasses, and shadows posterize into deep magenta blocks—the classic "fried latent" failure mode.

Most users react to fried latents by wildly changing samplers or stuffing `"bad anatomy, overexposed, oversaturated"` into `--negative-prompt` (which does nothing at all when `--cfg-scale 1.0` is used on guidance-distilled models like Flux). Fixing adapter degradation systematically requires inspecting how low-rank weight deltas $\Delta W = \frac{\alpha}{r} B A$ interact with quantized GGUF base tensors, guidance distillation vectors, and joint cross-attention token routing.

This field guide documents four reproducible failure signatures we encounter in local character pipelines and the exact mathematical and CLI remedies verified on Debian 13.

## Symptom 1: "Fried" High-Contrast Latent Burn When Stacking Adapters

### What You Observe
Single-adapter renders (`<lora:char_leung_r32:1.0>`) show natural skin micro-contrast, but adding a second style or lens adapter (`<lora:kodak5219_grain_r16:0.85>`) produces clipped highlights, metallic skin sheen, and crunchy halo ringing around hairlines by step 16.

### Root Cause: Constructive Norm Inflation in Shared Projections
Inside every DiT block, multiple LoRAs target the **exact same linear projection matrices**—most heavily the joint attention `qkv` projections and feed-forward `mlp.fc1` / `mlp.fc2` layers. When two adapters apply additive updates simultaneously with multipliers $w_1$ and $w_2$:

$$W_{\text{eff}} = W_{\text{base}} + w_1 \frac{\alpha_1}{r_1} B_1 A_1 + w_2 \frac{\alpha_2}{r_2} B_2 A_2$$

Even if $B_1 A_1$ (trained on 25 studio portraits of an actor) and $B_2 A_2$ (trained on 80 tungsten film frames) appear semantically unrelated, both training runs absorbed **global luminance, contrast curve, and sharpening biases** into their top singular vectors—especially inside `adaLN_modulation` and `final_layer` projections. Stacking $w_1 = 1.0$ and $w_2 = 0.85$ drives the spectral norm $\|W_{\text{eff}}\|_2$ 18% to 35% above the manifold the ODE flow-matching solver expects.

On **guidance-distilled DiTs**, this norm inflation is doubly destructive. Unlike legacy Classifier-Free Guidance (`--cfg-scale 7.0`), where lowering CFG dynamically dampens activation variance, distilled models bake guidance conditioning directly into the forward pass via `--guidance 3.5` (with `--cfg-scale 1.0`). Passing `--guidance 3.5` alongside an over-normed LoRA stack amplifies latent channel standard deviation past the VAE's safe `[-4.0, +4.0]` decoding envelope, clipping RGB channels during Stage 3 spatial upsampling.

### Verified Fix: Sub-Unit Quadrature Scaling + Guidance Trim
Treat stacked LoRA multipliers like correlated vector gains rather than independent sliders. When combining $k$ overlapping full-rank adapters, constrain the root-sum-square weight envelope near `0.85–0.95` and pull distilled `--guidance` down from `3.5` to `2.4–2.8`:

| Pipeline Scenario | Character LoRA ($w_{\text{char}}$) | Style / Lens LoRA ($w_{\text{style}}$) | Distilled `--guidance` | Observed Latent Channel Peak ($\max |z|$) |
| :--- | :--- | :--- | :--- | :--- |
| Single Character Only (Naive) | `1.00` | `0.00` | `3.5` | `3.82` (Borderline highlight clip) |
| Dual Stack (Naive — **Fried**) | `1.00` | `0.85` | `3.5` | **`5.64` (Severe highlight & color burn)** |
| Dual Stack (Balanced Production) | **`0.72`** | **`0.55`** | **`2.6`** | **`3.31` (Clean skin rolloff & film grain)** |
| Triple Stack (Char + Wardrobe + Style) | **`0.68`** | **`0.45` + `0.40`** | **`2.4`** | **`3.39` (Stable dynamic range)** |

In `stable-diffusion.cpp`, point `--lora-model-dir` to your clean Safetensors adapter directory and embed calibrated sub-unit tags directly inside `-p`:

```bash
/usr/local/bin/sd-cli \
  --diffusion-model /srv/models/dit/flux1-dev-Q5_K.gguf \
  --vae /srv/models/vae/ae-f32.safetensors \
  --clip_l /srv/models/clip/clip_l-f16.safetensors \
  --t5xxl /srv/models/t5/t5xxl-Q8_0.gguf \
  --lora-model-dir /srv/models/loras \
  --clip-on-cpu --diffusion-fa --vae-tiling \
  --sampling-method euler \
  --guidance 2.6 \
  --cfg-scale 1.0 \
  --steps 26 \
  -W 1280 -H 768 \
  --seed 88312 \
  -p "medium two-shot inside a Kowloon cha chaan teng booth, hkchar_leung wearing a dark olive jacket speaking across formica table to an elderly waiter holding a porcelain teapot, fluorescent ceiling tubes <lora:char_leung_r32:0.72> <lora:kodak5219_grain_r16:0.55>" \
  -o /srv/renders/chachaanteng_shot02.png
```

## Symptom 2: Identity Drift Across Wide Shots vs. Close-Ups

### What You Observe
At `1024x1024` portrait framing (where the character's face spans `380x450` pixels, or ~`2,700` latent tokens), facial bone structure is spot-on. Switch to a wide full-body street shot (where the face occupies `96x96` pixels, or barely `36` latent patch tokens after `2x2` patchification), and the character suddenly ages 15 years or loses recognizable eye spacing.

### Root Cause: Caption Over-Binding and Patch Resolution Starvation
Two distinct mechanisms trigger wide-shot identity drift:

1. **Training caption contamination:** If the LoRA author captioned all 25 training photos with just `"a photo of hkchar_leung"` without explicitly describing background walls, focal length, or expression, the rare token `hkchar_leung` absorbed the **85mm portrait lens field-of-view**. When you prompt `"wide full-body shot of hkchar_leung walking across a pedestrian overpass"`, the `T5-XXL` embedding for `"wide full-body shot"` actively fights the `85mm headshot` prior baked into `hkchar_leung`'s attention keys—and at `w = 0.72`, the portrait prior either forces an unwanted crop or collapses facial features when forced wide.
2. **Latent token starvation:** At `16` channels per $8 \times 8$ pixel block and `2x2` DiT patchification, each transformer token covers a **$16 \times 16$ RGB pixel square**. A `96 px` tall face inside a `1280x768` wide frame spans only **$6 \times 6 = 36$ tokens**—insufficient bandwidth to resolve eyelid crease, nasal bridge, and lip geometry simultaneously.

### Verified Fix: Two-Pass Masked Crop Refinement (Or Higher Base Canvas)
Never crank $w_{\text{char}}$ to `1.25` on a wide shot to "force likeness"—that merely grafts an oversized bobblehead onto a small torso. Instead:

- Render wide narrative establishing plates at **`1344x768` or `1536x896`** (safe inside 12 GB–16 GB VRAM whenever `--vae-tiling` and `--diffusion-fa` are active per our [VRAM Survival Guide](/generative-media/stable-diffusion-cpp-vram-tiling-guide/)) with $w_{\text{char}} = 0.65$ so body proportions and lens perspective remain natural.
- For shots requiring recognizable facial detail at medium-wide distance, run a deterministic `img2img` (`-i base_plate.png --strength 0.42`) crop pass over the `512x512` head/shoulders bounding box upscaled to `1024x1024` with $w_{\text{char}} = 0.78$, then composite back using a 24-pixel feathered alpha mask.

## Symptom 3: Multi-Subject Trigger-Token Bleed ("Clone Syndrome")

### What You Observe
Prompting a two-person scene (`"hkchar_leung arguing with an elderly shopkeeper"`) causes **both** people in the frame to share `hkchar_leung`'s face, haircut, and wire-rimmed glasses.

### Root Cause: Unmasked Global Weight Injection + Rare-Token Attention Spill
Unlike regional IP-Adapter masks, a standard LoRA modifies the DiT's linear weights **globally across every spatial token $(x, y)$ in the frame**. Even before cross-attention looks at your trigger token, any unregularized weight shift inside the DiT's spatial self-attention or MLP blocks nudges *every* human face detected in the latent grid toward the trained identity. Second, if you used a multi-token natural word as a trigger (for example, `"kenneth man"` instead of an isolated low-prior token string), `T5-XXL` bidirectional self-attention mixes that trigger vector into every noun phrase denoting a person across the entire 256-token sequence before the DiT ever sees the embeddings.

### Verified Fix: Inspect and Strip `adaLN` / Unconditioned MLP Keys
Before deploying any character LoRA into multi-subject scenes, audit its Safetensors key structure and rank metadata from your Linux shell:

```bash
python3 -c '
import json, struct, sys
with open(sys.argv[1], "rb") as f:
    n = struct.unpack("<Q", f.read(8))[0]
    hdr = json.loads(f.read(n).decode("utf-8"))
meta = hdr.get("__metadata__", {})
tensors = [k for k in hdr.keys() if k != "__metadata__"]
adaln = [k for k in tensors if "adaLN" in k or "modulation" in k]
attn = [k for k in tensors if "attn" in k]
mlp = [k for k in tensors if "mlp" in k or "ff" in k]
print(f"Total keys: {len(tensors)} | Attn: {len(attn)} | MLP: {len(mlp)} | AdaLN: {len(adaln)}")
print("Alpha / Rank metadata:", {k: meta.get(k) for k in ("ss_network_dim", "ss_network_alpha")})
' /srv/models/loras/char_leung_r32.safetensors
```

Two diagnostics immediately jump out from this script:

1. **Check `ss_network_alpha` vs `ss_network_dim`:** Many community trainers silently set `alpha == dim` (`32 / 32 = 1.0` effective internal gain) while others use `alpha = dim / 2` (`16 / 32 = 0.5`). An `alpha == dim` LoRA is **twice as hot** at `<lora:name:0.8>` as an `alpha = dim / 2` LoRA, explaining why seemingly identical weights burn one character and under-express another.
2. **Watch `AdaLN` key counts:** Character LoRAs that trained `adaLN_modulation` keys hijack global scene lighting and bleed identity across every person in frame. Zeroing or stripping `adaLN_modulation` keys from a character LoRA (restricting deltas strictly to `double_blocks.*.img_attn` and `single_blocks.*.linear1` attention subspaces) coupled with spatially explicit left/right clause separation (`"On the left side of the booth sits hkchar_leung... On the right side stands a bald 70-year-old waiter..."`) cuts bystander face-cloning dramatically. When framing complex two-shots, blocking two distinct proxy capsules in Blender first (see [Deterministic Shot Blocking with Blender Workbench Passes](/generative-media/blender-previs-camera-depth-control-diffusion/)) further isolates subject silhouettes during early denoising steps.

## Symptom 4: Runtime `--lora-model-dir` vs. Pre-Merged `Q4_K` GGUF Drift

A recurring performance question on `stable-diffusion.cpp` is whether you should load `.safetensors` LoRAs dynamically at runtime or bake them permanently into the base checkpoint before quantizing to `.gguf`.

Understanding `ggml`'s internal merge behavior makes the trade-off clear:

- **Runtime merging onto an already-quantized `Q4_K` GGUF:** When `sd-cli` loads a `Q4_K` base model and applies `<lora:char:0.75>` at startup, dequantizing and re-packing targeted `Q4_K` blocks clips subtle rank-16/rank-32 updates whose magnitude sits below half a 4-bit quantization step ($\frac{1}{2}\Delta$)—washing out fine freckles, scars, or textile weave patterns.
- **FP16 merge followed by `Q5_K` GGUF quantization:** When a project locks one hero character across dozens of shots, merging the FP16 LoRA at its calibrated weight (`0.72`) into the `BF16` master *before* `Q5_K` GGUF conversion preserves fine singular-value details and eliminates 3–5 seconds of startup patching per CLI call. Use dynamic `--lora-model-dir` loading on a `Q5_K` base while iterating weights, and log every adapter SHA-256 hash in JSON manifests as detailed in [Building a Deterministic, Metadata-Tracked Batch Pipeline with sd-cli and Makefiles](/generative-media/reproducible-headless-batch-rendering-sd-cli/).
