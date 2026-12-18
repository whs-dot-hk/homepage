(function () {
  var presetEl = document.getElementById("preset-model");
  var quantEl = document.getElementById("quant-bpw");
  var ctxEl = document.getElementById("ctx-len");
  var ctxLabel = document.getElementById("ctx-label");
  var kvEl = document.getElementById("kv-dtype");
  var slotsEl = document.getElementById("parallel-slots");

  var totalOut = document.getElementById("res-total-gb");
  var noteOut = document.getElementById("res-summary-note");
  var weightsOut = document.getElementById("res-weights-gb");
  var kvOut = document.getElementById("res-kv-gb");
  var overheadOut = document.getElementById("res-overhead-gb");
  var gpuListOut = document.getElementById("gpu-fit-list");

  if (!presetEl || !quantEl || !ctxEl || !kvEl || !slotsEl) return;

  var GPUS = [
    { name: "12 GB · RTX 3060 / 4070", vram: 12, bw: 432 },
    { name: "16 GB · RTX 4060 Ti / 5060 Ti", vram: 16, bw: 384 },
    { name: "24 GB · RTX 3090 / 4090", vram: 24, bw: 972 },
    { name: "32 GB · RTX 5090", vram: 32, bw: 1792 },
    { name: "48 GB · Dual 24 GB / RTX 6000 Ada", vram: 48, bw: 960 },
    { name: "64 GB · Unified Memory ( ~48 GB GPU limit)", vram: 52, bw: 546 },
    { name: "128 GB · High-Capacity Unified Workstation", vram: 108, bw: 800 }
  ];

  function update() {
    var parts = presetEl.value.split("|").map(Number);
    var totalParamsB = parts[0];
    var activeParamsB = parts[1] > 0 ? parts[1] : totalParamsB;
    var layers = parts[2];
    var hiddenDim = parts[3];
    var qHeads = parts[4];
    var kvHeads = parts[5];

    var bpw = parseFloat(quantEl.value);
    var ctx = parseInt(ctxEl.value, 10);
    var kvBytes = parseFloat(kvEl.value);
    var slots = parseInt(slotsEl.value, 10);

    ctxLabel.textContent = ctx.toLocaleString("en-US");

    // Weight memory in GiB (totalParams * 1e9 * bpw / 8 / 1024^3) + ~0.25 GiB unquantized metadata/embeddings pad
    var weightGiB = (totalParamsB * 1e9 * (bpw / 8.0)) / Math.pow(1024, 3) + 0.25;
    var activeWeightGiB = (activeParamsB * 1e9 * (bpw / 8.0)) / Math.pow(1024, 3) + 0.2;

    // KV Cache: 2 (K & V) * layers * (hiddenDim / qHeads * kvHeads) * ctx * kvBytes * slots
    var headDim = hiddenDim / qHeads;
    var kvBytesTotal = 2 * layers * kvHeads * headDim * ctx * kvBytes * slots;
    var kvGiB = kvBytesTotal / Math.pow(1024, 3);

    // Compute buffer & CUDA/Vulkan context scratch overhead
    var overheadGiB = 0.55 + (ctx / 65536) * 0.45 * Math.sqrt(slots) + (hiddenDim / 8192) * 0.25;

    var totalGiB = weightGiB + kvGiB + overheadGiB;

    weightsOut.textContent = weightGiB.toFixed(2) + " GiB";
    kvOut.textContent = kvGiB.toFixed(2) + " GiB";
    overheadOut.textContent = overheadGiB.toFixed(2) + " GiB";
    totalOut.textContent = totalGiB.toFixed(2) + " GiB";

    var quantLabel = quantEl.options[quantEl.selectedIndex].text.split("—")[0].trim();
    var kvLabel = kvEl.options[kvEl.selectedIndex].text.split("(")[0].trim();
    var archLabel = parts[1] > 0 ? (totalParamsB + "B MoE (" + activeParamsB + "B active)") : (totalParamsB + "B Dense");
    noteOut.textContent = archLabel + " @ " + quantLabel + " · " + ctx.toLocaleString("en-US") + " ctx (" + kvLabel + " KV × " + slots + " slot" + (slots > 1 ? "s" : "") + ")";

    // Render GPU compatibility & realistic batch-1 bandwidth speed (~72% effective memory bandwidth utilization)
    var rowsHtml = "";
    for (var i = 0; i < GPUS.length; i++) {
      var g = GPUS[i];
      var margin = g.vram - totalGiB;
      // Active bytes read per generated token = active weights + small fraction of active slot KV cache
      var bytesReadGiB = activeWeightGiB + (kvGiB / slots) * 0.35;
      var estTokSec = Math.round((g.bw * 0.70) / Math.max(bytesReadGiB, 0.5));

      if (margin >= 1.2) {
        rowsHtml += '<div class="gpu-fit-row gpu-fit-ok"><span><strong>' + g.name + '</strong></span><span>Fits (' + margin.toFixed(1) + ' GiB free) · ~' + estTokSec + ' tok/s</span></div>';
      } else if (margin >= 0) {
        rowsHtml += '<div class="gpu-fit-row gpu-fit-tight"><span><strong>' + g.name + '</strong></span><span>Tight (' + margin.toFixed(1) + ' GiB headroom) · ~' + estTokSec + ' tok/s</span></div>';
      } else {
        rowsHtml += '<div class="gpu-fit-row gpu-fit-oom"><span><strong>' + g.name + '</strong></span><span>Short by ' + Math.abs(margin).toFixed(1) + ' GiB (partial CPU offload needed)</span></div>';
      }
    }
    gpuListOut.innerHTML = rowsHtml;
  }

  [presetEl, quantEl, ctxEl, kvEl, slotsEl].forEach(function (el) {
    el.addEventListener("input", update);
    el.addEventListener("change", update);
  });

  update();
})();
