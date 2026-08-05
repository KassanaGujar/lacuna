# Work Log — LACUNA (MAL Gap Finder)

Running history of changes. **Newest first.** Add an entry after every change:
date, what changed, why, and which files were touched.

---

## 2026-08-04 — Git repo + global vault-refresh Action (Layer 1 automation)

- **`update-vault.js` enhanced** for the daily job: added `mapItem()`, `fetchAiring()`
  (sweeps `/anime?status=airing`), and `mergeAiring()` (merges airing over ALL vault
  years by mal_id — refreshes long-runners like One Piece in place, adds new shows).
  Default targets = 2025 + current year, plus the airing sweep. Bumped `cutoff` to 2025.
- **`.github/workflows/refresh-vault.yml`** — daily 06:00 UTC cron (+ manual dispatch),
  `concurrency` guard, `contents: write`, 20-min timeout; runs `update-vault.js`,
  commits `vault.json` only if changed → Vercel auto-deploys. Optional Deploy-Hook step
  commented in.
- **`.gitignore`** (zips, node_modules, vault-progress.json, `__*.html`, local settings;
  vault.json intentionally tracked) + **`.gitattributes`** (LF for Linux runners).
- **`git init -b main`** + initial commit `fc63788` (19 files). Author set to the user's
  email. **Not pushed** — no remote/auth yet; needs the user to create the GitHub repo,
  add the remote, and link Vercel (Root Directory = `MAL Gap Finder`).

---

## 2026-08-04 — Layer 3: transition reconciliation (client)

Client-side "freeze finished shows" layer (`script.js`), building on Layer 2.
- `fetchAiringIndex` now returns `{ list, ids, prevIds, fresh }` (was just the list),
  exposing the previous vs. current airing id sets and whether a real network sweep ran.
- `reconcileFinished(prevIds, newIds, ctrl)` — runs only after a fresh sweep: diffs
  `prevIds − newIds` (shows that dropped out of airing = just finished), fetches each
  one's final state via `fetchAnimeFinal()` (`/anime/{id}`), stores it in IDB under
  `frozen_recent`, and merges it in. Detail fetches capped at `RECON_MAX_PER_RUN` (15);
  the remainder + any failed/aborted ids are carried in `recon_queue` and retried next run.
- `applyFrozenRecent()` — merges the frozen finals over the vault at boot (wired into
  `bootDataLayer` right after `loadVault`), so finished shows persist across sessions
  even when never in the static vault, and appear before the first render.
- Removed now-dead `refreshAnimeById` (superseded by `fetchAnimeFinal`).
- Boot verified via headless Chrome (no load-time crash). Reconciliation itself needs
  a live-Jikan browser test (sandbox 504s).

**Layers 1–3 client side are now done.** Remaining: the global vault-refresh GitHub
Action — blocked on repo setup (this folder is NOT a git repo, no `gh`, no remote).

---

## 2026-08-04 — Layer 2: airing-index overlay (client, Vercel-friendly)

Implemented the client-side **airing-index overlay** (`script.js`), replacing the
per-ID airing refresh in `syncActiveWindow`.
- `fetchAiringIndex(ctrl)` — sweeps `/anime?status=airing` page-by-page (25/page,
  350ms spacing via `jikanGet`, safety cap 30 pages), cached in IDB under key
  `airing_index` with a **6h TTL** and the id set (`ids`, groundwork for Layer 3).
  Falls back to the stale cached copy on network failure — UI never regresses to empty.
- `mapJikanAnime()` — normalizes a raw Jikan `/anime` object to our shape.
- `mergeAiringList()` — merges by `mal_id`: updates volatile fields (status/episodes/
  score/members) in place on existing objects (preserving identity + watched flags),
  inserts brand-new airing shows into their year bucket + `ANIME_INDEX`.
- `syncAiringIndex(ctrl)` — sweep + merge + `updateYearCard` + `refreshCurrentView`.
- `maybeRefreshAiring()` / `airingCacheStale()` — wired to `visibilitychange` + a
  `setInterval(AIRING_TTL)`; staleness-gated so they only hit the network after 6h.
- One sweep now covers all airing shows incl. long-runners like One Piece (a 1999
  vault entry) and brand-new shows — ~8-15 requests vs. hundreds of per-id calls.
- `refreshAnimeById` kept as the Layer-3 (finished-transition) building block.
- **Not yet tested against live Jikan** (sandbox 504s on external hosts) — needs a
  browser check that `/anime?status=airing` pagination looks sane.
- Layers 1 (frozen vault) & 3 (reconciliation) + the GitHub Action for global vault
  updates are designed but not yet built.

---

## 2026-08-05 — Migrated data backbone Jikan → AniList (option B)

**Root cause proven:** Jikan's origin/CDN returns fast **504s** for
`/seasons/{year}/{season}` and `/anime?status=airing` (only cached `/seasons/now`
survives) — from home IP, GitHub runner, and sandbox alike. Not our code, not rate
limits, not the UA. AniList's GraphQL API (`graphql.anilist.co`) returns 200s reliably.

**Migrated all three Jikan callers to AniList** (keyed by MAL id `idMal` for vault +
watchlist compatibility; ~30 req/min → ~2s Node / 800ms client spacing; 429 honors
`Retry-After`; timeouts + 5xx retry):
- `update-vault.js` — AniList season + RELEASING sweep; **ran it live → backfilled
  2025 (467) and 2026 (425); vault now 27,040 anime, `source: 'anilist'`.**
- `script.js` (client) — replaced `jikanGet`/`mapJikanAnime` with `anilistGraphQL` /
  `anilistPaged` / `mapMedia`; rewired `fetchYearAnime`, `fetchAiringIndex`,
  `fetchAnimeFinal`, `ensureSynopsis`, franchise-map relations + metadata. Removed dead
  `normalizeType`/`normalizeRating`/`RATING_SHORT`. Verified via headless drive
  (Master List renders 25,019; no errors).
- `build-vault.js` — AniList full-history crawl (resumable), `CUTOFF = 2025`.

**Mapping notes:** AniList `format`→type, `status` RELEASING→'Currently Airing' etc.,
`averageScore`/10→score, `popularity`→members, `isAdult`→rating 'Rx' (no G/PG/R
granularity), `genres` + non-spoiler tags(rank≥70)→genres, `description`(HTML-stripped)
→synopsis, relations via `relationType`. AniList has fewer junk entries than MAL, so
per-year counts are lower (~450/yr vs Jikan's ~1200) but cover all real/popular shows.

The every-4h GitHub Action (unchanged) now actually works, since AniList is reachable
from cloud runners. **This ends the 504 problem class.**

---

## 2026-08-04 — Diagnosed empty 2025/2026; added incremental vault updater

**Diagnosis:** `vault.json` covers **1963–2024 only** (26,145 titles; confirmed by
inspecting `vault.years`). 2025 and 2026 were never in the vault — they depend
entirely on the live Jikan API sync (`syncActiveWindow` fetches years > `HIST_CUTOFF`),
which is slow/rate-limited/flaky in the browser, so those years (and currently-airing
shows, which live in the 2026 seasonal fetch) show empty. Not a regression from the
filter/CSS work — the served Master List renders 24,608 (26,145 minus Rx, hidden by
the default rating filter).

**Fix:**
- New **`update-vault.js`** — incremental updater that fetches only the years passed
  (default 2025 + 2026) and merges them into the existing `vault.json` (recomputing
  `count`, bumping `cutoff`). Minutes instead of the hours a full `build-vault.js`
  recrawl takes (the full builder deletes its progress file on success, so a rerun
  restarts from 1963).
- Bumped `HIST_CUTOFF` 2024 → **2025** in `script.js` and `CUTOFF` in `build-vault.js`,
  so once 2025 is baked in it's treated as stable (served from vault, 1-yr TTL) while
  only 2026 stays live-refreshed.
- **User must run `node update-vault.js`** (needs internet — the sandbox here 504s on
  external hosts). Until then, 2025 only loads on-demand when its year card is clicked.

---

## 2026-08-04 — Year filter → checkbox multi-select dropdown

Replaced the From/To numeric range with a **checkbox dropdown** (per request):
- A `.year-select` button shows the summary ("All years" / "2024" / "3 years") and
  opens a popover `.year-select-menu` with a two-column, scrollable list of
  `<input type=checkbox class=year-check>` for every year, plus a **Clear** action.
- State back to `years` = Set of checked year strings (null/empty = all). `applyFilters`,
  the `Year: …` chip (`brief()` summary), and `clearFilterChip('year')` all use it.
- Wiring: `.year-select-btn` toggles the menu (`handleFilterPanelClick`); checkbox
  `change` recomputes the Set from all `:checked` boxes (`handleFilterNumChange`);
  `.year-select-clear` empties it; a document click-outside listener closes open menus;
  `updateFilterPillStates` re-syncs checkboxes + button label on refresh/reset.
- Helpers `yearSelectLabel()` / `updateYearSelectLabel()`; CSS for the dropdown
  (accent checkboxes, elevated surface-3 popover, `year-menu-in` entrance).
- Removed the `yearMin`/`yearMax` state, handlers, and the unused `topYear`.
- Verified via headless-Chrome specimen screenshot.

---

## 2026-08-04 — Status/year filter fixes + full visual redesign (Deep Archive)

**Filter fixes (`script.js`)**
- **Status** now always offers all three options with clean labels —
  Finished / Airing / Upcoming (`STATUS_LABELS` map; the panel no longer hides
  statuses absent from the current list). `Not yet aired` shows as "Upcoming".
- **Year** reworked again: the toggle-pills (tedious — you had to deselect 63 years)
  are gone. It's now a **From / To numeric range** (`yearMin` / `yearMax`, blank =
  open-ended). Intuitive for one year (From=To) or a span. `applyFilters` uses the
  min/max bounds; chip shows `Year: lo–hi`; `clearFilterChip('year')` clears both.
  Removed the `years` Set from `toggleFilterValue`'s ALL map and dropped the unused
  `availStatuses`.

**Visual redesign — "Deep Archive" (`style.css`, `index.html`)**
Guided by the `interface-design` skill + the distilled aesthetics prompt in CLAUDE.md.
- **Token system rewritten** and old names aliased to new values, so the whole app
  re-skins from one place: one cyan **signal** accent; semantics only where they mean
  something (green=seen, amber=airing, gold=watchlist, red=error/low). Watchlist star
  re-mapped purple→gold. Four-level text scale. Soft **rgba borders** + layered
  surfaces (elevation by lightness). Radius scale (`--r-sm/md/lg/pill`). `--ease-out`.
- **Type:** Orbitron/JetBrains-mono-body → **Hanken Grotesk** (UI) · **Chakra Petch**
  (display) · **JetBrains Mono** (data/numbers, tabular-nums). Font link updated in
  `index.html`.
- **Background:** busy cyan grid + heavy CRT scanline (0.5) → atmospheric radial
  glow + barely-there grain (0.10).
- **Cards:** hairline-grid separators → real 14px gaps, bordered + rounded cards with
  lift-on-hover; concentric radii; image edge hairline.
- **Polish pass** appended: radius scale across all controls, tactile `:active` press,
  stripped the scattered terminal-prefix noise (`$ >> USR:: //`) except the one
  section-title signature, softened hover-card/modal depth, `prefers-reduced-motion`.
- **Verified visually** via headless-Chrome screenshots (boot screen + a component
  specimen using the real classes/CSS). Note: the Franchise Map view still carries a
  few original cyan/purple literals — secondary view, not yet retouched.
- Local preview: `python -m http.server` inside `MAL Gap Finder/` (needs HTTP so
  `vault.json` loads).

---

## 2026-08-04 — Filter panel streamlined; skills installed; temp files cleaned

**Filter panel UX rework (`MAL Gap Finder/script.js`, `style.css`)**
- **Collapsible filters:** the panel now opens as a compact bar —
  `[▸ Filters (N)]` toggle + active-filter chips + `Reset` — and is **collapsed by
  default**. Expanding reveals the full body. Toggling flips a `filters-collapsed`
  class on the `.filter-panel`; handled in `handleFilterPanelClick`.
- **Active-filter chips:** `activeFilterList(f)` summarizes every non-default filter
  into removable chips (search, hide-watched, status, year, season, type, airing,
  rating, score, max-eps, and one chip per include/exclude tag). `clearFilterChip()`
  removes a single filter; `renderFilterToolbar()` (re)draws chips + count and is
  called from both `buildFilterPanel` and `updateFilterPillStates`.
- **Grouped rows:** the body is now split into **Basics / Refine / Tags** sections
  with subheaders (the tag include→exclude→off hint moved into the Tags header).
- Added `sameSet()` helper (detects a non-default rating selection).
- **CSS:** new `.filter-bar`, `.btn-filter-toggle`, `.filter-toggle-count`,
  `.filter-active-chips`, `.filter-chip` (+include/exclude variants), `.filter-body`,
  `.filter-section-title`. Removed the dead `.filter-footer` rule (Reset moved to bar).
- `node --check script.js` passes.

**Skills installed → `.claude/skills/`** (project-scoped)
- `brainstorming` (name: `brainstorming`) — from obra openskills zip.
- `anthropic-canvas-design` (name: `canvas-design`) — from anthropic openskills zip.
- `interface-design` (name: `interface-design`) — from the Dammyjay93/interface-design repo.
- **Not installed:** the composio-canvas-design, context-fundamentals, and
  context-optimization downloads never completed (their openskills URLs hung).
- The `/plugin`-installed skills (superpowers, frontend-design) are separate and live
  under `~/.claude/plugins/`, managed by Claude Code — not in this repo.
- See `skills.md` for the catalogue.

**Cleanup:** removed the downloaded `.zip`s and the cloned repo from the scratchpad.

---

## 2026-08-04 — Year filter reworked into toggle-pills; project docs added

**Filter change (`MAL Gap Finder/script.js`, `style.css`)**
- Replaced the earlier two-dropdown ("From/To") year range with a single
  **checkbox-style toggle-pill** row, matching the Season/Type filters.
- `STATE.filters` now has `years: null` (null = all years). Selected years are held
  as a `Set` of year **strings**.
- `applyFilters` gained `if (f.years && !f.years.has(String(a.year))) return false;`.
- Added `YEAR_FLOOR = 1963` and `ALL_YEARS` (1963→current year, as strings). The
  full span always renders, so **every** year is selectable — not just years present
  in the current list.
- Registered `years: ALL_YEARS` in the `ALL` map inside `toggleFilterValue`, so the
  existing pill toggle/reset/state-sync logic handles it for free.
- The year row only renders when the list spans >1 distinct year (hidden on the
  single-year detail screen).
- Reverted the temporary `.filter-year*` CSS; pills reuse `.filter-pills-wrap`.

**Why:** the previous version defaulted to a state that filtered the Master List
down to nothing when no year was selected, and the dropdown didn't cover all years.
The Set-with-`null`-means-all pattern fixes both and matches every other filter.

**Docs added**
- `CLAUDE.md` (repo root) — project context, architecture cheat-sheet, filter-state
  contract, gotchas, working agreement. Points here and to `skills.md`.
- `log.md` (this file).
- `skills.md` — placeholder for project-specific skills (empty for now).

---

## Earlier work (reconstructed from session memory — pre-dates this log)

> These entries summarize work done before the log existed; details in code/history.

- **Jun 12, 2026** — Added year-based **sort** options ("Year Newest/Oldest First")
  to `SORT_OPTIONS` and matching `year-asc`/`year-desc` cases in `sortList()`.
- **Jun 12, 2026** — Added O(1) `ANIME_INDEX` map + `findAnimeById()`; routed year
  caching through `setYearCache()` (both IDB cache path and fresh-fetch path).
- **Jun 11, 2026** — Mapped app architecture: `vault.json` schema, `script.js` sort
  system & vault loading, franchise-map `layoutGraph()` sequel-alignment, full boot
  and event architecture. (Discovery/analysis, no code change.)
