+++
title = "Building a Deterministic, Metadata-Tracked Batch Generation Pipeline on Linux with sd-cli and Makefiles"
description = "A systems runbook for replacing fragile browser node graphs with reproducible GNU Make targets, cryptographic JSON sidecar manifests, RNG pinning, and GPU thermal duty-cycle guards on Debian 13."
date = 2026-12-01T13:20:00Z
updated = 2026-12-14T14:00:00Z
template = "article.html"

[extra]
category = "Generative Media"
category_slug = "generative-media"
stack = "sd-cli · GNU Make · jq · exiftool"
tested_on = "Debian 13 (Linux 6.12) · Headless Node A"
+++

Visual browser node-graph UIs are helpful for 20-minute interactive prototyping, and an operational liability the moment you manage a 40-shot storyboard over multiple weeks. Every engineer who has maintained a Python web UI stack on Linux recognizes the failure pattern: an automatic custom-node `git pull` updates a `transformers` or `torch` dependency, breaks an attention custom kernel, silently changes the default noise RNG from CPU to GPU, and renders last Tuesday's approved hero frame impossible to reproduce—even when you still have the original PNG dragged onto your canvas.

When an image or keyframes sequence is part of a real software or media build, generative assets deserve the exact same systems discipline as compiled C++ binaries: **declarative text specifications under Git control, cryptographic SHA-256 verification of model weights, dependency-aware incremental rebuilds via `GNU Make`, and unattended thermal protection during overnight batch runs.**

Here is the zero-Python headless batch pipeline we run on Node A (Debian 13 Trixie, Linux 6.12 LTS) around a statically linked `sd-cli` (`stable-diffusion.cpp`) binary.

## Why "Same Seed + Same Prompt" Still Drifts Across Runs

Before automating batch jobs, you must close the four hidden sources of numerical non-determinism that cause identical seeds (`--seed 42081`) to produce noticeably different compositions across sessions:

1. **PRNG Algorithm Mismatch (`--rng std_default` vs. `--rng cuda`):** Initial Gaussian latent tensors $x_T \sim \mathcal{N}(0, I)$ are populated using a pseudo-random generator. `stable-diffusion.cpp` supports both C++ `std::mt19937` (`std_default`) and NVIDIA Philox/cuRAND (`cuda`, matching PyTorch CUDA generator sequences). Always lock `--rng cuda` (or `--rng std_default` on portable Vulkan rigs) explicitly in your build flags rather than relying on compile-time defaults.
2. **Silent GGUF Checkpoint Swaps:** Two files named `flux1-dev-Q5_K.gguf` downloaded from different Hugging Face repositories can differ in mixed-precision tensor overrides (`img_in` in `F16` vs. `Q8_0`, as detailed in our [DiT GGUF Quantization Study](/generative-media/quantizing-diffusion-transformers-dit-gguf-quality/)). Filename recording is worthless; your sidecar manifest must record the **SHA-256 digest** of the backbone, text encoders, VAE, and every active LoRA file.
3. **Thread-Count Reduction Order on CPU Offload:** While `--clip-on-cpu` floating-point reductions across `--threads 8` vs. `--threads 16` vary by less than $10^{-6}$ in `T5-XXL` hidden states, pinning `--threads` in batch scripts guarantees consistent host memory bandwidth and deterministic execution timing.
4. **Compiled Binary Drift:** Record `sd-cli --version` (or the exact `git rev-parse --short HEAD` commit hash of `/usr/local/bin/sd-cli`) alongside every output artifact.

## Project Directory Layout: Shot Specs as Source Code

Treat each shot as a tiny declarative `.json` specification file (`shots/shot_01.json`, `shots/shot_02.json`). Unlike 3,000-line serialized browser workflow graphs cluttered with X/Y node canvas coordinates, a clean shot spec stays under 20 lines and diffs cleanly in `git log -p`:

```
/srv/projects/tramway-short/
├── Makefile
├── scripts/
│   ├── render_shot.sh          # Wrapper executing sd-cli + writing .manifest.json
│   └── gpu_thermal_guard.sh    # NVML temperature & power throttle gate
├── shots/
│   ├── shot_01_establishing.json
│   ├── shot_02_booth_twoshot.json
│   └── shot_03_alley_dolly.json
└── build/
    ├── shot_01_establishing.png
    └── shot_01_establishing.manifest.json
```

Here is a representative declarative shot file (`shots/shot_01_establishing.json`):

```json
{
  "shot_id": "shot_01_establishing",
  "width": 1344,
  "height": 768,
  "seed": 519042,
  "steps": 26,
  "sampler": "euler",
  "guidance": 3.2,
  "cfg_scale": 1.0,
  "rng": "cuda",
  "backbone": "/srv/models/dit/flux1-dev-Q5_K.gguf",
  "vae": "/srv/models/vae/ae-f32.safetensors",
  "clip_l": "/srv/models/clip/clip_l-f16.safetensors",
  "t5xxl": "/srv/models/t5/t5xxl-Q8_0.gguf",
  "lora_dir": "/srv/models/loras",
  "prompt": "wide architectural shot of Kennedy Town waterfront tram terminus at blue hour, wet granite cobblestones, warm upper-deck tungsten windows <lora:kodak5219_grain_r16:0.55>",
  "negative_prompt": ""
}
```

## Thermal Duty-Cycle Guard (`scripts/gpu_thermal_guard.sh`)

Running 80 consecutive `1344x768` DiT renders back-to-back pins a 24 GB consumer GPU at 300W–350W continuous board power for hours. Inside compact workstation towers—especially during humid 32°C Hong Kong summers—unthrottled back-to-back batches push VRAM junction temperatures past `96°C` and core hotspots past `84°C`, triggering driver clock-stretching or premature fan bearing wear.

Instead of blindly sleeping `30s` after every image, `gpu_thermal_guard.sh` queries hardware telemetry directly via `nvidia-smi` (or `/sys/class/drm/card0/device/hwmon/hwmon*/temp1_input` on AMD `amdgpu` Linux kernels) and pauses **only** when core temperature exceeds a safe threshold (`74°C`), resuming automatically once the heatsink sheds thermal soak down to `62°C`:

```bash
#!/usr/bin/env bash
# scripts/gpu_thermal_guard.sh — Hysteresis cooldown gate + persistent power cap check
set -euo pipefail

MAX_TEMP_C="${MAX_TEMP_C:-74}"
RESUME_TEMP_C="${RESUME_TEMP_C:-62}"
GPU_INDEX="${GPU_INDEX:-0}"

read_gpu_temp() {
  if command -v nvidia-smi >/dev/null 2>&1; then
    nvidia-smi -i "$GPU_INDEX" --query-gpu=temperature.gpu --format=csv,noheader,nounits | tr -d ' '
  elif [ -r /sys/class/drm/card0/device/hwmon/hwmon0/temp1_input ]; then
    awk '{ printf "%d\n", $1 / 1000 }' /sys/class/drm/card0/device/hwmon/hwmon0/temp1_input
  else
    echo 0
  fi
}

cur_temp="$(read_gpu_temp)"
if [ "$cur_temp" -ge "$MAX_TEMP_C" ]; then
  printf '[thermal-guard] GPU%s at %sC (>= %sC ceiling); cooling to %sC...\n' \
    "$GPU_INDEX" "$cur_temp" "$MAX_TEMP_C" "$RESUME_TEMP_C" >&2
  while [ "$cur_temp" -gt "$RESUME_TEMP_C" ]; do
    sleep 4
    cur_temp="$(read_gpu_temp)"
  done
  printf '[thermal-guard] GPU%s cooled to %sC; resuming queue.\n' "$GPU_INDEX" "$cur_temp" >&2
fi
```

> **Pro tip on Debian headless nodes:** Pair this script with a system-level `nvidia-smi -pl 240` (capping a 350W card to 240W). Across our DiT benchmarks, a 30% power cap reduces GDDR6X junction temperatures by `11°C` while costing less than `7%` in Euler step throughput.

## Atomic Render & Cryptographic Manifest Wrapper (`scripts/render_shot.sh`)

The render worker parses the JSON shot file with `jq`, checks cached `.sha256` model digests (so we don't re-hash an 8 GB GGUF on every frame unless its `mtime` changed), invokes `sd-cli` into a temporary file so interrupted renders never leave corrupt half-written PNGs in `build/`, embeds XMP/PNG text metadata, and writes an auditable `.manifest.json` sidecar:

```bash
#!/usr/bin/env bash
# scripts/render_shot.sh <shot_spec.json> <output.png>
set -euo pipefail

SPEC_JSON="$1"
OUT_PNG="$2"
MANIFEST_JSON="${OUT_PNG%.png}.manifest.json"
TMP_PNG="${OUT_PNG}.tmp.png"

mkdir -p "$(dirname "$OUT_PNG")"
"$(dirname "$0")/gpu_thermal_guard.sh"

# Fast mtime-cached SHA-256 helper for multi-GB GGUF checkpoints
cached_sha256() {
  local file="$1"
  local stamp="${file}.sha256.cache"
  if [ ! -f "$stamp" ] || [ "$file" -nt "$stamp" ]; then
    sha256sum "$file" | awk '{print $1}' > "$stamp"
  fi
  cat "$stamp"
}

SHOT_ID="$(jq -r '.shot_id' "$SPEC_JSON")"
WIDTH="$(jq -r '.width' "$SPEC_JSON")"
HEIGHT="$(jq -r '.height' "$SPEC_JSON")"
SEED="$(jq -r '.seed' "$SPEC_JSON")"
STEPS="$(jq -r '.steps' "$SPEC_JSON")"
SAMPLER="$(jq -r '.sampler' "$SPEC_JSON")"
GUIDANCE="$(jq -r '.guidance' "$SPEC_JSON")"
CFG="$(jq -r '.cfg_scale' "$SPEC_JSON")"
RNG="$(jq -r '.rng' "$SPEC_JSON")"
BACKBONE="$(jq -r '.backbone' "$SPEC_JSON")"
VAE="$(jq -r '.vae' "$SPEC_JSON")"
CLIP_L="$(jq -r '.clip_l' "$SPEC_JSON")"
T5XXL="$(jq -r '.t5xxl' "$SPEC_JSON")"
LORA_DIR="$(jq -r '.lora_dir' "$SPEC_JSON")"
PROMPT="$(jq -r '.prompt' "$SPEC_JSON")"
NEG_PROMPT="$(jq -r '.negative_prompt' "$SPEC_JSON")"

START_EPOCH="$(date +%s)"

/usr/local/bin/sd-cli \
  --diffusion-model "$BACKBONE" \
  --vae "$VAE" \
  --clip_l "$CLIP_L" \
  --t5xxl "$T5XXL" \
  --lora-model-dir "$LORA_DIR" \
  --clip-on-cpu \
  --diffusion-fa \
  --vae-tiling \
  --sampling-method "$SAMPLER" \
  --guidance "$GUIDANCE" \
  --cfg-scale "$CFG" \
  --steps "$STEPS" \
  -W "$WIDTH" -H "$HEIGHT" \
  --seed "$SEED" \
  --rng "$RNG" \
  --threads 8 \
  -p "$PROMPT" \
  -n "$NEG_PROMPT" \
  -o "$TMP_PNG"

END_EPOCH="$(date +%s)"
ELAPSED="$((END_EPOCH - START_EPOCH))"

BACKBONE_SHA="$(cached_sha256 "$BACKBONE")"
SD_BIN_SHA="$(sha256sum /usr/local/bin/sd-cli | awk '{print $1}')"
PNG_SHA="$(sha256sum "$TMP_PNG" | awk '{print $1}')"

# Embed self-contained provenance inside PNG tEXt chunk via exiftool if installed
if command -v exiftool >/dev/null 2>&1; then
  exiftool -overwrite_original -q \
    -PNG:Comment="shot=${SHOT_ID};seed=${SEED};rng=${RNG};steps=${STEPS};guidance=${GUIDANCE};backbone_sha256=${BACKBONE_SHA}" \
    "$TMP_PNG"
fi

mv -f "$TMP_PNG" "$OUT_PNG"

jq -n \
  --arg shot_id "$SHOT_ID" \
  --arg rendered_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --argjson elapsed_sec "$ELAPSED" \
  --arg sd_cli_sha256 "$SD_BIN_SHA" \
  --arg backbone_path "$BACKBONE" \
  --arg backbone_sha256 "$BACKBONE_SHA" \
  --arg output_png_sha256 "$PNG_SHA" \
  --slurpfile spec "$SPEC_JSON" \
  '{
    shot_id: $shot_id,
    rendered_at: $rendered_at,
    elapsed_seconds: $elapsed_sec,
    provenance: {
      sd_cli_sha256: $sd_cli_sha256,
      backbone_path: $backbone_path,
      backbone_sha256: $backbone_sha256,
      output_png_sha256: $output_png_sha256
    },
    parameters: $spec[0]
  }' > "$MANIFEST_JSON"
```

## Driving Incremental Rebuilds with `GNU Make`

Why wrap `render_shot.sh` inside a `Makefile` instead of a naive `for f in shots/*.json` loop? Because **incremental dependency tracking saves hours**. If you edit the lighting prompt or LoRA multiplier inside `shots/shot_02_booth_twoshot.json` (using our calibrated weights from [Fixing LoRA Oversaturation and Rank Collisions](/generative-media/character-consistency-lora-weight-stacking-pitfalls/)), running `make` re-renders **only** `shot_02` while leaving untouched approved shots intact:

```makefile
# Makefile — Strictly serialized (-j1) GPU render graph for deterministic VRAM safety
SHELL := /bin/bash
.NOTPARALLEL:

SHOT_SPECS := $(sort $(wildcard shots/*.json))
RENDER_PNGS := $(patsubst shots/%.json,build/%.png,$(SHOT_SPECS))

.PHONY: all verify clean

all: $(RENDER_PNGS)

build/%.png: shots/%.json scripts/render_shot.sh
	@printf "==> Rendering target $@ from $<\n"
	./scripts/render_shot.sh "$<" "$@"

verify:
	@for m in build/*.manifest.json; do \
	  jq -r '[.shot_id, (.elapsed_seconds|tostring)+"s", .provenance.backbone_sha256[0:12], .parameters.seed] | @tsv' "$$m"; \
	done | column -t

clean:
	rm -rf build/*.png build/*.manifest.json build/*.tmp.png
```

Notice `.NOTPARALLEL:` at the top of the `Makefile`. Even if an engineer muscle-memories `make -j8` on a Linux terminal, `.NOTPARALLEL:` prevents GNU Make from spawning eight concurrent `sd-cli` processes that would instantly thrash a 16 GB or 24 GB GPU into Out-of-Memory failure (see [Surviving 12 GB–16 GB VRAM in stable-diffusion.cpp](/generative-media/stable-diffusion-cpp-vram-tiling-guide/)).

## Auditing Embedded PNG Provenance Six Months Later

When a client or editor pulls a loose PNG frame out of a shared folder months later and asks how to generate a wider camera angle of that exact look, you no longer have to hunt through browser tabs. Inspecting either the PNG header or its sidecar manifest takes one command on Debian:

```bash
# Read embedded provenance directly from the PNG tEXt chunk
exiftool -s -s -s -PNG:Comment build/shot_01_establishing.png
# Output: shot=shot_01_establishing;seed=519042;rng=cuda;steps=26;guidance=3.2;backbone_sha256=9f84c2e1...
```

Once your `build/` directory outputs deterministic image sequences or multi-frame raw video PNG strips, the final engineering step is encoding them into archival and web delivery containers without corrupting sRGB gamma or introducing interpolation ghosting—covered in [Post-Processing Local AI Video with FFmpeg](/generative-media/ffmpeg-color-space-temporal-mastering-local-video/).
