+++
title = "Debugging Local Inference Failures: VRAM Fragmentation, NaN Logits, and Chat-Template Repetition Loops"
description = "A postmortem field manual for triaging sudden prefill OOM crashes, FP16/Vulkan NaN logit explosions, Jinja double-BOS repetition loops, and silent GGUF mmap corruption."
date = 2026-11-29T09:00:00Z
updated = 2026-12-15T09:00:00Z
template = "article.html"

[extra]
category = "Local LLMs"
category_slug = "local-llms"
stack = "llama.cpp · CUDA / Vulkan"
tested_on = "Debian 13 · 12GB–24GB VRAM"
+++

Local LLM failures rarely announce their true root cause in the error message. When `llama-server` crashes mid-request after running stably for six hours, outputs sudden gibberish or empty `NaN` completions on a Vulkan GPU, or gets trapped repeating the exact same three paragraphs until `--ctx-size` fills up, engineers routinely blame "bad model weights" and waste hours downloading alternative checkpoints.

Across hundreds of test runs on WHS Lab's Debian 13 hardware profiles, over 90% of mysterious local inference failures fall into four deterministic systems bugs. Below is a postmortem triage manual built from real failure logs: exact symptom signatures, root-cause mechanics inside `ggml`, and reproducible fixes.

## Step 0: Lock Down a Deterministic Triage Harness First

Never debug a misbehaving checkpoint through a stateful web UI or agent wrapper that silently injects hidden system prompts, temperature jitter, or cached KV slots. Isolate the binary directly with greedy deterministic sampling (`--temp 0 --seed 42`), explicit raw prompt display (`--verbose-prompt`), and zero page-cache ambiguity:

```bash
# Deterministic single-turn reproducer: prints exact token IDs, BOS/EOS framing,
# buffer allocations per device, and disables stochastic sampling
/opt/llama.cpp/bin/llama-cli \
  -m /srv/models/quant/suspect-model.gguf \
  --ctx-size 8192 \
  -ngl 99 \
  --temp 0.0 \
  --seed 42 \
  --top-k 1 \
  --verbose-prompt \
  --no-conversation \
  -n 256 \
  -p "Write a C11 function that parses an IPv4 CIDR string into uint32_t mask and prefix."
```

Once a failure reproduces identically under `--temp 0 --seed 42`, match its signature against the four incident classes below.

---

## Incident 1: Mid-Request `cudaMalloc failed: out of memory` Despite 1.5 GiB Free at Startup

### Symptom Signature

`llama-server` boots cleanly, allocates static weights and the entire KV cache upfront, and reports `22,180 MiB / 24,564 MiB` used in `nvidia-smi`. Short chat turns work all morning. Then a client submits a single 12,000-token file diff—and the daemon aborts mid-prefill with `ggml_backend_cuda_buffer_type_alloc_buffer: allocating 1420.00 MiB on device 0: cudaMalloc failed: out of memory`.

### Root Cause: `--ubatch-size` Scratch-Buffer Spikes and Display/Driver Fragmentation

`llama.cpp` reserves static model tensors and the KV cache at initialization, after running a worst-case dry-run reservation for the `ggml` **compute graph buffer**. Three factors still trigger mid-flight OOMs on tight 12 GB, 16 GB, and 24 GB cards:

1. **Oversized Physical Micro-Batch (`--ubatch-size`):** Logical `--batch-size` (`-b`, default `2048`) controls how many prompt tokens the API accepts per step, whereas **physical `--ubatch-size` (`-ub`, default `512`)** dictates the actual matrix width (`N_tokens × hidden_dim`) materialized simultaneously inside GPU activation and logit buffers. Raising `-ub` to `2048` (a popular cargo-cult "speed tweak") quadruples transient activation tensors—and on large-vocabulary models (`152,064` or `256,000` vocab size) or non-Flash-Attention runs, pushes scratch memory past 1.5 GiB.
2. **Un-tiled Attention Scores (`-fa off`):** Without Flash Attention, prefilling a 512-token micro-batch at token offset `48,000` allocates an intermediate attention matrix proportional to `n_heads × 512 × 48,512 × sizeof(float)`, growing *larger* as the KV cache fills up.
3. **External VRAM Stealing (Xorg / Wayland / Secondary Processes):** On workstation GPUs driving monitors, opening a hardware-accelerated browser tab or terminal silently claims `350–700 MiB` of VRAM *after* `llama-server` booted, fragmenting contiguous device pages when CUDA dynamic graph pools resize.

### Resolution

- Always enable `-fa on` (see our [KV-Cache & Flash Attention engineering study](/local-llms/kv-cache-quantization-flash-attention-long-context/)) so compute workspace stays constant regardless of context depth.
- Cap `--ubatch-size 256` (on 12 GB/16 GB cards) or `--ubatch-size 512` (on 24 GB cards). Dropping `-ub` from `2048` to `256` cuts transient compute VRAM by **65%–75%** while reducing prompt prefill speed by less than 8%.
- On headless Debian nodes, ensure no desktop display manager (`gdm3`/`lightdm`) sits on the compute GPU, and leave a strict **600 MiB safety margin** above peak `CUDA0` startup allocation (check your budget first in the [VRAM Calculator](/vram-calculator/)).

---

## Incident 2: `NaN` / `Inf` Logits, Blank Responses, or Sudden `!!!!` Collapse

### Symptom Signature

Generation either aborts immediately with `GGML_ASSERT(!isnan(logits[i]))` / HTTP `500`, emits an endless stream of token ID `0` (`!` or `<unk>`), or collapses into random punctuation mid-sentence on specific prompts—particularly on **Vulkan backends**, older Turing GPUs, or ultra-low-bit (`IQ2_XXS`, `Q2_K`, uncalibrated `Q3_K_S`) checkpoints.

### Root Cause: FP16 Dynamic-Range Overflow (`65,504`) in Residual & FFN Accumulators

IEEE-754 `FP16` (`half`) has only 5 exponent bits and overflows to `±Inf` the instant any intermediate value exceeds **`65,504.0`**. Certain transformer families (notably **Gemma-2 / Gemma-3**, older **Qwen** variants, and **Command-R** checkpoints trained purely in `BF16`, which shares `FP32`'s 8-bit exponent range up to `3.4 × 10^38`) routinely produce internal SwiGLU `ffn_gate * ffn_up` products or pre-RMSNorm activations reaching `80,000–250,000`:

- On **CUDA with FP32 accumulation**, tensor-core dot products accumulate in `FP32` registers before downcasting, masking most overflows—unless an uncalibrated 2-bit/3-bit quant shifts an outlier weight just far enough to blow out a subsequent FP16 intermediate buffer, or FP16 KV-cache storage clips extreme pre-norm Keys.
- On **Vulkan (`ggml-vulkan`)**, driver shader compiler bugs or `coopmat` FP16 accumulation paths on Mesa RADV / proprietary drivers can overflow `65,504` directly inside `mul_mat`, turning a single hidden state element into `Inf`, which RMSNorm (`x / sqrt(mean(x^2))`) immediately turns into `NaN` across the entire vector.

### Diagnostic Command & Resolution

Isolate whether the `NaN` stems from backend shader math or quantized weight clipping:

```bash
# Test 1: Force Vulkan to disable cooperative-matrix FP16 accumulation if Vulkan NaNs occur
GGML_VK_DISABLE_F16=1 /opt/llama.cpp/bin/llama-cli \
  -m /srv/models/quant/gemma-model.gguf -ngl 99 --temp 0 -p "Diagnose overflow"

# Test 2: Run 100% on CPU (FP32 FMA accumulation) for 16 tokens to rule out corrupted GGUF weights
/opt/llama.cpp/bin/llama-cli \
  -m /srv/models/quant/gemma-model.gguf -ngl 0 --temp 0 -n 16 -p "Diagnose overflow"
```

- If `-ngl 0` (CPU FP32) works cleanly while Vulkan fails, `GGML_VK_DISABLE_F16=1` (or updating Mesa `25.x` / Vulkan SDK on Debian 13) pinpoints FP16 shader accumulation overflow.
- If `-ngl 0` *also* produces `NaN` or token-0 collapse on long prompts, the checkpoint itself suffered outlier clipping during `BF16 -> GGUF` quantization—re-quantize using a calibrated importance matrix (`--imatrix`) and upgrade `ffn_down` / `output.weight` precision as detailed in [GGUF Quantization Internals](/local-llms/gguf-quantization-internals-k-quants-imatrix/).

---

## Incident 3: Infinite Sentence & Tool-Call Repetition Loops

### Symptom Signature

After 300–800 coherent tokens, the model locks into repeating the exact same phrase, markdown bullet, or JSON tool-call block verbatim until `max_tokens` expires—even on high-precision `Q6_K` or `Q8_0` weights! Reaching for `--repeat-penalty 1.25` makes code quality *worse* (forcing the model to invent broken variable names just to avoid repeating `return err;`) without curing the underlying failure.

### Root Cause: Double-BOS Token Injection and Chat-Template EOS Mismatch

Check the first ten token IDs printed by `--verbose-prompt`. Nine times out of ten, repetition loops in `llama.cpp` come from **framing corruption** rather than sampling settings:

1. **Double `<|begin_of_text|>` (`BOS`) Injection:** Client SDKs (LangChain, custom Python wrappers, or pre-formatted `/v1/completions` callers) manually prepend `<|begin_of_text|>` to the prompt string, and `llama.cpp`'s tokenizer *also* prepends `BOS` automatically (`add_bos = true` in GGUF metadata), feeding `[128000, 128000, ...]` at position 0–1. On Llama-3 and Mistral derivatives, duplicate BOS tokens measurably warp early attention-sink heads and trigger severe late-generation repetition loops.
2. **Wrong Stop / Turn-End Token (`<|eot_id|>` vs `<|end_of_text|>`):** Instruct-tuned models end assistant turns with a chat-turn control token (`<|im_end|>`, `<|eot_id|>`, `<end_of_turn>`), *not* the base pretraining `EOS` token. When a custom client formats prompts incorrectly or omits `--jinja` template parsing in `llama-server`, the model wants to stop, fails to trigger an EOG (End-of-Generation) halt, and hallucinates both halves of a synthetic multi-turn dialogue in a loop.
3. **Aggressive `--repeat-penalty` on Code & JSON:** Applying `--repeat-penalty > 1.05` to coding models actively *causes* syntax loops because penalizing structural tokens (`}`, `self`, `const`, indentation spaces) pushes probability onto invalid continuations from which the model tries repeatedly to recover.

### Resolution

- Always use `/v1/chat/completions` with `--jinja` enabled on `llama-server` (default in recent builds) rather than hand-concatenating raw prompt strings on `/v1/completions`.
- Verify in `--verbose-prompt` logs that token `0` appears **once, never twice**.
- For coding, SQL, and JSON workloads, keep **`--repeat-penalty 1.0` (disabled)** and use `--temp 0.0` to `0.2` (or `--dry-multiplier 0.8` if sampling creative long-form prose where natural phrase repetition must be suppressed without punishing syntax keywords).

---

## Incident 4: `SIGBUS` / Silent Garbage Output from Truncated `mmap` Shards or Page Faults

### Symptom Signature

Either `llama-server` dies instantly with `Bus error (core dumped)` (`SIGBUS`) halfway through loading or running a large checkpoint, or a model that worked yesterday starts emitting completely incoherent word salad after a system crash or container mount restart.

### Root Cause: `mmap()` Over Truncated Files, Network Shares, or Tight `cgroup` Limits

By default, `llama.cpp` uses `mmap()` to map the GGUF file directly from the Linux page cache into virtual address space:

- If a multi-part download was truncated by 4 MB (or an NFS/SMB/virtiofs mount drops briefly), `open()` and GGUF header parsing at byte `0` **succeed without error**—and the Linux kernel delivers `SIGBUS` only minutes later when a layer pointer dereferences an unbacked page near the end of the file.
- Inside Docker or `systemd` slices with restrictive `MemoryMax=` caps, `mmap()` pages backed by `/srv/models` count against the cgroup's memory accounting! Even if `-ngl 99` copied every tensor onto the GPU, lingering mapped host pages under memory pressure cause violent page-cache thrashing or OOM-killer strikes.

### Resolution Checklist

```bash
# 1. Verify full tensor integrity and metadata bounds using gguf-dump / sha256sum
sha256sum -c /srv/models/quant/Qwen2.5-Coder-32B-Instruct-IQ4_XS.gguf.sha256

# 2. Pass --no-mmap on dedicated GPU servers or cgroup-constrained containers
#    once tensors are copied into VRAM, host file pages are released cleanly
/opt/llama.cpp/bin/llama-server \
  -m /srv/models/quant/Qwen2.5-Coder-32B-Instruct-IQ4_XS.gguf \
  -ngl 99 \
  --no-mmap
```

### Quick Triage Summary Matrix

| Observed Failure | First Diagnostic Flag to Check | Primary Fix |
| :--- | :--- | :--- |
| Crash during long-prompt prefill (`cudaMalloc OOM`) | Peak scratch in startup log; `-fa` status; `-ub` size | Enable `-fa on`; lower `--ubatch-size 256` or `512` |
| `NaN` logits, HTTP `500`, or `!!!!` token-0 stream | Test `-ngl 0` vs `GGML_VK_DISABLE_F16=1` | Disable Vulkan FP16 accum; use `imatrix` `IQ4_XS`/`Q4_K_M` |
| Verbatim paragraph loop after ~500 tokens | Inspect token `[0..5]` via `--verbose-prompt` | Eliminate double-BOS; enable `--jinja`; set `--repeat-penalty 1.0` |
| `SIGBUS` crash or host RAM bloat inside `systemd`/Docker | `sha256sum` checkpoint; check cgroup `memory.current` | Re-verify truncated GGUF; launch with `--no-mmap` |
