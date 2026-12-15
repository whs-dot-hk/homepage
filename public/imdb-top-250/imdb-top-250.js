(() => {
  'use strict';

  const STORAGE_KEY = 'whs_imdb_top250_watched_v1';
  const DATA_URL = '/imdb-top-250/movies.json';

  const state = {
    movies: [],
    filtered: [],
    watched: new Set(),
    search: '',
    decade: 'all',
    genre: 'all',
    director: '',
    watchFilter: 'all',
    sort: 'rank-asc',
    view: 'grid',
    activeModalId: null,
  };

  const els = {
    search: document.getElementById('imdb-search'),
    decadeFilter: document.getElementById('imdb-decade-filter'),
    genreFilter: document.getElementById('imdb-genre-filter'),
    sort: document.getElementById('imdb-sort'),
    resetBtn: document.getElementById('imdb-reset-btn'),
    randomBtn: document.getElementById('imdb-random-btn'),
    viewBtns: document.querySelectorAll('.imdb-view-btn'),
    watchTabs: document.querySelectorAll('.imdb-watch-tab'),
    decadeChart: document.getElementById('imdb-decade-chart'),
    directorChips: document.getElementById('imdb-director-chips'),
    activeFilters: document.getElementById('imdb-active-filters'),
    resultsCount: document.getElementById('imdb-results-count'),
    catalog: document.getElementById('imdb-catalog'),
    watchedCount: document.getElementById('imdb-watched-count'),
    progressPct: document.getElementById('imdb-progress-pct'),
    progressBar: document.getElementById('imdb-progress-bar'),
    progressFill: document.getElementById('imdb-progress-fill'),
    watchedHours: document.getElementById('imdb-watched-hours'),
    watchedAvg: document.getElementById('imdb-watched-avg'),
    resetWatched: document.getElementById('imdb-reset-watched'),
    tabAll: document.getElementById('imdb-tab-all'),
    tabUnwatched: document.getElementById('imdb-tab-unwatched'),
    tabWatched: document.getElementById('imdb-tab-watched'),
    modal: document.getElementById('imdb-modal'),
    modalClose: document.getElementById('imdb-modal-close'),
    modalBody: document.getElementById('imdb-modal-body'),
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatRuntime(mins) {
    if (!mins) return '—';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h ? `${h}h ${m}m` : `${m}m`;
  }

  function formatVotes(n) {
    if (!n) return '—';
    if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
    if (n >= 1000) return `${Math.round(n / 1000)}K`;
    return String(n);
  }

  function loadWatched() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        state.watched = new Set(arr.filter((x) => typeof x === 'string'));
      }
    } catch {
      state.watched = new Set();
    }
  }

  function saveWatched() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...state.watched]));
    } catch {
      // Ignore storage quota errors
    }
  }

  function toggleWatched(id) {
    if (state.watched.has(id)) {
      state.watched.delete(id);
    } else {
      state.watched.add(id);
    }
    saveWatched();
    updateTracker();
    applyFilters();
    if (state.activeModalId === id) {
      const movie = state.movies.find((m) => m.id === id);
      if (movie) renderModal(movie);
    }
  }

  function updateTracker() {
    const total = state.movies.length || 250;
    const watchedMovies = state.movies.filter((m) => state.watched.has(m.id));
    const count = watchedMovies.length;
    const pct = total ? Math.round((count / total) * 100) : 0;

    els.watchedCount.textContent = String(count);
    els.progressPct.textContent = `${pct}%`;
    els.progressFill.style.width = `${pct}%`;
    els.progressBar.setAttribute('aria-valuenow', String(count));

    const totalMins = watchedMovies.reduce((acc, m) => acc + (m.runtime || 0), 0);
    const hours = (totalMins / 60).toFixed(1).replace(/\.0$/, '');
    els.watchedHours.textContent = `${hours}h watched`;

    if (count > 0) {
      const avg = watchedMovies.reduce((acc, m) => acc + m.rating, 0) / count;
      els.watchedAvg.textContent = `Avg rating: ${avg.toFixed(2)}★`;
      els.resetWatched.hidden = false;
    } else {
      els.watchedAvg.textContent = 'Avg rating: —';
      els.resetWatched.hidden = true;
    }

    els.tabAll.textContent = String(total);
    els.tabWatched.textContent = String(count);
    els.tabUnwatched.textContent = String(total - count);
  }

  function populateDropdowns() {
    const decades = [...new Set(state.movies.map((m) => m.decade).filter(Boolean))].sort((a, b) => a - b);
    for (const dec of decades) {
      const opt = document.createElement('option');
      opt.value = String(dec);
      opt.textContent = `${dec}s`;
      els.decadeFilter.appendChild(opt);
    }

    const genres = [...new Set(state.movies.flatMap((m) => m.genres))].sort();
    for (const g of genres) {
      const opt = document.createElement('option');
      opt.value = g;
      opt.textContent = g;
      els.genreFilter.appendChild(opt);
    }
  }

  function renderAnalytics() {
    // Decade bar chart
    const decadeCounts = new Map();
    for (const m of state.movies) {
      if (m.decade) {
        decadeCounts.set(m.decade, (decadeCounts.get(m.decade) || 0) + 1);
      }
    }
    const decades = [...decadeCounts.keys()].sort((a, b) => a - b);
    const maxCount = Math.max(...decadeCounts.values(), 1);

    els.decadeChart.innerHTML = decades
      .map((dec) => {
        const count = decadeCounts.get(dec) || 0;
        const heightPct = Math.max(8, Math.round((count / maxCount) * 100));
        const active = state.decade === String(dec) ? ' is-active' : '';
        return `<button type="button" class="imdb-decade-bar-btn${active}" data-decade="${dec}" title="${dec}s: ${count} films">
          <span class="imdb-decade-bar-count">${count}</span>
          <span class="imdb-decade-bar-col" style="height:${heightPct}%"></span>
          <span class="imdb-decade-bar-label">${String(dec).slice(2)}s</span>
        </button>`;
      })
      .join('');

    // Top 10 directors
    const dirCounts = new Map();
    for (const m of state.movies) {
      for (const d of m.directors) {
        dirCounts.set(d, (dirCounts.get(d) || 0) + 1);
      }
    }
    const topDirs = [...dirCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10);

    els.directorChips.innerHTML = topDirs
      .map(([name, count]) => {
        const active = state.director === name ? ' is-active' : '';
        return `<button type="button" class="imdb-director-chip${active}" data-director="${escapeHtml(name)}">${escapeHtml(name)} <span>(${count})</span></button>`;
      })
      .join('');
  }

  function renderActiveFilters() {
    const pills = [];
    if (state.decade !== 'all') {
      pills.push({ key: 'decade', label: `Decade: ${state.decade}s` });
    }
    if (state.genre !== 'all') {
      pills.push({ key: 'genre', label: `Genre: ${state.genre}` });
    }
    if (state.director) {
      pills.push({ key: 'director', label: `Director: ${state.director}` });
    }
    if (state.search.trim()) {
      pills.push({ key: 'search', label: `Search: "${state.search.trim()}"` });
    }
    els.activeFilters.innerHTML = pills
      .map((p) => `<button type="button" class="imdb-filter-pill" data-clear="${p.key}">${escapeHtml(p.label)} <span aria-hidden="true">✕</span></button>`)
      .join('');
  }

  function applyFilters() {
    const q = state.search.trim().toLowerCase();

    let list = state.movies.filter((m) => {
      if (state.decade !== 'all' && String(m.decade) !== state.decade) return false;
      if (state.genre !== 'all' && !m.genres.includes(state.genre)) return false;
      if (state.director && !m.directors.includes(state.director)) return false;

      const isWatched = state.watched.has(m.id);
      if (state.watchFilter === 'watched' && !isWatched) return false;
      if (state.watchFilter === 'unwatched' && isWatched) return false;

      if (q) {
        const haystack = [
          m.title,
          m.id,
          String(m.year),
          ...m.directors,
          ...m.cast,
          ...m.genres,
          ...m.keywords,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (state.sort) {
        case 'rating-desc':
          return b.rating - a.rating || b.votes - a.votes;
        case 'votes-desc':
          return b.votes - a.votes;
        case 'year-desc':
          return b.year - a.year || a.rank - b.rank;
        case 'year-asc':
          return a.year - b.year || a.rank - b.rank;
        case 'runtime-asc':
          return a.runtime - b.runtime || a.rank - b.rank;
        case 'runtime-desc':
          return b.runtime - a.runtime || a.rank - b.rank;
        case 'title-asc':
          return a.title.localeCompare(b.title);
        case 'rank-asc':
        default:
          return a.rank - b.rank;
      }
    });

    state.filtered = list;
    els.resultsCount.textContent = `Showing ${list.length} of ${state.movies.length} films`;
    renderAnalytics();
    renderActiveFilters();
    renderCatalog();
  }

  function renderCatalog() {
    if (state.filtered.length === 0) {
      els.catalog.className = 'imdb-grid';
      els.catalog.innerHTML = `<div class="imdb-empty">
        <p>No films match your current filters.</p>
        <button type="button" class="imdb-btn" id="imdb-empty-reset">Reset all filters</button>
      </div>`;
      const btn = document.getElementById('imdb-empty-reset');
      if (btn) btn.addEventListener('click', resetFilters);
      return;
    }

    if (state.view === 'table') {
      els.catalog.className = 'imdb-table-wrap';
      const rows = state.filtered
        .map((m) => {
          const watched = state.watched.has(m.id);
          return `<tr data-id="${escapeHtml(m.id)}" class="${watched ? 'is-watched' : ''}">
            <td><span class="imdb-rank-badge${m.rank <= 10 ? ' is-top10' : ''}">#${m.rank}</span></td>
            <td>
              <div class="imdb-table-title">${escapeHtml(m.title)}</div>
              <div class="imdb-table-sub">${escapeHtml(m.directors.join(', '))}</div>
            </td>
            <td>${m.year}</td>
            <td>${formatRuntime(m.runtime)}</td>
            <td>${escapeHtml(m.genres.join(', '))}</td>
            <td><span class="imdb-rating-pill"><span class="imdb-star" aria-hidden="true">★</span> ${m.rating.toFixed(1)}</span></td>
            <td>${formatVotes(m.votes)}</td>
            <td>
              <button type="button" class="imdb-watch-btn${watched ? ' is-watched' : ''}" data-watch-toggle="${escapeHtml(m.id)}" aria-label="${watched ? 'Mark as unwatched' : 'Mark as watched'}" title="${watched ? 'Watched' : 'Mark as watched'}">
                ${watched ? '✓' : '+'}
              </button>
            </td>
          </tr>`;
        })
        .join('');

      els.catalog.innerHTML = `<table class="imdb-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Title &amp; Director</th>
            <th>Year</th>
            <th>Runtime</th>
            <th>Genres</th>
            <th>Rating</th>
            <th>Votes</th>
            <th>Watched</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;
      return;
    }

    els.catalog.className = 'imdb-grid';
    els.catalog.innerHTML = state.filtered
      .map((m) => {
        const watched = state.watched.has(m.id);
        return `<article class="imdb-card${watched ? ' is-watched' : ''}" data-id="${escapeHtml(m.id)}" tabindex="0">
          <div class="imdb-card-top">
            <span class="imdb-rank-badge${m.rank <= 10 ? ' is-top10' : ''}">#${m.rank}</span>
            <div class="imdb-card-rating-wrap">
              <span class="imdb-rating-pill" title="${m.votes.toLocaleString()} votes"><span class="imdb-star" aria-hidden="true">★</span> ${m.rating.toFixed(1)}</span>
              <button type="button" class="imdb-watch-btn${watched ? ' is-watched' : ''}" data-watch-toggle="${escapeHtml(m.id)}" aria-label="${watched ? 'Mark as unwatched' : 'Mark as watched'}" title="${watched ? 'Watched' : 'Mark as watched'}">
                ${watched ? '✓' : '+'}
              </button>
            </div>
          </div>
          <h3 class="imdb-card-title">${escapeHtml(m.title)}</h3>
          <div class="imdb-card-meta">
            <span>${m.year}</span>
            <span>·</span>
            <span>${formatRuntime(m.runtime)}</span>
            <span>·</span>
            <span>${escapeHtml(m.rated)}</span>
          </div>
          <div class="imdb-card-director">${escapeHtml(m.directors.join(', '))}</div>
          <p class="imdb-card-desc">${escapeHtml(m.description)}</p>
          <div class="imdb-card-genres">
            ${m.genres.map((g) => `<span class="imdb-genre-tag">${escapeHtml(g)}</span>`).join('')}
          </div>
        </article>`;
      })
      .join('');
  }

  function openModal(id) {
    const movie = state.movies.find((m) => m.id === id);
    if (!movie) return;
    state.activeModalId = id;
    renderModal(movie);
    els.modal.hidden = false;
    els.modalClose.focus();
  }

  function closeModal() {
    els.modal.hidden = true;
    state.activeModalId = null;
  }

  function renderModal(m) {
    const watched = state.watched.has(m.id);
    const directorBtns = m.directors
      .map((d) => `<button type="button" class="imdb-modal-inline-btn" data-modal-director="${escapeHtml(d)}">${escapeHtml(d)}</button>`)
      .join(', ');
    const genreBtns = m.genres
      .map((g) => `<button type="button" class="imdb-modal-inline-btn" data-modal-genre="${escapeHtml(g)}">${escapeHtml(g)}</button>`)
      .join(', ');

    els.modalBody.innerHTML = `
      <div class="imdb-modal-eyebrow">
        <span class="imdb-rank-badge${m.rank <= 10 ? ' is-top10' : ''}">Rank #${m.rank}</span>
        <span class="imdb-rating-pill"><span class="imdb-star" aria-hidden="true">★</span> ${m.rating.toFixed(1)} (${m.votes.toLocaleString()} votes)</span>
      </div>
      <h2 class="imdb-modal-title" id="imdb-modal-title">${escapeHtml(m.title)}</h2>
      <div class="imdb-modal-stats">
        <span>${m.year} (${m.decade}s)</span>
        <span>·</span>
        <span>${formatRuntime(m.runtime)}</span>
        <span>·</span>
        <span>Rated ${escapeHtml(m.rated)}</span>
      </div>
      <p class="imdb-modal-synopsis">${escapeHtml(m.description)}</p>
      <div class="imdb-modal-details">
        <div class="imdb-modal-row">
          <span class="imdb-modal-label">Director</span>
          <span>${directorBtns}</span>
        </div>
        <div class="imdb-modal-row">
          <span class="imdb-modal-label">Cast</span>
          <span>${escapeHtml(m.cast.join(', '))}</span>
        </div>
        <div class="imdb-modal-row">
          <span class="imdb-modal-label">Genres</span>
          <span>${genreBtns}</span>
        </div>
        ${
          m.keywords.length
            ? `<div class="imdb-modal-row">
                <span class="imdb-modal-label">Themes</span>
                <span>${escapeHtml(m.keywords.join(' · '))}</span>
              </div>`
            : ''
        }
      </div>
      <div class="imdb-modal-actions">
        <button type="button" class="imdb-btn ${watched ? 'imdb-btn-primary' : ''}" data-watch-toggle="${escapeHtml(m.id)}">
          ${watched ? '✓ Watched (Click to Unmark)' : '+ Add to Watched'}
        </button>
        <a class="imdb-btn" href="https://www.imdb.com/title/${encodeURIComponent(m.id)}/" target="_blank" rel="noopener noreferrer">
          View on IMDb ↗
        </a>
      </div>
    `;
  }

  function resetFilters() {
    state.search = '';
    state.decade = 'all';
    state.genre = 'all';
    state.director = '';
    state.watchFilter = 'all';
    state.sort = 'rank-asc';

    els.search.value = '';
    els.decadeFilter.value = 'all';
    els.genreFilter.value = 'all';
    els.sort.value = 'rank-asc';
    els.watchTabs.forEach((t) => {
      const active = t.dataset.watch === 'all';
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
    applyFilters();
  }

  function bindEvents() {
    els.search.addEventListener('input', (e) => {
      state.search = e.target.value;
      applyFilters();
    });

    els.decadeFilter.addEventListener('change', (e) => {
      state.decade = e.target.value;
      applyFilters();
    });

    els.genreFilter.addEventListener('change', (e) => {
      state.genre = e.target.value;
      applyFilters();
    });

    els.sort.addEventListener('change', (e) => {
      state.sort = e.target.value;
      applyFilters();
    });

    els.resetBtn.addEventListener('click', resetFilters);

    els.randomBtn.addEventListener('click', () => {
      const pool = state.filtered.filter((m) => !state.watched.has(m.id));
      const source = pool.length ? pool : state.filtered;
      if (!source.length) return;
      const pick = source[Math.floor(Math.random() * source.length)];
      openModal(pick.id);
    });

    els.viewBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        els.viewBtns.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderCatalog();
      });
    });

    els.watchTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        state.watchFilter = tab.dataset.watch;
        els.watchTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle('is-active', active);
          t.setAttribute('aria-selected', String(active));
        });
        applyFilters();
      });
    });

    els.decadeChart.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-decade]');
      if (!btn) return;
      const dec = btn.dataset.decade;
      state.decade = state.decade === dec ? 'all' : dec;
      els.decadeFilter.value = state.decade;
      applyFilters();
    });

    els.directorChips.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-director]');
      if (!btn) return;
      const dir = btn.dataset.director;
      state.director = state.director === dir ? '' : dir;
      applyFilters();
    });

    els.activeFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-clear]');
      if (!btn) return;
      const key = btn.dataset.clear;
      if (key === 'decade') {
        state.decade = 'all';
        els.decadeFilter.value = 'all';
      } else if (key === 'genre') {
        state.genre = 'all';
        els.genreFilter.value = 'all';
      } else if (key === 'director') {
        state.director = '';
      } else if (key === 'search') {
        state.search = '';
        els.search.value = '';
      }
      applyFilters();
    });

    els.catalog.addEventListener('click', (e) => {
      const watchBtn = e.target.closest('[data-watch-toggle]');
      if (watchBtn) {
        e.stopPropagation();
        toggleWatched(watchBtn.dataset.watchToggle);
        return;
      }
      const item = e.target.closest('[data-id]');
      if (item) {
        openModal(item.dataset.id);
      }
    });

    els.catalog.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const item = e.target.closest('.imdb-card[data-id]');
        if (item && !e.target.closest('button')) {
          e.preventDefault();
          openModal(item.dataset.id);
        }
      }
    });

    els.modalBody.addEventListener('click', (e) => {
      const watchBtn = e.target.closest('[data-watch-toggle]');
      if (watchBtn) {
        toggleWatched(watchBtn.dataset.watchToggle);
        return;
      }
      const dirBtn = e.target.closest('[data-modal-director]');
      if (dirBtn) {
        state.director = dirBtn.dataset.modalDirector;
        closeModal();
        applyFilters();
        return;
      }
      const genreBtn = e.target.closest('[data-modal-genre]');
      if (genreBtn) {
        state.genre = genreBtn.dataset.modalGenre;
        els.genreFilter.value = state.genre;
        closeModal();
        applyFilters();
      }
    });

    els.modalClose.addEventListener('click', closeModal);
    els.modal.addEventListener('click', (e) => {
      if (e.target === els.modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.modal.hidden) closeModal();
    });

    els.resetWatched.addEventListener('click', () => {
      if (window.confirm('Clear all watched films from your personal watchlist?')) {
        state.watched.clear();
        saveWatched();
        updateTracker();
        applyFilters();
      }
    });
  }

  async function init() {
    loadWatched();
    bindEvents();
    try {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.movies = await res.json();
      populateDropdowns();
      updateTracker();
      applyFilters();
    } catch (err) {
      els.resultsCount.textContent = 'Failed to load IMDb Top 250 dataset.';
      console.error(err);
    }
  }

  init();
})();
