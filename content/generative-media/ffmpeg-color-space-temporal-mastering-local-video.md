+++
title = "Post-Processing Local AI Video with FFmpeg: Color-Space Integrity, Optical-Flow Interpolation, and CRF Mastering"
description = "A broadcast-grade FFmpeg reference for encoding raw sRGB diffusion PNG sequences without BT.601 luma/chroma shifts, avoiding optical-flow morph ghosting, and mastering 10-bit AV1, H.264, and archival FFV1."
date = 2026-11-28T16:00:00Z
updated = 2026-12-14T11:30:00Z
template = "article.html"

[extra]
category = "Generative Media"
category_slug = "generative-media"
stack = "FFmpeg 7.1 · libzimg (zscale) · SVT-AV1 / FFV1"
tested_on = "Debian 13 · x86_64 & ARM64 Workstations"
+++

Nothing undermines hours of careful 3D camera blocking and quantized DiT video inference faster than ruining the final frames during the last five seconds of encoding. Almost every local video diffusion pipeline exports raw full-range (`0–255`) 8-bit or 16-bit sRGB PNG frame sequences (`frame_0001.png` through `frame_0081.png`). When an engineer wraps up a render by pasting the ubiquitous Stack Overflow one-liner—`ffmpeg -framerate 24 -i frame_%04d.png -pix_fmt yuv420p out.mp4`—two silent corruptions hit the video stream immediately:

1. **Skin tones shift noticeably toward orange-green while blues desaturate** because FFmpeg's legacy `swscale` converter falls back to standard-definition **BT.601** matrix coefficients while leaving the MP4 Video Usability Information (VUI) color tags `unknown`, causing modern Chromium, Firefox, and macOS QuickTime decoders to play those BT.601 values back through a high-definition **BT.709** matrix.
2. **Shadow gradients band into 8-bit macroblocks** because subtle atmospheric film grain and dark night-street gradients (`RGB 4–18`) get crushed from 256 full-range levels into 220 limited-range (`16–235`) 8-bit luma steps without dithering or 10-bit precision.

This reference documents the exact `libzimg` (`zscale`) color-management flags, temporal cadence rules, and archival/delivery codec settings we run on Debian 13 (`FFmpeg 7.1`) to keep rendered video bit-accurate across Linux, macOS, YouTube, and HTML5 `<video>` players.

<figure>
  <img src="/images/diagrams/media-ffmpeg-colorspace.svg" alt="FFmpeg color-space mastering pipeline comparing broken implicit BT.601 swscale conversion against explicit zscale BT.709 10-bit conversion to FFV1 archival and AV1/H.264 web outputs">
  <figcaption>Figure 1: Replacing implicit swscale RGB-to-YUV conversion with explicit zscale matrix/range parameters and VUI bitstream flags eliminates BT.601/BT.709 color drift and lifted blacks.</figcaption>
</figure>

## Why Raw Diffusion PNGs Shift Color in `swscale`

When a spatiotemporal VAE decoder (such as those inside Wan, HunyuanVideo, CogVideoX, or LTX-Video) clamps its output tensor $x \in [-1, 1]$ via $\text{round}(\text{clamp}((x + 1)/2, 0, 1) \times 255)$ and writes `rgb24` PNG files, those bytes represent **Full-Range (`pc`, `0–255`) sRGB / Rec.709 primaries**. Crucially, raw PNG files written by `stb_image_write` or Python PIL rarely include explicit `cHRM` or `gAMA` chunks—so `ffprobe` sees `pix_fmt=rgb24, color_range=pc, color_space=unknown`.

Look at the luma equation difference between ITU-R **BT.601** (legacy `swscale` default when converting untagged RGB to YUV) and ITU-R **BT.709** (what every HD/4K browser hardware decoder assumes for untagged `>=720p` H.264/AV1 video):

$$Y_{601} = 0.2990 R + 0.5870 G + 0.1140 B$$

$$Y_{709} = 0.2126 R + 0.7152 G + 0.0722 B$$

Look at the red and green weights: encoding with $Y_{601}$ and decoding with $Y_{709}^{-1}$ shifts saturated red neon signage (`R=240, G=20, B=20`) by **`+18` digital levels (`>7%` full-scale error)** while darkening foliage greens and lifting shadow contrast if full-to-limited range mapping is misflagged.

### The Verified `zscale` + Explicit VUI Color Command

Instead of `swscale`, route every RGB-to-YCbCr conversion through `zscale` (`libzimg`, compiled by default into Debian 13's `ffmpeg` package), which performs spline36/lanczos resampling and color-matrix math in linear-aware high precision, paired with explicit container VUI tags (`-colorspace`, `-color_primaries`, `-color_trc`, `-color_range`):

```bash
# Verified 10-bit H.264 / MP4 studio review & universal browser master from sRGB PNGs
ffmpeg -hide_banner -y \
  -framerate 24 \
  -i /srv/renders/shot04/frame_%04d.png \
  -vf "zscale=pin=709:tin=iec61966-2-1:min=rgb:rin=full:p=709:t=709:m=709:r=limited:d=error_diffusion,format=yuv420p10le" \
  -c:v libx264 \
  -preset slow \
  -crf 16 \
  -tune grain \
  -colorspace bt709 \
  -color_primaries bt709 \
  -color_trc bt709 \
  -color_range tv \
  -movflags +faststart \
  /srv/masters/shot04_review_10bit_h264.mp4
```

> **Need 8-bit `yuv420p` compatibility for legacy mobile Safari / embedded players?** Replace `format=yuv420p10le` with `format=yuv420p` and add `-profile:v high`—keeping `:d=error_diffusion` active inside `zscale` applies Floyd-Steinberg error-diffusion dithering when stepping down from internal 16/32-bit float math to 8-bit `16–235` luma, preventing concentric sky banding.

Verify your encoded VUI bitstream metadata with `ffprobe` immediately after rendering:

```bash
ffprobe -v error -select_streams v:0 \
  -show_entries stream=pix_fmt,color_range,color_space,color_transfer,color_primaries \
  -of default=noprint_wrappers=1 /srv/masters/shot04_review_10bit_h264.mp4
```

Every single field must explicitly report `tv` and `bt709`—zero `unknown` lines allowed.

## Temporal Cadence: Why `minterpolate` Ruins Narrative Shots (and What to Do Instead)

Many open-weight video DiTs generate native sequences at **`16 fps`** (`49` or `81` frames, corresponding to `4n + 1` causal 3D VAE temporal compression stride `4`). Confronted with a `16 fps` PNG sequence, users reflexively slap on `minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1` to hit "smooth 60 fps."

In production narrative or architectural footage, aggressive `16 fps -> 60 fps` block-matching optical flow (`minterpolate`) causes three severe visual defects:

1. **Occlusion halo tearing ("jelly outlines"):** Whenever a pedestrian walks past a vertical doorframe or window grille (like the foreground utility box in our [Blender 3D Pre-Vis Case Study](/generative-media/blender-previs-camera-depth-control-diffusion/)), bidirectional motion vectors collide at the occlusion boundary, warping straight architectural mullions into liquid S-curves on the 3 synthetic frames inserted between every real frame.
2. **Strobe/raindrop erasure:** Rain streaks, sparks, neon flicker, and water ripples lack linear translational motion vectors; optical-flow compensation cross-dissolves or smears them into muddy gray blobs.
3. **Uncanny soap-opera cadence:** Synthesizing artificial intermediate motion destroys natural 180-degree shutter motion cadence, making slight 4-bit quantization micro-textures stand out like floating decals.

### Clean Cadence Decisions for `16 fps` and `24 fps` Sources

Follow a disciplined temporal rule based on your model's native training cadence:

- **When generating from `24 fps`-native DiTs:** Keep native **`24 fps`** (`-framerate 24`) untouched. Do not interpolate to `60 fps`.
- **When generating from `16 fps`-native DiTs:**
  - For ambient atmospheric B-roll (slow rain, clouds, neon reflections, subtle camera push-ins), re-time frames `1:1` at `24 fps` (`-framerate 24` on an 81-frame clip yields a crisp `3.375 s` shot with zero synthetic artifacts—simply block your Blender camera curve 33% slower upfront to compensate!).
  - When true duration lock requires `16 fps -> 24 fps` (`3:2` ratio, inserting only 1 synthesized midpoint per 2 real frames rather than 3.75 synthetic frames per real frame at 60 fps) and you run CPU-only FFmpeg, always enable **scene-change detection** (`scd=fdiff:scd_threshold=8.0`) so cuts or lightning flashes never morph across frames.
- **Taming subtle `Q4_K` high-frequency luminance shimmer:** As noted in our [DiT GGUF Quantization Study](/generative-media/quantizing-diffusion-transformers-dit-gguf-quality/), low-bit 16-step video runs occasionally exhibit `±1.5%` frame-to-frame global luminance micro-pulsing. Placing `deflicker=size=5:mode=pm` (5-frame predictive mean rolling window) **ahead** of `zscale` smooths global exposure breathing without blurring moving edges.

## Mastering Matrix: Archival Mezzanine vs. Web Delivery Codecs

Raw 16-bit PNG directories eat storage rapidly (`81 frames` at `1280x720` 16-bit RGB consumes `~340 MiB` per 3.3-second take) and fragment ext4/XFS inodes across thousands of files generated by [Headless Batch Makefile Runs](/generative-media/reproducible-headless-batch-rendering-sd-cli/). On WHS Lab workstations, we transcode approved takes into a **single mathematically lossless FFV1 archival `.mkv` file** before deleting raw PNG directories, and generate lightweight **10-bit SVT-AV1** files for web embedding:

| Target Tier | Container & Codec | Recommended Rate Control | Pixel Format | Size (`3.4s @ 1280x720`) | Engineering Use Case |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Archival Mezzanine** | `.mkv` · `ffv1` (Level 3) | Lossless (`-g 1 -slicecrc 1`) | `gbrp10le` / `rgb24` | `78 MiB` (`-58%` vs PNG) | Bit-exact NLE timeline master & future re-grades with per-slice CRC integrity |
| **NLE / DaVinci Resolve Edit** | `.mov` · `prores_ks` | `-profile:v 3` (ProRes 422 HQ) | `yuv422p10le` | `92 MiB` | Instant timeline scrubbing on Linux/macOS NLEs without GOP decode lag |
| **Universal Web MP4** | `.mp4` · `libx264` | `-crf 17 -preset slow -tune grain` | `yuv420p` / `yuv420p10le` | `4.6 MiB` | Broadest fallback for older hardware decoders |
| **High-Efficiency Web AV1** | `.webm` / `.mp4` · `libsvtav1` | `-crf 24 -preset 5` + film-grain | `yuv420p10le` | **`2.1 MiB`** | Crisp 10-bit gradients at half the bitrate of H.264 |

### Verified Archival FFV1 Command (Bit-Exact Verification Included)

FFV1 Version 3 is an IETF-standardized (`RFC 9043`) intra-frame lossless codec used by national film archives. Encoding with `-g 1` (every frame an independent keyframe) and `-slicecrc 1` protects every frame tile with a cyclic redundancy checksum while cutting raw PNG folder size in half:

```bash
# Pack raw PNG sequence into a single bit-exact lossless FFV1 archival MKV
ffmpeg -hide_banner -y \
  -framerate 24 \
  -i /srv/renders/shot04/frame_%04d.png \
  -c:v ffv1 -level 3 -coder 1 -context 1 -g 1 -slices 24 -slicecrc 1 \
  /srv/archive/shot04_master_ffv1.mkv

# Verify mathematical bit-exactness via frame-by-frame MD5 hash comparison
diff -u \
  <(ffmpeg -v error -i /srv/renders/shot04/frame_%04d.png -f framemd5 - | grep -v '^#') \
  <(ffmpeg -v error -i /srv/archive/shot04_master_ffv1.mkv -f framemd5 - | grep -v '^#') \
  && echo "VERIFIED: Archival FFV1 matches source PNGs bit-for-bit."
```

### Verified 10-Bit `SVT-AV1` Web Delivery Command

When publishing companion video demos for modern browsers, `libsvtav1` in 10-bit mode (`yuv420p10le`) includes dedicated **AV1 film-grain synthesis (`film-grain=8`)**. Instead of wasting bitrate trying to DCT-encode stochastic diffusion micro-grain—or smoothing skin into waxy plastic—SVT-AV1 models the noise spectrum parametrically and reconstructs clean organic grain at the decoder for just `2.1 MiB` per clip:

```bash
ffmpeg -hide_banner -y \
  -i /srv/archive/shot04_master_ffv1.mkv \
  -vf "deflicker=size=5:mode=pm,zscale=pin=709:tin=iec61966-2-1:min=rgb:rin=full:p=709:t=709:m=709:r=limited,format=yuv420p10le" \
  -c:v libsvtav1 \
  -preset 5 \
  -crf 24 \
  -svtav1-params "tune=0:film-grain=8:enable-qm=1:qm-min=0" \
  -colorspace bt709 \
  -color_primaries bt709 \
  -color_trc bt709 \
  -color_range tv \
  -an \
  /srv/web/shot04_av1_10bit.webm
```

With explicit BT.709 matrix conversion, native 24 fps shutter cadence, CRC-checked FFV1 archival storage, and 10-bit AV1 web delivery in place, every pixel leaving your local Linux GPU reaches viewers with the exact contrast, shadow density, and motion geometry you engineered.
