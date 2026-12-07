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

  /* ======================== Real Audio Sample Engine ======================== */
  class RealAudioEngine {
    constructor() {
      this.audio = new Audio();
      this.audio.preload = "auto";
      this.volume = 0.75;
      this.audio.volume = this.volume;

      this.currentPiece = null;
      this.isPlaying = false;
      this.isPaused = false;
      this.sampleMode = true; // true = 28s highlight clip, false = full recording
      this.rafId = null;
      this.onTick = null;
      this.onEnded = null;
      this.onError = null;
      this.pendingSeek = null;

      this.audio.addEventListener("loadedmetadata", () => {
        if (this.pendingSeek !== null) {
          try {
            this.audio.currentTime = this.pendingSeek;
          } catch (_) {}
          this.pendingSeek = null;
        }
      });

      this.audio.addEventListener("ended", () => {
        this.stop(false);
        if (this.onEnded) this.onEnded();
      });

      this.audio.addEventListener("error", () => {
        this.isPlaying = false;
        this.isPaused = false;
        cancelAnimationFrame(this.rafId);
        if (this.onError) this.onError();
      });
    }

    setVolume(val) {
      this.volume = Math.max(0, Math.min(1, val));
      this.audio.volume = this.volume;
    }

    getWindow() {
      if (!this.currentPiece) return { start: 0, len: 28 };
      const fullDur = this.audio.duration && isFinite(this.audio.duration)
        ? this.audio.duration
        : (this.currentPiece.fullDuration || 30);
      if (!this.sampleMode) {
        return { start: 0, len: fullDur };
      }
      const start = Math.min(this.currentPiece.sampleStart || 0, Math.max(0, fullDur - 5));
      const len = Math.min(this.currentPiece.sampleDuration || 28, Math.max(5, fullDur - start));
      return { start, len };
    }

    play(piece, offsetInWindow = 0) {
      if (!piece || !piece.audioUrl) return;
      const isSamePiece = this.currentPiece && this.currentPiece.id === piece.id;
      this.currentPiece = piece;

      const startSec = this.sampleMode ? (piece.sampleStart || 0) : 0;
      const targetTime = startSec + offsetInWindow;

      if (!isSamePiece || this.audio.src !== piece.audioUrl) {
        this.audio.pause();
        this.pendingSeek = targetTime > 0 ? targetTime : null;
        this.audio.src = piece.audioUrl;
        this.audio.load();
      } else {
        try {
          this.audio.currentTime = targetTime;
        } catch (_) {
          this.pendingSeek = targetTime;
        }
      }

      this.isPlaying = true;
      this.isPaused = false;
      const playPromise = this.audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          this.isPlaying = false;
          if (this.onError) this.onError();
        });
      }
      this.startTicker();
    }

    pause() {
      if (!this.isPlaying) return;
      this.audio.pause();
      this.isPlaying = false;
      this.isPaused = true;
      cancelAnimationFrame(this.rafId);
      const win = this.getWindow();
      const elapsed = Math.max(0, this.audio.currentTime - win.start);
      if (this.onTick) this.onTick(Math.min(elapsed, win.len), win.len);
    }

    resume() {
      if (!this.isPaused || !this.currentPiece) return;
      this.isPlaying = true;
      this.isPaused = false;
      this.audio.play().catch(() => {});
      this.startTicker();
    }

    stop(notify = true) {
      cancelAnimationFrame(this.rafId);
      this.audio.pause();
      this.isPlaying = false;
      this.isPaused = false;
      const win = this.getWindow();
      try {
        this.audio.currentTime = win.start;
      } catch (_) {}
      if (notify && this.onTick) {
        this.onTick(0, win.len);
      }
    }

    seekRatio(ratio) {
      if (!this.currentPiece) return;
      const win = this.getWindow();
      const target = win.start + Math.max(0, Math.min(1, ratio)) * win.len;
      try {
        this.audio.currentTime = target;
      } catch (_) {}
      if (this.onTick) {
        this.onTick(Math.max(0, target - win.start), win.len);
      }
    }

    startTicker() {
      cancelAnimationFrame(this.rafId);
      const tick = () => {
        if (!this.isPlaying) return;
        const win = this.getWindow();
        const elapsed = Math.max(0, this.audio.currentTime - win.start);

        if (this.sampleMode && elapsed >= win.len) {
          this.stop(false);
          if (this.onTick) this.onTick(win.len, win.len);
          if (this.onEnded) this.onEnded();
          return;
        }

        if (this.onTick) {
          this.onTick(Math.min(elapsed, win.len), win.len);
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }
  }

  /* ======================== UI & Database Controller ======================== */
  const engine = new RealAudioEngine();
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
  const elModeBtn = document.getElementById("cm-mode-btn");
  const elWikiLink = document.getElementById("cm-wiki-link");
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

    const bars = 16;
    const bw = Math.floor(w / bars) - 2;
    const t = performance.now() / 160;

    for (let i = 0; i < bars; i++) {
      let bh = 4;
      if (engine.isPlaying) {
        const wave = 0.5 + 0.5 * Math.sin(t + i * 0.75) * Math.cos(t * 0.6 + i * 0.3);
        bh = Math.max(4, Math.round(wave * (h - 4)));
        vizCtx.fillStyle = "#5140f5";
      } else {
        vizCtx.fillStyle = "rgba(81, 64, 245, 0.22)";
      }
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

  engine.onError = () => {
    elPlayPauseBtn.textContent = "▶";
    elPlayerComposer.textContent = "Audio stream unavailable — try another piece or click Source.";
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
    elPlayerComposer.textContent = `${piece.composer} · ${piece.key} · Wikimedia Commons`;
    if (elWikiLink) {
      if (piece.wikiPage) {
        elWikiLink.href = piece.wikiPage;
        elWikiLink.hidden = false;
      } else {
        elWikiLink.hidden = true;
      }
    }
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
    const startNote = piece.sampleStart > 0 ? ` @${formatSec(piece.sampleStart)}` : "";
    timbreTag.textContent = `${formatSec(piece.sampleDuration || 28)} clip${startNote}`;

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

    elResultsCount.textContent = `Showing ${filteredPieces.length} of ${allPieces.length} classical works (verified Wikimedia Commons recordings)`;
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

    if (elModeBtn) {
      elModeBtn.addEventListener("click", () => {
        engine.sampleMode = !engine.sampleMode;
        elModeBtn.textContent = engine.sampleMode ? "Sample Clip" : "Full Track";
        elModeBtn.classList.toggle("is-full", !engine.sampleMode);
        if (engine.currentPiece) {
          const win = engine.getWindow();
          const elapsed = Math.max(0, engine.audio.currentTime - win.start);
          elTimeTotal.textContent = formatSec(win.len);
          elTimeCurrent.textContent = formatSec(Math.min(elapsed, win.len));
        }
      });
    }

    elVolume.addEventListener("input", (e) => {
      engine.setVolume(parseFloat(e.target.value));
    });

    elProgressTrack.addEventListener("click", (e) => {
      if (!engine.currentPiece) return;
      const rect = elProgressTrack.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      engine.seekRatio(ratio);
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
