+++
title = "GGUF Quantization Internals: K-Quants, I-Quants, and Importance Matrix Calibration"
description = "A byte-level architectural breakdown of GGUF super-blocks, double-quantized 6-bit scales, E8 lattice I-Quants, and domain-specific imatrix calibration for code and reasoning models."
date = 2026-12-14T09:00:00Z
updated = 2026-12-15T09:00:00Z
template = "article.html"

[extra]
category = "Local LLMs"
category_slug = "local-llms"
stack = "llama.cpp · GGUF / ggml"
tested_on = "Debian 13 · 24GB CUDA + 64GB DDR5"
+++

Choosing a GGUF checkpoint is too often treated as superstitious guesswork over file suffixes. Engineers pull a `Q4_K_M` or `IQ4_XS` file, observe that it fits inside 24 GB of VRAM, and only discover weeks later that subtle TypeScript type-inference bugs or malformed SQL joins trace directly back to uncalibrated weight clipping in the `ffn_down` and `attn_v` projection matrices.

To make deterministic quantization decisions—and to quantize custom checkpoints without silently lobotomizing structured reasoning—you need to understand what sits inside the binary blocks on disk and how `ggml` unpacks them inside CUDA warp registers and AVX-512 vector lanes.

## Why Legacy Type-0 and Type-1 Block Quantization Hit a Wall

Early `ggml` formats (`Q4_0` and `Q4_1`) group 32 contiguous FP16 weights into an independent block:

- **`block_q4_0` (18 bytes / 32 weights = 4.50 bits per weight):** Stores one `ggml_fp16_t` scale factor `d` (2 bytes) followed by 16 bytes of packed 4-bit signed integers (`qs[16]`), assuming a symmetric distribution centered at zero (`w_i = d * (q_i - 8)`).
- **`block_q4_1` (20 bytes / 32 weights = 5.00 bpw):** Adds an explicit `ggml_fp16_t` minimum offset `m` (2 bytes) to handle asymmetric weight distributions (`w_i = d * q_i + m`), burning an extra half-bit per weight across the entire model solely on metadata overhead.

Two structural flaws limit these flat 32-weight formats. First, storing raw FP16 scale and offset metadata every 32 weights consumes 11% to 20% of the total checkpoint footprint. Second, transformer linear layers exhibit sharp channel-wise outliers: a single high-magnitude weight inside a 32-element slice stretches `d`, collapsing the remaining 31 small weights into two or three coarse quantization buckets near zero.

## Anatomy of a `Q4_K` Super-Block: Hierarchical Double Quantization

The K-quant family (introduced by Kawrakow in `ggml`) solves metadata bloat through **super-blocks of 256 weights** (`QK_K = 256`) combined with double quantization—quantizing the sub-block scales and minimums themselves to 6-bit integers relative to a single super-block FP16 header.

In `ggml-common.h`, the `block_q4_K` C structure occupies exactly **144 bytes** on disk:

```c
#define QK_K 256
#define K_SCALE_SIZE 12

typedef struct {
    union {
        struct {
            ggml_fp16_t d;    // Super-block scale for quantized sub-block scales (2 bytes)
            ggml_fp16_t dmin; // Super-block scale for quantized sub-block mins   (2 bytes)
        };
        ggml_half2 dm;
    };
    uint8_t scales[K_SCALE_SIZE]; // 8 scales + 8 mins quantized to 6 bits each (12 bytes)
    uint8_t qs[QK_K / 2];         // 256 weights packed as 4-bit nibbles        (128 bytes)
} block_q4_K;                     // Total = 2 + 2 + 12 + 128 = 144 bytes (4.50 bpw)
```

Notice the arithmetic elegance: `block_q4_K` has the exact same **4.50 bpw** storage footprint as legacy `block_q4_0` (144 bytes per 256 weights equals 18 bytes per 32 weights), yet every single 32-weight sub-block now gets an asymmetric minimum offset (`m_j`) *and* fine-grained scale (`sc_j`) previously reserved for 5.00 bpw `Q4_1`.

<figure>
  <img src="/images/diagrams/llm-gguf-superblock.svg" alt="Byte-level diagram of block_q4_K 144-byte super-block showing 2-byte fp16 d, 2-byte fp16 dmin, 12-byte packed 6-bit scales, 128-byte 4-bit quants, and dequantization formulas.">
  <figcaption>Figure 1: Contiguous 144-byte layout of a 256-weight <code>block_q4_K</code> super-block and its register-level reconstruction path alongside importance-matrix weighted error minimization.</figcaption>
</figure>

### Bitwise Unpacking of `scales[12]`

Packing eight 6-bit scales (`sc_0 .. sc_7`) and eight 6-bit minimums (`m_0 .. m_7`) into 96 bits (`12 bytes`) without unaligned memory penalties requires splitting low and high bit planes across `scales[0..11]`:

- **Sub-blocks 0–3:** The lower 6 bits of `scales[0..3]` store `sc_0 .. sc_3` directly (`scales[j] & 63`). The lower 6 bits of `scales[4..7]` store `m_0 .. m_3` directly (`scales[j + 4] & 63`).
- **Sub-blocks 4–7:** Their lower 4 bits sit inside `scales[8..11]` (low nibble for `sc_4..7`, high nibble for `m_4..7`), while their upper 2 bits are tucked into bits `6..7` of `scales[0..7]`.

During inference, the CUDA `dequantize_block_q4_K` kernel or CPU SIMD helper (`get_scale_min_k4`) reconstructs each weight `w_i` in sub-block `j` (`0 <= j < 8`) via a single fused multiply-subtract pattern:

```text
w_i = (d * sc_j) * q_i - (dmin * m_j),    where q_i in {0 .. 15},  sc_j, m_j in {0 .. 63}
```

In practice, CUDA Matrix-Vector (`MMVQ`) kernels never materialize full FP16 weight tensors in global VRAM. Instead, `llama.cpp` quantizes the incoming activation vector `x` on the fly into `block_q8_1` (8-bit integers with precomputed block sums) and executes integer dot products (`__dp4a`) in warp registers. The `m_j` offset factors out against the precomputed activation sum in `block_q8_1`, saturating GDDR6X memory bandwidth with minimal ALU overhead.

### What `_S`, `_M`, and `_L` Tensor Suffixes Actually Change

A GGUF file labeled `Q4_K_M` is not uniformly `block_q4_K`. Instead, `llama-quantize` applies a **mixed-precision tensor policy** defined in `llama-quant.cpp` based on layer sensitivity:

- **`Q4_K_S` (~4.54 bpw on 32B):** Uses `Q4_K` across nearly all linear projections, upgrading only token embeddings or `output.weight` to `Q6_K`.
- **`Q4_K_M` (~4.85 bpw on 32B):** Upgrades half of the `attn_v.weight` and `ffn_down.weight` tensors—specifically in the earliest, middle, and final transformer layers where quantization noise compounds sharpest—from `Q4_K` (`4.50 bpw`) to `Q6_K` (`6.5625 bpw`, 210 bytes per 256 weights).
- **Norms and Biases:** 1D RMSNorm weights (`attn_norm.weight`, `ffn_norm.weight`) represent under 0.05% of parameters and remain strictly in `F32`.

## Inside I-Quants (`IQ4_XS`, `IQ3_M`, `IQ2_XXS`): Non-Linear Grids and Vector Lattices

K-quants remain **scalar uniform quantizers**: within each 32-weight sub-block, the 16 reconstruction levels are spaced evenly (`0..15`). Yet transformer weights follow a peaked Laplacian/Gaussian distribution concentrated near zero with sparse tails, so uniform steps waste codebook indices in the sparse outer ranges while starving the dense center.

**I-Quants** replace uniform integer steps with two structural upgrades:

1. **Non-Linear Lookup Tables (`IQ4_NL`, `IQ4_XS`):** `IQ4_XS` (`4.25 bpw`, 136 bytes per 256 weights) maps each 4-bit nibble through a pre-calibrated 16-entry non-linear lookup array (`kvalues_iq4nl[16] = {-127, -104, -83, -65, -49, -35, -22, -10, 1, 13, 25, 38, 53, 69, 89, 113}`) scaled by a 6-bit sub-block factor—giving tight 11-unit spacing near zero and 20–24-unit spacing in the tails.
2. **Vector Lattice Quantization (`IQ3_M`, `IQ3_XXS`, `IQ2_XS`):** Below 4 bits, scalar quantization loses too much structure. Sub-4-bit I-Quants group 4 or 8 adjacent weights into a vector and snap it to the nearest point on a dense geometric lattice (such as the 8-dimensional **E8 Gosset lattice** in `IQ2_XXS` and `IQ3_XXS`), indexing a shared-memory codebook (`iq2xxs_grid`, `iq3xs_grid`) plus packed sign bits.

The systems trade-off is **compute versus memory bandwidth**:

- On **CUDA GPUs with fast shared-memory gather** (RTX 3090 / 4090), codebook lookups hide behind VRAM latency, letting `IQ4_XS` run within 3–5% of—or slightly faster than—`Q4_K_M` while saving ~2.1 GiB on a 32B model.
- On **older CPUs or Vulkan iGPUs**, `IQ3_XXS` and `IQ2_XS` codebook unpacking can add a 15–28% ALU penalty compared to `Q4_K_S`.

## Importance Matrix (`imatrix`) Calibration Mechanics

Without calibration data, `llama-quantize` fits block scales (`d`, `sc_j`, `m_j`) to minimize unweighted weight error `Σ (W_i - Ŵ_i)²`, treating every input column equally. In practice, transformer activations have sharp channel outliers: if input channel `k` averages `18.0` while channel `m` averages `0.04`, a `0.01` rounding error on column `W[:, k]` causes **450× more output logit distortion** than the identical error on `W[:, m]`.

`llama-imatrix` runs a calibration corpus through the `BF16` or `F16` base model, recording expected squared activation energy `I_i = E[x_i²]` per input channel. `llama-quantize --imatrix` then minimizes importance-weighted reconstruction error:

```text
L_imatrix = sum_i  I_i * (W_i - W_hat_i)^2  +  lambda_reg,     where I_i = E[ x_i^2 ]
```

High-importance outlier columns lock the sub-block scale and rounding grid toward near-zero error, shifting quantization noise onto low-energy channels.

### Building a Multi-Domain Calibration Corpus on Debian 13

Calibrating a coding checkpoint purely on `wikitext-2-raw` leaves syntax-tracking heads—indentation, bracket nesting, Rust lifetimes, C pointer dereferences—under-activated, producing flat `I_i` weights on code-critical columns.

On Node A (Debian 13, 24 GB CUDA + 64 GB DDR5), I build a 64-kilobyte to 120-kilobyte mixed calibration file combining technical prose, C/Rust/Python/SQL source snippets, tool-calling JSON schemas, and multilingual UTF-8 text:

```bash
# Assemble a balanced ~100 KB domain calibration file (approx. 120 chunks of 512 tokens)
cat /srv/corpora/prose_tech_en_zh.txt \
    /srv/corpora/rust_c_typescript_samples.txt \
    /srv/corpora/json_rpc_sql_schemas.txt > /srv/models/build/calib_mixed.txt

# Compute importance statistics across 120 chunks of 512 tokens using the F16 base GGUF
# For a 32B F16 model (~64 GB), partially offload layers (-ngl 22) into 24 GB VRAM
# while streaming the remaining layers from 64 GB DDR5
/opt/llama.cpp/bin/llama-imatrix \
  -m /srv/models/base/Qwen2.5-Coder-32B-Instruct-f16.gguf \
  -f /srv/models/build/calib_mixed.txt \
  -o /srv/models/build/qwen25-coder-32b.imatrix \
  --ctx-size 512 \
  --chunks 120 \
  -ngl 22 \
  --threads 12

# Quantize to IQ4_XS and Q4_K_M with the generated importance matrix
/opt/llama.cpp/bin/llama-quantize \
  --imatrix /srv/models/build/qwen25-coder-32b.imatrix \
  /srv/models/base/Qwen2.5-Coder-32B-Instruct-f16.gguf \
  /srv/models/quant/Qwen2.5-Coder-32B-Instruct-IQ4_XS.gguf \
  IQ4_XS 12
```

> **Rule of thumb on `--imatrix` necessity:** All `IQ1_*`, `IQ2_*`, and `IQ3_*` formats *strictly require* an importance matrix (`llama-quantize` will refuse or emit severe warnings without one). For `IQ4_XS` and `Q4_K_M`, adding `--imatrix` cuts quantization-induced perplexity gain (`ΔPPL` over FP16) by **30% to 45%** at zero runtime memory or speed cost.

## Empirical Benchmark: Perplexity, Coding Accuracy, and Throughput (32B Dense)

To measure real systems trade-offs rather than synthetic marketing claims, I evaluated `Qwen2.5-Coder-32B-Instruct` quantized from its canonical `BF16` weights across eight GGUF formats on **Node A** (Debian 13, 24 GB CUDA GPU at 1,008 GB/s memory bandwidth, 512-token context chunks for WikiText-2 PPL, plus a deterministic 80-problem strict-compile Rust & TypeScript test harness at `--temp 0`).

For reference checkpoints exceeding 24 GB (`F16` and `Q8_0`), perplexity was measured across dual-pass evaluation with partial DDR5 offload; throughput (`tok/s` at batch-1 generation, 4,096-token context) is reported for formats fitting 100% inside 24 GB VRAM (`-ngl 99 -fa on`):

| Format | File Size (GiB) | Effective bpw | WikiText-2 PPL (↓) | ΔPPL vs F16 | Strict Compile Pass % | Decode Speed (tok/s) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `F16` (Baseline) | 61.03 | 16.00 | 5.412 | — | 88.8% (71/80) | *Offloaded* |
| `Q8_0` | 32.48 | 8.50 | 5.416 | +0.004 | 88.8% (71/80) | *Offloaded* |
| `Q5_K_M` (`imatrix`) | 21.66 | 5.69 | 5.439 | +0.027 | 87.5% (70/80) | 38.4 tok/s |
| `Q4_K_M` (no `imatrix`) | 18.48 | 4.85 | 5.518 | +0.106 | 83.8% (67/80) | 44.6 tok/s |
| `Q4_K_M` (`imatrix`) | 18.48 | 4.85 | 5.471 | +0.059 | 87.5% (70/80) | 44.6 tok/s |
| `IQ4_XS` (`imatrix`) | 16.39 | 4.30 | 5.489 | +0.077 | 86.3% (69/80) | 46.9 tok/s |
| `IQ3_M` (`imatrix`) | 13.91 | 3.65 | 5.642 | +0.230 | 80.0% (64/80) | 50.8 tok/s |
| `Q3_K_M` (no `imatrix`) | 14.82 | 3.89 | 5.984 | +0.572 | 68.8% (55/80) | 49.1 tok/s |

### Four Practical Takeaways from the Data

1. **Uncalibrated `Q3_K_M` causes catastrophic AST & syntax drift:** Even though `Q3_K_M` uses 910 MiB *more* disk/VRAM than calibrated `IQ3_M`, its uncalibrated uniform 3-bit grids drop compile-clean pass rates from 88.8% down to 68.8%—manifesting as hallucinated trait bounds in Rust and off-by-one closing braces in deeply nested JSON schemas.
2. **`IQ4_XS` (`imatrix`) is the 24 GB long-context sweet spot for 32B models:** On a 24 GB card, `Q5_K_M` (`21.66 GiB`) leaves barely 1.7 GiB after CUDA context initialization—choking KV-cache growth past 6,144 tokens. Switching to calibrated `IQ4_XS` (`16.39 GiB`) frees **5.27 GiB of VRAM** for long-context KV caching (see our [Long-Context KV-Cache Engineering guide](/local-llms/kv-cache-quantization-flash-attention-long-context/)) and runs 5% faster (`46.9 tok/s` vs `44.6 tok/s`) than `Q4_K_M` while beating uncalibrated `Q4_K_M` on both perplexity and compile accuracy.
3. **Never drop `output.weight` or `token_embd.weight` to ultra-low bits:** When using `IQ2_M` or `IQ3_XS` to squeeze a 70B model onto constrained cards, override the output head explicitly with `--output-tensor-type q6_k` and `--token-embedding-type q4_k` in `llama-quantize`. Vocabulary projection matrices have low rank redundancy; aggressive 2-bit compression on `output.weight` visibly corrupts rare identifier tokens and non-ASCII glyphs.
4. **Plan total memory before choosing bpw:** Use the [LLM VRAM & Memory Bandwidth Calculator](/vram-calculator/) to pair weight quantization (`Q4_K_M` vs `IQ4_XS` vs `Q8_0`) against your target `--ctx-size` and multi-slot concurrency before downloading checkpoints.
