(function () {
  "use strict";

  const ERA_ORDER = {
    "Medieval": 1,
    "Renaissance": 2,
    "Baroque": 3,
    "Classical": 4,
    "Romantic": 5,
    "20th Century": 6,
    "Contemporary": 7,
  };

  const TIMBRE_LABELS = {
    orchestra: "Full Orchestra",
    piano: "Piano",
    strings: "Strings",
    choir: "Choir / Vocal",
    chamber: "Chamber / Winds",
    harpsichord: "Harpsichord",
    organ: "Pipe Organ",
    brass: "Brass",
    lute: "Lute / Guitar",
    celesta: "Celesta / Perc.",
  };

  const NOTE_OFFSETS = {
    C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
  };

  function noteToFreq(token) {
    if (!token || token === "R") return 0;
    const m = /^([A-G])([#b]?)([0-8])$/.exec(token);
    if (!m) return 0;
    let semi = NOTE_OFFSETS[m[1]];
    if (m[2] === "#") semi += 1;
    else if (m[2] === "b") semi -= 1;
    const octave = parseInt(m[3], 10);
    const midi = (octave + 1) * 12 + semi;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function parseSequence(seqStr, tempo) {
    const beatSec = 60 / Math.max(40, Math.min(200, tempo || 96));
    const events = [];
    let t = 0;
    const tokens = (seqStr || "").trim().split(/\s+/);
    for (const tok of tokens) {
      const parts = tok.split(":");
      if (parts.length !== 2) continue;
      const freq = noteToFreq(parts[0]);
      const beats = parseFloat(parts[1]) || 0.5;
      const dur = beats * beatSec;
      if (freq > 0) {
        events.push({ time: t, dur, freq });
      }
      t += dur;
    }
    return { events, totalDuration: t };
  }

  /* ======================== Web Audio Polyphonic Engine ======================== */
  class ClassicalSampleEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.analyser = null;
      this.dryGain = null;
      this.wetGain = null;
      this.activeNodes = [];
      this.volume = 0.75;
      this.isPlaying = false;
      this.isPaused = false;
      this.startTime = 0;
      this.pauseOffset = 0;
      this.duration = 0;
      this.currentPiece = null;
      this.rafId = null;
      this.onTick = null;
      this.onEnded = null;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();

        const compressor = this.ctx.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.2;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;

        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 64;

        // Subtle concert hall impulse response
        const convolver = this.ctx.createConvolver();
        convolver.buffer = this.buildHallImpulse(1.6, 2.8);

        this.dryGain = this.ctx.createGain();
        this.dryGain.gain.value = 0.82;
        this.wetGain = this.ctx.createGain();
        this.wetGain.gain.value = 0.24;

        this.dryGain.connect(compressor);
        this.wetGain.connect(convolver);
        convolver.connect(compressor);

        compressor.connect(this.masterGain);
        this.masterGain.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume();
      }
    }

    buildHallImpulse(seconds, decay) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = this.ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
        }
      }
      return buf;
    }

    setVolume(val) {
      this.volume = Math.max(0, Math.min(1, val));
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
      }
    }

    clearNodes() {
      for (const n of this.activeNodes) {
        try {
          if (n.stop) n.stop();
          n.disconnect();
        } catch (_) {}
      }
      this.activeNodes = [];
    }

    scheduleVoiceNote(freq, absStart, dur, timbre, isBass) {
      const ctx = this.ctx;
      const noteGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";

      let osc1 = ctx.createOscillator();
      let osc2 = null;
      let attack = 0.02;
      let sustainLevel = 0.55;
      let release = 0.14;
      let peakGain = isBass ? 0.14 : 0.22;

      switch (timbre) {
        case "harpsichord":
          osc1.type = "sawtooth";
          osc2 = ctx.createOscillator();
          osc2.type = "triangle";
          osc2.frequency.setValueAtTime(freq * 2, absStart);
          filter.frequency.setValueAtTime(3400, absStart);
          filter.frequency.exponentialRampToValueAtTime(900, absStart + Math.max(0.08, dur * 0.9));
          attack = 0.005;
          sustainLevel = 0.18;
          release = 0.08;
          peakGain = isBass ? 0.11 : 0.18;
          break;

        case "organ":
          osc1.type = "triangle";
          osc2 = ctx.createOscillator();
          osc2.type = "sine";
          osc2.frequency.setValueAtTime(freq * 2, absStart);
          filter.frequency.setValueAtTime(2400, absStart);
          attack = 0.04;
          sustainLevel = 0.85;
          release = 0.12;
          peakGain = isBass ? 0.15 : 0.2;
          break;

        case "lute":
          osc1.type = "triangle";
          osc2 = ctx.createOscillator();
          osc2.type = "sine";
          osc2.frequency.setValueAtTime(freq, absStart);
          filter.frequency.setValueAtTime(2200, absStart);
          filter.frequency.exponentialRampToValueAtTime(500, absStart + Math.max(0.1, dur));
          attack = 0.006;
          sustainLevel = 0.12;
          release = 0.12;
          break;

        case "strings":
        case "orchestra":
          osc1.type = "sawtooth";
          osc2 = ctx.createOscillator();
          osc2.type = "sawtooth";
          osc1.detune.setValueAtTime(-5, absStart);
          osc2.detune.setValueAtTime(5, absStart);
          filter.frequency.setValueAtTime(isBass ? 950 : 1850, absStart);
          attack = Math.min(0.09, dur * 0.25);
          sustainLevel = 0.72;
          release = 0.18;
          peakGain = isBass ? 0.11 : 0.16;
          break;

        case "choir":
          osc1.type = "sawtooth";
          osc2 = ctx.createOscillator();
          osc2.type = "sine";
          osc2.detune.setValueAtTime(4, absStart);
          filter.frequency.setValueAtTime(1250, absStart);
          attack = Math.min(0.14, dur * 0.35);
          sustainLevel = 0.78;
          release = 0.22;
          peakGain = isBass ? 0.12 : 0.17;
          break;

        case "brass":
          osc1.type = "sawtooth";
          osc2 = ctx.createOscillator();
          osc2.type = "triangle";
          filter.frequency.setValueAtTime(600, absStart);
          filter.frequency.exponentialRampToValueAtTime(2600, absStart + Math.min(0.08, dur * 0.3));
          attack = 0.03;
          sustainLevel = 0.75;
          release = 0.14;
          peakGain = isBass ? 0.13 : 0.19;
          break;

        case "celesta":
          osc1.type = "sine";
          osc2 = ctx.createOscillator();
          osc2.type = "sine";
          osc2.frequency.setValueAtTime(freq * 4, absStart);
          filter.frequency.setValueAtTime(4800, absStart);
          attack = 0.004;
          sustainLevel = 0.15;
          release = 0.25;
          peakGain = isBass ? 0.12 : 0.2;
          break;

        case "chamber":
          osc1.type = "triangle";
          osc2 = ctx.createOscillator();
          osc2.type = "sine";
          osc2.detune.setValueAtTime(3, absStart);
          filter.frequency.setValueAtTime(2100, absStart);
          attack = 0.03;
          sustainLevel = 0.65;
          release = 0.15;
          break;

        case "piano":
        default:
          osc1.type = "triangle";
          osc2 = ctx.createOscillator();
          osc2.type = "sine";
          osc2.frequency.setValueAtTime(freq * 2, absStart);
          filter.frequency.setValueAtTime(3200, absStart);
          filter.frequency.exponentialRampToValueAtTime(900, absStart + Math.max(0.15, dur));
          attack = 0.008;
          sustainLevel = 0.3;
          release = 0.18;
          peakGain = isBass ? 0.14 : 0.23;
          break;
      }

      osc1.frequency.setValueAtTime(freq, absStart);
      if (osc2 && timbre !== "harpsichord" && timbre !== "organ" && timbre !== "celesta" && timbre !== "piano") {
        osc2.frequency.setValueAtTime(freq, absStart);
      }

      const endT = absStart + dur;
      noteGain.gain.setValueAtTime(0.0001, absStart);
      noteGain.gain.linearRampToValueAtTime(peakGain, absStart + attack);
      noteGain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain * sustainLevel), absStart + Math.max(attack + 0.02, dur * 0.7));
      noteGain.gain.exponentialRampToValueAtTime(0.0001, endT + release);

      osc1.connect(filter);
      if (osc2) {
        const subGain = ctx.createGain();
        subGain.gain.value = 0.35;
        osc2.connect(subGain);
        subGain.connect(filter);
        this.activeNodes.push(subGain);
      }

      filter.connect(noteGain);
      noteGain.connect(this.dryGain);
      noteGain.connect(this.wetGain);

      osc1.start(absStart);
      osc1.stop(endT + release + 0.02);
      this.activeNodes.push(osc1, filter, noteGain);

      if (osc2) {
        osc2.start(absStart);
        osc2.stop(endT + release + 0.02);
        this.activeNodes.push(osc2);
      }
    }

    play(piece, offsetSec = 0) {
      this.ensureContext();
      this.stop(false);

      this.currentPiece = piece;
      const mel = parseSequence(piece.motif, piece.tempo);
      const bass = parseSequence(piece.bass, piece.tempo);
      this.duration = Math.max(mel.totalDuration, bass.totalDuration, 1);

      const now = this.ctx.currentTime + 0.04;
      this.startTime = now - offsetSec;
      this.pauseOffset = offsetSec;
      this.isPlaying = true;
      this.isPaused = false;

      for (const ev of mel.events) {
        if (ev.time + ev.dur <= offsetSec) continue;
        const startRel = Math.max(0, ev.time - offsetSec);
        const dur = ev.time < offsetSec ? ev.dur - (offsetSec - ev.time) : ev.dur;
        this.scheduleVoiceNote(ev.freq, now + startRel, dur, piece.timbre, false);
      }

      for (const ev of bass.events) {
        if (ev.time + ev.dur <= offsetSec) continue;
        const startRel = Math.max(0, ev.time - offsetSec);
        const dur = ev.time < offsetSec ? ev.dur - (offsetSec - ev.time) : ev.dur;
        this.scheduleVoiceNote(ev.freq, now + startRel, dur, piece.timbre, true);
      }

      this.startTicker();
    }

    pause() {
      if (!this.isPlaying || this.isPaused) return;
      this.pauseOffset = Math.max(0, this.ctx.currentTime - this.startTime);
      this.clearNodes();
      this.isPlaying = false;
      this.isPaused = true;
      cancelAnimationFrame(this.rafId);
      if (this.onTick) this.onTick(this.pauseOffset, this.duration);
    }

    resume() {
      if (!this.isPaused || !this.currentPiece) return;
      this.play(this.currentPiece, this.pauseOffset);
    }

    stop(notify = true) {
      cancelAnimationFrame(this.rafId);
      this.clearNodes();
      this.isPlaying = false;
      this.isPaused = false;
      this.pauseOffset = 0;
      if (notify && this.onTick) {
        this.onTick(0, this.duration);
      }
    }

    startTicker() {
      const tick = () => {
        if (!this.isPlaying) return;
        const elapsed = Math.max(0, this.ctx.currentTime - this.startTime);
        if (elapsed >= this.duration + 0.25) {
          this.stop(false);
          if (this.onTick) this.onTick(this.duration, this.duration);
          if (this.onEnded) this.onEnded();
          return;
        }
        if (this.onTick) this.onTick(Math.min(elapsed, this.duration), this.duration);
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }
  }

  /* ======================== UI & Database Controller ======================== */
  const engine = new ClassicalSampleEngine();
  let allPieces = [];
  let filteredPieces = [];
  let activeEra = "all";
  let activeGenre = "all";
  let activeTimbre = "all";
  let activeSort = "era";
  let searchQuery = "";
  let currentPieceId = null;

  const elGrid = document.getElementById("cm-grid");
  const elSearch = document.getElementById("cm-search");
  const elGenre = document.getElementById("cm-genre-filter");
  const elTimbre = document.getElementById("cm-timbre-filter");
  const elSort = document.getElementById("cm-sort");
  const elClear = document.getElementById("cm-clear-btn");
  const elEraTabs = document.getElementById("cm-era-tabs");
  const elResultsCount = document.getElementById("cm-results-count");
  const elRandomBtn = document.getElementById("cm-random-btn");

  const elPlayerBar = document.getElementById("cm-player-bar");
  const elPlayerEra = document.getElementById("cm-player-era");
  const elPlayerTitle = document.getElementById("cm-player-title");
  const elPlayerComposer = document.getElementById("cm-player-composer");
  const elPlayPauseBtn = document.getElementById("cm-play-pause-btn");
  const elPrevBtn = document.getElementById("cm-prev-btn");
  const elNextBtn = document.getElementById("cm-next-btn");
  const elStopBtn = document.getElementById("cm-stop-btn");
  const elTimeCurrent = document.getElementById("cm-time-current");
  const elTimeTotal = document.getElementById("cm-time-total");
  const elProgressTrack = document.getElementById("cm-progress-track");
  const elProgressFill = document.getElementById("cm-progress-fill");
  const elVolume = document.getElementById("cm-volume");
  const elViz = document.getElementById("cm-viz");
  const vizCtx = elViz ? elViz.getContext("2d") : null;

  function formatSec(s) {
    const sec = Math.max(0, Math.floor(s));
    const m = Math.floor(sec / 60);
    const r = sec % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  }

  function drawVisualizer() {
    if (!vizCtx || !elViz) return;
    const w = elViz.width;
    const h = elViz.height;
    vizCtx.clearRect(0, 0, w, h);

    if (!engine.analyser || !engine.isPlaying) {
      vizCtx.fillStyle = "rgba(81, 64, 245, 0.2)";
      const bars = 16;
      const bw = Math.floor(w / bars) - 2;
      for (let i = 0; i < bars; i++) {
        vizCtx.fillRect(i * (bw + 2), h - 4, bw, 4);
      }
      return;
    }

    const data = new Uint8Array(engine.analyser.frequencyBinCount);
    engine.analyser.getByteFrequencyData(data);
    const bars = 16;
    const bw = Math.floor(w / bars) - 2;
    for (let i = 0; i < bars; i++) {
      const val = data[i] / 255;
      const bh = Math.max(4, Math.round(val * (h - 2)));
      vizCtx.fillStyle = "#5140f5";
      vizCtx.fillRect(i * (bw + 2), h - bh, bw, bh);
    }
  }

  engine.onTick = (elapsed, total) => {
    elTimeCurrent.textContent = formatSec(elapsed);
    elTimeTotal.textContent = formatSec(total);
    const pct = total > 0 ? Math.min(100, (elapsed / total) * 100) : 0;
    elProgressFill.style.width = `${pct.toFixed(1)}%`;
    elProgressTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
    drawVisualizer();
  };

  engine.onEnded = () => {
    elPlayPauseBtn.textContent = "▶";
    updateCardPlayStates();
    drawVisualizer();
  };

  function updateCardPlayStates() {
    const cards = elGrid.querySelectorAll(".cm-card");
    for (const card of cards) {
      const id = Number(card.dataset.id);
      const btn = card.querySelector(".cm-play-btn");
      const isCurrent = id === currentPieceId;
      card.classList.toggle("is-playing", isCurrent && engine.isPlaying);
      card.classList.toggle("is-selected", isCurrent);
      if (btn) {
        if (isCurrent && engine.isPlaying) {
          btn.innerHTML = '<span aria-hidden="true">❚❚</span> Pause Sample';
        } else if (isCurrent && engine.isPaused) {
          btn.innerHTML = '<span aria-hidden="true">▶</span> Resume Sample';
        } else {
          btn.innerHTML = '<span aria-hidden="true">▶</span> Play Sample';
        }
      }
    }
  }

  function playPiece(piece) {
    if (!piece) return;
    if (currentPieceId === piece.id && engine.isPlaying) {
      engine.pause();
      elPlayPauseBtn.textContent = "▶";
      updateCardPlayStates();
      return;
    }
    if (currentPieceId === piece.id && engine.isPaused) {
      engine.resume();
      elPlayPauseBtn.textContent = "❚❚";
      updateCardPlayStates();
      return;
    }

    currentPieceId = piece.id;
    elPlayerBar.hidden = false;
    elPlayerEra.textContent = `${piece.era} · ${piece.year}`;
    elPlayerTitle.textContent = piece.title;
    elPlayerComposer.textContent = `${piece.composer} · ${piece.key} · ${TIMBRE_LABELS[piece.timbre] || piece.timbre}`;
    elPlayPauseBtn.textContent = "❚❚";

    engine.play(piece, 0);
    updateCardPlayStates();
  }

  function playAdjacent(delta) {
    const list = filteredPieces.length ? filteredPieces : allPieces;
    if (!list.length) return;
    let idx = list.findIndex((p) => p.id === currentPieceId);
    if (idx === -1) idx = 0;
    else idx = (idx + delta + list.length) % list.length;
    playPiece(list[idx]);
  }

  function createCard(piece) {
    const card = document.createElement("article");
    card.className = "cm-card";
    card.dataset.id = String(piece.id);
    card.dataset.era = piece.era;

    const top = document.createElement("div");
    top.className = "cm-card-top";

    const eraBadge = document.createElement("span");
    eraBadge.className = "cm-era-badge";
    eraBadge.dataset.era = piece.era;
    eraBadge.textContent = piece.era;

    const yearCat = document.createElement("span");
    yearCat.className = "cm-year-cat";
    yearCat.textContent = `${piece.year} · ${piece.catalog}`;

    top.appendChild(eraBadge);
    top.appendChild(yearCat);

    const title = document.createElement("h3");
    title.className = "cm-card-title";
    title.textContent = piece.title;

    const composer = document.createElement("p");
    composer.className = "cm-card-composer";
    composer.textContent = `${piece.composer} (${piece.composerDates}, ${piece.nationality})`;

    const meta = document.createElement("div");
    meta.className = "cm-card-meta";
    const pills = [piece.key, piece.genre, piece.instrumentation];
    for (const label of pills) {
      const span = document.createElement("span");
      span.className = "cm-meta-pill";
      span.textContent = label;
      meta.appendChild(span);
    }

    const desc = document.createElement("p");
    desc.className = "cm-card-desc";
    desc.textContent = piece.description;

    const foot = document.createElement("div");
    foot.className = "cm-card-foot";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "cm-play-btn";
    playBtn.innerHTML = '<span aria-hidden="true">▶</span> Play Sample';
    playBtn.addEventListener("click", () => playPiece(piece));

    const timbreTag = document.createElement("span");
    timbreTag.className = "cm-timbre-tag";
    timbreTag.textContent = `${TIMBRE_LABELS[piece.timbre] || piece.timbre} · ♩=${piece.tempo}`;

    foot.appendChild(playBtn);
    foot.appendChild(timbreTag);

    card.appendChild(top);
    card.appendChild(title);
    card.appendChild(composer);
    card.appendChild(meta);
    card.appendChild(desc);
    card.appendChild(foot);

    return card;
  }

  function applyFilters() {
    const q = searchQuery.trim().toLowerCase();
    filteredPieces = allPieces.filter((p) => {
      if (activeEra !== "all" && p.era !== activeEra) return false;
      if (activeGenre !== "all" && p.genre !== activeGenre) return false;
      if (activeTimbre !== "all" && p.timbre !== activeTimbre) return false;
      if (q) {
        const hay = `${p.title} ${p.composer} ${p.catalog} ${p.key} ${p.genre} ${p.era} ${p.instrumentation} ${p.nationality} ${p.year}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filteredPieces.sort((a, b) => {
      if (activeSort === "year-asc") return a.year - b.year || a.title.localeCompare(b.title);
      if (activeSort === "year-desc") return b.year - a.year || a.title.localeCompare(b.title);
      if (activeSort === "composer") return a.composer.localeCompare(b.composer) || a.year - b.year;
      if (activeSort === "title") return a.title.localeCompare(b.title);
      return (ERA_ORDER[a.era] || 99) - (ERA_ORDER[b.era] || 99) || a.year - b.year || a.id - b.id;
    });

    elResultsCount.textContent = `Showing ${filteredPieces.length} of ${allPieces.length} classical works`;
    elGrid.textContent = "";

    if (!filteredPieces.length) {
      const empty = document.createElement("p");
      empty.className = "cm-empty";
      empty.textContent = "No classical works match your current filters. Try clearing your search or selecting All Eras.";
      elGrid.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const p of filteredPieces) {
      frag.appendChild(createCard(p));
    }
    elGrid.appendChild(frag);
    updateCardPlayStates();
  }

  function populateFacets() {
    const counts = {};
    const genres = new Set();
    for (const p of allPieces) {
      counts[p.era] = (counts[p.era] || 0) + 1;
      genres.add(p.genre);
    }

    const elAll = document.getElementById("cm-count-all");
    const elTotalStat = document.getElementById("cm-stat-total");
    if (elAll) elAll.textContent = String(allPieces.length);
    if (elTotalStat) elTotalStat.textContent = String(allPieces.length);

    for (const era of Object.keys(ERA_ORDER)) {
      const badge = document.getElementById(`cm-count-${era}`);
      if (badge) badge.textContent = String(counts[era] || 0);
    }

    const sortedGenres = Array.from(genres).sort((a, b) => a.localeCompare(b));
    for (const g of sortedGenres) {
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = g;
      elGenre.appendChild(opt);
    }
  }

  function bindEvents() {
    elSearch.addEventListener("input", (e) => {
      searchQuery = e.target.value;
      applyFilters();
    });

    elGenre.addEventListener("change", (e) => {
      activeGenre = e.target.value;
      applyFilters();
    });

    elTimbre.addEventListener("change", (e) => {
      activeTimbre = e.target.value;
      applyFilters();
    });

    elSort.addEventListener("change", (e) => {
      activeSort = e.target.value;
      applyFilters();
    });

    elEraTabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".cm-era-chip");
      if (!btn) return;
      activeEra = btn.dataset.era || "all";
      for (const chip of elEraTabs.querySelectorAll(".cm-era-chip")) {
        const active = chip === btn;
        chip.classList.toggle("is-active", active);
        chip.setAttribute("aria-selected", active ? "true" : "false");
      }
      applyFilters();
    });

    elClear.addEventListener("click", () => {
      searchQuery = "";
      activeEra = "all";
      activeGenre = "all";
      activeTimbre = "all";
      activeSort = "era";
      elSearch.value = "";
      elGenre.value = "all";
      elTimbre.value = "all";
      elSort.value = "era";
      for (const chip of elEraTabs.querySelectorAll(".cm-era-chip")) {
        const active = chip.dataset.era === "all";
        chip.classList.toggle("is-active", active);
        chip.setAttribute("aria-selected", active ? "true" : "false");
      }
      applyFilters();
    });

    elRandomBtn.addEventListener("click", () => {
      const pool = filteredPieces.length ? filteredPieces : allPieces;
      if (!pool.length) return;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      playPiece(pick);
    });

    elPlayPauseBtn.addEventListener("click", () => {
      if (!currentPieceId && filteredPieces.length) {
        playPiece(filteredPieces[0]);
        return;
      }
      const piece = allPieces.find((p) => p.id === currentPieceId);
      if (piece) playPiece(piece);
    });

    elPrevBtn.addEventListener("click", () => playAdjacent(-1));
    elNextBtn.addEventListener("click", () => playAdjacent(1));
    elStopBtn.addEventListener("click", () => {
      engine.stop(true);
      elPlayPauseBtn.textContent = "▶";
      updateCardPlayStates();
      drawVisualizer();
    });

    elVolume.addEventListener("input", (e) => {
      engine.setVolume(parseFloat(e.target.value));
    });

    elProgressTrack.addEventListener("click", (e) => {
      if (!engine.currentPiece || !engine.duration) return;
      const rect = elProgressTrack.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const seekSec = ratio * engine.duration;
      engine.play(engine.currentPiece, seekSec);
      elPlayPauseBtn.textContent = "❚❚";
      updateCardPlayStates();
    });
  }

  async function init() {
    bindEvents();
    try {
      const res = await fetch("/classical/pieces.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      allPieces = await res.json();
      populateFacets();
      applyFilters();
    } catch (err) {
      elResultsCount.textContent = `Could not load classical music database (${err.message}).`;
    }
  }

  init();
})();
