# Google Maps Trips Planner

Plan realistic multi-day itineraries directly from your own **Google Maps saved places** — with interactive map exploration, lasso/polygon area planning, lodging & Stay Base management, group voting & Must-see priorities, hybrid live transit routing (Google Routes API + open-data Transitous fallback), opening hours & booking verification, and `.ics` calendar export.

Pianifica itinerari multi-giorno realistici direttamente dai tuoi **luoghi salvati su Google Maps** — con mappa interattiva, selezione area a lazo/poligono, gestione alloggi e Base del soggiorno, voti e Must-see di gruppo, percorsi reali ibridi (Google Routes API + fallback open-data Transitous), verifica orari e prenotazioni ed esportazione calendario `.ics`.

---

## Key Features

- **100% Local-First & Private**: Starts empty (`0` lists, `0` places). All lists, itineraries, group presets, and votes stay in your browser (`IndexedDB`) — no external database or account required.
- **Dual Import Engine (Google Takeout + Live Shared Lists)**: Upload Google Takeout `.zip` / `.json` / `.geojson` / `.csv` archives and/or link shared Google Maps list URLs (`https://maps.app.goo.gl/...`) for 1-click live refresh and multi-list deduplication.
- **Smart Lodging Detection & 1-Click Stay Base**: Lists named `Hotel`, `Alloggi`, `Airbnb`, `B&B`, `Accommodation`, `Stays`, etc. automatically classify entries as Lodging (teal bed pin) without misclassifying food/shop lists. Select any place from **Map** or **Lists & Places** as your global **Stay Base** while preserving per-day exceptions.
- **Interactive Map with Spatial Controls & Visibility Filters**: Switch destinations globally, plan from the visible viewport, draw **Lasso** or **Polygon** sub-areas, toggle native Google Maps POIs to discover & save new places directly from the map, hide non-itinerary pins or filter **Unvisited only**, and keep your exact camera position when switching tabs.
- **Multi-Day Group Optimizer**: Builds realistic daily schedules respecting verified opening hours, meal windows (breakfast, lunch, aperitivo, dinner), travel pace, daily anchors (morning start, optional midday break, evening return), per-day overrides, and synchronized group Must-see priorities.
- **Hybrid Real Transit & Routing Engine**: Computes real walking, metro, bus, tram, train/RER, taxi, and car legs via **Google Routes API** with automatic **Transitous (GTFS / OpenStreetMap)** open-data fallback for public transit whenever Google Routes hits quota limits or lacks transit coverage.
- **Live Verification, Manual Fine-Tuning & Export**: Verify opening hours via **Places API (New)**, run deterministic booking-requirement checks, reorder or move stops across days with conflict warnings, add optional stop hypotheses or swap alternatives, save reusable trip/day snapshots, export `.ics` calendars, and transfer everything via full JSON backups.
- **Full Bilingual Interface (IT / EN)**: Instant language toggle covering the entire workspace, transit labels, booking status badges, and error notices.

---

## Complete Feature Directory

### 1. Lists & Places (`Liste & Luoghi`)
- **Google Takeout Import**: Direct `.zip` archive extraction in-browser plus multi-file `.json`, `.geojson`, and `.csv` upload.
- **Live Shared Google Maps Lists**: Link public/shared Google Maps list URLs, enable/disable lists individually, remove lists cleanly (with automatic orphan stop pruning), and re-sync all linked lists on demand.
- **Multi-List Deduplication & Smart Role Classification**: Automatically merges places appearing in multiple lists, preserves votes/enrichments across re-syncs, classifies `Attraction`, `Food`, `Lodging`, `Logistics`, and `Utility`, prevents food/bakery/wine/shop false positives, and always respects manual role overrides.
- **CSV Coordinate Geocoding**: Resolve coordinate-less Takeout CSV rows in batches via Google Places API (New).
- **On-Demand Places Enrichment**: Fetch live ratings, price levels, websites, vegetarian info, and structured weekly opening hours for places in the active area.
- **Catalog Filtering & Actions**: Switch between **Active Area** and **Worldwide Library**, filter by list, role, multi-list overlap (`2+ lists`), Must-see status, or text search; change roles, vote Must-see/Skip, locate any place on the Map, or set it directly as **Global Stay Base**.
- **Full Workspace Backup & Restore**: Export and import a complete `.json` snapshot containing all lists, places, itineraries, saved trips/days, travel groups, and booking cache.

### 2. Interactive Map (`Mappa`)
- **High-Performance Viewport Clustering**: Smooth 60fps rendering even with thousands of worldwide saved places, automatically switching to individual color-coded category pins on zoom.
- **Destination Selector & Sub-Area Planning**: Search any city, island, region, or country worldwide, click **Plan from visible area**, or draw custom **Freehand Lasso** / **Click Polygon** perimeters.
- **Map Visibility Toggles**:
  - **Maps POIs: Visible / Hidden**: Toggle native Google Maps POIs and click any native POI on the map to fetch its details and save it into your lists.
  - **Other saved: Visible / Hidden**: Hide saved places outside the currently selected itinerary day.
  - **Unvisited only**: Hide itinerary routes and show exclusively your Saved Places not touched on any trip day (with live count).
- **Day Route Switcher & Interactive Route Inspection**: View all days or isolate a single day (`D1`, `D2`, ...), inspect color-coded walking/transit/driving polylines with directional arrows and transit line badges (`M`, `B`, `T`, `X`, `A`, `V`), click any leg or badge to see stops, schedules, and retry routing.
- **Rich Place & Base Popups**: Inspect list memberships, ratings, opening hours, and itinerary slot; change role, vote Must-see/Skip (with inline 2-step trip optimization), jump straight to the itinerary day, or click **Set as Stay Base**. Active lodging Bases display a distinct bed-accented `Base` badge and link directly back to the saved place card.
- **Persistent Camera & Toolbar-Cleared Focus**: Remembers your exact center and zoom per destination across tab switches, and centers focused places cleanly below the floating top toolbar.

### 3. Multi-Day Itinerary Planner (`Itinerario`)
- **Global Trip Criteria**: Configure trip dates, start/end daily time windows, transport strategy (Walking, Public Transit, Car, Taxi, or Flexible/Hybrid rules), meal preferences, and pace.
- **Daily Anchors (Base, Start, Midday Break, Return)**: Set a global Stay Base (from Saved Places, Google Places search, or clicking directly on the map) inherited by all days, with optional per-day anchor overrides and midday return breaks.
- **Per-Day Criteria Overrides**: Customize transport mode, time window, meals, or anchors for individual days without affecting the rest of the trip, with 1-click reset to global defaults.
- **Interactive Timeline Editing**:
  - Reorder stops within a day or move stops to another day with automatic timing recalculation and opening-hours / meal-window conflict confirmation.
  - Adjust stop dwell duration, remove or restore stops, and add **Hypothesis / Backup Options** to a day.
  - **Stop Alternative Finder**: Replace any stop using smart nearby proposals, a search across your own Saved Places, or a live Google Maps Places search (with option to save the new place to your lists).
- **Global Itinerary Search**: Search stops across all trip days by name, address, category, or list and jump directly to the matching card.
- **Live Opening Hours & Booking Checks**: Batch-verify opening hours for scheduled stops (highlighting closed-day conflicts) and check booking requirements (`Mandatory`, `Recommended`, `Not needed`, `Unknown`) with manual override support.
- **Saved Library & Calendar Export**: Save, rename, reload, export, and import full multi-day trips or individual days as `.json`, and export the itinerary as an `.ics` file for Google Calendar, Apple Calendar, or Outlook.

### 4. Travel Group (`Gruppo`)
- **Multi-Traveler Roster**: Add, edit, and remove travelers with custom pace (`relaxed`, `moderate`, `packed`), budget (`$`–`$$$`), dietary preferences, and category interests.
- **Synchronized Must-See & Skip Votes**: Group votes sync across Map, Lists, and Itinerary, influencing stop priority and triggering Must-see warnings if a top pick cannot fit.
- **Reusable Group Presets**: Save, load, delete, and import/export travel group profiles as JSON.

---

## Simple User Manual (with Examples)

### Example 1 · First Setup & Loading Your Saved Lists
1. Open the **Lists & Places** tab (the app opens here automatically when empty).
2. **To import a Google Takeout archive**: go to [takeout.google.com](https://takeout.google.com/), deselect all, choose **Maps (your places)** and/or **Saved**, download the `.zip`, and upload it in **Step 1A**.
   - *Tip*: if your Takeout contains `.csv` lists without GPS coordinates, click **Locate places now** in **Step 2** to resolve them automatically.
3. **To link live shared Google Maps lists**: in Google Maps open any list -> **Share** -> copy the `https://maps.app.goo.gl/...` link, paste it in **Step 2**, give it a name (e.g. `Restaurants`, `Museums`, or `Hotel`), and click **Add Live Link**.
   - *Automatic lodging classification*: naming a list `Hotel`, `Alloggi`, `Airbnb`, or `Accommodation` automatically marks its places as **Lodging / Hotel** (teal bed pins) so they are never mixed into sightseeing stops.

### Example 2 · Planning a 4-Day City Break (e.g., Paris)
1. Use the top **Destination Search** bar and select **Paris** (or any city/region where you have saved pins), then set your travel dates (e.g., 4 days).
2. **Set your Stay Base**: open **Lists & Places** (filter by your `Hotel` list) or click your hotel's teal bed pin on the **Map**, then click **Set as Stay Base**.
   - The app immediately sets it as your global morning start and evening return across all days and switches you to the **Itinerary** tab.
   - Need a different departure point on Day 1 (e.g., arriving at *Gare de Lyon*)? Open **Day 1 -> Day Overrides** and customize only Day 1's morning start — your global hotel Base stays intact for Days 2–4.
3. **Focus on a specific area (optional)**: on the **Map**, click **Lasso** (freehand drag) or **Polygon** (click vertices) around a neighborhood (e.g., *Le Marais + Latin Quarter*) to replan strictly inside that perimeter.
4. **Prioritize Must-sees**: click a favorite museum or restaurant pin on the Map -> click **Must-see** -> confirm the inline prompt to re-optimize the itinerary around it.

### Example 3 · Fine-Tuning a Day & Swapping Stops
1. In **Itinerary**, select a day (e.g., **Day 2**).
2. Click **Verify opening hours** to check live opening times via Google Places and catch closed days (e.g., museums closed on Mondays/Tuesdays).
3. Click the **Swap / Alternative** button on any stop to replace it from:
   - **Smart Proposals** (nearby saved places that fit the time slot),
   - **Saved Places Search** (any place in your library), or
   - **Google Maps Search** (discover a new venue and optionally save it to one of your lists).
4. Use the arrow buttons or **Move to Day** menu to shift a stop — if the move causes an opening-hours or meal-window clash, the app warns you before confirming.

### Example 4 · Finding Unvisited Gems & Saving New Places on the Map
1. Switch to **Map** and click **Unvisited only** in the top toolbar to hide scheduled routes and view only the saved places not yet included in any day.
2. Want to discover something nearby that isn't in your lists yet? Click **Maps POIs: Hidden** to switch it to **Maps POIs: Visible**, then click any native café, museum, or shop icon on the map to save it directly into your personal lists.
3. Click **Other saved: Visible / Hidden** whenever you want a distraction-free view showing only the active day's numbered stops and transit lines.

### Example 5 · Saving Snapshots, Calendar Export & Transferring Devices
- **Save a trip version**: in **Itinerary**, click **Save** to store a snapshot of the full trip or a single day in your local library (great for comparing "Relaxed" vs "Packed" versions).
- **Add to your phone calendar**: click **Export .ics** to download a calendar file with arrival/departure times, addresses, and Google Maps links.
- **Move to another browser or laptop**: go to **Lists & Places -> Step 3 (Backup & Restore)** -> **Export Backup (.json)**, then restore that file on the other device.

---

## Installation & Setup Guide

### Required Google Cloud APIs
Before running the app (in Google AI Studio or locally), create or select a Google Cloud project with billing enabled and activate these **3 APIs** in [Google Cloud Console -> API Library](https://console.cloud.google.com/apis/library):

1. **Maps JavaScript API** — interactive map, custom markers, polylines, and lasso/polygon overlays.
2. **Places API (New)** — destination autocomplete, live opening hours enrichment, CSV geocoding, native POI details, and stop alternative search.
3. **Routes API** — real walking, public transit, taxi, and driving polylines & schedules *(if daily quota is reached, public transit automatically falls back to open-data Transitous)*.

> **Recommended API Key Security**: In Google Cloud Console -> *Credentials*, restrict your browser key by **API** (only the 3 APIs above), restrict **HTTP referrers** (e.g., `http://localhost:3000/*` for local use, or your deployed URL), and configure daily quota caps / billing budget alerts.

---

### Option 1 · Google AI Studio (Recommended)
1. Import this repository into **Google AI Studio**.
2. Open **Secrets** in AI Studio and add:
   - `VITE_GOOGLE_MAPS_API_KEY` = your Google Maps Platform API key.
3. Start the preview — AI Studio installs dependencies and runs the Express + Vite server on port `3000`.
4. The app opens directly on **Lists & Places** ready for your Takeout archive or shared Google Maps list links.

---

### Option 2 · Local Development
#### Prerequisites
- **Node.js 22+** *(recommended — supports both `npm run dev` and `npm start`; Node.js `20.19+` also works with `npm run dev`)*.
- **npm 10+** (bundled with Node.js).
- A **Google Maps Platform API key** with the 3 APIs above enabled.

#### Install & Run
```bash
git clone <repository-url>
cd google-maps-trips-planner-public
npm install
cp .env.example .env
```

Edit `.env` and paste your Google Maps API key:
```dotenv
VITE_GOOGLE_MAPS_API_KEY="YOUR_GOOGLE_MAPS_API_KEY"
```

Start the full-stack development server (Express API backend + Vite frontend middleware on port `3000`):
```bash
npm run dev
```

Open **`http://localhost:3000`** in your browser. *(To use a different port, set `PORT=3001 npm run dev`.)*

---

### Option 3 · Local Production Build & Server
Because the app includes an Express backend (`server.ts`) for live shared-list syncing (`/api/import-maps-list`, `/api/sync-maps-lists`), deterministic booking checks (`/api/verify-booking`), and Transitous transit fallback (`/api/transit-route`), **always serve production builds through `server.ts`** rather than `npm run preview` alone:

```bash
npm run build
# On Node.js 22.18+ (native TypeScript execution):
npm start

# On Node.js 20.19 – 22.17:
NODE_ENV=production npx tsx server.ts
```

Then open **`http://localhost:3000`**.

#### Quick Troubleshooting
- **Map does not load or shows `RefererNotAllowedMapError`**: verify `VITE_GOOGLE_MAPS_API_KEY` is set in `.env` (restart `npm run dev` after editing `.env`) and allow `http://localhost:3000/*` in your Google Cloud key's HTTP referrer restrictions.
- **Shared list sync fails in production preview**: make sure you started the server with `npm start` or `npm run dev` (which run `server.ts`), not `vite preview`.
- **Google Routes API quota reached**: a non-blocking banner informs you while public transit routes automatically switch to open-data **Transitous** (GTFS/OSM) until your Google quota resets.
- **Imported Takeout `.csv` places don't appear on the map**: Takeout CSV files omit GPS coordinates — click **Locate places now** in **Lists & Places -> Step 2** to geocode them.

---

## Available Scripts

```bash
npm run dev    # Start Express + Vite dev server on http://localhost:3000
npm run build  # Build production frontend bundle into dist/
npm start      # Serve built dist/ + Express /api/* backend (Node.js 22.18+)
npm run lint   # TypeScript type-check (tsc --noEmit)
npm test       # Run Vitest unit test suite
```

---

## Release Notes / Changelog

### 2026-12-26 — Lodging & Stay Base Workflow, Hybrid Transit Engine, and Map Visibility Suite
*Changes since the `2026-12-10` public release:*

- **Hybrid Public Transit Routing (Google Routes + Transitous Fallback)**
  - Added `/api/transit-route` backend integration and open-data GTFS/OSM route parser (`transitousParser`) so public transit routes remain available with real line numbers, stops, and schedules even when Google Routes API hits daily quota or lacks transit coverage.
  - Added unified `TransitModeBadge` pills (`M`, `B`, `T`, `X`, `A`, `V`, Walk) with official transit line colors and detailed `ItineraryLegConnector` cards on both the Map and Itinerary timeline, plus click-to-inspect segments and manual retry.
- **Smart Lodging / Hotel Auto-Classification & 1-Click Stay Base**
  - Shared lists named `Hotel`, `Alloggi`, `Airbnb`, `B&B`, `Accommodation`, `Stays`, etc. now automatically classify saved items as **Lodging / Hotel** (teal bed pin), including street-address stays whose road name contains monument keywords, with automatic non-destructive migration for existing catalogs.
  - Added anti-false-positive guards and cleanup migration so places in food, bakery, wine, or shopping lists (or dining/bakery titles containing words like `relais` or `locanda`) are never misclassified as lodging.
  - Added **Set as Stay Base** directly in **Lists & Places** and **Map InfoWindows** (updating the global Stay Base while preserving per-day overrides and excluding the Base from sightseeing pools).
- **Map Exploration, Focus & Visibility Improvements**
  - Added **Other saved: Visible / Hidden** and **Unvisited only** (with live count) visibility toggles on the Map toolbar.
  - Added **Maps POIs: Visible / Hidden** toggle with click-to-save discovery of native Google Maps POIs directly into your lists.
  - Added persistent per-destination **Map Camera** restoration when switching tabs.
  - Fixed **Show on map** camera focusing with synchronous toolbar-cleared centering so pins and popups never clip beneath the top toolbar.
  - Elevated lodging pin `zIndex` so hotel markers remain clearly visible above dense neighborhood pins, and upgraded active lodging `Base` pins with a teal bed accent and direct link to the saved place card.
- **Itinerary Editing, Search & Must-See Ergonomics**
  - Added **Global Itinerary Search** across all days and 1-click **Jump to Day** from Map InfoWindows.
  - Added inline 2-step **Must-see** optimization directly inside Map place popups.
  - Hardened manual stop reordering and cross-day moves with automatic schedule recalculation and opening-hours / meal-window conflict confirmation dialogs.
- **Localization, Security & Configuration**
  - Completed full Italian / English parity across transit labels, booking notices, map controls, and error codes, backed by expanded automated Vitest coverage.
  - Added project-specific `SECURITY.md`, optional `VITE_GOOGLE_MAPS_MAP_ID` & `TRANSITOUS_USER_AGENT` environment configuration, and hardened public privacy/tooling hygiene.

### 2026-12-10 — Initial Public Release
- Clean zero-state release of **Google Maps Trips Planner** with local-first IndexedDB storage, Google Takeout + live shared Google Maps list import, interactive map with Lasso/Polygon area selection, multi-day group itinerary optimizer, opening hours enrichment, booking checks, saved trip/day library, JSON workspace backup/restore, and `.ics` calendar export.
