#!/usr/bin/env node
// build-vault.js — generate vault.json from scratch via AniList's GraphQL API.
// Crawls every year START..CUTOFF, keyed by MAL id (idMal). Resumable via
// vault-progress.json. Usage:  node build-vault.js
// Requires Node 18+ (native fetch).

const fs   = require('fs');
const path = require('path');

const OUTPUT_FILE   = path.join(__dirname, 'vault.json');
const PROGRESS_FILE = path.join(__dirname, 'vault-progress.json');

const ANILIST_URL = 'https://graphql.anilist.co';
const PER_PAGE    = 50;
const MAX_PAGES   = 20;
const DELAY_MS    = 2100;          // ~30 req/min (AniList's current limit)
const REQ_TIMEOUT = 20000;
const START       = 1963;
const CUTOFF      = 2025;          // 2025 and older are stable; 2026+ fetched live

const sleep = ms => new Promise(r => setTimeout(r, ms));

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
  Page(page: $page, perPage: ${PER_PAGE}) {
    pageInfo { hasNextPage }
    media(type: ANIME, seasonYear: $year, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
  }
}`;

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
    score:         m.averageScore != null ? Math.round(m.averageScore) / 10 : null,
    members:       m.popularity || null,
    popularity:    null,
    season:        (m.season || '').toLowerCase(),
    genres,
    status:        STATUS_MAP[m.status] || '',
    rating:        m.isAdult ? 'Rx' : '',
    synopsis:      stripHtml(m.description).slice(0, 500),
    year:          m.seasonYear || m.startDate?.year || null,
  };
}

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
      if (res.status >= 500) { await sleep(2000 + attempt * 2000); continue; }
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

async function fetchYear(year) {
  const seen = new Set();
  const items = [];
  let page = 1, hasNext = true;
  while (hasNext && page <= MAX_PAGES) {
    process.stdout.write(`\r  ${year}  page ${String(page).padStart(2)}   `);
    let data;
    try {
      data = await anilist(YEAR_QUERY, { year, page });
    } catch (err) {
      process.stdout.write(`\n  SKIP ${year} page ${page}: ${err.message}\n`);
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
  return items;
}

async function main() {
  let yearsData = {};
  if (fs.existsSync(PROGRESS_FILE)) {
    yearsData = JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'));
    console.log(`Resuming — ${Object.keys(yearsData).length} years already done.\n`);
  }

  for (let year = START; year <= CUTOFF; year++) {
    if (yearsData[year] !== undefined) continue;
    console.log(`\n[${year}] Fetching…`);
    const items = await fetchYear(year);
    yearsData[year] = items;
    process.stdout.write(`\n  ✓ ${year} — ${items.length} anime\n`);
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify(yearsData), 'utf8');   // resume point
  }

  const totalAnime = Object.values(yearsData).reduce((s, a) => s + a.length, 0);
  const vault = { generated: Date.now(), source: 'anilist', cutoff: CUTOFF, count: totalAnime, years: yearsData };

  console.log('\nWriting vault.json…');
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(vault), 'utf8');
  const sizeMB = (fs.statSync(OUTPUT_FILE).size / 1024 / 1024).toFixed(2);
  console.log(`\n✓ Done — vault.json ${sizeMB} MB · years ${START}–${CUTOFF} · ${totalAnime.toLocaleString()} anime`);

  if (fs.existsSync(PROGRESS_FILE)) fs.unlinkSync(PROGRESS_FILE);
}

main().catch(err => { console.error('\nFATAL:', err.message); process.exit(1); });
