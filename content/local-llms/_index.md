+++
title = "Local LLMs"
description = "Deep systems engineering guides on llama.cpp internals, GGUF quantization architectures, KV-cache memory scaling, MoE offloading, and multi-slot production serving."
sort_by = "date"
template = "section.html"
page_template = "article.html"

[extra]
eyebrow = "Inference & Quantization"
+++

Running large language models on self-hosted workstations is fundamentally a memory-hierarchy and systems-engineering problem rather than a high-level Python scripting exercise. Once a model moves beyond casual 4,096-token chat prompts into repository-wide code analysis, structured JSON extraction, or multi-client IDE serving, naive configurations fail rapidly—hitting undocumented VRAM scratch-buffer ceilings, suffering severe attention degradation from symmetric cache compression, or stalling behind PCIe bus synchronization.

This desk documents byte-accurate, pure C/C++ inference workflows built around `ggml` and `llama.cpp` on headless Debian 13 Linux nodes and unified-memory workstations. Before pulling multi-gigabyte checkpoints, estimate your exact static weight, Grouped-Query Attention (GQA) cache, and compute buffer footprint using our interactive [LLM VRAM & Memory Bandwidth Calculator](/vram-calculator/).

### Recommended Reading Order

1. **[GGUF Quantization Internals: K-Quants, I-Quants, and Importance Matrix Calibration](/local-llms/gguf-quantization-internals-k-quants-imatrix/)** — Start at the storage layer: inspect 144-byte super-blocks, non-linear vector codebooks, and domain-calibrated `imatrix` quantization.
2. **[Long-Context KV-Cache Engineering: Flash Attention, Asymmetric Q8_0/Q4_0 Caching, and Context Shifting](/local-llms/kv-cache-quantization-flash-attention-long-context/)** — Scale single-GPU context from 8K to 128K tokens without destroying retrieval accuracy.
3. **[Running 30B–100B+ Mixture-of-Experts Models on Single-GPU Workstations with Selective Expert Offloading](/local-llms/hybrid-moe-inference-cpu-gpu-expert-offloading/)** — Pin active attention layers in VRAM while streaming sparse FFN experts across dual-channel DDR5.
4. **[Accelerating Batch-1 Local LLM Decoding with Draft-Model and Prompt-Lookup Speculative Execution](/local-llms/speculative-decoding-draft-models-ngram-lookup/)** — Break the memory-bandwidth ceiling on single-user generation.
5. **[Deploying a Hardened Multi-Slot llama-server Daemon on Debian with systemd and Nginx Rate Limiting](/local-llms/production-llama-server-systemd-nginx-multi-slot/)** — Transition from interactive CLI runs to sandboxed, prefix-cached production SSE serving.
6. **[Debugging Local Inference Failures: VRAM Fragmentation, NaN Logits, and Chat-Template Repetition Loops](/local-llms/debugging-local-llm-oom-nan-token-loops/)** — Triage prefill OOM crashes, numerical overflows, and Jinja template loops systematically.
