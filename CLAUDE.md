# CLAUDE.md — LACUNA (MAL Gap Finder)

> **Read this file at the start of every session before touching this project.**
> Then skim [`log.md`](./log.md) for the running history of work, and check
> [`skills.md`](./skills.md) for project-specific skills. **Append a new entry to
> `log.md` after every change you make.**

---

## What this project is

**LACUNA** is a browser-based MyAnimeList "gap finder": load the full historical
anime archive, overlay your own MAL watch history, and discover what you've
missed. It's a **single-page app with no backend** — it runs entirely from static
files opened in a browser.

The full user-facing feature list lives in
[`MAL Gap Finder/FEATURES.md`](./MAL%20Gap%20Finder/FEATURES.md) — read it for
behavior details rather than duplicating them here.

## Where the code lives

Everything is under **`MAL Gap Finder/`**:

| File | Role |
|------|------|
| `index.html` | Markup + screen/panel skeleton. Filter panels are **empty `<div>`s** filled by JS. |
| `script.js`  | ~2,400 lines. All app logic — the single source of truth. No modules/bundler. |
| `style.css`  | Cyberpunk-terminal styling (neon on black, JetBrains Mono + Orbitron). |
| `vault.json` | Prebuilt archive: **~26,145 anime, 1963–2024** (~15 MB). Loaded into memory on boot. |
| `build-vault.js` | Node 18+ script that crawls Jikan season-by-season to (re)generate `vault.json`. Resumable via `vault-progress.json`. |
| `enrich-vault.js` | Node 18+ script that backfills/enriches fields in `vault.json`. |
| `FEATURES.md` | Human-readable feature catalogue. |

There is **no build step, package.json, or test suite**. To run it, open
`MAL Gap Finder/index.html` in a browser (or serve the folder over a static HTTP
server — needed if `vault.json` fetch is blocked by `file://` in some browsers).

## Architecture cheat-sheet (`script.js`, top to bottom)

1. **IndexedDB layer** — `openIDB` / `idbGet` / `idbSet`; caches fetched years
   with TTLs (`HIST_TTL` 1yr, `LIVE_TTL` 1day, `LIVE_AIRING_TTL` 12h).
   `HIST_CUTOFF = 2025`: years ≤ cutoff are stable/historical; newer are live.
2. **Watchlist** — starred anime persisted in `localStorage` (`mgf_wl`).
3. **Constants** — `ALL_SEASONS`, `ALL_TYPES`, `ALL_STATUSES`, `ALL_RATINGS`,
   `WATCH_STATUSES`, `SORT_OPTIONS`, `MAL_GENRES/THEMES/DEMOGRAPHICS`,
   `ALL_YEARS` (1963→current, strings), `YEAR_FLOOR = 1963`.
4. **Filters**
   - `getDefaultFilters()` → the `STATE.filters` shape.
   - `applyFilters(list)` → predicate filter, then `sortList`.
   - `sortList(list)` → switch on `filters.sortBy`.
   - `toggleFilterValue(key, value)` → toggles Set-based filters; `null` = "all".
     The `ALL` map inside it must contain any Set-based pill filter (seasons,
     types, statuses, ratings, watchStatus, **years**).
   - `buildFilterPanel(panelId, animeList, opts)` → renders panel HTML into the
     empty `<div>`; `updateFilterPillStates(panelId)` re-syncs it after changes.
5. **Rendering** — hover cards, year grid, year detail, master list (paginated),
   my list, gaps ("missing sequels"), franchise map (`layoutGraph`).
6. **API — AniList GraphQL** (`graphql.anilist.co`, keyed by MAL id `idMal`; ~30/min).
   `anilistGraphQL` / `anilistPaged` / `mapMedia`; `fetchYearAnime`, `fetchAiringIndex`
   (Layer 2), `reconcileFinished` (Layer 3), `setYearCache` (populates the O(1)
   `ANIME_INDEX` via `findAnimeById`). **Jikan was fully removed** — its chronic 504s
   were the root cause of the empty-2025/2026 saga; see `log.md`.
7. **Event wiring** — `initEventListeners`; filter panels use **event delegation**
   on the parent panel: clicks → `handleFilterPanelClick`, `change` →
   `handleFilterNumChange`, and a document-level `input` listener for `.filter-search`.

### Key state object
```js
STATE = {
  watchedMap, yearCache, watchlist, currentYear, viewMode,
  masterItems, masterPage, gapItems, gapSources, gapScanned,
  filters: getDefaultFilters(),   // see below
  titleMode,                      // 'japanese' | 'english'
}
```

### Filter state shape (`getDefaultFilters()`)
```js
{
  seasons: null, types: null, statuses: null,
  ratings: Set(all except 'Rx'),
  tagState: Map(),          // tag -> 'include' | 'exclude'
  scoreMin: 0, scoreMax: 10, maxEpisodes: null,
  hideWatched: false, watchStatus: null,
  years: null,              // null = ALL years; else Set of year *strings*
  sortBy: 'rating-desc', filterSearch: '',
}
```
**`null` on a Set-based filter always means "no restriction / all selected."** A
filter that defaults to an *empty* Set would hide everything — this exact bug bit
the year filter before it was reworked into toggle-pills (see `log.md`).

## Conventions & gotchas

- **Pill filters are checkbox-style:** `null` = all pills active; clicking a pill
  narrows to a Set. Values in the Set are **strings** (from `dataset.value`), so
  compare with `String(a.year)`, not the raw number.
- Anime `year` is a **number** on the object but pill values are strings — mind the
  coercion in `applyFilters`.
- `vault.json` is huge (~15 MB); don't read it whole with tools. Inspect the schema
  via a small `node`/`jq` slice if needed.
- No framework — plain DOM + template strings. Escape user/text with `escapeHtml`.
- Windows environment, PowerShell primary shell.

## Working agreement

- **Before working:** read this file → `log.md` → `skills.md`.
- **After each change:** add a dated entry to `log.md` (what/why/files touched).
- Keep new code matching the surrounding idiom (template strings, `_`-prefixed
  helpers, comment density).

DISTILLED_AESTHETICS_PROMPT = """
<frontend_aesthetics>
You tend to converge toward generic, "on distribution" outputs. In frontend design, this creates what users call the "AI slop" aesthetic. Avoid this: make creative, distinctive frontends that surprise and delight. Focus on:

Typography: Choose fonts that are beautiful, unique, and interesting. Avoid generic fonts like Arial and Inter; opt instead for distinctive choices that elevate the frontend's aesthetics.

Color & Theme: Commit to a cohesive aesthetic. Use CSS variables for consistency. Dominant colors with sharp accents outperform timid, evenly-distributed palettes. Draw from IDE themes and cultural aesthetics for inspiration.

Motion: Use animations for effects and micro-interactions. Prioritize CSS-only solutions for HTML. Use Motion library for React when available. Focus on high-impact moments: one well-orchestrated page load with staggered reveals (animation-delay) creates more delight than scattered micro-interactions.

Backgrounds: Create atmosphere and depth rather than defaulting to solid colors. Layer CSS gradients, use geometric patterns, or add contextual effects that match the overall aesthetic.

Avoid generic AI-generated aesthetics:
- Overused font families (Inter, Roboto, Arial, system fonts)
- Clichéd color schemes (particularly purple gradients on white backgrounds)
- Predictable layouts and component patterns
- Cookie-cutter design that lacks context-specific character

Interpret creatively and make unexpected choices that feel genuinely designed for the context. Vary between light and dark themes, different fonts, different aesthetics. You still tend to converge on common choices (Space Grotesk, for example) across generations. Avoid this: it is critical that you think outside the box!
</frontend_aesthetics>
""" 