#!/usr/bin/env node
// update-vault.js — incrementally refresh the front edge of vault.json.
//
// Two cheap passes (minutes, not the hours a full build-vault.js recrawl takes):
//   1) re-fetch the given years' seasons (default: 2025 + current year) so newly
//      finished / newly aired shows of the live window are captured; and
//   2) sweep `/anime?status=airing` and merge it over ALL years by mal_id, so
//      long-runners like One Piece (a 1999 entry) get fresh episode counts/scores
//      and brand-new airing shows are added.
//
// Designed to run headless in a daily GitHub Action, then commit vault.json so
// Vercel redeploys. Also runnable by hand.
//
// Usage:
//   node update-vault.js               # 2025 + current year, plus airing sweep
//   node update-vault.js 2026          # just this year, plus airing sweep
//   node update-vault.js 2024 2025 2026
//
// Requires Node 18+ (native fetch) and an existing vault.json in this folder.

const fs   = require('fs');
const path = require('path');

const VAULT_FILE       = path.join(__dirname, 'vault.json');
const SEASONS          = ['winter', 'spring', 'summer', 'fall'];
const DELAY_MS         = 420;          // stay under Jikan's ~3 req/s limit
const NEW_CUTOFF       = 2025;         // years <= this are considered stable/historical
const AIRING_MAX_PAGES = 30;           // safety cap (25/page)

const RATING_SHORT = {
  'G - All Ages':                   'G',
  'PG - Children':                  'PG',
  'PG-13 - Teens 13 or older':      'PG-13',
  'R - 17+ (violence & profanity)': 'R',
  'R+ - Mild Nudity':               'R+',
  'Rx - Hentai':                    'Rx',
};
const normalizeRating = r => !r ? '' : (RATING_SHORT[r] || r.split(' ')[0]);
const normalizeType   = t => !t ? 'Unknown' : (t === 'TV Special' ? 'Special' : t);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function jikanGet(endpoint, retries = 6) {
  await sleep(DELAY_MS);
  const url = `https://api.jikan.moe/v4${endpoint}`;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) {
        const wait = 3000 + attempt * 2000;
        process.stdout.write(`\n  429 — waiting ${wait / 1000}s...`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    } catch (err) {
      if (attempt < retries - 1) { await sleep(1500 + attempt * 1000); continue; }
      throw err;
    }
  }
  throw new Error(`Failed after ${retries} retries: ${endpoint}`);
}

// Normalize one raw Jikan anime object into the vault's stored shape.
function mapItem(item, opts = {}) {
  return {
    mal_id:        item.mal_id,
    title:         item.title || 'Unknown Title',
    title_english: item.title_english || '',
    image_url:     item.images?.jpg?.image_url || '',
    type:          normalizeType(item.type),
    episodes:      item.episodes  || null,
    score:         item.score     || null,
    members:       item.members    || null,
    popularity:    item.popularity || null,
    season:        opts.season || item.season || '',
    genres: [
      ...(item.genres          || []).map(g => g.name),
      ...(item.themes          || []).map(g => g.name),
      ...(item.demographics    || []).map(g => g.name),
      ...(item.explicit_genres || []).map(g => g.name),
    ],
    status:   item.status || '',
    rating:   normalizeRating(item.rating),
    synopsis: (item.synopsis || '').slice(0, 500),
    year:     opts.year ?? item.year ?? (item.aired?.from ? new Date(item.aired.from).getFullYear() : null),
  };
}

async function fetchYear(year) {
  const seen = new Set();
  const rawItems = [];
  for (const season of SEASONS) {
    let page = 1, hasNext = true;
    while (hasNext) {
      process.stdout.write(`\r  ${year}  ${season.padEnd(6)}  page ${String(page).padStart(2)}   `);
      try {
        const data = await jikanGet(`/seasons/${year}/${season}?page=${page}`);
        if (!data?.data) break;
        for (const item of data.data) {
          if (seen.has(item.mal_id)) continue;
          seen.add(item.mal_id);
          rawItems.push(mapItem(item, { season, year }));
        }
        hasNext = data.pagination?.has_next_page ?? false;
        page++;
      } catch (err) {
        process.stdout.write(`\n  SKIP ${season} ${year}: ${err.message}\n`);
        break;
      }
    }
  }
  return rawItems;
}

// Sweep everything currently airing (long-runners + new shows, any year).
async function fetchAiring() {
  const seen = new Set();
  const items = [];
  let page = 1, hasNext = true;
  while (hasNext && page <= AIRING_MAX_PAGES) {
    process.stdout.write(`\r  airing   page ${String(page).padStart(2)}   `);
    try {
      const data = await jikanGet(`/anime?status=airing&order_by=members&sort=desc&page=${page}`);
      if (!data?.data) break;
      for (const item of data.data) {
        if (seen.has(item.mal_id)) continue;
        seen.add(item.mal_id);
        items.push(mapItem(item));
      }
      hasNext = data.pagination?.has_next_page ?? false;
      page++;
    } catch (err) {
      process.stdout.write(`\n  SKIP airing page ${page}: ${err.message}\n`);
      break;
    }
  }
  return items;
}

// Merge airing entries over the vault by mal_id (update volatile fields in place;
// insert brand-new shows into their year bucket).
function mergeAiring(vault, airing) {
  const idx = new Map();
  for (const [y, arr] of Object.entries(vault.years))
    arr.forEach((a, i) => idx.set(a.mal_id, { year: y, i }));

  let updated = 0, added = 0;
  for (const item of airing) {
    const loc = idx.get(item.mal_id);
    if (loc) {
      const t = vault.years[loc.year][loc.i];
      if (item.status)             t.status     = item.status;
      if (item.episodes   != null) t.episodes   = item.episodes;
      if (item.score      != null) t.score      = item.score;
      if (item.members    != null) t.members    = item.members;
      if (item.popularity != null) t.popularity = item.popularity;
      if (item.image_url)          t.image_url  = item.image_url;
      updated++;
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

  console.log(`Updating vault.json — years: ${targets.join(', ')} + airing sweep\n`);
  const vault = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8'));
  vault.years = vault.years || {};

  for (const year of targets) {
    console.log(`\nFetching ${year}…`);
    const items = await fetchYear(year);
    const before = vault.years[year]?.length ?? 0;
    vault.years[year] = items;
    process.stdout.write(`\n  ✓ ${year} — ${items.length} anime (was ${before})\n`);
  }

  console.log('\nSweeping currently-airing…');
  const airing = await fetchAiring();
  const { updated, added } = mergeAiring(vault, airing);
  process.stdout.write(`\n  ✓ airing — ${airing.length} fetched · ${updated} refreshed · ${added} added\n`);

  vault.generated = Date.now();
  vault.cutoff    = Math.max(vault.cutoff || 0, NEW_CUTOFF);
  vault.count     = Object.values(vault.years).reduce((s, a) => s + a.length, 0);

  fs.writeFileSync(VAULT_FILE, JSON.stringify(vault), 'utf8');
  const sizeMB = (fs.statSync(VAULT_FILE).size / 1024 / 1024).toFixed(2);
  const yrs = Object.keys(vault.years).map(Number).sort((a, b) => a - b);
  console.log(`\n✓ Done — vault.json ${sizeMB} MB · years ${yrs[0]}–${yrs[yrs.length - 1]} · ${vault.count.toLocaleString()} anime`);
}

main().catch(err => { console.error('\nFATAL:', err.message); process.exit(1); });
