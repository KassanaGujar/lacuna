#!/usr/bin/env node
// enrich-vault.js — adds franchise relations (+ missing synopses) to vault.json
//
// For every anime in the vault that doesn't have a `relations` field yet, this
// fetches /anime/{id}/full from Jikan and stores:
//   relations: [{ relation, id, name }]   (anime-type entries only, [] if none)
//   synopsis:  filled in when the vault entry shipped without one
//
// The work queue is sorted by member count (descending) so the most popular
// franchises are covered first — a partial run is still maximally useful.
//
// Progress is written back into vault.json (+ vault.json.gz) every SAVE_EVERY
// entries, atomically, so the script is safe to stop and re-run at any time:
//   node enrich-vault.js
//
// Full run is ~26k requests at ~1 req/s (Jikan sustained limit) ≈ 7–8 hours.

const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

const VAULT_FILE = path.join(__dirname, 'vault.json');
const GZ_FILE    = path.join(__dirname, 'vault.json.gz');
const DELAY_MS   = 1050;  // Jikan: 3 req/s burst but only 60 req/min sustained
const SAVE_EVERY = 250;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function jikanGet(endpoint, retries = 6) {
  await sleep(DELAY_MS);
  const url = `https://api.jikan.moe/v4${endpoint}`;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) {
        const wait = 5000 + attempt * 5000;
        process.stdout.write(`\n  429 — waiting ${wait / 1000}s...`);
        await sleep(wait);
        continue;
      }
      if (res.status === 404) return null; // entry removed from MAL — skip forever
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    } catch (err) {
      if (attempt < retries - 1) { await sleep(2000 + attempt * 2000); continue; }
      throw err;
    }
  }
  throw new Error(`Failed after ${retries} retries: ${endpoint}`);
}

// Atomic write: temp file + rename, so a crash mid-write never corrupts the vault.
function saveVault(vault) {
  const json = JSON.stringify(vault);
  const tmp  = VAULT_FILE + '.tmp';
  fs.writeFileSync(tmp, json, 'utf8');
  fs.renameSync(tmp, VAULT_FILE);
  const gzTmp = GZ_FILE + '.tmp';
  fs.writeFileSync(gzTmp, zlib.gzipSync(json, { level: 9 }));
  fs.renameSync(gzTmp, GZ_FILE);
}

async function main() {
  if (!fs.existsSync(VAULT_FILE)) {
    console.error('vault.json not found — run build-vault.js first.');
    process.exit(1);
  }
  console.log('Loading vault.json…');
  const vault = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8'));

  // Work queue: every entry without a relations field, most popular first.
  const queue = [];
  for (const items of Object.values(vault.years)) {
    for (const item of items) {
      if (item.relations === undefined) queue.push(item);
    }
  }
  queue.sort((a, b) => (b.members || 0) - (a.members || 0));

  const totalDone = vault.count - queue.length;
  console.log(`${vault.count.toLocaleString()} anime in vault — ${totalDone.toLocaleString()} already enriched, ${queue.length.toLocaleString()} to go.`);
  if (queue.length === 0) { console.log('Nothing to do.'); return; }

  let processed = 0, withRels = 0, synopsesFilled = 0;
  const started = Date.now();

  for (const item of queue) {
    let data;
    try {
      data = await jikanGet(`/anime/${item.mal_id}/full`);
    } catch (err) {
      process.stdout.write(`\n  SKIP #${item.mal_id} (${item.title}): ${err.message}\n`);
      continue; // leave undefined so a future run retries it
    }

    const full = data?.data;
    // 404 / no data → mark with [] so the entry is never re-fetched
    const rels = [];
    for (const group of (full?.relations || [])) {
      for (const entry of (group.entry || [])) {
        if (entry.type === 'anime') {
          rels.push({ relation: group.relation, id: entry.mal_id, name: entry.name });
        }
      }
    }
    item.relations = rels;
    if (rels.length > 0) withRels++;

    if (!item.synopsis && full?.synopsis) {
      item.synopsis = full.synopsis.slice(0, 500);
      synopsesFilled++;
    }

    processed++;
    const rate = processed / ((Date.now() - started) / 1000);
    const etaH = ((queue.length - processed) / rate / 3600).toFixed(1);
    process.stdout.write(
      `\r  ${processed.toLocaleString()} / ${queue.length.toLocaleString()}` +
      `  (${withRels} with relations, ${synopsesFilled} synopses filled, ~${etaH}h left)   `);

    if (processed % SAVE_EVERY === 0) {
      saveVault(vault);
      process.stdout.write('💾');
    }
  }

  saveVault(vault);
  const sizeMB   = (fs.statSync(VAULT_FILE).size / 1024 / 1024).toFixed(2);
  const gzSizeMB = (fs.statSync(GZ_FILE).size / 1024 / 1024).toFixed(2);
  console.log(`\n\n✓ Done!`);
  console.log(`  Enriched: ${processed.toLocaleString()} (${withRels.toLocaleString()} with relations)`);
  console.log(`  Synopses filled: ${synopsesFilled.toLocaleString()}`);
  console.log(`  vault.json — ${sizeMB} MB / vault.json.gz — ${gzSizeMB} MB`);
}

main().catch(err => {
  console.error('\nFatal:', err.message);
  process.exit(1);
});
