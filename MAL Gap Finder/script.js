// ============================================================
// INDEXEDDB LAYER
// ============================================================
const IDB_NAME        = 'mgf_vault';
const IDB_STORE       = 'year_cache';
const IDB_VERSION     = 1;
const HIST_TTL        = 365 * 24 * 60 * 60 * 1000;
const LIVE_TTL        =   1 * 24 * 60 * 60 * 1000;
const LIVE_AIRING_TTL =  12 * 60 * 60 * 1000;
const HIST_CUTOFF     = 2025;   // years <= this are stable (from vault); newer are live-synced

let vaultLoaded = false;
let _idb = null;

function openIDB() {
  if (_idb) return Promise.resolve(_idb);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = e => { e.target.result.createObjectStore(IDB_STORE); };
    req.onsuccess = e => { _idb = e.target.result; resolve(_idb); };
    req.onerror   = e => reject(e.target.error);
  });
}

async function idbGet(year) {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(String(year));
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror   = e => reject(e.target.error);
    });
  } catch { return null; }
}

async function idbSet(year, data) {
  try {
    const db = await openIDB();
    await new Promise((resolve, reject) => {
      const req = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).put(data, String(year));
      req.onsuccess = () => resolve();
      req.onerror   = e => reject(e.target.error);
    });
  } catch {}
}

function yearTTL(year) {
  return year <= HIST_CUTOFF ? HIST_TTL : LIVE_TTL;
}

function isCacheValid(entry, year) {
  if (!entry?.d) return false;
  const age = Date.now() - entry.t;
  if (entry.d.some(a => a.status === 'Currently Airing')) return age < LIVE_AIRING_TTL;
  return age < yearTTL(year);
}

// ============================================================
// WATCHLIST
// ============================================================
const WATCHLIST_KEY = 'mgf_wl';

function loadWatchlist() {
  try { return new Set(JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]')); }
  catch { return new Set(); }
}

function saveWatchlist() {
  try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify([...STATE.watchlist])); } catch {}
}

// ============================================================
// CONSTANTS
// ============================================================
const ALL_SEASONS   = ['winter', 'spring', 'summer', 'fall'];
const ALL_TYPES     = ['TV', 'Movie', 'OVA', 'ONA', 'Special', 'Music'];
const ALL_STATUSES  = ['Finished Airing', 'Currently Airing', 'Not yet aired'];
const STATUS_LABELS = { 'Finished Airing': 'Finished', 'Currently Airing': 'Airing', 'Not yet aired': 'Upcoming' };
const ALL_RATINGS   = ['G', 'PG', 'PG-13', 'R', 'R+', 'Rx'];
const WATCH_STATUSES = ['Watching', 'Completed', 'On-Hold', 'Dropped', 'Plan to Watch'];

// Sort modes for the filter "Sort By" dropdown (value → label)
const SORT_OPTIONS = [
  ['rating-desc', 'Highest Rated (Default)'],
  ['rating-asc',  'Lowest Rated'],
  ['year-desc',   'Year (Newest First)'],
  ['year-asc',    'Year (Oldest First)'],
  // ['popular',     'Most Popular (Hype)'],   // TODO: re-enable
  ['recent',      'Recently Updated'],
  // ['gems',        'Hidden Gems'],            // TODO: re-enable
];

const TITLE_KEY = 'mgf_title';
function loadTitleMode() {
  try { return localStorage.getItem(TITLE_KEY) === 'english' ? 'english' : 'japanese'; }
  catch { return 'japanese'; }
}

const MAL_GENRES = [
  'Action', 'Adventure', 'Avant Garde', 'Award Winning', 'Boys Love',
  'Comedy', 'Drama', 'Fantasy', 'Girls Love', 'Gourmet', 'Horror',
  'Mystery', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports',
  'Supernatural', 'Suspense',
];

const MAL_THEMES = [
  'Adult Cast', 'Anthropomorphic', 'CGDCT', 'Childcare', 'Combat Sports',
  'Delinquents', 'Detective', 'Educational', 'Erotica', 'Gag Humor', 'Gore',
  'Harem', 'High Stakes Game', 'Historical', 'Idols (Female)', 'Idols (Male)',
  'Isekai', 'Iyashikei', 'Love Polygon', 'Magical Sex Shift', 'Mahou Shoujo',
  'Martial Arts', 'Mecha', 'Medical', 'Military', 'Music', 'Mythology',
  'Organized Crime', 'Otaku Culture', 'Parody', 'Performing Arts', 'Pets',
  'Psychological', 'Racing', 'Reincarnation', 'Reverse Harem', 'Romantic Subtext',
  'School', 'Showbiz', 'Space', 'Strategy Game', 'Super Power', 'Survival',
  'Team Sports', 'Time Travel', 'Vampire', 'Video Game', 'Visual Arts', 'Workplace',
];

const MAL_DEMOGRAPHICS = ['Josei', 'Kids', 'Seinen', 'Shoujo', 'Shounen'];

// Earliest year the archive covers (matches the year grid floor). The year
// toggle-pills span this up to the current year so every year is selectable.
const YEAR_FLOOR = 1963;
const ALL_YEARS = (() => {
  const top = new Date().getFullYear();
  const ys  = [];
  for (let y = top; y >= YEAR_FLOOR; y--) ys.push(String(y));
  return ys;
})();

// ============================================================
// DEFAULT FILTERS
// ============================================================
function getDefaultFilters() {
  return {
    seasons:      null,
    types:        null,
    statuses:     null,
    ratings:      new Set(ALL_RATINGS.filter(r => r !== 'Rx')),
    tagState:     new Map(), // tag name -> 'include' | 'exclude' (per-tag, mixable)
    scoreMin:     0,
    scoreMax:     10,
    maxEpisodes:  null,
    hideWatched:  false,
    watchStatus:  null,
    years:        null,   // null/empty = all years; else a Set of checked year strings
    sortBy:       'rating-desc',
    filterSearch: '',
  };
}

// ============================================================
// STATE
// ============================================================
const STATE = {
  watchedMap:  new Map(),
  yearCache:   new Map(),
  watchlist:   loadWatchlist(),
  currentYear: null,
  viewMode:    'grid',
  masterItems: [],
  masterPage:  0,
  gapItems:    [],          // Missing Sequels — unwatched related anime
  gapSources:  new Map(),   // mal_id -> [{ title, relation }]
  gapScanned:  false,
  filters:     getDefaultFilters(),
  titleMode:   loadTitleMode(), // 'japanese' | 'english'
};

// ============================================================
// UTILITIES
// ============================================================
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}


function scoreClass(score) {
  if (!score || score <= 0) return 'score-none';
  if (score >= 7) return 'score-high';
  if (score >= 5) return 'score-mid';
  return 'score-low';
}

function getTitle(a) {
  if (STATE.titleMode === 'english' && a.title_english) return a.title_english;
  return a.title || 'Unknown Title';
}

// Global mal_id -> anime index so lookups (hover cards, map metadata, gap
// scans) are O(1) instead of scanning all ~26k cached entries every time.
const ANIME_INDEX = new Map();

function setYearCache(year, list) {
  STATE.yearCache.set(year, list);
  for (const a of list) ANIME_INDEX.set(a.mal_id, a);
}

function findAnimeById(malId) {
  return ANIME_INDEX.get(malId) || null;
}

function matchesSearch(a, q) {
  if (!q) return true;
  const lq = q.toLowerCase();
  return (a.title || '').toLowerCase().includes(lq) ||
         (a.title_english || '').toLowerCase().includes(lq);
}

function hydrateRaw(rawItems) {
  return rawItems.map(item => ({
    season: '', genres: [], status: '', rating: '',
    title_english: '', synopsis: '', members: null, popularity: null,
    ...item,
    watched:     STATE.watchedMap.has(item.mal_id),
    watchedData: STATE.watchedMap.has(item.mal_id) ? STATE.watchedMap.get(item.mal_id) : null,
  }));
}

// Re-apply the user's watched flags onto already-loaded anime, in place,
// without refetching anything (used after an XML upload once the vault is loaded).
function rehydrateWatchedFlags() {
  for (const list of STATE.yearCache.values()) {
    for (const a of list) {
      a.watched     = STATE.watchedMap.has(a.mal_id);
      a.watchedData = a.watched ? STATE.watchedMap.get(a.mal_id) : null;
    }
  }
}

// "Seen" = actually engaged with (not merely planned). Used for year progress + hide-watched.
function isSeen(a) {
  const wd = a.watchedData;
  return !!wd && wd.status !== 'Plan to Watch';
}
// "Completed" = finished. Used for the dimmed / ✓ overlay.
function isCompleted(a) {
  return !!a.watchedData && a.watchedData.status === 'Completed';
}

// Progress / status bar shown on every card + row.
function progressBarHtml(a) {
  const wd     = a.watchedData;
  const total  = a.episodes && a.episodes > 0 ? a.episodes : null;
  const airing = a.status === 'Currently Airing';

  if (wd && wd.status === 'Completed') {
    return `<div class="prog prog-complete"><div class="prog-fill" style="width:100%"></div>` +
           `<span class="prog-label">COMPLETE${total ? ' · ' + total + ' EP' : ''}</span></div>`;
  }
  const ew = wd ? (wd.episodes_watched || 0) : 0;
  if (ew > 0) {
    const pct = total ? Math.min(100, Math.round(ew / total * 100)) : 50;
    const cls = airing ? 'prog-airing' : 'prog-watching';
    return `<div class="prog ${cls}"><div class="prog-fill" style="width:${pct}%"></div>` +
           `<span class="prog-label">${ew} / ${total || '?'} EP</span></div>`;
  }
  if (airing) {
    return `<div class="prog prog-airing prog-empty"><div class="prog-fill"></div>` +
           `<span class="prog-label">AIRING${total ? ' · ' + total + ' EP' : ''}</span></div>`;
  }
  return '';
}

// ============================================================
// FILTER ENGINE
// ============================================================
function applyFilters(list) {
  const f = STATE.filters;

  const filtered = list.filter(a => {
    if (f.hideWatched && isSeen(a)) return false;
    if (f.filterSearch && !matchesSearch(a, f.filterSearch)) return false;
    if (f.years && f.years.size && !f.years.has(String(a.year))) return false;
    if (f.seasons  && !f.seasons.has(a.season))   return false;
    if (f.types    && !f.types.has(a.type))        return false;
    if (f.statuses && !f.statuses.has(a.status))   return false;
    if (f.ratings  && a.rating && !f.ratings.has(a.rating)) return false;
    if (f.tagState.size > 0) {
      const tags = a.genres || [];
      let needInclude = false, hasInclude = false;
      for (const [tag, mode] of f.tagState) {
        if (mode === 'exclude') {
          if (tags.includes(tag)) return false;        // must have none of the excluded tags
        } else {
          needInclude = true;
          if (tags.includes(tag)) hasInclude = true;   // must have at least one included tag
        }
      }
      if (needInclude && !hasInclude) return false;
    }
    const sc = a.score && a.score > 0 ? a.score : null;
    if (sc !== null) {
      if (sc < f.scoreMin || sc > f.scoreMax) return false;
    } else if (f.scoreMin > 0) {
      return false;
    }
    if (f.maxEpisodes !== null && a.episodes !== null && a.episodes > f.maxEpisodes) return false;
    return true;
  });

  return sortList(filtered);
}

// ── Sorting ─────────────────────────────────────────────────
const SEASON_ORDER = { winter: 0, spring: 1, summer: 2, fall: 3 };
const _score   = a => (a.score   && a.score   > 0 ? a.score   : null);
const _members = a => (a.members && a.members > 0 ? a.members : 0);
function _recencyKey(a) {
  return (a.year || 0) * 4 + (SEASON_ORDER[a.season] ?? 0);
}
// "Hidden gem" = well-rated but comparatively obscure. Obvious blockbusters and
// noise (too few members / low score) are pushed to the bottom.
function _gemRank(a) {
  const s = _score(a), m = _members(a);
  if (s === null || s < 6.5 || m < 100) return -Infinity;
  return s / Math.log10(m + 10);
}

function sortList(list) {
  const arr = list.slice();
  const byScoreDesc = (a, b) => (_score(b) ?? -1) - (_score(a) ?? -1);

  switch (STATE.filters.sortBy) {
    case 'rating-asc':
      arr.sort((a, b) => {
        const x = _score(a), y = _score(b);
        if (x === null && y === null) return 0;
        if (x === null) return 1;          // unscored to the bottom
        if (y === null) return -1;
        return x - y;
      });
      break;
    case 'popular':
      arr.sort((a, b) => _members(b) - _members(a) || byScoreDesc(a, b));
      break;
    case 'recent':
      arr.sort((a, b) => {
        const ax = a.status === 'Currently Airing' ? 1 : 0;
        const bx = b.status === 'Currently Airing' ? 1 : 0;
        if (ax !== bx) return bx - ax;     // airing titles first
        return _recencyKey(b) - _recencyKey(a) || byScoreDesc(a, b);
      });
      break;
    case 'gems':
      arr.sort((a, b) => _gemRank(b) - _gemRank(a) || byScoreDesc(a, b));
      break;
    case 'year-desc':
      arr.sort((a, b) => _recencyKey(b) - _recencyKey(a) || byScoreDesc(a, b));
      break;
    case 'year-asc':
      arr.sort((a, b) => _recencyKey(a) - _recencyKey(b) || byScoreDesc(a, b));
      break;
    case 'rating-desc':
    default:
      arr.sort((a, b) => byScoreDesc(a, b) || _members(b) - _members(a));
  }
  return arr;
}

function toggleFilterValue(key, value) {
  const f   = STATE.filters;
  const ALL = { seasons: ALL_SEASONS, types: ALL_TYPES, statuses: ALL_STATUSES, ratings: ALL_RATINGS, watchStatus: WATCH_STATUSES };

  if (key === 'genres') {
    // Cycle each tag independently: off → include → exclude → off
    const cur = f.tagState.get(value);
    if (!cur)                    f.tagState.set(value, 'include');
    else if (cur === 'include')  f.tagState.set(value, 'exclude');
    else                         f.tagState.delete(value);
  } else {
    const allVals = ALL[key] || [];
    if (f[key] === null) {
      const remaining = new Set(allVals.filter(v => v !== value));
      f[key] = remaining.size === 0 ? null : remaining;
    } else {
      const s = new Set(f[key]);
      s.has(value) ? s.delete(value) : s.add(value);
      if (s.size === 0 || s.size >= allVals.length) f[key] = null;
      else f[key] = s;
    }
  }
}

function resetFilters() {
  STATE.filters = getDefaultFilters();
}

// Compare two Sets for equality (used to detect a non-default rating selection).
function sameSet(a, b) {
  if (a === b) return true;
  if (!a || !b || a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

// Human-readable summary of every filter currently narrowing the results. Each
// entry becomes a removable chip in the filter bar; the length drives the badge.
function activeFilterList(f) {
  const chips = [];
  const def   = getDefaultFilters();
  const cap   = s => s[0].toUpperCase() + s.slice(1);
  const brief = arr => arr.length <= 2 ? arr.join(', ') : `${arr.slice(0, 2).join(', ')} +${arr.length - 2}`;

  if (f.filterSearch)            chips.push({ key: 'filterSearch', label: `“${f.filterSearch}”` });
  if (f.hideWatched)             chips.push({ key: 'hideWatched',  label: 'Hide Watched' });
  if (f.watchStatus)            chips.push({ key: 'watchStatus',  label: `Status: ${brief([...f.watchStatus])}` });
  if (f.years && f.years.size)  chips.push({ key: 'year',         label: `Year: ${brief([...f.years].sort((a, b) => b - a))}` });
  if (f.seasons)                chips.push({ key: 'seasons',      label: `Season: ${brief([...f.seasons].map(cap))}` });
  if (f.types)                  chips.push({ key: 'types',        label: `Type: ${brief([...f.types])}` });
  if (f.statuses)               chips.push({ key: 'statuses',     label: `Airing: ${brief([...f.statuses])}` });
  if (!sameSet(f.ratings, def.ratings))
                                chips.push({ key: 'ratings',      label: `Rating: ${f.ratings ? brief([...f.ratings]) : 'incl. Rx'}` });
  if (f.scoreMin > 0 || f.scoreMax < 10)
                                chips.push({ key: 'score',        label: `Score ${f.scoreMin}–${f.scoreMax}` });
  if (f.maxEpisodes !== null)   chips.push({ key: 'maxEpisodes',  label: `≤ ${f.maxEpisodes} eps` });
  for (const [tag, mode] of f.tagState)
                                chips.push({ key: 'tag', value: tag, mode, label: `${mode === 'exclude' ? '−' : '+'} ${tag}` });
  return chips;
}

// Remove a single active filter (triggered by a chip's ✕).
function clearFilterChip(key, value) {
  const f = STATE.filters;
  switch (key) {
    case 'filterSearch': f.filterSearch = '';                     break;
    case 'hideWatched':  f.hideWatched  = false;                  break;
    case 'score':        f.scoreMin = 0; f.scoreMax = 10;         break;
    case 'maxEpisodes':  f.maxEpisodes  = null;                   break;
    case 'year':         f.years = null;                          break;
    case 'ratings':      f.ratings = getDefaultFilters().ratings; break;
    case 'tag':          f.tagState.delete(value);                break;
    default:             f[key] = null;   // seasons / types / statuses / watchStatus
  }
}

// (Re)render a panel's filter bar — the active-filter chips and the count badge.
function renderFilterToolbar(el, f) {
  const chips = activeFilterList(f);

  const countEl = el.querySelector('.filter-toggle-count');
  if (countEl) {
    countEl.textContent = String(chips.length);
    countEl.classList.toggle('hidden', chips.length === 0);
  }

  const chipsEl = el.querySelector('.filter-active-chips');
  if (chipsEl) {
    chipsEl.innerHTML = chips.map(c => {
      const cls = c.mode === 'exclude' ? ' chip-exclude' : c.mode === 'include' ? ' chip-include' : '';
      const val = c.value != null ? ` data-chip-val="${escapeHtml(c.value)}"` : '';
      return `<button class="filter-chip${cls}" data-chip="${escapeHtml(c.key)}"${val}>${escapeHtml(c.label)}<span class="chip-x">&#10005;</span></button>`;
    }).join('');
    chipsEl.classList.toggle('hidden', chips.length === 0);
  }
}

// Summary shown on the year-select button.
function yearSelectLabel(years) {
  if (!years || !years.size) return 'All years';
  const ys = [...years].sort((a, b) => b - a);
  if (ys.length <= 3) return ys.join(', ');
  return `${ys.length} years`;
}
function updateYearSelectLabel(panelEl) {
  const labelEl = panelEl.querySelector('.year-select-label');
  if (labelEl) labelEl.textContent = yearSelectLabel(STATE.filters.years);
}

// ============================================================
// FILTER PANEL
// ============================================================
function buildFilterPanel(panelId, animeList, opts = {}) {
  const el = document.getElementById(panelId);
  if (!el) return;
  el.classList.remove('hidden');
  const f = STATE.filters;

  const ratingSet      = new Set();
  const watchStatusSet = new Set();
  animeList.forEach(a => {
    if (a.rating) ratingSet.add(a.rating);
    if (a.watchedData?.status) watchStatusSet.add(a.watchedData.status);
  });

  const availRatings      = ALL_RATINGS.filter(r => ratingSet.has(r));
  const availWatchStatus  = WATCH_STATUSES.filter(s => watchStatusSet.has(s));

  // Show the year range only when this list spans more than one year
  // (i.e. everywhere except the single-year detail screen).
  const showYears = new Set(animeList.map(a => a.year).filter(Boolean)).size > 1;

  function excPill(key, value, label) {
    const active = f[key] === null || !!(f[key]?.has(value));
    return `<button class="filter-pill${active ? ' pill-active' : ''}" data-filter="${key}" data-value="${escapeHtml(value)}">${escapeHtml(label)}</button>`;
  }

  function genrePill(value) {
    const st = f.tagState.get(value);
    const activeCls = st === 'include' ? ' pill-active pill-included'
                    : st === 'exclude' ? ' pill-active pill-excluded' : '';
    return `<button class="filter-pill${activeCls}" data-filter="genres" data-value="${escapeHtml(value)}">${escapeHtml(value)}</button>`;
  }

  const jpActive = STATE.titleMode === 'japanese';
  const enActive = STATE.titleMode === 'english';

  el.innerHTML = `
    <div class="filter-bar">
      <button class="btn-filter-toggle" type="button" aria-expanded="false">
        <span class="filter-toggle-caret">&#9656;</span>
        <span>Filters</span>
        <span class="filter-toggle-count hidden">0</span>
      </button>
      <div class="filter-active-chips hidden"></div>
      <button class="btn-reset-filters">Reset</button>
    </div>
    <div class="filter-body">
      <div class="filter-grid">
        <div class="filter-section-title">Basics</div>
        <div class="filter-row">
          <span class="filter-label">Search</span>
          <input type="text" class="filter-search" data-fkey="filterSearch"
                 placeholder="Japanese or English title&#8230;" value="${escapeHtml(f.filterSearch || '')}"/>
        </div>
        <div class="filter-row">
          <span class="filter-label">Sort By</span>
          <select class="filter-sort" data-fkey="sortBy">
            ${SORT_OPTIONS.map(([v, l]) =>
              `<option value="${v}"${f.sortBy === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="filter-row">
          <span class="filter-label">Title</span>
          <div class="filter-pills">
            <button class="filter-pill${jpActive ? ' pill-active' : ''}" data-filter="titleMode" data-value="japanese">Japanese</button>
            <button class="filter-pill${enActive ? ' pill-active' : ''}" data-filter="titleMode" data-value="english">English</button>
          </div>
        </div>
        ${opts.watchStatus
          ? (availWatchStatus.length ? `<div class="filter-row">
          <span class="filter-label">My Status</span>
          <div class="filter-pills">${availWatchStatus.map(s => excPill('watchStatus', s, s)).join('')}</div>
        </div>` : '')
          : `<div class="filter-row">
          <span class="filter-label">View</span>
          <div class="filter-pills">
            <button class="filter-pill${f.hideWatched ? ' pill-active' : ''}" data-filter="hideWatched" data-value="toggle">Hide Watched</button>
          </div>
        </div>`}

        <div class="filter-section-title">Refine</div>
        ${showYears ? `<div class="filter-row">
          <span class="filter-label">Year</span>
          <div class="year-select">
            <button class="year-select-btn" type="button" aria-haspopup="true" aria-expanded="false">
              <span class="year-select-label">${escapeHtml(yearSelectLabel(f.years))}</span>
              <span class="year-select-caret">&#9662;</span>
            </button>
            <div class="year-select-menu hidden">
              <div class="year-select-actions">
                <button class="year-select-clear" type="button">Clear</button>
              </div>
              <div class="year-select-list">
                ${ALL_YEARS.map(y => `<label class="year-opt"><input type="checkbox" class="year-check" value="${y}"${f.years?.has(y) ? ' checked' : ''}/><span>${y}</span></label>`).join('')}
              </div>
            </div>
          </div>
        </div>` : ''}
        <div class="filter-row">
          <span class="filter-label">Season</span>
          <div class="filter-pills">${ALL_SEASONS.map(s => excPill('seasons', s, s[0].toUpperCase() + s.slice(1))).join('')}</div>
        </div>
        <div class="filter-row">
          <span class="filter-label">Type</span>
          <div class="filter-pills">${ALL_TYPES.map(t => excPill('types', t, t)).join('')}</div>
        </div>
        <div class="filter-row">
          <span class="filter-label">Status</span>
          <div class="filter-pills">${ALL_STATUSES.map(s => excPill('statuses', s, STATUS_LABELS[s] || s)).join('')}</div>
        </div>
        ${availRatings.length ? `<div class="filter-row">
          <span class="filter-label">Rating</span>
          <div class="filter-pills">${availRatings.map(r => excPill('ratings', r, r)).join('')}</div>
        </div>` : ''}
        <div class="filter-row">
          <span class="filter-label">Score</span>
          <div class="filter-inputs">
            <label>Min<input class="filter-num" data-fkey="scoreMin" type="number" min="0" max="10" step="0.5" value="${f.scoreMin}" placeholder="0"/></label>
            <span class="filter-dash">–</span>
            <label>Max<input class="filter-num" data-fkey="scoreMax" type="number" min="0" max="10" step="0.5" value="${f.scoreMax}" placeholder="10"/></label>
          </div>
        </div>
        <div class="filter-row">
          <span class="filter-label">Max Eps</span>
          <div class="filter-inputs">
            <input class="filter-num" data-fkey="maxEpisodes" type="number" min="1" value="${f.maxEpisodes ?? ''}" placeholder="No cap"/>
          </div>
        </div>

        <div class="filter-section-title">Tags
          <span class="filter-cycle-hint">— click to cycle
            <span class="cyc-inc">include</span> &#8594; <span class="cyc-exc">exclude</span> &#8594; off</span>
        </div>
        <div class="filter-row filter-row-genres">
          <span class="filter-label">Genres</span>
          <div class="filter-pills filter-pills-wrap">${MAL_GENRES.map(g => genrePill(g)).join('')}</div>
        </div>
        <div class="filter-row filter-row-genres">
          <span class="filter-label">Themes</span>
          <div class="filter-pills filter-pills-wrap">${MAL_THEMES.map(g => genrePill(g)).join('')}</div>
        </div>
        <div class="filter-row filter-row-genres">
          <span class="filter-label">Demo</span>
          <div class="filter-pills filter-pills-wrap">${MAL_DEMOGRAPHICS.map(g => genrePill(g)).join('')}</div>
        </div>
      </div>
    </div>`;

  el.classList.add('filters-collapsed');
  renderFilterToolbar(el, f);
}

function updateFilterPillStates(panelId) {
  const el = document.getElementById(panelId);
  if (!el) return;
  const f = STATE.filters;

  el.querySelectorAll('.filter-pill').forEach(pill => {
    const key   = pill.dataset.filter;
    const value = pill.dataset.value;

    if (key === 'genres') {
      const st = f.tagState.get(value);
      pill.classList.toggle('pill-active',  !!st);
      pill.classList.toggle('pill-included', st === 'include');
      pill.classList.toggle('pill-excluded', st === 'exclude');
      return;
    }

    let active;
    if (key === 'hideWatched')      active = f.hideWatched;
    else if (key === 'titleMode')   active = STATE.titleMode === value;
    else                            active = (f[key] === null || !!(f[key]?.has(value)));
    pill.classList.toggle('pill-active', active);
    pill.classList.toggle('pill-included', false);
    pill.classList.toggle('pill-excluded', false);
  });

  el.querySelectorAll('.filter-num').forEach(input => {
    const key = input.dataset.fkey;
    if (key === 'scoreMin')    input.value = f.scoreMin;
    if (key === 'scoreMax')    input.value = f.scoreMax;
    if (key === 'maxEpisodes') input.value = f.maxEpisodes ?? '';
  });

  if (el.querySelector('.year-select')) {
    el.querySelectorAll('.year-check').forEach(c => { c.checked = !!f.years?.has(c.value); });
    updateYearSelectLabel(el);
  }

  const searchInput = el.querySelector('.filter-search');
  if (searchInput) searchInput.value = f.filterSearch || '';

  const sortSelect = el.querySelector('.filter-sort');
  if (sortSelect) sortSelect.value = f.sortBy || 'rating-desc';

  renderFilterToolbar(el, f);
}

// ============================================================
// HOVER CARD
// ============================================================
let _hoverTimeout = null;
let _lastMouseX   = 0;
let _lastMouseY   = 0;

const _synopsisFetching = new Set();

async function ensureSynopsis(anime) {
  if (anime.synopsis || _synopsisFetching.has(anime.mal_id)) return;
  _synopsisFetching.add(anime.mal_id);
  try {
    const data = await anilistGraphQL(MEDIA_ONE_QUERY, { idMal: anime.mal_id });
    const desc = stripHtmlText(data?.Media?.description);
    if (desc) anime.synopsis = desc.slice(0, 500);
  } catch {}
}

function showHoverCard(anime, x, y) {
  const card     = document.getElementById('hover-card');
  const synopsis = (anime.synopsis || '').trim();
  const truncated = synopsis.length > 280 ? synopsis.slice(0, 280) + '…' : synopsis;
  const genres    = (anime.genres || []).slice(0, 6);
  const score     = anime.score && anime.score > 0 ? anime.score.toFixed(1) : null;

  card.innerHTML = `
    ${anime.image_url ? `<div class="hc-image-wrap"><img src="${escapeHtml(anime.image_url)}" alt="" loading="lazy"/></div>` : ''}
    <div class="hc-body">
      <div class="hc-title">${escapeHtml(getTitle(anime))}</div>
      <div class="hc-meta">
        <span class="type-badge">${escapeHtml(anime.type || '')}</span>
        ${score ? `<span class="hc-score ${scoreClass(anime.score)}">${score}</span>` : ''}
        ${anime.year ? `<span class="hc-year">${anime.year}</span>` : ''}
      </div>
      ${genres.length ? `<div class="hc-genres">${genres.map(g => `<span class="hc-genre">${escapeHtml(g)}</span>`).join('')}</div>` : ''}
      <p class="hc-synopsis${truncated ? '' : ' no-synopsis'}">${truncated ? escapeHtml(truncated) : 'No synopsis available'}</p>
    </div>`;

  card.classList.remove('hidden');
  positionHoverCard(x, y);

  if (!truncated) {
    ensureSynopsis(anime).then(() => {
      if (!anime.synopsis) return;
      const hc = document.getElementById('hover-card');
      if (hc.classList.contains('hidden')) return;
      const synEl = hc.querySelector('.hc-synopsis');
      if (!synEl) return;
      const t = anime.synopsis.length > 280 ? anime.synopsis.slice(0, 280) + '…' : anime.synopsis;
      synEl.textContent = t;
      synEl.classList.remove('no-synopsis');
    });
  }
}

function positionHoverCard(x, y) {
  const card = document.getElementById('hover-card');
  const W    = window.innerWidth;
  const H    = window.innerHeight;
  const cw   = 270;
  const ch   = card.offsetHeight || 240;

  card.style.left   = x + cw + 20 < W ? `${x + 16}px` : `${Math.max(4, x - cw - 16)}px`;
  card.style.top    = y + ch + 20 < H ? `${y + 8}px`  : `${Math.max(4, y - ch - 8)}px`;
}

function hideHoverCard() {
  clearTimeout(_hoverTimeout);
  _hoverTimeout = null;
  document.getElementById('hover-card').classList.add('hidden');
}

// ============================================================
// API — AniList GraphQL (https://graphql.anilist.co)
// Reliable, MAL-id-keyed (idMal), ~30 req/min. Replaces Jikan.
// ============================================================
const ANILIST_URL   = 'https://graphql.anilist.co';
const ANILIST_DELAY = 800;   // spacing; boot/on-demand stay under the 30/min window, 429s back off

const MEDIA_FIELDS = `
  idMal
  title { romaji english }
  coverImage { large }
  format episodes averageScore popularity
  season seasonYear startDate { year }
  status isAdult
  genres
  tags { name rank isMediaSpoiler isGeneralSpoiler }
  description(asHtml: false)
`;

const YEAR_QUERY = `query ($year: Int, $page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    media(type: ANIME, seasonYear: $year, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
  }
}`;
const AIRING_QUERY = `query ($page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    media(type: ANIME, status: RELEASING, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
  }
}`;
const MEDIA_ONE_QUERY = `query ($idMal: Int) { Media(idMal: $idMal, type: ANIME) { ${MEDIA_FIELDS} } }`;
const RELATIONS_QUERY = `query ($idMal: Int) {
  Media(idMal: $idMal, type: ANIME) {
    relations { edges { relationType node { idMal type title { romaji english } } } }
  }
}`;

let _anilistNext = 0;   // simple client-side spacer so bursts don't trip the limit
async function anilistGraphQL(query, variables, retries = 4) {
  const wait = Math.max(0, _anilistNext - Date.now());
  if (wait) await sleep(wait);
  _anilistNext = Date.now() + ANILIST_DELAY;

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(ANILIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 429) {
        const retryAfter = (parseInt(res.headers.get('retry-after'), 10) || 30) * 1000;
        await sleep(retryAfter);
        continue;
      }
      if (res.status >= 500) { await sleep(1500 + attempt * 1500); continue; }
      const json = await res.json();
      if (json.errors) throw new Error(json.errors.map(e => e.message).join('; '));
      return json.data;
    } catch (err) {
      if (attempt < retries - 1) { await sleep(1000 + attempt * 1000); continue; }
      throw err;
    }
  }
  throw new Error('AniList: failed after retries');
}

// ── AniList → internal shape (MAL-style, keyed by idMal) ──────
const FORMAT_MAP = { TV: 'TV', TV_SHORT: 'TV', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' };
const AL_STATUS_MAP = { FINISHED: 'Finished Airing', RELEASING: 'Currently Airing', NOT_YET_RELEASED: 'Not yet aired', CANCELLED: 'Finished Airing', HIATUS: 'Currently Airing' };
const AL_RELATION_MAP = {
  SEQUEL: 'Sequel', PREQUEL: 'Prequel', SIDE_STORY: 'Side story', PARENT: 'Parent story',
  ALTERNATIVE: 'Alternative version', SPIN_OFF: 'Spin-off', SUMMARY: 'Summary',
  CHARACTER: 'Character', OTHER: 'Other', SOURCE: 'Source', ADAPTATION: 'Adaptation', CONTAINS: 'Contains',
};

function stripHtmlText(s) {
  return (s || '')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}

function mapMedia(m) {
  const genres = [...(m.genres || [])];
  for (const t of (m.tags || [])) {
    if (t.rank >= 70 && !t.isMediaSpoiler && !t.isGeneralSpoiler) genres.push(t.name);
  }
  return {
    mal_id:        m.idMal,
    title:         m.title?.romaji || m.title?.english || 'Unknown Title',
    title_english: m.title?.english || '',
    image_url:     m.coverImage?.large || '',
    type:          FORMAT_MAP[m.format] || 'Unknown',
    episodes:      m.episodes || null,
    score:         m.averageScore != null ? Math.round(m.averageScore) / 10 : null,
    members:       m.popularity || null,
    popularity:    null,
    season:        (m.season || '').toLowerCase(),
    genres,
    status:        AL_STATUS_MAP[m.status] || '',
    rating:        m.isAdult ? 'Rx' : '',
    synopsis:      stripHtmlText(m.description).slice(0, 500),
    year:          m.seasonYear || m.startDate?.year || null,
  };
}

// Paginate an AniList Page(media) query, mapping + de-duping by mal_id.
async function anilistPaged(query, baseVars, { maxPages = 12 } = {}) {
  const seen = new Set(), items = [];
  let page = 1, hasNext = true;
  while (hasNext && page <= maxPages) {
    const data = await anilistGraphQL(query, { ...baseVars, page });
    for (const m of (data?.Page?.media || [])) {
      if (!m.idMal || seen.has(m.idMal)) continue;
      seen.add(m.idMal);
      items.push(mapMedia(m));
    }
    hasNext = data?.Page?.pageInfo?.hasNextPage ?? false;
    page++;
  }
  return items;
}

async function readFileAsText(file) {
  if (file.name.toLowerCase().endsWith('.gz')) {
    const buffer = await file.arrayBuffer();
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return file.text();
}

function parseXML(xmlString) {
  const doc = new DOMParser().parseFromString(xmlString, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('Invalid XML — please upload a valid MAL export file.');
  const nodes = doc.querySelectorAll('anime');
  if (nodes.length === 0) throw new Error('No anime entries found in the XML file.');
  STATE.watchedMap.clear();
  for (const node of nodes) {
    const mal_id = parseInt(node.querySelector('series_animedb_id')?.textContent || '0', 10);
    if (!mal_id) continue;
    STATE.watchedMap.set(mal_id, {
      status:           node.querySelector('my_status')?.textContent || '',
      score:            parseInt(node.querySelector('my_score')?.textContent || '0', 10),
      episodes_watched: parseInt(node.querySelector('my_watched_episodes')?.textContent || '0', 10),
    });
  }
}

const fetchInProgress = new Set();

async function fetchYearAnime(year) {
  if (STATE.yearCache.has(year)) return STATE.yearCache.get(year);

  if (fetchInProgress.has(year)) {
    while (fetchInProgress.has(year)) await sleep(100);
    return STATE.yearCache.get(year) || [];
  }

  fetchInProgress.add(year);
  try {
    const entry = await idbGet(year);
    if (isCacheValid(entry, year)) {
      const results = hydrateRaw(entry.d);
      setYearCache(year, results);
      return results;
    }

    setYearLoadingText(`Loading ${year}…`);
    let rawItems = [];
    try {
      rawItems = await anilistPaged(YEAR_QUERY, { year }, { maxPages: 20 });
    } catch (err) {
      console.warn(`Fetching ${year} failed:`, err.message);
    }

    await idbSet(year, { d: rawItems, t: Date.now() });
    const results = hydrateRaw(rawItems);
    setYearCache(year, results);
    return results;

  } finally {
    fetchInProgress.delete(year);
  }
}

// ============================================================
// VAULT LOADER
// ============================================================
// Fetch a vault file; .gz payloads are detected by magic bytes (not extension)
// because some servers strip Content-Encoding and hand back raw JSON.
async function fetchVaultJson(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length === 0) return null;
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).json();
  }
  return JSON.parse(new TextDecoder().decode(buf));
}

async function loadVault() {
  try {
    let vault = null;
    try { vault = await fetchVaultJson('./vault.json.gz'); } catch {}
    if (!vault) vault = await fetchVaultJson('./vault.json');
    if (!vault?.years) return false;
    for (const [yearStr, items] of Object.entries(vault.years)) {
      const year = parseInt(yearStr, 10);
      if (!STATE.yearCache.has(year)) setYearCache(year, hydrateRaw(items));
    }
    vaultLoaded = true;
    return vault;
  } catch { return false; }
}

// ============================================================
// STEP 2 + 3 — LIVE SYNC OF THE ACTIVE WINDOW
//   2a) current years (2025+) — fetched fresh from the API
//   2b) older titles still "Currently Airing" — refreshed individually
//   3)  fresh data merged into local memory by mal_id (overwrites stale)
// ============================================================
let prefetchController = null;
let _syncStarted       = false;

async function syncActiveWindow() {
  if (_syncStarted) return;
  _syncStarted = true;

  if (prefetchController) prefetchController.aborted = true;
  const ctrl = { aborted: false };
  prefetchController = ctrl;

  const topYear = new Date().getFullYear();

  // 2a — current years: always fetch fresh and replace the whole year.
  for (let y = topYear; y > HIST_CUTOFF; y--) {
    if (ctrl.aborted) return;
    STATE.yearCache.delete(y);
    try {
      const list = await fetchYearAnime(y);
      if (!ctrl.aborted) updateYearCard(y, list);
    } catch {}
  }

  if (vaultLoaded) {
    // 2b — Airing-index overlay: one paginated sweep of everything currently
    // airing (long-runners like One Piece + brand-new shows), merged by mal_id
    // over the static vault. Replaces the old per-id refresh loop.
    if (ctrl.aborted) return;
    try { await syncAiringIndex(ctrl); } catch (err) { console.warn('Airing sync failed:', err.message); }
  } else {
    // No local archive (vault.json missing) — stream every historical year from the API.
    for (let y = HIST_CUTOFF; y >= 1963; y--) {
      if (ctrl.aborted) return;
      if (STATE.yearCache.has(y)) continue;
      try {
        const list = await fetchYearAnime(y);
        if (!ctrl.aborted) updateYearCard(y, list);
      } catch {}
    }
  }
}

// ============================================================
// AIRING-INDEX OVERLAY  (Layer 2)
// ------------------------------------------------------------
// One paginated sweep of everything currently airing on MAL
// (`/anime?status=airing`) — long-runners like One Piece included,
// plus any show that just started airing. Cached in IndexedDB with
// a 6h TTL and merged over the static vault in memory by mal_id.
// Replaces the old "refresh each airing show by its own id" loop,
// so the whole live set costs ~8-15 requests instead of hundreds.
// ============================================================
const AIRING_KEY       = 'airing_index';         // IDB key (shares the year_cache store)
const AIRING_TTL       = 6 * 60 * 60 * 1000;     // re-sweep at most every 6 hours
const AIRING_MAX_PAGES = 20;                      // safety cap (50/page)

// Layer 3 — transition reconciliation
const FROZEN_KEY          = 'frozen_recent';     // { d: { [mal_id]: rawItem }, t } — finished-show finals
const RECON_QUEUE_KEY     = 'recon_queue';       // { d: [mal_id, …], t } — finished ids awaiting a detail fetch
const RECON_MAX_PER_RUN   = 15;                  // cap detail fetches/run so a seasonal rollover can't blow the budget

// Fetch the airing index — served from the IDB cache while fresh (< 6h),
// otherwise swept fresh from AniList (RELEASING). Falls back to any cached copy
// on network failure so the UI never regresses to empty.
// Returns { list, ids, prevIds, fresh }. `fresh` is true only when a network sweep
// actually ran (vs. served from cache); `prevIds` is the id set from the previous
// sweep — together they drive Layer 3 reconciliation.
async function fetchAiringIndex(ctrl) {
  const cached  = await idbGet(AIRING_KEY);
  const prevIds = cached?.ids || [];

  // Fresh cache → serve it, no network, no reconciliation.
  if (cached?.d && Date.now() - cached.t < AIRING_TTL) {
    return { list: cached.d, ids: prevIds, prevIds, fresh: false };
  }

  const seen  = new Set();
  const items = [];
  let page = 1, hasNext = true;

  while (hasNext && page <= AIRING_MAX_PAGES) {
    if (ctrl?.aborted) return { list: items, ids: [...seen], prevIds, fresh: false };
    let data;
    try {
      data = await anilistGraphQL(AIRING_QUERY, { page });
    } catch (err) {
      // API hiccup mid-sweep → keep whatever we have; if nothing, fall back to the
      // (stale) cached copy so the UI never regresses to empty.
      console.warn('Airing sweep failed on page', page, '—', err.message);
      if (items.length === 0 && cached?.d) return { list: cached.d, ids: prevIds, prevIds, fresh: false };
      break;
    }
    for (const m of (data?.Page?.media || [])) {
      if (!m.idMal || seen.has(m.idMal)) continue;
      seen.add(m.idMal);
      items.push(mapMedia(m));
    }
    hasNext = data?.Page?.pageInfo?.hasNextPage ?? false;
    page++;
  }

  if (!items.length) return { list: cached?.d || [], ids: prevIds, prevIds, fresh: false };

  // Persist the fresh sweep + its id set (the id set feeds reconciliation next time).
  await idbSet(AIRING_KEY, { d: items, t: Date.now(), ids: [...seen] });
  return { list: items, ids: [...seen], prevIds, fresh: true };
}

// Merge airing entries over the in-memory archive by mal_id: update the volatile
// fields (status / episodes / score / members) in place on existing objects so we
// preserve identity + the user's watched flags; insert brand-new airing shows into
// their year bucket. Returns the set of year buckets touched (to refresh cards).
function mergeAiringList(list) {
  const affectedYears = new Set();
  for (const raw of list) {
    const existing = findAnimeById(raw.mal_id);
    if (existing) {
      if (raw.status)             existing.status     = raw.status;
      if (raw.episodes   != null) existing.episodes   = raw.episodes;
      if (raw.score      != null) existing.score      = raw.score;
      if (raw.members    != null) existing.members    = raw.members;
      if (raw.popularity != null) existing.popularity = raw.popularity;
      if (raw.image_url)          existing.image_url  = raw.image_url;
      if (raw.title_english)      existing.title_english = raw.title_english;
      if (raw.genres?.length)     existing.genres     = raw.genres;
      affectedYears.add(existing.year || 0);
    } else {
      const [a] = hydrateRaw([raw]);        // applies the user's watched flags
      const yr  = a.year || 0;
      if (!STATE.yearCache.has(yr)) STATE.yearCache.set(yr, []);
      STATE.yearCache.get(yr).push(a);
      ANIME_INDEX.set(a.mal_id, a);
      affectedYears.add(yr);
    }
  }
  return affectedYears;
}

// Sweep + merge + repaint. Safe to call repeatedly (TTL-guarded, so most calls
// are cache-only and do no network) — this is what "checked throughout the day" runs.
async function syncAiringIndex(ctrl) {
  if (!vaultLoaded) return;
  const { list, ids, prevIds, fresh } = await fetchAiringIndex(ctrl);
  if ((ctrl?.aborted) || !list.length) return;

  const affectedYears = mergeAiringList(list);
  for (const y of affectedYears) {
    const l = STATE.yearCache.get(y);
    if (l) updateYearCard(y, l);
  }
  refreshCurrentView();   // repaint whatever list/grid is on screen with fresh data

  // Layer 3 — only after a real network sweep, capture shows that just finished.
  if (fresh) {
    try { await reconcileFinished(prevIds, ids, ctrl); }
    catch (err) { console.warn('Reconcile failed:', err.message); }
  }
}

// True when the airing cache is missing or older than the TTL.
async function airingCacheStale() {
  const c = await idbGet(AIRING_KEY);
  return !c?.t || (Date.now() - c.t >= AIRING_TTL);
}

// Re-sweep only when the cache has actually expired — wired to tab-focus and a
// slow interval so a long-lived session stays current without extra requests.
async function maybeRefreshAiring() {
  if (document.hidden || !vaultLoaded) return;
  if (await airingCacheStale()) {
    try { await syncAiringIndex(null); } catch (err) { console.warn('Airing refresh failed:', err.message); }
  }
}

// ============================================================
// TRANSITION RECONCILIATION  (Layer 3)
// ------------------------------------------------------------
// A show that just left the airing set finished. We fetch its final state once
// (`/anime/{id}`), freeze it in IndexedDB, and merge it in — so it persists across
// sessions even if it was never in the static vault. Runs only after a real sweep;
// detail fetches are capped per run and the remainder carried to the next run.
// ============================================================
async function fetchAnimeFinal(id) {
  const data = await anilistGraphQL(MEDIA_ONE_QUERY, { idMal: id });
  return data?.Media ? mapMedia(data.Media) : null;
}

async function loadFrozenRecent() {
  const e = await idbGet(FROZEN_KEY);
  return e?.d || {};
}

// Merge previously-frozen finished shows over the in-memory archive. Called once at
// boot (after the vault loads) so finished shows show final data before any sweep.
async function applyFrozenRecent() {
  const frozen = await loadFrozenRecent();
  const vals = Object.values(frozen);
  if (vals.length) mergeAiringList(vals);
}

async function reconcileFinished(prevIds, newIds, ctrl) {
  const newSet       = new Set(newIds);
  const justFinished = prevIds.filter(id => !newSet.has(id));

  // Combine with anything deferred from a previous (capped) run.
  const queued  = (await idbGet(RECON_QUEUE_KEY))?.d || [];
  const pending = [...new Set([...queued, ...justFinished])];
  if (!pending.length) return;

  const batch     = pending.slice(0, RECON_MAX_PER_RUN);
  const leftover  = pending.slice(RECON_MAX_PER_RUN);
  const frozen    = await loadFrozenRecent();
  const processed = new Set();

  for (const id of batch) {
    if (ctrl?.aborted) break;
    try {
      const raw = await fetchAnimeFinal(id);
      if (raw) { frozen[id] = raw; mergeAiringList([raw]); }
      processed.add(id);                 // fetched (even if it returned null → don't retry forever)
    } catch (err) {
      console.warn('Reconcile failed for', id, '—', err.message);   // leave unprocessed → retried next run
    }
  }

  await idbSet(FROZEN_KEY, { d: frozen, t: Date.now() });
  const requeue = [...batch.filter(id => !processed.has(id)), ...leftover];
  await idbSet(RECON_QUEUE_KEY, { d: requeue, t: Date.now() });

  if (processed.size) refreshCurrentView();
}

// ============================================================
// OVERVIEW RENDERING
// ============================================================
function topUnwatchedHtml(animeList) {
  const top = animeList
    .filter(a => !isSeen(a) && a.score && a.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  if (top.length === 0) return '<p class="year-top-none">All caught up!</p>';
  return `<div class="year-top-list">${top.map(a => `
    <div class="year-top-item">
      <span class="year-top-score ${scoreClass(a.score)}">${a.score.toFixed(1)}</span>
      <span class="year-top-title">${escapeHtml(getTitle(a))}</span>
    </div>`).join('')}</div>`;
}

function renderYearGrid() {
  const grid    = document.getElementById('year-grid');
  const topYear = new Date().getFullYear();
  const parts   = [];

  for (let y = topYear; y >= 1963; y--) {
    const cached  = STATE.yearCache.get(y);
    let countText = '—';
    let pct       = 0;
    let topHtml   = '<p class="year-top-loading">Loading…</p>';

    if (cached) {
      const watched = cached.filter(isSeen).length;
      const total   = cached.length;
      pct       = total > 0 ? Math.round((watched / total) * 100) : 0;
      countText = `${watched} / ${total} seen`;
      topHtml   = topUnwatchedHtml(cached);
    }

    parts.push(`
      <div class="year-card" data-year="${y}">
        <div class="year-card-head">
          <div>
            <div class="year-number">${y}</div>
            <div class="year-count">${countText}</div>
          </div>
          <div class="year-dial" style="--pct:${pct}">
            <span class="year-pct-label">${cached ? pct + '%' : '—'}</span>
          </div>
        </div>
        <div class="year-top-anime">${topHtml}</div>
      </div>`);
  }
  grid.innerHTML = parts.join('');
}

function updateYearCard(year, animeList) {
  const card = document.querySelector(`.year-card[data-year="${year}"]`);
  if (!card) return;
  const watched = animeList.filter(isSeen).length;
  const total   = animeList.length;
  const pct     = total > 0 ? Math.round((watched / total) * 100) : 0;
  card.querySelector('.year-count').textContent = `${watched} / ${total} seen`;
  card.querySelector('.year-dial').style.setProperty('--pct', pct);
  card.querySelector('.year-pct-label').textContent = `${pct}%`;
  card.querySelector('.year-top-anime').innerHTML = topUnwatchedHtml(animeList);
}

// ============================================================
// YEAR DETAIL RENDERING
// ============================================================
function renderYearDetail(year, animeList) {
  const filtered     = applyFilters(animeList);
  const watchedCount = filtered.filter(isSeen).length;
  const pct          = filtered.length > 0 ? Math.round((watchedCount / filtered.length) * 100) : 0;
  document.getElementById('year-stats').textContent =
    `${watchedCount} / ${filtered.length} shown — ${pct}% seen`;
  STATE.viewMode === 'grid'
    ? renderGrid(filtered, 'anime-container')
    : renderList(filtered, 'anime-container', false);
}

// ============================================================
// MASTER LIST RENDERING
// ============================================================
const MASTER_PAGE_SIZE = 60;

function getAllCachedAnime() {
  const seen  = new Set();
  const items = [];
  for (const list of STATE.yearCache.values()) {
    for (const a of list) {
      if (!seen.has(a.mal_id)) { seen.add(a.mal_id); items.push(a); }
    }
  }
  return items;
}

function initMasterList() {
  const all = getAllCachedAnime();
  buildFilterPanel('filter-panel-master', all);
  renderMasterList();
}

function renderMasterList() {
  const all      = getAllCachedAnime();
  const filtered = applyFilters(all);
  STATE.masterItems = filtered;
  STATE.masterPage  = 0;

  const watchedCount = filtered.filter(a => a.watched).length;
  document.getElementById('master-stats').textContent =
    `${filtered.length.toLocaleString()} shown — ${watchedCount.toLocaleString()} watched`;

  appendMasterPage(true);
}

function appendMasterPage(reset) {
  const container = document.getElementById('master-container');
  const start   = STATE.masterPage * MASTER_PAGE_SIZE;
  const end     = start + MASTER_PAGE_SIZE;
  const page    = STATE.masterItems.slice(start, end);
  const hasMore = end < STATE.masterItems.length;

  if (reset) {
    container.className = 'view-list';
    container.innerHTML = '';
  }

  if (STATE.masterItems.length === 0) {
    container.innerHTML = '<p class="no-results">No anime match the current filters.</p>';
    document.getElementById('master-load-more').classList.add('hidden');
    return;
  }

  const rankOffset = start;
  container.insertAdjacentHTML('beforeend', page.map((a, i) => {
    const cls        = scoreClass(a.score);
    const watchedCls = isCompleted(a) ? 'watched' : '';
    const eps        = a.episodes ? `${a.episodes} ep` : '? ep';
    const scoreText  = a.score && a.score > 0 ? a.score.toFixed(1) : '—';
    return `
      <div class="anime-row ${watchedCls}" data-id="${a.mal_id}">
        <span class="row-rank">${rankOffset + i + 1}</span>
        <img class="row-thumb" src="${escapeHtml(a.image_url)}" alt="${escapeHtml(getTitle(a))}" loading="lazy"/>
        <div class="row-info">
          <div class="row-title">${escapeHtml(getTitle(a))}</div>
          <div class="row-sub">
            <span class="type-badge">${escapeHtml(a.type)}</span>
            <span class="card-eps">${eps}</span>
            <span class="row-year">${a.year}</span>
          </div>
          ${progressBarHtml(a)}
        </div>
        <span class="row-score ${cls}">${scoreText}</span>
        ${wlBtnHtml(a.mal_id)}
      </div>`;
  }).join(''));

  STATE.masterPage++;
  document.getElementById('master-load-more').classList.toggle('hidden', !hasMore);
}

// ============================================================
// MY LIST (the user's own MAL list)
// ============================================================
function getMyListAnime() {
  return getAllCachedAnime().filter(a => a.watched);
}

function initMyList() {
  const mine = getMyListAnime();
  buildFilterPanel('filter-panel-mylist', mine, { watchStatus: true });
  renderMyList();
}

function renderMyList() {
  const empty   = document.getElementById('mylist-empty');
  const stats   = document.getElementById('mylist-stats');
  const panel   = document.getElementById('filter-panel-mylist');
  const mine    = getMyListAnime();

  if (STATE.watchedMap.size === 0) {
    empty.classList.remove('hidden');
    empty.textContent = 'No list loaded — go back and upload your MAL anime list export to populate this tab.';
    panel.classList.add('hidden');
    stats.textContent = '';
    document.getElementById('mylist-container').innerHTML = '';
    return;
  }
  empty.classList.add('hidden');

  // watchStatus is a My-List-only dimension — applied here, not in the shared filter engine,
  // so it can't silently empty the other tabs.
  let filtered = applyFilters(mine);
  if (STATE.filters.watchStatus) {
    filtered = filtered.filter(a => a.watchedData && STATE.filters.watchStatus.has(a.watchedData.status));
  }
  const completed = filtered.filter(isCompleted).length;
  stats.textContent = `${filtered.length.toLocaleString()} shown — ${completed.toLocaleString()} completed of ${STATE.watchedMap.size.toLocaleString()} in list`;
  renderList(filtered, 'mylist-container', true);
}

// ============================================================
// MISSING SEQUELS  (sequels / movies / OVAs / spin-offs the user
// hasn't added, derived from the shows they've actually seen)
// ============================================================
// Forward / lateral relations only — a "missed sequel" is content that
// continues or expands a show, not the prequels that came before it.
const GAP_RELATIONS = new Set([
  'Sequel', 'Side Story', 'Spin-off',
  'Alternative Version', 'Alternative Setting', 'Summary', 'Other',
]);

let _gapScanning = false;

function initGapsTab() {
  const status = document.getElementById('gaps-status');
  const btn    = document.getElementById('btn-scan-gaps');

  if (STATE.watchedMap.size === 0) {
    btn.disabled = true;
    status.textContent = 'No list loaded — go back and upload your MAL anime list export to use this tab.';
    document.getElementById('filter-panel-gaps').classList.add('hidden');
    document.getElementById('gaps-container').innerHTML = '';
    return;
  }

  btn.disabled = false;
  if (STATE.gapScanned) {
    renderGaps();
  } else {
    document.getElementById('filter-panel-gaps').classList.add('hidden');
    status.textContent = 'Click “Scan my list” to find sequels, movies and OVAs you haven’t added yet.';
  }
}

async function scanGaps() {
  if (_gapScanning) return;
  if (STATE.watchedMap.size === 0) return;
  _gapScanning = true;

  const btn    = document.getElementById('btn-scan-gaps');
  const status = document.getElementById('gaps-status');
  const wrap   = document.getElementById('gaps-progress-wrap');
  const fill   = document.getElementById('gaps-progress-fill');

  btn.disabled    = true;
  btn.textContent = 'Scanning…';
  wrap.classList.remove('hidden');
  document.getElementById('filter-panel-gaps').classList.add('hidden');
  document.getElementById('gaps-container').innerHTML = '';

  // Source shows = everything the user actually engaged with (not Plan to Watch).
  const sourceIds = [];
  const seenSet   = new Set();
  for (const a of getAllCachedAnime()) {
    if (isSeen(a) && !seenSet.has(a.mal_id)) { sourceIds.push(a.mal_id); seenSet.add(a.mal_id); }
  }
  // Watched entries whose year isn't cached locally still count as sources.
  for (const [id, wd] of STATE.watchedMap) {
    if (wd.status !== 'Plan to Watch' && !seenSet.has(id)) { sourceIds.push(id); seenSet.add(id); }
  }

  const found = new Map();        // mal_id -> anime (filled with metadata later)
  STATE.gapSources = new Map();

  for (let i = 0; i < sourceIds.length; i++) {
    const srcId = sourceIds[i];
    fill.style.width = `${Math.round((i / sourceIds.length) * 100)}%`;
    status.textContent = `Scanning ${i + 1} / ${sourceIds.length} — ${found.size} missing found`;

    let rels;
    try { rels = await mapFetchRelations(srcId); } catch { continue; }

    const srcAnime = findAnimeById(srcId);
    const srcTitle = srcAnime ? getTitle(srcAnime) : `#${srcId}`;

    for (const rel of rels) {
      if (!GAP_RELATIONS.has(rel.relation)) continue;
      if (STATE.watchedMap.has(rel.id))     continue;   // already on their list — not "missed"
      if (!STATE.gapSources.has(rel.id)) STATE.gapSources.set(rel.id, []);
      STATE.gapSources.get(rel.id).push({ title: srcTitle, relation: rel.relation });
      if (!found.has(rel.id)) found.set(rel.id, null);
    }
  }

  // Pull metadata for each missing title (cache-first inside mapFetchMetadata).
  const ids = [...found.keys()];
  for (let i = 0; i < ids.length; i++) {
    fill.style.width = `${Math.round((i / Math.max(1, ids.length)) * 100)}%`;
    status.textContent = `Loading details ${i + 1} / ${ids.length}…`;
    try {
      const meta = await mapFetchMetadata(ids[i]);
      if (meta) found.set(ids[i], meta);
    } catch {}
  }

  STATE.gapItems   = [...found.values()].filter(Boolean);
  STATE.gapScanned = true;

  _gapScanning    = false;
  btn.disabled    = false;
  btn.textContent = 'Rescan';
  wrap.classList.add('hidden');
  renderGaps();
}

function renderGaps() {
  const status = document.getElementById('gaps-status');

  if (STATE.gapItems.length === 0) {
    document.getElementById('filter-panel-gaps').classList.add('hidden');
    document.getElementById('gaps-container').innerHTML = '';
    status.textContent = 'No missing sequels found — you’re all caught up! 🎉';
    return;
  }

  buildFilterPanel('filter-panel-gaps', STATE.gapItems);
  const filtered = applyFilters(STATE.gapItems);
  status.textContent =
    `${filtered.length.toLocaleString()} shown — ${STATE.gapItems.length.toLocaleString()} missing titles across your list`;
  renderGapsList(filtered, 'gaps-container');
}

function renderGapsList(entries, containerId) {
  const container = document.getElementById(containerId);
  if (entries.length === 0) {
    container.innerHTML = '<p class="no-results">No anime match the current filters.</p>';
    return;
  }
  container.innerHTML = entries.map((a, i) => {
    const cls       = scoreClass(a.score);
    const eps       = a.episodes ? `${a.episodes} ep` : '? ep';
    const scoreText = a.score && a.score > 0 ? a.score.toFixed(1) : '—';
    const srcs      = STATE.gapSources.get(a.mal_id) || [];
    const relSet    = [...new Set(srcs.map(s => s.relation))];
    const srcText   = srcs.length
      ? `${relSet.join(' / ')} of ${escapeHtml(srcs[0].title)}${srcs.length > 1 ? ` +${srcs.length - 1} more` : ''}`
      : '';
    return `
      <div class="anime-row" data-id="${a.mal_id}">
        <span class="row-rank">${i + 1}</span>
        <img class="row-thumb" src="${escapeHtml(a.image_url)}" alt="${escapeHtml(getTitle(a))}" loading="lazy"/>
        <div class="row-info">
          <div class="row-title">${escapeHtml(getTitle(a))}</div>
          <div class="row-sub">
            <span class="type-badge">${escapeHtml(a.type)}</span>
            <span class="card-eps">${eps}</span>
            ${a.year ? `<span class="row-year">${a.year}</span>` : ''}
          </div>
          ${srcText ? `<div class="gap-source">↳ ${srcText}</div>` : ''}
        </div>
        <span class="row-score ${cls}">${scoreText}</span>
        ${wlBtnHtml(a.mal_id)}
      </div>`;
  }).join('');
}

// ============================================================
// SITE-WIDE TITLE LANGUAGE
// ============================================================
function setTitleMode(mode) {
  if (mode !== 'japanese' && mode !== 'english') return;
  STATE.titleMode = mode;
  try { localStorage.setItem(TITLE_KEY, mode); } catch {}
  syncTitleToggleUI();
  refreshCurrentView();
}

function syncTitleToggleUI() {
  document.querySelectorAll('.tt-btn').forEach(b =>
    b.classList.toggle('tt-active', b.dataset.tt === STATE.titleMode));
}

// ============================================================
// SHARED CARD / ROW RENDERERS
// ============================================================
function wlBtnHtml(malId) {
  const saved = STATE.watchlist.has(Number(malId));
  return `<button class="btn-wl${saved ? ' wl-saved' : ''}" data-wl="${malId}" title="${saved ? 'Remove from watchlist' : 'Add to watchlist'}">${saved ? '★' : '☆'}</button>`;
}

function renderGrid(entries, containerId) {
  const container = document.getElementById(containerId);
  if (entries.length === 0) {
    container.innerHTML = '<p class="no-results">No anime match the current filters.</p>';
    return;
  }
  container.innerHTML = entries.map(a => {
    const cls        = scoreClass(a.score);
    const watchedCls = isCompleted(a) ? 'watched' : '';
    const eps        = a.episodes ? `${a.episodes} ep` : '? ep';
    const scoreText  = a.score && a.score > 0 ? a.score.toFixed(1) : '—';
    return `
      <div class="anime-card ${watchedCls}" data-id="${a.mal_id}">
        <div class="card-img-wrap">
          <img src="${escapeHtml(a.image_url)}" alt="${escapeHtml(getTitle(a))}" loading="lazy"/>
          ${wlBtnHtml(a.mal_id)}
        </div>
        <div class="card-body">
          <div class="card-title">${escapeHtml(getTitle(a))}</div>
          <div class="card-meta">
            <span class="type-badge">${escapeHtml(a.type)}</span>
            <span class="card-eps">${eps}</span>
            <span class="card-score ${cls}">${scoreText}</span>
          </div>
          ${progressBarHtml(a)}
        </div>
      </div>`;
  }).join('');
}

function renderList(entries, containerId, showYear) {
  const container = document.getElementById(containerId);
  if (entries.length === 0) {
    container.innerHTML = '<p class="no-results">No anime match the current filters.</p>';
    return;
  }
  container.innerHTML = entries.map((a, i) => {
    const cls        = scoreClass(a.score);
    const watchedCls = isCompleted(a) ? 'watched' : '';
    const eps        = a.episodes ? `${a.episodes} ep` : '? ep';
    const scoreText  = a.score && a.score > 0 ? a.score.toFixed(1) : '—';
    return `
      <div class="anime-row ${watchedCls}" data-id="${a.mal_id}">
        <span class="row-rank">${i + 1}</span>
        <img class="row-thumb" src="${escapeHtml(a.image_url)}" alt="${escapeHtml(getTitle(a))}" loading="lazy"/>
        <div class="row-info">
          <div class="row-title">${escapeHtml(getTitle(a))}</div>
          <div class="row-sub">
            <span class="type-badge">${escapeHtml(a.type)}</span>
            <span class="card-eps">${eps}</span>
            ${showYear ? `<span class="row-year">${a.year}</span>` : ''}
          </div>
          ${progressBarHtml(a)}
        </div>
        <span class="row-score ${cls}">${scoreText}</span>
        ${wlBtnHtml(a.mal_id)}
      </div>`;
  }).join('');
}

// ============================================================
// WATCHLIST MODAL
// ============================================================
function updateWatchlistCount() {
  document.querySelectorAll('.watchlist-count').forEach(el => {
    el.textContent = STATE.watchlist.size;
  });
}

function renderWatchlistModal() {
  const container = document.getElementById('watchlist-items');
  const items = [];
  for (const list of STATE.yearCache.values()) {
    for (const a of list) {
      if (STATE.watchlist.has(a.mal_id)) items.push(a);
    }
  }
  items.sort((a, b) => (b.score || 0) - (a.score || 0));
  const unknownCount = STATE.watchlist.size - items.length;

  if (STATE.watchlist.size === 0) {
    container.innerHTML = '<p class="no-results">Your watchlist is empty. Click ☆ on any anime to save it.</p>';
    return;
  }

  const notice = unknownCount > 0
    ? `<p class="wl-notice">${unknownCount} saved anime will appear once their year finishes loading.</p>`
    : '';

  container.innerHTML = notice + items.map((a, i) => {
    const cls        = scoreClass(a.score);
    const scoreText  = a.score && a.score > 0 ? a.score.toFixed(1) : '—';
    const eps        = a.episodes ? `${a.episodes} ep` : '? ep';
    const watchedCls = isCompleted(a) ? 'watched' : '';
    return `
      <div class="anime-row ${watchedCls}" data-id="${a.mal_id}">
        <span class="row-rank">${i + 1}</span>
        <img class="row-thumb" src="${escapeHtml(a.image_url)}" alt="${escapeHtml(getTitle(a))}" loading="lazy"/>
        <div class="row-info">
          <div class="row-title">${escapeHtml(getTitle(a))}</div>
          <div class="row-sub">
            <span class="type-badge">${escapeHtml(a.type)}</span>
            <span class="card-eps">${eps}</span>
            <span class="row-year">${a.year}</span>
          </div>
          ${progressBarHtml(a)}
        </div>
        <span class="row-score ${cls}">${scoreText}</span>
        <button class="btn-wl wl-saved" data-wl="${a.mal_id}" title="Remove from watchlist">★</button>
      </div>`;
  }).join('');
}

function openWatchlist() {
  renderWatchlistModal();
  document.getElementById('modal-watchlist').classList.remove('hidden');
}

function closeWatchlist() {
  document.getElementById('modal-watchlist').classList.add('hidden');
}

// ============================================================
// MAP VIEW
// ============================================================
const MAP_SHOW_RELATIONS = new Set([
  'Sequel', 'Prequel', 'Side Story', 'Alternative Version',
  'Alternative Setting', 'Spin-off', 'Summary', 'Other',
  'Parent Story', 'Full Story',
]);
// Effectively uncapped — only a safety ceiling so a runaway graph can't hang the API.
const MAP_MAX_NODES = 400;
const MAP_MAX_DEPTH = 40;

const MAP_STATE = {
  rootId:    null,
  nodes:     new Map(), // mal_id -> anime object
  edges:     [],        // [{from, to, relation}]
  relations: new Map(), // mal_id -> [{relation, id, name}]
  positions: new Map(), // mal_id -> {x, y}
  panX:      0,
  panY:      0,
  zoom:      1,
  dragging:  false,
  dragStartX: 0, dragStartY: 0,
  panStartX:  0, panStartY:  0,
};

async function mapFetchRelations(malId) {
  if (MAP_STATE.relations.has(malId)) return MAP_STATE.relations.get(malId);

  // Vault-enriched titles ship their relations in vault.json (enrich-vault.js)
  // — no network needed at all.
  const local = findAnimeById(malId);
  if (local?.relations) {
    MAP_STATE.relations.set(malId, local.relations);
    return local.relations;
  }

  // Relations are immutable historical facts — cache them in IDB so repeat
  // map builds and "Missing Sequels" scans don't re-hit the API.
  const cached = await idbGet(`rel:${malId}`);
  if (cached?.d && (Date.now() - cached.t) < HIST_TTL) {
    MAP_STATE.relations.set(malId, cached.d);
    return cached.d;
  }

  try {
    const data = await anilistGraphQL(RELATIONS_QUERY, { idMal: malId });
    const rels = [];
    for (const edge of (data?.Media?.relations?.edges || [])) {
      const node = edge.node;
      if (node?.type === 'ANIME' && node.idMal) {
        rels.push({
          relation: AL_RELATION_MAP[edge.relationType] || 'Related',
          id:       node.idMal,
          name:     node.title?.romaji || node.title?.english || 'Unknown',
        });
      }
    }
    MAP_STATE.relations.set(malId, rels);
    idbSet(`rel:${malId}`, { d: rels, t: Date.now() });
    return rels;
  } catch {
    MAP_STATE.relations.set(malId, []);
    return [];
  }
}

async function mapFetchMetadata(malId) {
  // Check yearCache first (free, no API call)
  const cached = findAnimeById(malId);
  if (cached) { MAP_STATE.nodes.set(malId, cached); return cached; }

  try {
    const data = await anilistGraphQL(MEDIA_ONE_QUERY, { idMal: malId });
    if (!data?.Media) return null;
    const a = mapMedia(data.Media);
    a.watched     = STATE.watchedMap.has(a.mal_id);
    a.watchedData = a.watched ? STATE.watchedMap.get(a.mal_id) : null;
    MAP_STATE.nodes.set(malId, a);
    return a;
  } catch { return null; }
}

async function buildRelationGraph(rootId) {
  MAP_STATE.nodes.clear();
  MAP_STATE.edges = [];

  const visited  = new Set();
  const queue    = [{ id: rootId, depth: 0 }];

  setMapLoading('Fetching relations…');

  while (queue.length > 0 && visited.size < MAP_MAX_NODES) {
    const { id, depth } = queue.shift();
    if (visited.has(id)) continue;
    visited.add(id);

    const rels = await mapFetchRelations(id);
    for (const rel of rels) {
      if (!MAP_SHOW_RELATIONS.has(rel.relation)) continue;
      const already = MAP_STATE.edges.find(e =>
        (e.from === id && e.to === rel.id) || (e.from === rel.id && e.to === id));
      if (!already) MAP_STATE.edges.push({ from: id, to: rel.id, relation: rel.relation });

      // Expand every relation to the full depth — no artificial cap on
      // the number of spin-offs / side stories / seasons shown.
      if (depth < MAP_MAX_DEPTH && !visited.has(rel.id) && visited.size < MAP_MAX_NODES) {
        queue.push({ id: rel.id, depth: depth + 1 });
      }
    }
  }

  // Fetch metadata for all visited nodes (parallel)
  setMapLoading(`Loading metadata for ${visited.size} entries…`);
  await Promise.all([...visited].map(id => mapFetchMetadata(id)));
}

function layoutGraph(rootId) {
  const nodes       = MAP_STATE.nodes;
  const allIds      = new Set(nodes.keys());
  const positions   = new Map();
  const CHAIN_STEP  = 170;
  const BRANCH_STEP = 195;
  const SPACING     = CHAIN_STEP * 0.8;

  // ── Directed sequel graph (Sequel forward, Prequel reversed) ──
  const sequelOf  = new Map(); // id -> [sequel ids]
  const prequelOf = new Map(); // id -> [prequel ids]
  const addSeq = (from, to) => {
    if (!allIds.has(from) || !allIds.has(to)) return;
    if (!sequelOf.has(from)) sequelOf.set(from, []);
    if (!sequelOf.get(from).includes(to)) sequelOf.get(from).push(to);
    if (!prequelOf.has(to)) prequelOf.set(to, []);
    if (!prequelOf.get(to).includes(from)) prequelOf.get(to).push(from);
  };
  for (const e of MAP_STATE.edges) {
    if (e.relation === 'Sequel')  addSeq(e.from, e.to);
    if (e.relation === 'Prequel') addSeq(e.to, e.from);
  }

  const TYPE_RANK = { TV: 0, ONA: 1, OVA: 2, Special: 3, Movie: 4, Music: 5 };
  const typeRank  = id => TYPE_RANK[nodes.get(id)?.type] ?? 6;
  const yearOf    = id => nodes.get(id)?.year || 9999;

  // Longest sequel run ahead of a node (memoized, cycle-safe).
  const chainMemo = new Map();
  function chainLen(id, stack = new Set()) {
    if (chainMemo.has(id)) return chainMemo.get(id);
    if (stack.has(id)) return 0;
    stack.add(id);
    let best = 0;
    for (const nxt of (sequelOf.get(id) || [])) best = Math.max(best, chainLen(nxt, stack));
    stack.delete(id);
    chainMemo.set(id, best + 1);
    return best + 1;
  }

  // When a node has several "sequels" (e.g. a recap movie AND the real season 2),
  // keep the chain on the TV entry with the longest run ahead — that is what
  // keeps seasons in one straight line.
  const nextOrder = (a, b) =>
    typeRank(a) - typeRank(b) || chainLen(b) - chainLen(a) || yearOf(a) - yearOf(b);

  // ── Main chain: walk back to the earliest prequel, then forward ──
  let chainRoot = rootId;
  const seenBack = new Set([chainRoot]);
  for (;;) {
    const prevs = (prequelOf.get(chainRoot) || []).filter(id => !seenBack.has(id));
    if (prevs.length === 0) break;
    prevs.sort((a, b) => typeRank(a) - typeRank(b) || yearOf(a) - yearOf(b));
    chainRoot = prevs[0];
    seenBack.add(chainRoot);
  }

  const mainChain = [chainRoot];
  const chainSet  = new Set([chainRoot]);
  let cursor = chainRoot;
  while (mainChain.length < 60) {
    const nexts = (sequelOf.get(cursor) || []).filter(id => !chainSet.has(id)).sort(nextOrder);
    if (nexts.length === 0) break;
    cursor = nexts[0];
    mainChain.push(cursor);
    chainSet.add(cursor);
  }

  for (let i = 0; i < mainChain.length; i++) {
    positions.set(mainChain[i], { x: i * CHAIN_STEP, y: 0 });
  }
  const positioned = new Set(mainChain);

  // ── Adjacency over every drawn relation ──
  const adjacency = new Map();
  for (const e of MAP_STATE.edges) {
    if (!adjacency.has(e.from)) adjacency.set(e.from, []);
    if (!adjacency.has(e.to))   adjacency.set(e.to, []);
    adjacency.get(e.from).push(e.to);
    adjacency.get(e.to).push(e.from);
  }

  // ── Lane allocator: rows above/below the chain. Each placement claims an
  // x-interval in the first lane where it fits, so crowded franchises never
  // overlap and branch sequel-runs stay horizontal. ──
  const lanes = { above: [], below: [] }; // lane index -> [{x0, x1}]
  function claimLane(side, fromLane, x0, x1) {
    const rows = lanes[side];
    for (let l = Math.max(0, fromLane); ; l++) {
      if (!rows[l]) rows[l] = [];
      const hit = rows[l].some(iv => x0 < iv.x1 && x1 > iv.x0);
      if (!hit) { rows[l].push({ x0, x1 }); return l; }
    }
  }
  const laneY = (side, lane) => (side === 'above' ? -1 : 1) * BRANCH_STEP * (lane + 1);

  // Follow a branch node's own sequels (e.g. a spin-off with 3 seasons) so the
  // whole run can be laid out in line instead of scattered.
  function sequelRun(startId) {
    const run = [startId];
    const inRun = new Set([startId]);
    let cur = startId;
    while (run.length < 30) {
      const nexts = (sequelOf.get(cur) || [])
        .filter(id => !positioned.has(id) && !inRun.has(id)).sort(nextOrder);
      if (nexts.length === 0) break;
      cur = nexts[0];
      run.push(cur);
      inRun.add(cur);
    }
    return run;
  }

  function placeRun(run, anchorX, side, fromLane) {
    const x0   = anchorX - SPACING / 2;
    const x1   = anchorX + (run.length - 0.5) * SPACING;
    const lane = claimLane(side, fromLane, x0, x1);
    run.forEach((id, i) => {
      positions.set(id, { x: anchorX + i * SPACING, y: laneY(side, lane) });
      positioned.add(id);
    });
  }

  // Singleton branches pack 4 per row, centered on their anchor.
  function placeSingletons(ids, anchorX, side, fromLane) {
    const PER_ROW = 4;
    for (let r = 0; r * PER_ROW < ids.length; r++) {
      const rowIds = ids.slice(r * PER_ROW, r * PER_ROW + PER_ROW);
      const width  = rowIds.length * SPACING;
      const x0     = anchorX - width / 2;
      const lane   = claimLane(side, fromLane + r, x0, x0 + width);
      rowIds.forEach((id, i) => {
        positions.set(id, { x: x0 + (i + 0.5) * SPACING, y: laneY(side, lane) });
        positioned.add(id);
      });
    }
  }

  // ── Branches off each chain node ──
  for (const chainId of mainChain) {
    const cx = positions.get(chainId).x;
    const branches = (adjacency.get(chainId) || [])
      .filter(id => allIds.has(id) && !positioned.has(id))
      .sort(nextOrder);

    const runs = [], singleMovies = [], singleOthers = [];
    for (const id of branches) {
      if (positioned.has(id)) continue; // swallowed by an earlier branch's run
      const run = sequelRun(id);
      if (run.length > 1) {
        run.forEach(n => positioned.add(n)); // reserve before scanning siblings
        runs.push(run);
      } else {
        (nodes.get(id)?.type === 'Movie' ? singleMovies : singleOthers).push(id);
      }
    }

    for (const run of runs) {
      placeRun(run, cx, nodes.get(run[0])?.type === 'Movie' ? 'above' : 'below', 0);
    }
    placeSingletons(singleMovies, cx, 'above', 0);
    placeSingletons(singleOthers, cx, 'below', 0);
  }

  // ── Second-level nodes: only reachable through a branch — attach each run
  // near its parent's lane. Loop until no more progress. ──
  let progress = true;
  while (progress) {
    progress = false;
    for (const id of allIds) {
      if (positioned.has(id)) continue;
      const anchor = (adjacency.get(id) || []).find(n => positioned.has(n));
      if (anchor === undefined) continue;
      const ap       = positions.get(anchor);
      const side     = ap.y < 0 ? 'above' : 'below';
      const fromLane = Math.round(Math.abs(ap.y) / BRANCH_STEP); // parent lane + 1
      const run = sequelRun(id);
      run.forEach(n => positioned.add(n));
      placeRun(run, ap.x, side, fromLane);
      progress = true;
    }
  }

  // Disconnected leftovers: far right on the chain row
  let extras = 0;
  for (const id of allIds) {
    if (!positioned.has(id)) {
      positions.set(id, { x: (mainChain.length + extras) * CHAIN_STEP, y: 0 });
      positioned.add(id);
      extras++;
    }
  }

  MAP_STATE.positions = positions;
}

function computeZoomToFit(wrapW, wrapH) {
  if (MAP_STATE.positions.size === 0) return { zoom: 1, panX: wrapW / 2, panY: wrapH / 2 };
  const NODE_W = 90, NODE_H = 120, PADDING = 60;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const pos of MAP_STATE.positions.values()) {
    minX = Math.min(minX, pos.x - NODE_W / 2);
    maxX = Math.max(maxX, pos.x + NODE_W / 2);
    minY = Math.min(minY, pos.y - NODE_H / 2);
    maxY = Math.max(maxY, pos.y + NODE_H / 2);
  }
  const spanX = (maxX - minX) + PADDING * 2;
  const spanY = (maxY - minY) + PADDING * 2;
  // Fit whichever dimension is tighter; clamp so huge graphs still fit and tiny ones don't balloon.
  const zoom = Math.max(0.05, Math.min(wrapW / spanX, wrapH / spanY, 1.5));
  return {
    zoom,
    panX: wrapW / 2 - ((minX + maxX) / 2) * zoom,
    panY: wrapH / 2 - ((minY + maxY) / 2) * zoom,
  };
}

function renderMapSVG(rootId) {
  const group   = document.getElementById('map-graph-group');
  const svgWrap = document.getElementById('map-svg-wrap');
  const NODE_W  = 90;
  const NODE_H  = 120;
  const IMG_H   = 95;

  // Compute bounds for initial centering
  const allPos  = [...MAP_STATE.positions.values()];
  if (allPos.length === 0) { group.innerHTML = ''; return; }

  // Edge relation → neon color/dash
  function edgeStyle(rel) {
    if (rel === 'Sequel' || rel === 'Prequel') return { stroke: '#00e5ff', width: 2, dash: 'none' };
    if (rel === 'Side Story' || rel === 'Spin-off') return { stroke: '#b95cff', width: 1.5, dash: '5,3' };
    if (rel === 'Alternative Version' || rel === 'Alternative Setting') return { stroke: '#00ff9c', width: 1.5, dash: '3,3' };
    return { stroke: '#3a4658', width: 1.5, dash: '4,4' };
  }

  // Relation short label
  function relLabel(rel) {
    const map = { 'Sequel': 'SEQ', 'Side Story': 'SS', 'Spin-off': 'Spin',
                  'Alternative Version': 'Alt', 'Alternative Setting': 'AltS', 'Summary': 'Sum' };
    return map[rel] || '';
  }

  // Truncate text for nodes
  function trunc(str, n) {
    if (!str) return '';
    return str.length > n ? str.slice(0, n - 1) + '…' : str;
  }

  // Draw edges
  const edgesSvg = MAP_STATE.edges.map(e => {
    const fp = MAP_STATE.positions.get(e.from);
    const tp = MAP_STATE.positions.get(e.to);
    if (!fp || !tp) return '';
    const st    = edgeStyle(e.relation);
    const mx    = (fp.x + tp.x) / 2;
    const my    = (fp.y + tp.y) / 2;
    const label = relLabel(e.relation);
    const dash  = st.dash === 'none' ? '' : `stroke-dasharray="${st.dash}"`;
    return `<line x1="${fp.x}" y1="${fp.y}" x2="${tp.x}" y2="${tp.y}"
              stroke="${st.stroke}" stroke-width="${st.width}" ${dash} opacity="0.7"/>
            ${label ? `<text class="map-edge-label" x="${mx}" y="${my - 4}">${label}</text>` : ''}`;
  }).join('');

  // Draw nodes
  const nodesSvg = [...MAP_STATE.nodes.entries()].map(([id, a]) => {
    const pos = MAP_STATE.positions.get(id);
    if (!pos) return '';

    const isRoot    = id === rootId;
    const isWatched = isSeen(a);
    const stroke    = isRoot ? '#00e5ff' : isWatched ? '#00ff9c' : '#28344a';
    const strokeW   = isRoot ? 2.5 : 1.5;
    const opacity   = isWatched && !isRoot ? 0.7 : 1;
    const scoreVal  = a.score && a.score > 0 ? a.score.toFixed(1) : '';
    const scoreCol  = a.score >= 7 ? '#00ff9c' : a.score >= 5 ? '#00e5ff' : '#ff2e88';
    const title1    = trunc(getTitle(a), 14);
    const subText   = `${a.type || ''}${a.year ? ' · ' + a.year : ''}`;

    // Neon-green seal for watched
    const seal = isWatched
      ? `<circle cx="${NODE_W / 2 - 7}" cy="${-NODE_H / 2 + 7}" r="6" fill="#00ff9c"/>
         <text x="${NODE_W / 2 - 7}" y="${-NODE_H / 2 + 11}" text-anchor="middle" font-size="9" fill="#001a10" font-family="monospace">✓</text>`
      : '';

    return `
      <g class="map-node-group" data-id="${id}" transform="translate(${pos.x},${pos.y})" opacity="${opacity}">
        <rect class="map-node-rect" x="${-NODE_W/2}" y="${-NODE_H/2}" width="${NODE_W}" height="${NODE_H}" rx="0"
              fill="#0a0c12" stroke="${stroke}" stroke-width="${strokeW}"/>
        ${a.image_url ? `<image href="${escapeHtml(a.image_url)}"
              x="${-NODE_W/2 + 2}" y="${-NODE_H/2 + 2}" width="${NODE_W - 4}" height="${IMG_H}"
              preserveAspectRatio="xMidYMid slice"/>` : ''}
        <rect x="${-NODE_W/2}" y="${-NODE_H/2 + IMG_H + 2}" width="${NODE_W}" height="${NODE_H - IMG_H - 4}" rx="0"
              fill="#06080d"/>
        <text class="map-node-title" x="0" y="${-NODE_H/2 + IMG_H + 5}">${escapeHtml(title1)}</text>
        <text class="map-node-sub"   x="0" y="${-NODE_H/2 + IMG_H + 16}">${escapeHtml(subText)}</text>
        ${scoreVal ? `<text class="map-node-score" x="0" y="${-NODE_H/2 + IMG_H + 26}" fill="${scoreCol}">${scoreVal}</text>` : ''}
        ${seal}
      </g>`;
  }).join('');

  group.innerHTML = edgesSvg + nodesSvg;

  // Defer the fit until the browser has laid out the (now visible) container,
  // otherwise clientWidth/Height can read 0 and the graph spills off-screen.
  requestAnimationFrame(fitMapToScreen);
}

function fitMapToScreen() {
  const svgWrap = document.getElementById('map-svg-wrap');
  if (!svgWrap || MAP_STATE.positions.size === 0) return;
  const wrapW = svgWrap.clientWidth  || 600;
  const wrapH = svgWrap.clientHeight || 500;
  const fit   = computeZoomToFit(wrapW, wrapH);
  MAP_STATE.zoom = fit.zoom;
  MAP_STATE.panX = fit.panX;
  MAP_STATE.panY = fit.panY;
  updateMapTransform();
}

// Zoom around the centre of the viewport by a multiplicative factor.
function mapZoomBy(factor) {
  const svgWrap = document.getElementById('map-svg-wrap');
  if (!svgWrap) return;
  const cx  = svgWrap.clientWidth  / 2;
  const cy  = svgWrap.clientHeight / 2;
  const old = MAP_STATE.zoom;
  const nz  = Math.max(0.05, Math.min(3, old * factor));
  MAP_STATE.panX = cx - (cx - MAP_STATE.panX) * (nz / old);
  MAP_STATE.panY = cy - (cy - MAP_STATE.panY) * (nz / old);
  MAP_STATE.zoom = nz;
  updateMapTransform();
}

function updateMapTransform() {
  const group = document.getElementById('map-graph-group');
  if (group) {
    group.setAttribute('transform',
      `translate(${MAP_STATE.panX},${MAP_STATE.panY}) scale(${MAP_STATE.zoom})`);
  }
}

function setMapLoading(text, show = true) {
  const el  = document.getElementById('map-loading');
  const txt = document.getElementById('map-loading-text');
  if (el)  el.classList.toggle('hidden', !show);
  if (txt && text) txt.textContent = text;
}

function showMapNodeDetail(anime) {
  const panel = document.getElementById('map-side-panel');
  const detail = document.getElementById('map-node-detail');
  if (!panel || !detail) return;

  const synopsis = (anime.synopsis || '').trim();
  const genres   = (anime.genres || []).slice(0, 8);
  const score    = anime.score && anime.score > 0 ? anime.score.toFixed(1) : '—';
  const malUrl   = `https://myanimelist.net/anime/${anime.mal_id}`;

  detail.innerHTML = `
    ${anime.image_url ? `<img class="map-detail-img" src="${escapeHtml(anime.image_url)}" alt=""/>` : ''}
    <div class="map-detail-title">${escapeHtml(getTitle(anime))}</div>
    <div class="map-detail-meta">
      <span class="type-badge">${escapeHtml(anime.type || '')}</span>
      <span class="hc-score ${scoreClass(anime.score)}">${score}</span>
      ${anime.year ? `<span class="hc-year">${anime.year}</span>` : ''}
      ${anime.episodes ? `<span class="card-eps">${anime.episodes} ep</span>` : ''}
    </div>
    ${genres.length ? `<div class="map-detail-genres">${genres.map(g => `<span class="map-detail-genre">${escapeHtml(g)}</span>`).join('')}</div>` : ''}
    ${synopsis ? `<p class="map-detail-synopsis">${escapeHtml(synopsis.slice(0, 350))}${synopsis.length > 350 ? '…' : ''}</p>` : ''}
    <div class="map-detail-actions">
      <button class="btn-map-this" data-map-id="${anime.mal_id}">Map this franchise</button>
      <a class="btn-mal-link" href="${malUrl}" target="_blank" rel="noopener">Open on MAL ↗</a>
    </div>`;

  panel.classList.remove('hidden');
}

async function openMapView(malId) {
  if (!malId) return;
  MAP_STATE.rootId = malId;

  document.getElementById('map-empty-state').classList.add('hidden');
  document.getElementById('map-container').classList.add('hidden');
  document.getElementById('map-side-panel').classList.add('hidden');
  setMapLoading('Fetching relations…', true);

  try {
    await buildRelationGraph(malId);
    layoutGraph(malId);
    setMapLoading('', false);
    document.getElementById('map-container').classList.remove('hidden');
    renderMapSVG(malId);
  } catch (err) {
    setMapLoading('', false);
    document.getElementById('map-empty-state').classList.remove('hidden');
    document.getElementById('map-empty-state').querySelector('p').textContent =
      `Error: ${err.message}`;
  }
}

function populateMapMyList() {
  const sel = document.getElementById('map-mylist-select');
  if (!sel) return;
  sel.innerHTML = '<option value="">Pick from your list…</option>';

  const watchedAnime = [];
  for (const list of STATE.yearCache.values()) {
    for (const a of list) {
      if (a.watched) watchedAnime.push(a);
    }
  }
  watchedAnime.sort((a, b) => getTitle(a).localeCompare(getTitle(b)));

  for (const a of watchedAnime) {
    const opt = document.createElement('option');
    opt.value = a.mal_id;
    opt.textContent = `${getTitle(a)} (${a.year || '?'})`;
    sel.appendChild(opt);
  }
}

function initMapSearch() {
  const input     = document.getElementById('map-search-input');
  const dropdown  = document.getElementById('map-autocomplete');
  if (!input || !dropdown) return;

  let searchTimer = null;

  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = input.value.trim();
    if (q.length < 2) { dropdown.classList.add('hidden'); return; }

    searchTimer = setTimeout(() => {
      const all     = getAllCachedAnime();
      const matches = all
        .filter(a => matchesSearch(a, q))
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .slice(0, 10);

      if (matches.length === 0) { dropdown.classList.add('hidden'); return; }

      dropdown.innerHTML = matches.map(a => `
        <div class="map-ac-item" data-id="${a.mal_id}">
          ${a.image_url ? `<img class="map-ac-thumb" src="${escapeHtml(a.image_url)}" alt="" loading="lazy"/>` : ''}
          <div class="map-ac-info">
            <div class="map-ac-title">${escapeHtml(getTitle(a))}</div>
            <div class="map-ac-sub">${escapeHtml(a.type || '')} · ${a.year || '?'} ${a.score ? '· ' + a.score.toFixed(1) : ''}</div>
          </div>
        </div>`).join('');
      dropdown.classList.remove('hidden');
    }, 200);
  });

  dropdown.addEventListener('click', e => {
    const item = e.target.closest('.map-ac-item');
    if (!item) return;
    const id = parseInt(item.dataset.id, 10);
    dropdown.classList.add('hidden');
    input.value = '';
    openMapView(id);
  });

  // Hide dropdown when clicking outside
  document.addEventListener('click', e => {
    if (!input.contains(e.target) && !dropdown.contains(e.target)) {
      dropdown.classList.add('hidden');
    }
  });
}

// ============================================================
// UI HELPERS
// ============================================================
function setStatus(msg, isError = false) {
  const el = document.getElementById('status-message');
  el.textContent = msg;
  el.classList.toggle('error', isError);
}

function setProgress(pct) {
  document.getElementById('progress-bar-fill').style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

function setYearLoadingText(msg) {
  const el = document.getElementById('year-loading-text');
  if (el) el.textContent = msg;
}

function showScreen(id) {
  ['screen-input', 'screen-overview', 'screen-year'].forEach(s =>
    document.getElementById(s).classList.add('hidden'));
  document.getElementById(id).classList.remove('hidden');
}

// STEP 1 — instant boot: load the static local archive the moment the app opens,
// so the dashboard, search and tooltips are usable with zero network delay.
async function bootDataLayer() {
  // Usable immediately — enterWithoutList() awaits the vault itself.
  const btn = document.getElementById('btn-enter-nolist');
  if (btn) btn.disabled = false;

  setStatus('Booting archive // loading local index…');
  setProgress(15);
  const vault = await loadVault();
  await applyFrozenRecent();   // overlay locally-frozen finished shows before first render

  if (vault) {
    setProgress(55);
    setStatus(`Archive online // ${(vault.count || 0).toLocaleString()} titles loaded — syncing live window…`);
  } else {
    setProgress(40);
    setStatus('No local archive found // will stream from API. Upload a list or just enter.');
  }

  // STEP 2 + 3 — sync the active window in the background (does not block the UI).
  syncActiveWindow();
}

function enterOverview(labelHtml) {
  document.getElementById('user-info').innerHTML = labelHtml;
  showScreen('screen-overview');
  updateWatchlistCount();
  switchOverviewTab('years');
  renderYearGrid();
  syncActiveWindow();
}

async function loadXMLFile(file) {
  setStatus('Reading list…');
  setProgress(30);
  try {
    const text = await readFileAsText(file);
    parseXML(text);                 // populates STATE.watchedMap
    setProgress(60);

    if (!vaultLoaded) { setStatus('Loading archive…'); await loadVault(); }
    rehydrateWatchedFlags();        // apply watched flags onto preloaded data (no refetch)
    setProgress(100);

    enterOverview(`<strong>List loaded</strong> — ${STATE.watchedMap.size} entries`);
  } catch (err) {
    setStatus(err.message, true);
    setProgress(0);
  }
}

async function enterWithoutList() {
  if (!vaultLoaded) { setStatus('Loading archive…'); await loadVault(); }
  enterOverview('<strong>Browse mode</strong> — full archive');
}

function switchOverviewTab(tab) {
  const tabs = { years: 'btn-tab-years', master: 'btn-tab-master', mylist: 'btn-tab-mylist', gaps: 'btn-tab-gaps', map: 'btn-tab-map' };
  const panels = { years: 'panel-years', master: 'panel-master', mylist: 'panel-mylist', gaps: 'panel-gaps', map: 'panel-map' };

  Object.entries(tabs).forEach(([key, btnId]) => {
    document.getElementById(btnId)?.classList.toggle('ov-tab-active', key === tab);
  });
  Object.entries(panels).forEach(([key, panelId]) => {
    document.getElementById(panelId)?.classList.toggle('hidden', key !== tab);
  });

  if (tab === 'map') populateMapMyList();
}

// ============================================================
// FILTER EVENT HANDLERS
// ============================================================
function handleFilterPanelClick(e) {
  const toggle = e.target.closest('.btn-filter-toggle');
  const chip   = e.target.closest('.filter-chip');
  const pill   = e.target.closest('.filter-pill');
  const reset  = e.target.closest('.btn-reset-filters');

  if (toggle) {
    const panel = e.target.closest('.filter-panel');
    const open  = panel?.classList.toggle('filters-collapsed') === false;
    toggle.setAttribute('aria-expanded', String(open));
    return;
  }

  if (chip) {
    clearFilterChip(chip.dataset.chip, chip.dataset.chipVal);
    refreshCurrentView();
    return;
  }

  const yearBtn = e.target.closest('.year-select-btn');
  if (yearBtn) {
    const wrap = yearBtn.closest('.year-select');
    const menu = wrap.querySelector('.year-select-menu');
    const open = menu.classList.toggle('hidden') === false;
    wrap.classList.toggle('open', open);
    yearBtn.setAttribute('aria-expanded', String(open));
    return;
  }

  if (e.target.closest('.year-select-clear')) {
    const panel = e.target.closest('.filter-panel');
    STATE.filters.years = null;
    panel.querySelectorAll('.year-check').forEach(c => { c.checked = false; });
    refreshCurrentView();
    return;
  }

  if (pill) {
    const key = pill.dataset.filter;
    if (key === 'hideWatched') {
      STATE.filters.hideWatched = !STATE.filters.hideWatched;
    } else if (key === 'titleMode') {
      setTitleMode(pill.dataset.value);   // routes through the site-wide toggle
      return;
    } else {
      toggleFilterValue(key, pill.dataset.value);
    }
    refreshCurrentView();
  } else if (reset) {
    resetFilters();
    refreshCurrentView();
  }
}

function handleFilterNumChange(e) {
  const input = e.target;
  if (input.classList.contains('filter-sort')) {
    STATE.filters.sortBy = input.value;
    refreshCurrentView();
    return;
  }
  if (input.classList.contains('year-check')) {
    const panel = input.closest('.filter-panel');
    const set = new Set();
    panel.querySelectorAll('.year-check:checked').forEach(c => set.add(c.value));
    STATE.filters.years = set.size ? set : null;
    refreshCurrentView();
    return;
  }
  if (!input.classList.contains('filter-num')) return;
  const key = input.dataset.fkey;
  const raw = input.value.trim();

  if (key === 'scoreMin') {
    STATE.filters.scoreMin = raw === '' ? 0 : Math.max(0, Math.min(10, parseFloat(raw) || 0));
  } else if (key === 'scoreMax') {
    STATE.filters.scoreMax = raw === '' ? 10 : Math.max(0, Math.min(10, parseFloat(raw) || 10));
  } else if (key === 'maxEpisodes') {
    const n = parseInt(raw, 10);
    STATE.filters.maxEpisodes = (raw === '' || isNaN(n) || n <= 0) ? null : n;
  }
  refreshCurrentView();
}

function refreshCurrentView() {
  const overviewVisible = !document.getElementById('screen-overview').classList.contains('hidden');
  const yearVisible   = !document.getElementById('screen-year').classList.contains('hidden');
  const masterVisible = overviewVisible && !document.getElementById('panel-master').classList.contains('hidden');
  const mylistVisible = overviewVisible && !document.getElementById('panel-mylist').classList.contains('hidden');
  const gapsVisible   = overviewVisible && !document.getElementById('panel-gaps').classList.contains('hidden');
  const yearGridVisible = overviewVisible && !document.getElementById('panel-years').classList.contains('hidden');

  if (yearVisible && STATE.currentYear !== null && STATE.yearCache.has(STATE.currentYear)) {
    updateFilterPillStates('filter-panel-year');
    renderYearDetail(STATE.currentYear, STATE.yearCache.get(STATE.currentYear));
  } else if (masterVisible) {
    updateFilterPillStates('filter-panel-master');
    renderMasterList();
  } else if (mylistVisible) {
    updateFilterPillStates('filter-panel-mylist');
    renderMyList();
  } else if (gapsVisible && STATE.gapScanned) {
    updateFilterPillStates('filter-panel-gaps');
    renderGaps();
  }

  // Re-render year grid mini-previews when on the overview (title mode change affects them)
  if (yearGridVisible) renderYearGrid();
}

// ============================================================
// EVENT WIRING
// ============================================================
function initEventListeners() {

  // XML upload
  document.getElementById('input-xml').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (file) await loadXMLFile(file);
    e.target.value = '';
  });

  // Drag-and-drop
  const dropzone = document.getElementById('dropzone-label');
  dropzone.addEventListener('dragover',  e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', ()  => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', async e => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (!file) return;
    const name = file.name.toLowerCase();
    if (!name.endsWith('.xml') && !name.endsWith('.gz')) {
      setStatus('Please drop a .xml or .xml.gz file.', true);
      return;
    }
    await loadXMLFile(file);
  });

  // Enter without uploading a list — browse the full preloaded archive instantly
  document.getElementById('btn-enter-nolist').addEventListener('click', enterWithoutList);

  // Back buttons (leave the background sync running)
  document.getElementById('btn-back-overview').addEventListener('click', () => {
    showScreen('screen-input');
  });
  document.getElementById('btn-back-year').addEventListener('click', () => showScreen('screen-overview'));

  // Overview tabs
  document.getElementById('btn-tab-years').addEventListener('click', () => switchOverviewTab('years'));
  document.getElementById('btn-tab-master').addEventListener('click', () => {
    switchOverviewTab('master');
    initMasterList();
  });
  document.getElementById('btn-tab-mylist').addEventListener('click', () => {
    switchOverviewTab('mylist');
    initMyList();
  });
  document.getElementById('btn-tab-gaps').addEventListener('click', () => {
    switchOverviewTab('gaps');
    initGapsTab();
  });
  document.getElementById('btn-tab-map').addEventListener('click', () => switchOverviewTab('map'));

  // Missing Sequels — scan trigger
  document.getElementById('btn-scan-gaps').addEventListener('click', scanGaps);

  // Site-wide JP / EN title toggle (present in multiple headers + filter panels)
  syncTitleToggleUI();
  document.body.addEventListener('click', e => {
    const tt = e.target.closest('.tt-btn');
    if (tt) setTitleMode(tt.dataset.tt);
  });

  // Watchlist modal — buttons live in several headers (delegated by class)
  document.body.addEventListener('click', e => {
    if (e.target.closest('.btn-watchlist-open')) openWatchlist();
  });
  document.getElementById('btn-close-watchlist').addEventListener('click', closeWatchlist);
  document.getElementById('modal-backdrop').addEventListener('click', closeWatchlist);

  // Year card clicks
  document.getElementById('year-grid').addEventListener('click', async e => {
    const card = e.target.closest('.year-card');
    if (!card) return;

    const year = parseInt(card.dataset.year, 10);
    STATE.currentYear = year;

    const container = document.getElementById('anime-container');
    container.className = 'view-grid';
    container.innerHTML  = '';
    document.getElementById('btn-grid').classList.add('active-view');
    document.getElementById('btn-list').classList.remove('active-view');
    STATE.viewMode = 'grid';

    showScreen('screen-year');
    const loadingEl = document.getElementById('year-loading');
    loadingEl.classList.remove('hidden');

    try {
      const clickedYear = year;
      const animeList   = await fetchYearAnime(year);
      loadingEl.classList.add('hidden');
      if (STATE.currentYear !== clickedYear) return;
      buildFilterPanel('filter-panel-year', animeList);
      renderYearDetail(year, animeList);
      updateYearCard(year, animeList);
    } catch (err) {
      loadingEl.classList.add('hidden');
      document.getElementById('year-stats').textContent = `Error: ${err.message}`;
    }
  });

  // View toggles
  document.getElementById('btn-grid').addEventListener('click', () => {
    STATE.viewMode = 'grid';
    document.getElementById('btn-grid').classList.add('active-view');
    document.getElementById('btn-list').classList.remove('active-view');
    document.getElementById('anime-container').className = 'view-grid';
    if (STATE.currentYear !== null && STATE.yearCache.has(STATE.currentYear))
      renderYearDetail(STATE.currentYear, STATE.yearCache.get(STATE.currentYear));
  });
  document.getElementById('btn-list').addEventListener('click', () => {
    STATE.viewMode = 'list';
    document.getElementById('btn-list').classList.add('active-view');
    document.getElementById('btn-grid').classList.remove('active-view');
    document.getElementById('anime-container').className = 'view-list';
    if (STATE.currentYear !== null && STATE.yearCache.has(STATE.currentYear))
      renderYearDetail(STATE.currentYear, STATE.yearCache.get(STATE.currentYear));
  });

  // Watchlist toggles — anime-container
  document.getElementById('anime-container').addEventListener('click', e => {
    const btn = e.target.closest('.btn-wl');
    if (!btn) return;
    const id   = Number(btn.dataset.wl);
    const saved = STATE.watchlist.has(id)
      ? (STATE.watchlist.delete(id), saveWatchlist(), false)
      : (STATE.watchlist.add(id),    saveWatchlist(), true);
    btn.textContent = saved ? '★' : '☆';
    btn.classList.toggle('wl-saved', saved);
    btn.title = saved ? 'Remove from watchlist' : 'Add to watchlist';
    updateWatchlistCount();
  });

  // Watchlist toggles — master-container
  document.getElementById('master-container').addEventListener('click', e => {
    const btn = e.target.closest('.btn-wl');
    if (!btn) return;
    const id   = Number(btn.dataset.wl);
    const saved = STATE.watchlist.has(id)
      ? (STATE.watchlist.delete(id), saveWatchlist(), false)
      : (STATE.watchlist.add(id),    saveWatchlist(), true);
    btn.textContent = saved ? '★' : '☆';
    btn.classList.toggle('wl-saved', saved);
    btn.title = saved ? 'Remove from watchlist' : 'Add to watchlist';
    updateWatchlistCount();
  });

  // Watchlist toggles — mylist-container
  document.getElementById('mylist-container').addEventListener('click', e => {
    const btn = e.target.closest('.btn-wl');
    if (!btn) return;
    const id   = Number(btn.dataset.wl);
    const saved = STATE.watchlist.has(id)
      ? (STATE.watchlist.delete(id), saveWatchlist(), false)
      : (STATE.watchlist.add(id),    saveWatchlist(), true);
    btn.textContent = saved ? '★' : '☆';
    btn.classList.toggle('wl-saved', saved);
    btn.title = saved ? 'Remove from watchlist' : 'Add to watchlist';
    updateWatchlistCount();
  });

  // Watchlist toggles — gaps-container
  document.getElementById('gaps-container').addEventListener('click', e => {
    const btn = e.target.closest('.btn-wl');
    if (!btn) return;
    const id   = Number(btn.dataset.wl);
    const saved = STATE.watchlist.has(id)
      ? (STATE.watchlist.delete(id), saveWatchlist(), false)
      : (STATE.watchlist.add(id),    saveWatchlist(), true);
    btn.textContent = saved ? '★' : '☆';
    btn.classList.toggle('wl-saved', saved);
    btn.title = saved ? 'Remove from watchlist' : 'Add to watchlist';
    updateWatchlistCount();
  });

  // Watchlist modal removes
  document.getElementById('watchlist-items').addEventListener('click', e => {
    const btn = e.target.closest('.btn-wl');
    if (!btn) return;
    STATE.watchlist.delete(Number(btn.dataset.wl));
    saveWatchlist();
    updateWatchlistCount();
    renderWatchlistModal();
  });

  // Filter panel events
  document.getElementById('screen-year').addEventListener('click', e => {
    if (e.target.closest('#filter-panel-year')) handleFilterPanelClick(e);
  });
  document.getElementById('screen-year').addEventListener('change', e => {
    if (e.target.closest('#filter-panel-year')) handleFilterNumChange(e);
  });
  document.getElementById('panel-master').addEventListener('click', e => {
    if (e.target.closest('#filter-panel-master')) handleFilterPanelClick(e);
  });
  document.getElementById('panel-master').addEventListener('change', e => {
    if (e.target.closest('#filter-panel-master')) handleFilterNumChange(e);
  });
  document.getElementById('panel-mylist').addEventListener('click', e => {
    if (e.target.closest('#filter-panel-mylist')) handleFilterPanelClick(e);
  });
  document.getElementById('panel-mylist').addEventListener('change', e => {
    if (e.target.closest('#filter-panel-mylist')) handleFilterNumChange(e);
  });
  document.getElementById('panel-gaps').addEventListener('click', e => {
    if (e.target.closest('#filter-panel-gaps')) handleFilterPanelClick(e);
  });
  document.getElementById('panel-gaps').addEventListener('change', e => {
    if (e.target.closest('#filter-panel-gaps')) handleFilterNumChange(e);
  });

  // Filter search (real-time text input)
  document.addEventListener('input', e => {
    const input = e.target;
    if (!input.classList.contains('filter-search')) return;
    STATE.filters.filterSearch = input.value;
    refreshCurrentView();
  });

  // Keep the airing overlay current across a long session ("checked throughout
  // the day") — both are staleness-gated, so they only hit the network once the
  // 6h TTL lapses; otherwise they're no-ops.
  document.addEventListener('visibilitychange', maybeRefreshAiring);
  setInterval(maybeRefreshAiring, AIRING_TTL);

  // Close any open year-select dropdown when clicking outside it
  document.addEventListener('click', e => {
    if (e.target.closest('.year-select')) return;
    document.querySelectorAll('.year-select.open').forEach(wrap => {
      wrap.classList.remove('open');
      wrap.querySelector('.year-select-menu')?.classList.add('hidden');
      wrap.querySelector('.year-select-btn')?.setAttribute('aria-expanded', 'false');
    });
  });

  // Load More (master list)
  document.getElementById('btn-load-more').addEventListener('click', () => appendMasterPage(false));

  // Map autocomplete search (wired once here, safe to call before data loads)
  initMapSearch();

  // ── MAP VIEW EVENTS ──────────────────────────────────────

  // "Select from my list" dropdown
  document.getElementById('map-mylist-select').addEventListener('change', e => {
    const id = parseInt(e.target.value, 10);
    if (id) openMapView(id);
    e.target.value = '';
  });

  // Zoom controls
  document.getElementById('btn-map-zoom-in').addEventListener('click',  () => mapZoomBy(1.2));
  document.getElementById('btn-map-zoom-out').addEventListener('click', () => mapZoomBy(0.83));
  document.getElementById('btn-map-fit').addEventListener('click', fitMapToScreen);

  // SVG pan (mousedown on wrap)
  const svgWrap = document.getElementById('map-svg-wrap');

  // Wheel to zoom toward the cursor
  svgWrap.addEventListener('wheel', e => {
    if (document.getElementById('map-container').classList.contains('hidden')) return;
    e.preventDefault();
    const rect = svgWrap.getBoundingClientRect();
    const mx   = e.clientX - rect.left;
    const my   = e.clientY - rect.top;
    const old  = MAP_STATE.zoom;
    const nz   = Math.max(0.05, Math.min(3, old * (e.deltaY < 0 ? 1.12 : 0.89)));
    MAP_STATE.panX = mx - (mx - MAP_STATE.panX) * (nz / old);
    MAP_STATE.panY = my - (my - MAP_STATE.panY) * (nz / old);
    MAP_STATE.zoom = nz;
    updateMapTransform();
  }, { passive: false });

  // Re-fit when the window resizes while the map is open
  window.addEventListener('resize', () => {
    if (!document.getElementById('panel-map').classList.contains('hidden') &&
        !document.getElementById('map-container').classList.contains('hidden')) {
      fitMapToScreen();
    }
  });

  svgWrap.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    MAP_STATE.dragging  = true;
    MAP_STATE.dragStartX = e.clientX;
    MAP_STATE.dragStartY = e.clientY;
    MAP_STATE.panStartX  = MAP_STATE.panX;
    MAP_STATE.panStartY  = MAP_STATE.panY;
    svgWrap.classList.add('grabbing');
  });

  window.addEventListener('mousemove', e => {
    if (!MAP_STATE.dragging) return;
    MAP_STATE.panX = MAP_STATE.panStartX + (e.clientX - MAP_STATE.dragStartX);
    MAP_STATE.panY = MAP_STATE.panStartY + (e.clientY - MAP_STATE.dragStartY);
    updateMapTransform();
  });

  window.addEventListener('mouseup', () => {
    if (!MAP_STATE.dragging) return;
    MAP_STATE.dragging = false;
    svgWrap.classList.remove('grabbing');
  });

  // SVG node click → show side panel
  document.getElementById('map-graph-group').addEventListener('click', e => {
    if (MAP_STATE.dragging) return;
    const nodeGroup = e.target.closest('.map-node-group');
    if (!nodeGroup) return;
    const id    = parseInt(nodeGroup.getAttribute('data-id'), 10);
    const anime = MAP_STATE.nodes.get(id);
    if (anime) showMapNodeDetail(anime);
  });

  // Map side panel — "Map this franchise" button
  document.getElementById('map-node-detail').addEventListener('click', e => {
    const btn = e.target.closest('.btn-map-this');
    if (!btn) return;
    const id = parseInt(btn.dataset.mapId, 10);
    if (id) openMapView(id);
  });

  // ── HOVER CARD ───────────────────────────────────────────

  document.body.addEventListener('mouseover', e => {
    const el = e.target.closest('.anime-card, .anime-row');
    if (!el) return;
    clearTimeout(_hoverTimeout);
    _hoverTimeout = setTimeout(() => {
      const id    = parseInt(el.dataset.id, 10);
      const anime = findAnimeById(id);
      if (anime) showHoverCard(anime, _lastMouseX, _lastMouseY);
    }, 320);
  });

  document.body.addEventListener('mousemove', e => {
    _lastMouseX = e.clientX;
    _lastMouseY = e.clientY;
    const hc = document.getElementById('hover-card');
    if (!hc.classList.contains('hidden')) positionHoverCard(e.clientX, e.clientY);
  });

  document.body.addEventListener('mouseout', e => {
    const el = e.target.closest('.anime-card, .anime-row');
    if (el && !el.contains(e.relatedTarget)) {
      clearTimeout(_hoverTimeout);
      _hoverTimeout = null;
      hideHoverCard();
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initEventListeners();
  bootDataLayer();   // STEP 1: preload the local archive the moment the app opens
});
