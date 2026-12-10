# Google Maps Trips Planner

Plan multi-day group itineraries from your own **Google Maps saved places** — with interactive map exploration, lasso area selection, group voting & Must-see priorities, real opening hours verification, transit/walking routes, booking checks, and calendar export.

Pianifica itinerari multi-giorno dai tuoi **luoghi salvati su Google Maps** — con mappa interattiva, selezione area a lazo, voti e Must-see di gruppo, verifica orari reali, percorsi reali, verifica prenotazioni ed esportazione calendario.

---

## Quick Start · Google AI Studio (Recommended)

1. Import this repository into **Google AI Studio**.
2. Open **Secrets** in AI Studio and add:
   - `VITE_GOOGLE_MAPS_API_KEY` = your Google Maps Platform API key.
3. On [Google Cloud Console](https://console.cloud.google.com/apis/library), make sure these APIs are enabled on your key:
   - **Maps JavaScript API**
   - **Places API (New)**
   - **Routes API**
   *(Tip: set daily quota limits / budget alerts and HTTP referrer restrictions on your Google Cloud key.)*
4. Launch the app — it opens directly on **Lists & Places** ready for your own data.

---

## Quick Start · Local Development

### Prerequisites
- **Node.js 20+** (or 22+)
- A **Google Maps Platform API key** with Maps JavaScript API, Places API (New), and Routes API enabled.

### Setup & Run
```bash
npm install
cp .env.example .env
# Edit .env and set VITE_GOOGLE_MAPS_API_KEY="YOUR_KEY"
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## How to Load Your Own Places / Come Caricare i Tuoi Luoghi

The app starts completely empty (`0` lists, `0` places). All your data is stored **100% locally in your browser (IndexedDB)** — nothing is stored on any remote database.

### Option A · Google Takeout (Full Export)
1. Go to [takeout.google.com](https://takeout.google.com/) and click **Deselect all**.
2. Select **Maps (your places)** (for `Saved Places.json` with GPS coordinates) and/or **Saved** (for per-list `.csv` files).
3. Export and download the `.zip` archive.
4. In the app, open **Lists & Places -> Step 1A** and upload the `.zip` directly (or select multiple `.json` / `.geojson` / `.csv` files).
5. For Takeout `.csv` entries without coordinates, click **Locate places now** in Step 2 to resolve them via Google Places API (New).

### Option B · Shared Google Maps Lists (Live Sync)
1. In Google Maps, open a list -> **Share** -> copy the shared link (`https://maps.app.goo.gl/...`).
2. In the app, open **Lists & Places -> Step 2**, enter a list name and paste the shared URL, then click **Add Live Link**.
3. Whenever you add new places in Google Maps, click **Sync linked lists** to refresh them.

---

## Key Features

- **Interactive Map & Lasso Area Filter**: browse all your pins, switch destinations globally, or draw custom polygons to plan strictly inside a neighborhood or region.
- **Smart Multi-Day Optimizer**: respects opening hours, meal windows (breakfast, lunch, aperitivo, dinner), travel modes (walking, transit, driving, taxi, hybrid), daily anchors (hotel/start/end/midday break), and group Must-see places.
- **Group Roster & Voting**: define travelers with pace, budget, dietary preferences, and Must-see picks; save and reload group presets.
- **Booking & Opening Hours Checks**: verify live opening hours via Places API (New) and check booking requirements cleanly.
- **Backup & Export**: export/import full workspace JSON backups, save individual trips or single days, and export itineraries to `.ics` calendar files.

---

## Scripts

```bash
npm run dev    # Start Express + Vite dev server on port 3000
npm run lint   # TypeScript type-check (tsc --noEmit)
npm test       # Run Vitest test suite
npm run build  # Build production frontend bundle
```
