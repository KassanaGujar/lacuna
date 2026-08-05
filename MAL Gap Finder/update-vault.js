#!/usr/bin/env node
// update-vault.js — incrementally refresh the front edge of vault.json via AniList.
//
// Data source is AniList's GraphQL API (https://graphql.anilist.co) — reliable,
// no Cloudflare 504 roulette, clean 30 req/min limit. Entries are keyed by MAL id
// (`idMal`) so they stay compatible with the historical vault and the user's MAL list.
//
// Two passes (minutes, not the hours a full build takes):
//   1) re-fetch the given years' seasons (default: 2025 + current year); and
//   2) sweep currently-releasing anime and merge it over ALL years by mal_id
//      (refreshes long-runners like One Piece + adds new shows).
//
// Guarded: a degraded fetch never overwrites good data; only writes on real change.
//
// Usage:
//   node update-vault.js               # 2025 + current year + airing sweep
//   node update-vault.js 2026
//   node update-vault.js 2024 2025 2026
//
// Requires Node 18+ (native fetch) and an existing vault.json in this folder.

const fs   = require('fs');
const path = require('path');

const VAULT_FILE   = path.join(__dirname, 'vault.json');
const ANILIST_URL  = 'https://graphql.anilist.co';
const SEASONS      = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
const PER_PAGE     = 50;
const MAX_PAGES    = 12;            // per season / per sweep — POPULARITY_DESC puts real shows first
const DELAY_MS     = 2100;          // ~30 req/min (AniList's current limit)
const REQ_TIMEOUT  = 20000;
const NEW_CUTOFF   = 2025;

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── AniList query ────────────────────────────────────────────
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
const SEASON_QUERY = `query ($season: MediaSeason, $year: Int, $page: Int) {
  Page(page: $page, perPage: ${PER_PAGE}) {
    pageInfo { hasNextPage }
    media(type: ANIME, season: $season, seasonYear: $year, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
  }
}`;
const AIRING_QUERY = `query ($page: Int) {
  Page(page: $page, perPage: ${PER_PAGE}) {
    pageInfo { hasNextPage }
    media(type: ANIME, status: RELEASING, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
  }
}`;

async function anilist(query, variables, retries = 6) {
  await sleep(DELAY_MS);
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(ANILIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(REQ_TIMEOUT),
      });
      if (res.status === 429) {
        const wait = (parseInt(res.headers.get('retry-after'), 10) || 60) * 1000;
        process.stdout.write(`\n  429 — waiting ${wait / 1000}s...`);
        await sleep(wait);
        continue;
      }
      if (res.status >= 500) {
        await sleep(2000 + attempt * 2000);
        continue;
      }
      const json = await res.json();
      if (json.errors) throw new Error(json.errors.map(e => e.message).join('; '));
      return json.data;
    } catch (err) {
      if (attempt < retries - 1) { await sleep(1500 + attempt * 1500); continue; }
      throw err;
    }
  }
  throw new Error('AniList: failed after retries');
}

// ── Mapping AniList → the vault's stored shape (MAL-style) ────
const FORMAT_MAP = { TV: 'TV', TV_SHORT: 'TV', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' };
const STATUS_MAP = { FINISHED: 'Finished Airing', RELEASING: 'Currently Airing', NOT_YET_RELEASED: 'Not yet aired', CANCELLED: 'Finished Airing', HIATUS: 'Currently Airing' };

function stripHtml(s) {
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
    score:         m.averageScore != null ? Math.round(m.averageScore) / 10 : null,   // 84 → 8.4
    members:       m.popularity || null,
    popularity:    null,
    season:        (m.season || '').toLowerCase(),
    genres,
    status:        STATUS_MAP[m.status] || '',
    rating:        m.isAdult ? 'Rx' : '',        // AniList has no G/PG/R granularity; adult ⇒ Rx
    synopsis:      stripHtml(m.description).slice(0, 500),
    year:          m.seasonYear || m.startDate?.year || null,
  };
}

// Paginate a query, mapping + de-duping by mal_id (entries with no MAL id are skipped).
async function fetchPaged(query, baseVars, label) {
  const seen  = new Set();
  const items = [];
  let page = 1, hasNext = true;
  while (hasNext && page <= MAX_PAGES) {
    process.stdout.write(`\r  ${label}  page ${String(page).padStart(2)}   `);
    let data;
    try {
      data = await anilist(query, { ...baseVars, page });
    } catch (err) {
      process.stdout.write(`\n  SKIP ${label} page ${page}: ${err.message}\n`);
      break;
    }
    const media = data?.Page?.media || [];
    for (const m of media) {
      if (!m.idMal || seen.has(m.idMal)) continue;
      seen.add(m.idMal);
      items.push(mapMedia(m));
    }
    hasNext = data?.Page?.pageInfo?.hasNextPage ?? false;
    page++;
  }
  return items;
}

async function fetchYear(year) {
  const seen  = new Set();
  const items = [];
  for (const season of SEASONS) {
    const seasonItems = await fetchPaged(SEASON_QUERY, { season, year }, `${year} ${season.toLowerCase().padEnd(6)}`);
    for (const it of seasonItems) {
      if (seen.has(it.mal_id)) continue;
      seen.add(it.mal_id);
      items.push(it);
    }
  }
  return items;
}

const fetchAiring = () => fetchPaged(AIRING_QUERY, {}, 'airing ');

// Merge airing over the vault by mal_id (update meaningful fields in place; add new).
function mergeAiring(vault, airing) {
  const idx = new Map();
  for (const [y, arr] of Object.entries(vault.years))
    arr.forEach((a, i) => idx.set(a.mal_id, { year: y, i }));

  let updated = 0, added = 0;
  for (const item of airing) {
    const loc = idx.get(item.mal_id);
    if (loc) {
      const t = vault.years[loc.year][loc.i];
      let ch = false;
      if (item.status && t.status !== item.status)                             { t.status = item.status; ch = true; }
      if (item.episodes != null && t.episodes !== item.episodes)               { t.episodes = item.episodes; ch = true; }
      if (item.score != null && Math.abs((t.score || 0) - item.score) >= 0.01) { t.score = item.score; ch = true; }
      if (item.members != null) t.members = item.members;
      if (item.image_url)       t.image_url = item.image_url;
      if (ch) updated++;
    } else {
      const yr = item.year || 0;
      (vault.years[yr] = vault.years[yr] || []).push(item);
      added++;
    }
  }
  return { updated, added };
}

async function main() {
  if (!fs.existsSync(VAULT_FILE)) {
    console.error('vault.json not found — run build-vault.js first.');
    process.exit(1);
  }
  const argYears = process.argv.slice(2).map(Number).filter(Boolean);
  const targets  = [...new Set(argYears.length ? argYears : [2025, new Date().getFullYear()])].sort((a, b) => a - b);

  console.log(`Updating vault.json via AniList — years: ${targets.join(', ')} + airing sweep\n`);
  const vault = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8'));
  vault.years = vault.years || {};

  let changed = false;
  for (const year of targets) {
    console.log(`\nFetching ${year}…`);
    const items  = await fetchYear(year);
    const before = vault.years[year]?.length ?? 0;
    // GUARD: a degraded fetch must never overwrite good data.
    if (items.length > 0 && items.length >= before * 0.85) {
      const differs = JSON.stringify(items) !== JSON.stringify(vault.years[year] || []);
      if (differs) { vault.years[year] = items; changed = true; }
      process.stdout.write(`\n  ✓ ${year} — ${items.length} anime (was ${before})${differs ? '' : ' · unchanged'}\n`);
    } else {
      process.stdout.write(`\n  ⚠ ${year} — KEPT existing ${before} (fetch got only ${items.length})\n`);
    }
  }

  console.log('\nSweeping currently-airing…');
  const airing = await fetchAiring();
  const { updated, added } = mergeAiring(vault, airing);
  if (updated + added > 0) changed = true;
  process.stdout.write(`\n  ✓ airing — ${airing.length} fetched · ${updated} changed · ${added} added\n`);

  if (!changed) {
    console.log('\nNothing changed — leaving vault.json untouched. No commit, no deploy.');
    return;
  }

  vault.generated = Date.now();
  vault.source    = 'anilist';
  vault.cutoff    = Math.max(vault.cutoff || 0, NEW_CUTOFF);
  vault.count     = Object.values(vault.years).reduce((s, a) => s + a.length, 0);

  fs.writeFileSync(VAULT_FILE, JSON.stringify(vault), 'utf8');
  const sizeMB = (fs.statSync(VAULT_FILE).size / 1024 / 1024).toFixed(2);
  const yrs = Object.keys(vault.years).map(Number).sort((a, b) => a - b);
  console.log(`\n✓ Done — vault.json ${sizeMB} MB · years ${yrs[0]}–${yrs[yrs.length - 1]} · ${vault.count.toLocaleString()} anime`);
}

main().catch(err => { console.error('\nFATAL:', err.message); process.exit(1); });
