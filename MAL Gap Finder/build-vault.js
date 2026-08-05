#!/usr/bin/env node
// build-vault.js — generates vault.json with all historical anime (1963 – prev year)
// Usage:  node build-vault.js
// Requires Node 18+ (native fetch).  Safe to re-run — resumes from vault-progress.json.

const fs   = require('fs');
const path = require('path');

const OUTPUT_FILE    = path.join(__dirname, 'vault.json');
const PROGRESS_FILE  = path.join(__dirname, 'vault-progress.json');

const SEASONS   = ['winter', 'spring', 'summer', 'fall'];
const START     = 1963;
const CUTOFF    = 2025; // historical window — 2025 and older are stable; 2026+ fetched live
const DELAY_MS  = 420; // stay well under Jikan's 3 req/s limit

const RATING_SHORT = {
  'G - All Ages':                   'G',
  'PG - Children':                  'PG',
  'PG-13 - Teens 13 or older':      'PG-13',
  'R - 17+ (violence & profanity)': 'R',
  'R+ - Mild Nudity':               'R+',
  'Rx - Hentai':                    'Rx',
};

function normalizeRating(r) {
  if (!r) return '';
  return RATING_SHORT[r] || r.split(' ')[0];
}

function normalizeType(t) {
  if (!t) return 'Unknown';
  if (t === 'TV Special') return 'Special';
  return t;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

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

async function fetchYear(year) {
  const seen     = new Set();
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
          rawItems.push({
            mal_id:        item.mal_id,
            title:         item.title || 'Unknown Title',
            title_english: item.title_english || '',
            image_url:     item.images?.jpg?.image_url || '',
            type:          normalizeType(item.type),
            episodes:      item.episodes  || null,
            score:         item.score     || null,
            members:       item.members    || null,
            popularity:    item.popularity || null,
            season,
            genres: [
              ...(item.genres          || []).map(g => g.name),
              ...(item.themes          || []).map(g => g.name),
              ...(item.demographics    || []).map(g => g.name),
              ...(item.explicit_genres || []).map(g => g.name),
            ],
            status:   item.status || '',
            rating:   normalizeRating(item.rating),
            synopsis: (item.synopsis || '').slice(0, 500),
            year,
          });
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

async function main() {
  // Load saved progress (allows resuming interrupted builds)
  let yearsData = {};
  if (fs.existsSync(PROGRESS_FILE)) {
    yearsData = JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'));
    const done = Object.keys(yearsData).length;
    console.log(`Resuming — ${done} years already done.\n`);
  }

  const totalYears = CUTOFF - START + 1;
  let fetched = 0;

  for (let year = START; year <= CUTOFF; year++) {
    if (yearsData[year] !== undefined) {
      // Already in progress file
      continue;
    }

    fetched++;
    const remaining = totalYears - Object.keys(yearsData).length - 1;
    console.log(`\n[${fetched}] Fetching ${year}  (${remaining} years left after this)`);
    const items = await fetchYear(year);
    yearsData[year] = items;
    process.stdout.write(`\n  ✓ ${year} — ${items.length} anime\n`);

    // Save progress after every year so the build can be resumed
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify(yearsData), 'utf8');
  }

  // Write final vault.json
  const totalAnime = Object.values(yearsData).reduce((s, a) => s + a.length, 0);
  const vault = {
    generated: Date.now(),
    cutoff:    CUTOFF,
    count:     totalAnime,
    years:     yearsData,
  };

  console.log('\nWriting vault.json…');
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(vault), 'utf8');

  const sizeMB = (fs.statSync(OUTPUT_FILE).size / 1024 / 1024).toFixed(2);
  console.log(`\n✓ Done!`);
  console.log(`  vault.json — ${sizeMB} MB`);
  console.log(`  Years: ${START}–${CUTOFF}`);
  console.log(`  Anime: ${totalAnime.toLocaleString()}`);

  // Clean up progress file
  if (fs.existsSync(PROGRESS_FILE)) fs.unlinkSync(PROGRESS_FILE);
}

main().catch(err => {
  console.error('\nFatal:', err.message);
  process.exit(1);
});
