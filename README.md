# LACUNA — MyAnimeList Gap Finder

**Live site:** https://lacuna-teal-phi.vercel.app

LACUNA shows you which anime you've missed. It loads an archive of more than 26,000 anime (1963 to today), overlays your own MyAnimeList watch history, and lets you explore what's left by year, genre, score, franchise and more. It runs entirely in the browser with no backend and no account.

## Features

- **Instant start:** ships with `vault.json`, a prebuilt index of every anime season from 1963 on, so the dashboard, search and tooltips work with no waiting.
- **Always current:** the current year and anything still airing are fetched live from the [Jikan API](https://jikan.moe) (an unofficial MyAnimeList API) and cached in IndexedDB.
- **Import your list:** drag in your MAL export (`.xml` or `.xml.gz`). Your status, scores and episode progress are applied to the archive. You can also browse without a list.
- **Views:**
  - **By Year:** a card per year with a "% seen" dial and that year's top 5 unwatched shows
  - **Master List:** every anime in the archive
  - **My List:** only the anime on your MAL list, filterable by Watching, Completed, On-Hold, Dropped or Plan to Watch
  - **Franchise Map:** an interactive graph of sequels, prequels, side stories and spin-offs, colored by what you've watched
- **Filters:** search by Japanese or English title; include/exclude genres, themes and demographics; season, type, status, age rating, score range, max episodes, and "hide watched". Sort by rating, popularity, recently updated or hidden gems.
- **Watchlist:** star any anime to save it (stored in your browser).
- **JP ⇄ EN titles** toggle across the whole app.
- Cyberpunk terminal look, and works on phones.

The full feature list is in [`MAL Gap Finder/FEATURES.md`](MAL%20Gap%20Finder/FEATURES.md).

## Run it locally

There is no build step. Serve the app folder with any static server (opening the file directly can block loading `vault.json`):

```bash
cd "MAL Gap Finder"
npx serve .
```

Then open the URL it prints.

## How the data stays fresh

| File | What it does |
|---|---|
| `MAL Gap Finder/build-vault.js` | Crawls every season from Jikan and builds `vault.json` from scratch. Resumable. Node 18+. |
| `MAL Gap Finder/enrich-vault.js` | Backfills extra fields in `vault.json`. |
| `MAL Gap Finder/update-vault.js` | Re-fetches the current year and currently airing shows. |
| `.github/workflows/refresh-vault.yml` | Runs `update-vault.js` every 4 hours and commits `vault.json` if it changed, which redeploys the site on Vercel. That's why most commits are from `vault-bot`. |

## Project layout

```
MAL Gap Finder/
  index.html     page skeleton
  script.js      all app logic (plain JavaScript, no framework)
  style.css      styling
  vault.json     the prebuilt archive (~16 MB)
  *-vault.js     Node scripts that build and refresh the archive
CLAUDE.md        notes for AI coding assistants working on this repo
log.md           running history of changes
```

## Credits

Anime data comes from MyAnimeList through the Jikan API. LACUNA is a fan project and isn't affiliated with MyAnimeList.
