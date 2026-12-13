# Hosted Buyer Event Finder — PWA

A Progressive Web App to discover and track hosted buyer events worldwide, designed to help business professionals maximize networking opportunities and business growth.

## Features

### 🔍 Discover Events (real online search)
- **Live search across online sources** — Wikipedia/Wikidata and DuckDuckGo discover real trade fairs and hosted buyer programmes, with links to the real event pages
- Structured enrichment (country, city, dates) from Wikidata claims; dates found only in free text are estimated and clearly labelled *"Date estimated"*
- Search by name, country, or city; filters for benefits, industry and date range
- Regional tabs (India / China / South Asia / Rest of World) with live counts
- **Offline demo data** — the "Load Sample Data" button adds a built-in dataset; every sample record carries a grey **Sample** badge so it is never mistaken for a live result

### 📱 My Events
- Track interested events through Interested → Applied → Confirmed → Completed
- Filter by status and by time (upcoming / past / all) — completed events stay visible as history
- Progress dashboard and per-event status updates

### 🤖 Insights
- Event analytics: totals, premium share, top country, monthly trend chart (Chart.js)
- Recommendation cards and a scored "AI matcher" based on your saved preferences
  (deterministic scoring, not a cloud AI service)

### ⚙️ Data Management
- **Import/Export**: JSON and Excel (`.xlsx`) — imports merge and de-duplicate instead of silently replacing your data
- **CRUD**: create, read, update, delete events with form validation
- **Saved Records** table with notes, deadline urgency badges and duplicate-free imports
- **Offline support** — the service worker caches the full app shell so the app opens without internet

### 🧰 Tools (Quick Actions per event)
- Calendar export (`.ics`), document checklist, visa guidance, budget calculator (with **PDF export**), weather forecast (**live Open-Meteo data**, or clearly-labelled offline estimates), ROI tracker, event portfolio (with **PDF export**)
- Deadline and event reminders via browser notifications

## Quick start

```bash
# Any static file server works. Examples:
python3 -m http.server 8000
# or
npx http-server -p 8000
```

Open `http://localhost:8000` — **`index.html` is the entry point**.

For full functionality, serve the app over HTTP or HTTPS. Opening `index.html`
directly with `file://` is not supported for online search: browsers commonly
block the app's same-origin connectivity check and service workers require a
secure origin. Use the local server above for search, installation, and offline
caching; do not rely on browser-specific `file://` storage behavior.

## Hosting

### GitHub Pages
1. Push this repository to GitHub
2. Settings → Pages → Deploy from branch → `main` → Save
3. Visit `https://<your-username>.github.io/<repo-name>/`

All asset, manifest and service-worker paths are relative, so GitHub Pages
project sites work out of the box. PWA icons (`icon-192.png`, `icon-512.png`)
are included in the repository.

### Any static host
Netlify, Vercel, Cloudflare Pages, S3… anything that serves static files.

## Development

Node.js 20 or newer is required for the test tooling.

```bash
npm install     # dev tooling (vitest)
npm test        # run the test suite
npm run serve   # local static server on :8000
```

### Project structure

| File | Purpose |
| --- | --- |
| `index.html` | App shell (entry point), markup and modals |
| `utils.js` | Shared helpers: HTML escaping, URL safety, id sanitizing, timezone-safe dates |
| `event-search.js` | Online search engine (Wikipedia / Wikidata / DuckDuckGo) + labelled sample dataset |
| `app.js` | Main app: state, filters, rendering, CRUD, import/export |
| `saved.js` | Saved Records manager |
| `features.js` | Quick actions: calendar, checklist, visa, budget, weather, ROI, portfolio |
| `notifications.js` | Deadline/reminder notifications |
| `service-worker.js`, `service-worker-register.js` | PWA offline caching |
| `manifest.json` | PWA manifest |
| `tests/` | Vitest unit tests for the pure logic |

### Architecture notes
- Plain ES5-compatible scripts (no build step). Each module attaches its class to
  `window` and to `module.exports` so the same file runs in the browser and in tests.
- All user/imported data is HTML-escaped at render time (`escapeHtml`), URLs are
  restricted to `http(s)` (`safeUrl`), and record ids are sanitized (`sanitizeId`)
  — imported files cannot inject script into the app.
- Dates are handled as local `YYYY-MM-DD` strings (`parseDateLocal`), avoiding the
  UTC off-by-one day that `new Date('YYYY-MM-DD')` causes for users west of UTC.

## Data & privacy

All data lives in your browser's `localStorage` — there is no backend and nothing
is uploaded. Export to JSON/Excel for backups; clearing site data removes everything.

## Known limitations
- Online search discovers events from public web sources; hosted-buyer benefits
  (hotel/airfare) are detected from event descriptions and may be incomplete —
  always verify with the organizer before applying.
- Visa information covers common routes from India and is indicative only.
- Notifications require the browser tab/app to be running (standard web
  notification behaviour without a push server).

## License

[MIT](LICENSE) © Santosh Phuyal
