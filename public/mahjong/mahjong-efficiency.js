/* Mahjong Efficiency Theory — Interactive Engine & Lessons */
(function () {
  "use strict";

  // =========================================================================
  // 1. TILE REPRESENTATION & PARSING (0..33)
  // =========================================================================
  const SUIT_NAMES = ["Man", "Pin", "Sou", "Honor"];
  const HONOR_CHARS = ["東", "南", "西", "北", "白", "發", "中"];
  const HONOR_NAMES = [
    "East (東)", "South (南)", "West (西)", "North (北)",
    "White Dragon (白)", "Green Dragon (發)", "Red Dragon (中)"
  ];
  const KANJI_NUMS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];

  function tileCode(id) {
    if (id < 9) return (id + 1) + "m";
    if (id < 18) return (id - 8) + "p";
    if (id < 27) return (id - 17) + "s";
    return (id - 26) + "z";
  }

  function tileLabel(id) {
    if (id < 9) return `${id + 1} Man`;
    if (id < 18) return `${id - 8} Pin`;
    if (id < 27) return `${id - 17} Sou`;
    return HONOR_NAMES[id - 27];
  }

  function parseTiles(str) {
    const out = [];
    let buf = [];
    for (const ch of str.trim()) {
      if (ch >= "1" && ch <= "9") {
        buf.push(Number(ch));
      } else if (ch === "m" || ch === "p" || ch === "s" || ch === "z") {
        const offset = ch === "m" ? 0 : ch === "p" ? 9 : ch === "s" ? 18 : 27;
        for (const n of buf) {
          if (ch === "z" && n > 7) continue;
          out.push(offset + n - 1);
        }
        buf = [];
      }
    }
    return out;
  }

  function tilesToCounts(tiles) {
    const c = new Int8Array(34);
    for (const t of tiles) c[t]++;
    return c;
  }

  // =========================================================================
  // 2. CRISP SVG TILE RENDERER
  // =========================================================================
  function pinCircles(n) {
    const layouts = {
      1: [[50, 52, 19, "#c0392b", true]],
      2: [[50, 30, 13, "#1b4f72"], [50, 74, 13, "#1b4f72"]],
      3: [[28, 26, 11, "#1b4f72"], [50, 52, 11, "#c0392b"], [72, 78, 11, "#1e8449"]],
      4: [[31, 30, 12, "#1b4f72"], [69, 30, 12, "#1b4f72"], [31, 74, 12, "#1b4f72"], [69, 74, 12, "#1b4f72"]],
      5: [[29, 28, 10.5, "#1b4f72"], [71, 28, 10.5, "#1b4f72"], [50, 52, 10.5, "#c0392b"], [29, 76, 10.5, "#1e8449"], [71, 76, 10.5, "#1e8449"]],
      6: [[32, 24, 10, "#1e8449"], [68, 24, 10, "#1e8449"], [32, 54, 10, "#c0392b"], [68, 54, 10, "#c0392b"], [32, 78, 10, "#c0392b"], [68, 78, 10, "#c0392b"]],
      7: [[27, 22, 8.5, "#1e8449"], [50, 29, 8.5, "#1e8449"], [73, 36, 8.5, "#1e8449"], [32, 57, 9.5, "#c0392b"], [68, 57, 9.5, "#c0392b"], [32, 81, 9.5, "#c0392b"], [68, 81, 9.5, "#c0392b"]],
      8: [[32, 20, 8.5, "#1b4f72"], [68, 20, 8.5, "#1b4f72"], [32, 41, 8.5, "#1b4f72"], [68, 41, 8.5, "#1b4f72"], [32, 62, 8.5, "#1b4f72"], [68, 62, 8.5, "#1b4f72"], [32, 83, 8.5, "#1b4f72"], [68, 83, 8.5, "#1b4f72"]],
      9: [[25, 24, 8.5, "#1e8449"], [50, 24, 8.5, "#1e8449"], [75, 24, 8.5, "#1e8449"], [25, 52, 8.5, "#c0392b"], [50, 52, 8.5, "#c0392b"], [75, 52, 8.5, "#c0392b"], [25, 80, 8.5, "#1b4f72"], [50, 80, 8.5, "#1b4f72"], [75, 80, 8.5, "#1b4f72"]]
    };
    return (layouts[n] || []).map(([cx, cy, r, col, isOne]) => {
      if (isOne) {
        return `<circle cx="${cx}" cy="${cy}" r="${r + 4}" fill="none" stroke="#1b4f72" stroke-width="3.5"/>
                <circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="${col}"/>
                <circle cx="${cx}" cy="${cy}" r="6" fill="#fff"/>`;
      }
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/>
              <circle cx="${cx}" cy="${cy}" r="${r * 0.45}" fill="none" stroke="#fff" stroke-width="1.8"/>`;
    }).join("");
  }

  function souSticks(n) {
    if (n === 1) {
      return `<g transform="translate(50,53)">
        <ellipse cx="0" cy="4" rx="18" ry="24" fill="#1e8449" opacity="0.16"/>
        <path d="M-12,-14 C-4,-24 10,-22 14,-8 C18,6 8,24 -6,24 C-16,24 -18,12 -10,4 C-18,-2 -18,-8 -12,-14 Z" fill="#1e8449"/>
        <circle cx="-3" cy="-10" r="3" fill="#fff"/>
        <path d="M-16,-12 L-8,-14 L-10,-8 Z" fill="#c0392b"/>
        <path d="M2,0 C10,-2 14,6 6,12" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/>
      </g>`;
    }
    const stick = (x, y, h, col) =>
      `<rect x="${x - 3.6}" y="${y}" width="7.2" height="${h}" rx="3.2" fill="${col}"/>
       <line x1="${x - 4.2}" y1="${y + h * 0.5}" x2="${x + 4.2}" y2="${y + h * 0.5}" stroke="#fff" stroke-width="1.8"/>`;
    const rows = {
      2: [[50, 16, 29, "#1e8449"], [50, 57, 29, "#1e8449"]],
      3: [[50, 16, 28, "#1e8449"], [33, 57, 28, "#1e8449"], [67, 57, 28, "#1e8449"]],
      4: [[34, 16, 28, "#1e8449"], [66, 16, 28, "#1e8449"], [34, 57, 28, "#1e8449"], [66, 57, 28, "#1e8449"]],
      5: [[26, 16, 28, "#1e8449"], [74, 16, 28, "#1e8449"], [50, 37, 28, "#c0392b"], [26, 57, 28, "#1e8449"], [74, 57, 28, "#1e8449"]],
      6: [[28, 16, 28, "#1e8449"], [50, 16, 28, "#1e8449"], [72, 16, 28, "#1e8449"], [28, 57, 28, "#1e8449"], [50, 57, 28, "#1e8449"], [72, 57, 28, "#1e8449"]],
      7: [[50, 11, 22, "#c0392b"], [28, 40, 22, "#1e8449"], [50, 40, 22, "#1e8449"], [72, 40, 22, "#1e8449"], [28, 68, 22, "#1e8449"], [50, 68, 22, "#1e8449"], [72, 68, 22, "#1e8449"]],
      8: [[26, 15, 27, "#1e8449"], [42, 15, 27, "#1e8449"], [58, 15, 27, "#1e8449"], [74, 15, 27, "#1e8449"], [26, 58, 27, "#1e8449"], [42, 58, 27, "#1e8449"], [58, 58, 27, "#1e8449"], [74, 58, 27, "#1e8449"]],
      9: [[27, 11, 22, "#1e8449"], [50, 11, 22, "#c0392b"], [73, 11, 22, "#1b4f72"], [27, 40, 22, "#1e8449"], [50, 40, 22, "#c0392b"], [73, 40, 22, "#1b4f72"], [27, 68, 22, "#1e8449"], [50, 68, 22, "#c0392b"], [73, 68, 22, "#1b4f72"]]
    };
    return (rows[n] || []).map(([x, y, h, col]) => stick(x, y, h, col)).join("");
  }

  function renderTileSVG(id) {
    let body = "";
    if (id < 9) {
      const n = id + 1;
      body = `
        <text x="50" y="44" text-anchor="middle" font-family="serif" font-weight="800" font-size="36" fill="#17151f">${KANJI_NUMS[id]}</text>
        <text x="50" y="84" text-anchor="middle" font-family="serif" font-weight="800" font-size="34" fill="#c0392b">萬</text>
        <text x="14" y="20" font-family="sans-serif" font-weight="700" font-size="13" fill="#7d7688">${n}m</text>`;
    } else if (id < 18) {
      const n = id - 8;
      body = `${pinCircles(n)}
        <text x="12" y="18" font-family="sans-serif" font-weight="700" font-size="12" fill="#7d7688">${n}p</text>`;
    } else if (id < 27) {
      const n = id - 17;
      body = `${souSticks(n)}
        <text x="12" y="18" font-family="sans-serif" font-weight="700" font-size="12" fill="#7d7688">${n}s</text>`;
    } else {
      const z = id - 27;
      if (z === 4) {
        // White Dragon (Haku)
        body = `<rect x="22" y="18" width="56" height="68" rx="6" fill="none" stroke="#1b4f72" stroke-width="5"/>
                <rect x="29" y="25" width="42" height="54" rx="3" fill="none" stroke="#1b4f72" stroke-width="1.8" stroke-dasharray="4 3"/>`;
      } else {
        const col = z === 5 ? "#1e8449" : z === 6 ? "#c0392b" : "#17151f";
        body = `<text x="50" y="66" text-anchor="middle" font-family="serif" font-weight="800" font-size="50" fill="${col}">${HONOR_CHARS[z]}</text>`;
      }
    }
    return `<svg viewBox="0 0 100 105" aria-hidden="true">${body}</svg>`;
  }

  function createTileEl(id, opts = {}) {
    const el = document.createElement(opts.asButton ? "button" : "span");
    if (opts.asButton) el.type = "button";
    el.className = "mj-tile" +
      (opts.size === "sm" ? " is-sm" : opts.size === "xs" ? " is-xs" : "") +
      (opts.clickable ? " is-clickable" : "") +
      (opts.tsumo ? " is-tsumo" : "") +
      (opts.selected ? " is-selected" : "") +
      (opts.best ? " is-best" : "");
    el.title = tileLabel(id);
    el.setAttribute("aria-label", tileLabel(id));
    el.innerHTML = renderTileSVG(id);
    return el;
  }

  // =========================================================================
  // 3. EXACT SHANTEN & UKEIRE ENGINE
  // =========================================================================
  function calcStandardShanten(counts) {
    let best = 8;
    const c = counts.slice();

    // Honor melds & taatsu (pairs)
    let honorMelds = 0;
    let honorPairs = 0;
    for (let i = 27; i < 34; i++) {
      if (c[i] >= 3) honorMelds++;
      else if (c[i] === 2) honorPairs++;
    }

    // Search numbered suits (0..8, 9..17, 18..26)
    let melds = honorMelds;
    let taatsu = 0;
    let pairs = honorPairs;

    function updateBest() {
      // Standard formula: 8 - 2*M - T - P, where M + T <= 4 and P in {0, 1}
      // If we have >= 1 pair, we can use 1 as head and remaining pairs as taatsu!
      let m = melds;
      let hasHead = pairs > 0 ? 1 : 0;
      let t = taatsu + (pairs > 0 ? pairs - 1 : 0);
      if (m + t > 4) t = 4 - m;
      const sh = 8 - 2 * m - t - hasHead;
      if (sh < best) best = sh;
    }

    function dfsSuit(idx, suitEnd) {
      while (idx < suitEnd && c[idx] === 0) idx++;
      if (idx >= suitEnd) {
        if (suitEnd === 9) dfsSuit(9, 18);
        else if (suitEnd === 18) dfsSuit(18, 27);
        else updateBest();
        return;
      }

      const rel = idx % 9;
      // 1. Try triplet
      if (c[idx] >= 3) {
        c[idx] -= 3;
        melds++;
        dfsSuit(idx, suitEnd);
        melds--;
        c[idx] += 3;
      }
      // 2. Try sequence
      if (rel <= 6 && c[idx + 1] > 0 && c[idx + 2] > 0) {
        c[idx]--; c[idx + 1]--; c[idx + 2]--;
        melds++;
        dfsSuit(idx, suitEnd);
        melds--;
        c[idx]++; c[idx + 1]++; c[idx + 2]++;
      }
      // 3. Try pair
      if (c[idx] >= 2) {
        c[idx] -= 2;
        pairs++;
        dfsSuit(idx, suitEnd);
        pairs--;
        c[idx] += 2;
      }
      // 4. Try adjacent taatsu (ryanmen/penchan)
      if (rel <= 7 && c[idx + 1] > 0) {
        c[idx]--; c[idx + 1]--;
        taatsu++;
        dfsSuit(idx, suitEnd);
        taatsu--;
        c[idx]++; c[idx + 1]++;
      }
      // 5. Try gap taatsu (kanchan)
      if (rel <= 6 && c[idx + 2] > 0) {
        c[idx]--; c[idx + 2]--;
        taatsu++;
        dfsSuit(idx, suitEnd);
        taatsu--;
        c[idx]++; c[idx + 2]++;
      }
      // 6. Skip this tile as isolated
      const saved = c[idx];
      c[idx] = 0;
      dfsSuit(idx + 1, suitEnd);
      c[idx] = saved;
    }

    dfsSuit(0, 9);
    return best;
  }

  function calcChiitoitsuShanten(counts) {
    let pairs = 0;
    let kinds = 0;
    for (let i = 0; i < 34; i++) {
      if (counts[i] > 0) kinds++;
      if (counts[i] >= 2) pairs++;
    }
    return 6 - pairs + Math.max(0, 7 - kinds);
  }

  function calcKokushiShanten(counts) {
    const terms = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    let unique = 0;
    let hasPair = 0;
    for (const t of terms) {
      if (counts[t] > 0) unique++;
      if (counts[t] >= 2) hasPair = 1;
    }
    return 13 - unique - hasPair;
  }

  function calcShanten(counts) {
    const std = calcStandardShanten(counts);
    const chii = calcChiitoitsuShanten(counts);
    const kokushi = calcKokushiShanten(counts);
    return {
      total: Math.min(std, chii, kokushi),
      standard: std,
      chiitoitsu: chii,
      kokushi: kokushi
    };
  }

  function shantenName(sh) {
    if (sh < 0) return "Complete (Agari!)";
    if (sh === 0) return "Tenpai (Ready!)";
    if (sh === 1) return "1-Shanten (1 away)";
    if (sh === 2) return "2-Shanten (2 away)";
    return `${sh}-Shanten (${sh} away)`;
  }

  function analyze14TileHand(tiles14) {
    const counts = tilesToCounts(tiles14);
    const baseShanten = calcShanten(counts);
    const seenDiscard = new Set();
    const results = [];

    for (const d of tiles14) {
      if (seenDiscard.has(d)) continue;
      seenDiscard.add(d);

      counts[d]--;
      const sh13 = calcShanten(counts);
      const ukeire = [];
      let totalCopies = 0;

      for (let t = 0; t < 34; t++) {
        if (counts[t] >= 4) continue;
        counts[t]++;
        const shAfter = calcShanten(counts);
        counts[t]--;
        if (shAfter.total < sh13.total) {
          const rem = 4 - counts[t];
          ukeire.push({ tile: t, rem });
          totalCopies += rem;
        }
      }

      counts[d]++;
      results.push({
        discard: d,
        shanten: sh13.total,
        standardShanten: sh13.standard,
        ukeire,
        totalCopies,
        kinds: ukeire.length
      });
    }

    results.sort((a, b) => {
      if (a.shanten !== b.shanten) return a.shanten - b.shanten;
      if (b.totalCopies !== a.totalCopies) return b.totalCopies - a.totalCopies;
      if (b.kinds !== a.kinds) return b.kinds - a.kinds;
      return a.discard - b.discard;
    });

    return { baseShanten, results };
  }

  // =========================================================================
  // 4. MODULE NAVIGATION TABS
  // =========================================================================
  const tabBtns = document.querySelectorAll(".mj-tab-btn");
  const panels = document.querySelectorAll(".mj-panel");

  function switchTab(tabId) {
    tabBtns.forEach(b => b.classList.toggle("is-active", b.dataset.tab === tabId));
    panels.forEach(p => p.classList.toggle("is-active", p.id === `panel-${tabId}`));
  }

  tabBtns.forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // =========================================================================
  // 5. MODULE 1: SHAPES & 5-BLOCK THEORY
  // =========================================================================
  const SHAPES = [
    {
      id: "ryanmen",
      name: "Ryanmen (Two-Sided Wait)",
      badge: "8 Tiles · Best",
      badgeClass: "",
      tiles: "45m",
      waits: "36m",
      count: "2 kinds · 8 tiles",
      desc: "Two consecutive middle tiles (like 4–5). Either a 3 or a 6 completes the sequence. This is the gold standard of Mahjong waits—twice as likely to hit as a middle-gap or edge wait."
    },
    {
      id: "kanchan",
      name: "Kanchan (Closed / Gap Wait)",
      badge: "4 Tiles · Weak",
      badgeClass: "is-warn",
      tiles: "35m",
      waits: "4m",
      count: "1 kind · 4 tiles",
      desc: "Two tiles with a gap of one between them (like 3–5). Only a 4 completes the meld. Try to upgrade kanchans into ryanmens whenever you draw an adjacent tile (like drawing 6m to turn 356m into 56m)."
    },
    {
      id: "penchan",
      name: "Penchan (Edge Wait)",
      badge: "4 Tiles · Weak",
      badgeClass: "is-warn",
      tiles: "12m",
      waits: "3m",
      count: "1 kind · 4 tiles",
      desc: "A 1–2 or 8–9 edge pair. Because there is no 0 or 10 tile, only a 3 (or 7) can complete it. Even worse than a kanchan because 1–2 cannot easily expand outward."
    },
    {
      id: "tanki",
      name: "Tanki (Single Pair Wait)",
      badge: "3 Tiles · Pair",
      badgeClass: "is-gold",
      tiles: "5p",
      waits: "5p",
      count: "1 kind · 3 tiles",
      desc: "Waiting on a single tile to form your pair (head). Only 3 copies remain in the wall. However, a single middle tile is great for shifting into a ryanmen if you draw 4p or 6p."
    },
    {
      id: "shanpon",
      name: "Shanpon (Dual-Pair Wait)",
      badge: "4 Tiles · Pair/Triplet",
      badgeClass: "is-gold",
      tiles: "33s77p",
      waits: "3s7p",
      count: "2 kinds · 4 tiles",
      desc: "Two pairs competing to become a triplet + pair. Whichever comes first becomes the triplet, and the other stays as your pair. Slightly weaker than a ryanmen (4 tiles vs 8), unless one pair is an honor."
    },
    {
      id: "nobetan",
      name: "Nobetan (4-Tile Stretch)",
      badge: "6 Tiles · Flexible",
      badgeClass: "",
      tiles: "2345s",
      waits: "25s",
      count: "2 kinds · 6 tiles",
      desc: "Four consecutive tiles. Can be read as (234)+5 or 2+(345), waiting on either end (2s or 5s) to finish a meld + pair. Very flexible when you don't have a pair yet!"
    },
    {
      id: "nakabukure",
      name: "Nakabukure (Bulging Middle)",
      badge: "6–8 Tiles · Powerhouse",
      badgeClass: "",
      tiles: "3445p",
      waits: "23456p",
      count: "Upgrades easily!",
      desc: "A sequence with a duplicated middle tile (3–4–4–5). It acts as a sequence (345) + floating 4, OR a pair (44) + ryanmen (35? no, 34+45!). Drawing 2p, 3p, 5p, or 6p creates a ryanmen or second meld effortlessly."
    },
    {
      id: "sanmenchan",
      name: "Sanmenchan (3-Sided Wait)",
      badge: "11 Tiles · Dream Wait",
      badgeClass: "",
      tiles: "23456m",
      waits: "147m",
      count: "3 kinds · 11 tiles",
      desc: "Five consecutive tiles (2–3–4–5–6) waiting for a pair? Actually, 23456 + a pair waits on 1, 4, or 7 to complete two melds! Three-sided waits win dramatically faster than single waits."
    }
  ];

  const shapeGrid = document.getElementById("mj-shape-grid");
  const shapeDetail = document.getElementById("mj-shape-detail");

  function renderShapeDetail(shape) {
    const exTiles = parseTiles(shape.tiles);
    const waitTiles = parseTiles(shape.waits);
    shapeDetail.innerHTML = "";

    const visual = document.createElement("div");
    visual.className = "mj-table";
    visual.style.padding = "0.85rem 1rem";

    const row = document.createElement("div");
    row.className = "mj-hand-row";
    exTiles.forEach(t => row.appendChild(createTileEl(t, { size: "sm" })));

    const arrow = document.createElement("span");
    arrow.style.cssText = "margin: 0 0.45rem; font-weight: 700; color: #f7c948;";
    arrow.textContent = "→";
    row.appendChild(arrow);

    waitTiles.forEach(t => row.appendChild(createTileEl(t, { size: "sm", best: true })));
    visual.appendChild(row);

    const copy = document.createElement("div");
    copy.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.35rem;">
        <strong style="font-size:1.1rem;">${shape.name}</strong>
        <span class="mj-badge ${shape.badgeClass}">${shape.count}</span>
      </div>
      <p style="margin:0;color:#3d3948;line-height:1.6;">${shape.desc}</p>
    `;

    shapeDetail.appendChild(visual);
    shapeDetail.appendChild(copy);
  }

  if (shapeGrid && shapeDetail) {
    SHAPES.forEach((s, idx) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "mj-shape-card" + (idx === 0 ? " is-active" : "");

      const top = document.createElement("div");
      top.className = "mj-shape-top";
      top.innerHTML = `<strong>${s.name.split(" (")[0]}</strong><span class="mj-badge ${s.badgeClass}">${s.badge}</span>`;

      const mini = document.createElement("div");
      mini.className = "mj-hand-row";
      mini.style.justifyContent = "flex-start";
      parseTiles(s.tiles).forEach(t => mini.appendChild(createTileEl(t, { size: "xs" })));

      card.appendChild(top);
      card.appendChild(mini);
      card.addEventListener("click", () => {
        shapeGrid.querySelectorAll(".mj-shape-card").forEach(c => c.classList.remove("is-active"));
        card.classList.add("is-active");
        renderShapeDetail(s);
      });
      shapeGrid.appendChild(card);
    });
    renderShapeDetail(SHAPES[0]);
  }

  // =========================================================================
  // 6. MODULE 2: 5 CORE RULES ("Test in Lab" buttons)
  // =========================================================================
  document.querySelectorAll("[data-lab-hand]").forEach(btn => {
    btn.addEventListener("click", () => {
      const handStr = btn.getAttribute("data-lab-hand");
      loadHandIntoLab(parseTiles(handStr));
      switchTab("lab");
      document.getElementById("panel-lab")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  // =========================================================================
  // 7. MODULE 3: LIVE EFFICIENCY LAB (SHANTEN & UKEIRE)
  // =========================================================================
  const LAB_PRESETS = [
    { label: "5-Block Dilemma", hand: "234m2356p4578s117z" },
    { label: "Overlap Trap", hand: "2335m456p34s678p55z" },
    { label: "Headless Hand", hand: "2345m34p567s2367p9s" },
    { label: "Nakabukure Power", hand: "3445m23p567s45p88s1z" },
    { label: "7 Pairs vs Standard", hand: "1144m2266p3378s55z" }
  ];

  let labHand = parseTiles(LAB_PRESETS[0].hand);
  let labSelectedDiscard = null;

  const labHandEl = document.getElementById("mj-lab-hand");
  const labStatsEl = document.getElementById("mj-lab-stats");
  const labResultsEl = document.getElementById("mj-lab-results");
  const labPickerEl = document.getElementById("mj-lab-picker");
  const labPresetsEl = document.getElementById("mj-lab-presets");

  function loadHandIntoLab(tiles) {
    labHand = tiles.slice(0, 14).sort((a, b) => a - b);
    labSelectedDiscard = null;
    renderLab();
  }

  function dealRandomHand() {
    const wall = [];
    for (let t = 0; t < 34; t++) {
      for (let k = 0; k < 4; k++) wall.push(t);
    }
    for (let i = wall.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [wall[i], wall[j]] = [wall[j], wall[i]];
    }
    loadHandIntoLab(wall.slice(0, 14));
  }

  function renderLabPicker() {
    if (!labPickerEl) return;
    labPickerEl.innerHTML = "";
    const counts = tilesToCounts(labHand);
    const suits = [
      { name: "Man", start: 0, end: 9 },
      { name: "Pin", start: 9, end: 18 },
      { name: "Sou", start: 18, end: 27 },
      { name: "Honor", start: 27, end: 34 }
    ];
    suits.forEach(s => {
      const row = document.createElement("div");
      row.className = "mj-picker-row";
      const lbl = document.createElement("span");
      lbl.className = "mj-picker-suit";
      lbl.textContent = s.name;
      row.appendChild(lbl);

      for (let t = s.start; t < s.end; t++) {
        const btn = createTileEl(t, { size: "xs", asButton: true });
        btn.classList.add("mj-picker-tile-btn");
        btn.disabled = counts[t] >= 4 || labHand.length >= 14;
        btn.addEventListener("click", () => {
          if (labHand.length < 14 && counts[t] < 4) {
            labHand.push(t);
            labHand.sort((a, b) => a - b);
            labSelectedDiscard = null;
            renderLab();
          }
        });
        row.appendChild(btn);
      }
      labPickerEl.appendChild(row);
    });
  }

  function renderLab() {
    if (!labHandEl || !labStatsEl || !labResultsEl) return;
    labHandEl.innerHTML = "";

    const analysis = labHand.length === 14 ? analyze14TileHand(labHand) : null;
    const bestDiscard = analysis && analysis.results.length > 0 ? analysis.results[0].discard : null;

    labHand.forEach((t, idx) => {
      const el = createTileEl(t, {
        clickable: true,
        selected: labSelectedDiscard === t,
        best: bestDiscard === t && labSelectedDiscard === null
      });
      el.title = `Click to remove ${tileLabel(t)} from hand`;
      el.addEventListener("click", () => {
        labHand.splice(idx, 1);
        labSelectedDiscard = null;
        renderLab();
      });
      labHandEl.appendChild(el);
    });

    renderLabPicker();

    if (labHand.length < 14) {
      labStatsEl.innerHTML = `
        <div class="mj-stat-box"><span>Hand Size</span><strong>${labHand.length} / 14</strong></div>
        <div class="mj-stat-box"><span>Status</span><strong>Add ${14 - labHand.length} more tile(s)</strong></div>
      `;
      labResultsEl.innerHTML = `<p class="mj-lead" style="margin:0.5rem 0 0;">Click tiles in the picker below to complete your 14-tile hand.</p>`;
      return;
    }

    const best = analysis.results[0];
    const minSh = best.shanten;
    const maxUkeire = Math.max(1, best.totalCopies);

    labStatsEl.innerHTML = `
      <div class="mj-stat-box">
        <span>Current Shanten</span>
        <strong>${shantenName(analysis.baseShanten.total)}</strong>
      </div>
      <div class="mj-stat-box">
        <span>Best Discard</span>
        <strong>${tileCode(best.discard)} (${tileLabel(best.discard)})</strong>
      </div>
      <div class="mj-stat-box">
        <span>Peak Ukeire</span>
        <strong>${best.totalCopies} tiles (${best.kinds} kinds)</strong>
      </div>
    `;

    labResultsEl.innerHTML = "";
    analysis.results.forEach(r => {
      const isOptimal = r.shanten === minSh && r.totalCopies === best.totalCopies;
      const isBackwards = r.shanten > minSh;
      const row = document.createElement("div");
      row.className = "mj-ukeire-row" +
        (isOptimal ? " is-optimal" : "") +
        (labSelectedDiscard === r.discard ? " is-selected" : "");

      const left = document.createElement("div");
      left.style.cssText = "display:flex;align-items:center;gap:0.55rem;";
      left.appendChild(createTileEl(r.discard, { size: "sm" }));
      const tag = document.createElement("div");
      tag.innerHTML = `<strong style="font-size:0.9rem;">Cut ${tileCode(r.discard)}</strong>
        <div style="font-size:0.75rem;color:${isBackwards ? "#9e2a2b" : "#5b5666"};">
          ${isOptimal ? "Optimal" : isBackwards ? `Backwards (${r.shanten}-shanten)` : `${r.shanten}-shanten`}
        </div>`;
      left.appendChild(tag);

      const mid = document.createElement("div");
      const tilesWrap = document.createElement("div");
      tilesWrap.className = "mj-ukeire-tiles";
      if (r.ukeire.length === 0) {
        tilesWrap.innerHTML = `<span style="font-size:0.82rem;color:#7a7485;">No improving draws</span>`;
      } else {
        r.ukeire.forEach(u => tilesWrap.appendChild(createTileEl(u.tile, { size: "xs" })));
      }
      const bar = document.createElement("div");
      bar.className = "mj-bar-track";
      const pct = isBackwards ? 8 : Math.max(6, Math.round((r.totalCopies / maxUkeire) * 100));
      bar.innerHTML = `<div class="mj-bar-fill" style="width:${pct}%;${isBackwards ? "background:#c0392b;" : ""}"></div>`;
      mid.appendChild(tilesWrap);
      mid.appendChild(bar);

      const right = document.createElement("div");
      right.className = "mj-ukeire-count";
      right.innerHTML = `<strong>${r.totalCopies} tiles</strong><span>${r.kinds} kinds</span>`;

      row.appendChild(left);
      row.appendChild(mid);
      row.appendChild(right);

      row.addEventListener("click", () => {
        labSelectedDiscard = labSelectedDiscard === r.discard ? null : r.discard;
        renderLab();
      });

      labResultsEl.appendChild(row);
    });
  }

  if (labPresetsEl) {
    LAB_PRESETS.forEach(p => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mj-btn";
      b.textContent = p.label;
      b.addEventListener("click", () => loadHandIntoLab(parseTiles(p.hand)));
      labPresetsEl.appendChild(b);
    });
  }
  document.getElementById("mj-lab-random")?.addEventListener("click", dealRandomHand);
  document.getElementById("mj-lab-clear")?.addEventListener("click", () => {
    labHand = [];
    labSelectedDiscard = null;
    renderLab();
  });
  renderLab();

  // =========================================================================
  // 8. MODULE 4: GUIDED INTERACTIVE DRILLS (10 PROGRESSIVE PUZZLES)
  // =========================================================================
  const DRILLS = [
    {
      level: "Beginner",
      title: "Drop the Isolated Honor",
      hand: "234m345p678s45p22m7z",
      explanation: "You already have 3 complete melds (234m, 345p, 678s), a pair (22m), and a ryanmen wait (45p). The lone Red Dragon (7z) cannot form a sequence, so discarding it puts you immediately into Tenpai waiting on 3p or 6p (7 remaining tiles: 3× 3p + 4× 6p)!"
    },
    {
      level: "Beginner",
      title: "Middle Tile vs. Terminal",
      hand: "123m456p789s22m5p9s1z",
      explanation: "First drop 1z? Even if 1z weren't there, notice how 5p connects to 3,4,6,7p (4 neighbors), whereas 9s only connects to 7,8s. Here, 1z is completely isolated and contributes zero to your 5 blocks—cut 1z first."
    },
    {
      level: "Beginner",
      title: "The 6th Block Problem",
      hand: "234m567p12m67s88p34s",
      explanation: "Count your blocks: (1) 234m, (2) 567p, (3) 88p pair, (4) 34s ryanmen, (5) 67s ryanmen, (6) 12m penchan. You have 6 blocks when you only need 5! Cut 1m (or 2m) to keep the superior 34s and 67s two-sided waits."
    },
    {
      level: "Beginner",
      title: "Upgrade Kanchan to Ryanmen",
      hand: "234m45p678s24m66s99p",
      explanation: "Count the blocks: 234m (meld), 678s (meld), 66s (pair), 99p (pair), 45p (ryanmen), 24m (kanchan). You have 6 blocks! The 24m kanchan only accepts 3m (4 tiles), whereas 45p accepts 3p/6p and you already have two pairs. Dropping 2m (or 4m) locks in 1-shanten."
    },
    {
      level: "Intermediate",
      title: "The Overlap Trap",
      hand: "2335m456p34s678p55z",
      explanation: "Look closely at 2335m: 23m waits on 1m/4m, and 35m waits on 4m—they overlap on 4m! Meanwhile 34s is a clean ryanmen. Cutting 5m eliminates the weak 35m kanchan while keeping 23m + 3m (which can pair up!)."
    },
    {
      level: "Intermediate",
      title: "Headless Hand Flexibility",
      hand: "2345m34p567s2367p9s",
      explanation: "You have no pair yet (headless). Notice 9s is an isolated terminal, while 2345m is a Nobetan (4-tile stretch) that easily makes a pair on 2m or 5m! Discard 9s immediately to maximize pair + sequence draws."
    },
    {
      level: "Intermediate",
      title: "Three Pairs vs. Two Pairs",
      hand: "22m45p678s33p78s55z6s",
      explanation: "With 3 pairs (22m, 33p, 55z) plus 45p and 678s+678? Wait—look at how 678s + 6s + 78s connects, or how breaking one pair maximizes your ryanmen waits. Check the ukeire math!"
    },
    {
      level: "Advanced",
      title: "Nakabukure Magic (3445)",
      hand: "3445m23p567s45p88s1z",
      explanation: "The 3445m shape is a powerhouse: it already contains a 345m meld plus a floating 4m, OR 34m + 45m. Cut the isolated 1z to preserve every single draw that improves 3445m, 23p, or 45p."
    },
    {
      level: "Advanced",
      title: "Keeping the Best Tenpai",
      hand: "345m234p56s789s44p6m",
      explanation: "You are already 1-shanten or Tenpai! Look at 6m vs 44p vs 56s: 345m, 234p, 789s are 3 melds, 44p is your pair, and 56s is your ryanmen wait. The lone 6m is extra—discarding 6m puts you in Tenpai on 4s/7s!"
    },
    {
      level: "Advanced",
      title: "Seven Pairs vs. Standard",
      hand: "1144m2266p3378s55z",
      explanation: "You have 6 pairs! That means you are 1-shanten for Chiitoitsu (Seven Pairs), waiting on any single tile (7s or 8s) to pair up. Standard hand is much further away. Discard 7s or 8s to stay 1-shanten for Seven Pairs!"
    }
  ];

  let drillIdx = 0;
  let drillAnswered = false;
  let drillScore = 0;
  let drillAttempted = 0;

  const drillProgressEl = document.getElementById("mj-drill-progress");
  const drillHandEl = document.getElementById("mj-drill-hand");
  const drillFeedbackEl = document.getElementById("mj-drill-feedback");

  function renderDrill() {
    if (!drillProgressEl || !drillHandEl || !drillFeedbackEl) return;
    const d = DRILLS[drillIdx];
    const tiles = parseTiles(d.hand).sort((a, b) => a - b);
    const analysis = analyze14TileHand(tiles);
    const best = analysis.results[0];
    const optimalDiscards = new Set(
      analysis.results
        .filter(r => r.shanten === best.shanten && r.totalCopies === best.totalCopies)
        .map(r => r.discard)
    );

    drillProgressEl.innerHTML = `
      <span>Puzzle ${drillIdx + 1} of ${DRILLS.length} · <span class="mj-badge">${d.level}</span> <strong>${d.title}</strong></span>
      <span>Score: <strong>${drillScore} / ${drillAttempted}</strong></span>
    `;

    drillHandEl.innerHTML = "";
    tiles.forEach(t => {
      const el = createTileEl(t, { clickable: !drillAnswered });
      if (!drillAnswered) {
        el.addEventListener("click", () => handleDrillPick(t, analysis, optimalDiscards, d));
      } else if (optimalDiscards.has(t)) {
        el.classList.add("is-best");
      }
      drillHandEl.appendChild(el);
    });

    if (!drillAnswered) {
      drillFeedbackEl.style.display = "none";
      drillFeedbackEl.innerHTML = "";
    }
  }

  function handleDrillPick(picked, analysis, optimalDiscards, drill) {
    if (drillAnswered) return;
    drillAnswered = true;
    drillAttempted++;

    const isCorrect = optimalDiscards.has(picked);
    if (isCorrect) drillScore++;

    const pickedRes = analysis.results.find(r => r.discard === picked);
    const bestRes = analysis.results[0];

    renderDrill();

    drillFeedbackEl.style.display = "block";
    drillFeedbackEl.className = "mj-feedback" + (isCorrect ? "" : " is-wrong");
    drillFeedbackEl.innerHTML = `
      <h4>${isCorrect ? "✓ Optimal Discard!" : `✗ Suboptimal — Best is ${tileCode(bestRes.discard)} (${tileLabel(bestRes.discard)})`}</h4>
      <p style="margin:0 0 0.65rem;color:#3d3948;line-height:1.6;">${drill.explanation}</p>
      <div style="display:flex;flex-wrap:wrap;gap:1rem;font-size:0.88rem;">
        <div><strong>Your choice (${tileCode(picked)}):</strong> ${pickedRes.totalCopies} ukeire tiles (${pickedRes.shanten}-shanten)</div>
        <div><strong>Optimal (${tileCode(bestRes.discard)}):</strong> ${bestRes.totalCopies} ukeire tiles (${bestRes.shanten}-shanten)</div>
      </div>
    `;
  }

  document.getElementById("mj-drill-prev")?.addEventListener("click", () => {
    drillIdx = (drillIdx - 1 + DRILLS.length) % DRILLS.length;
    drillAnswered = false;
    renderDrill();
  });

  document.getElementById("mj-drill-next")?.addEventListener("click", () => {
    drillIdx = (drillIdx + 1) % DRILLS.length;
    drillAnswered = false;
    renderDrill();
  });

  renderDrill();

  // Render hero sample tiles
  const heroTilesEl = document.getElementById("mj-hero-tiles");
  if (heroTilesEl) {
    parseTiles("234m45p678s").forEach(t => heroTilesEl.appendChild(createTileEl(t, { size: "sm" })));
  }

  // Render static mini-tile examples in Module 1 & 2
  document.querySelectorAll("[data-mj-tiles]").forEach(el => {
    const str = el.getAttribute("data-mj-tiles");
    const sz = el.getAttribute("data-mj-size") || "sm";
    el.innerHTML = "";
    parseTiles(str).forEach(t => el.appendChild(createTileEl(t, { size: sz })));
  });
})();
