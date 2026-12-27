# Google Maps Trips Planner

Plan realistic multi-day itineraries directly from your own **Google Maps saved places** — with interactive map exploration (left-click leg highlighting & auto-centering, right-click horizontal action popups), lasso/polygon area planning, lodging & Stay Base management, fixed/locked stops & full-day locks, neighborhood & seasonal daylight-aware optimization, group voting & Must-see priorities, hybrid live transit routing (Google Routes API + open-data Transitous fallback), opening hours & booking verification, customizable **Summary Table** with full CSV export, and `.ics` calendar export.

Pianifica itinerari multi-giorno realistici direttamente dai tuoi **luoghi salvati su Google Maps** — con mappa interattiva (clic sinistro per evidenziare e centrare tratte, clic destro per popup orizzontali senza scorrimento), selezione area a lazo/poligono, gestione alloggi e Base del soggiorno, tappe fissate e blocco giornata/durata, ottimizzazione per quartiere e luce stagionale, voti e Must-see di gruppo, percorsi reali ibridi (Google Routes API + fallback open-data Transitous), verifica orari e prenotazioni, **Tabella riepilogativa** personalizzabile con esportazione CSV completa ed esportazione calendario `.ics`.

---

## Key Features

- **100% Local-First & Private**: Starts empty (`0` lists, `0` places). All lists, itineraries, group presets, table column preferences, and votes stay in your browser (`IndexedDB`) — no external database or account required.
- **Dual Import Engine (Google Takeout + Live Shared Lists)**: Upload Google Takeout `.zip` / `.json` / `.geojson` / `.csv` archives and/or link shared Google Maps list URLs (`https://maps.app.goo.gl/...`) for 1-click live refresh and multi-list deduplication.
- **Smart Lodging Detection & 1-Click Stay Base**: Lists named `Hotel`, `Alloggi`, `Airbnb`, `B&B`, `Accommodation`, `Stays`, etc. automatically classify entries as Lodging (teal bed pin) without misclassifying food/shop lists. Select any place from **Map** or **Lists & Places** as your global **Stay Base** while preserving per-day exceptions.
- **Interactive Map with Left-Click Leg Focus & Right-Click Horizontal Popups**: Switch destinations globally, plan from the visible viewport, draw **Lasso** or **Polygon** sub-areas, toggle native Google Maps POIs to discover & save (or directly add to the active day) new places, hide non-itinerary pins or filter **Unvisited only**, and keep your exact camera position when switching tabs. **Left-click** any route leg, transport badge, or stop number to highlight and auto-center the full leg; **right-click** anywhere to open wide, zero-scroll horizontal action popups.
- **Neighborhood & Seasonal Daylight-Aware Multi-Day Optimizer**: Builds realistic daily schedules that favor nearby stops within the same district (especially in Walk-only mode), schedule parks, gardens, and scenic viewpoints during optimal seasonal daylight windows, and respect verified opening hours, global-first category targets & meal windows, daily anchors, per-day collapsible overrides, and synchronized group Must-see priorities.
- **Fixed Stops (`Lock`), Full-Day Locks & 15-Minute Duration Locks**: Lock any saved place to an exact day, start time, and visit duration (in 15-minute increments) with selective re-optimization when moving across days; lock an entire day against all automated or manual changes; lock individual stop durations independently while still letting the optimizer rearrange schedules; and insert stops between any two stops or at the end of a day.
- **Hybrid Real Transit & Routing Engine**: Computes real walking, metro, bus, tram, train/RER, taxi, and car legs via **Google Routes API** with automatic **Transitous (GTFS / OpenStreetMap)** open-data fallback for public transit whenever Google Routes hits quota limits or lacks transit coverage.
- **Summary Table (`Tabella`), Calendar `.ics` & Workspace Backups**: Review the entire multi-day itinerary in a vertically scrolling summary table with persistent column visibility toggles, export a complete `.csv` (always including all columns) for Excel or Google Sheets, export `.ics` calendar files, save reusable trip/day snapshots, and transfer everything via full JSON backups.
- **Full Bilingual Interface (IT / EN)**: Instant language toggle covering the entire workspace, transit labels, booking status badges, table headers, and error notices.

---

## Complete Feature Directory

### 1. Lists & Places (`Liste & Luoghi`)
- **Google Takeout Import**: Direct `.zip` archive extraction in-browser plus multi-file `.json`, `.geojson`, and `.csv` upload.
- **Live Shared Google Maps Lists**: Link public/shared Google Maps list URLs, enable/disable lists individually, remove lists cleanly (with automatic orphan stop pruning), and re-sync all linked lists on demand.
- **Multi-List Deduplication & Smart Role Classification**: Automatically merges places appearing in multiple lists, preserves votes/enrichments across re-syncs, classifies `Attraction`, `Food`, `Lodging`, `Logistics`, and `Utility`, prevents food/bakery/wine/shop false positives, and always respects manual role overrides.
- **CSV Coordinate Geocoding**: Resolve coordinate-less Takeout CSV rows in batches via Google Places API (New).
- **On-Demand Places Enrichment**: Fetch live ratings, price levels, websites, vegetarian info, and structured weekly opening hours for places in the active area.
- **Catalog Filtering & Actions**: Switch between **Active Area** and **Worldwide Library**, filter by list, role, multi-list overlap (`2+ lists`), Must-see status, or text search; change roles, vote Must-see/Skip, **Lock (`Fissa`)** any saved place to a specific day & time, locate any place on the Map, or set it directly as **Global Stay Base**.
- **Full Workspace Backup & Restore**: Export and import a complete `.json` snapshot containing all lists, places, itineraries, saved trips/days, travel groups, and booking cache.

### 2. Interactive Map (`Mappa`)
- **High-Performance Viewport Clustering**: Smooth 60fps rendering even with thousands of worldwide saved places, automatically switching to individual color-coded category pins on zoom.
- **Destination Selector & Sub-Area Planning**: Search any city, island, region, or country worldwide, click **Plan from visible area**, or draw custom **Freehand Lasso** / **Click Polygon** perimeters.
- **Map Visibility Toggles**:
  - **Maps POIs: Visible / Hidden**: Toggle native Google Maps POIs, left-click to highlight/center them, or right-click any native POI on the map to fetch its details, save it into your lists, or save and add it directly to the active itinerary day.
  - **Other saved: Visible / Hidden**: Hide saved places outside the currently selected itinerary day.
  - **Unvisited only**: Hide itinerary routes and show exclusively your Saved Places not touched on any trip day (with live count).
- **Left-Click Highlight & Auto-Center**:
  - Left-clicking any segment of a route polyline or transport badge highlights the **entire leg** between those two stops (dimming other legs) and smoothly fits/centers the map camera onto it.
  - Left-clicking a numbered itinerary stop marker (or return/break anchor) highlights and auto-centers the **incoming leg** from the preceding stop.
  - Left-clicking any non-itinerary saved pin or native POI highlights and centers that point without opening a popup; press `Esc`, click empty map space, or click **Clear highlight** in the legend bar to reset.
- **Right-Click Zero-Scroll Horizontal Popups**:
  - Right-click any numbered stop, saved place pin, Stay Base anchor, route leg/badge, or native POI to open a wide, horizontal 2-column popup with all details and actions visible at once without internal scrolling.
  - From place popups you can inspect list memberships, ratings, opening hours, and itinerary slot; change role; vote Must-see/Skip (with inline 2-step optimization); **Lock (`Fissa`)** to a chosen day & time; **Add to active day** (with confirmation before moving a place already in another day); jump straight to the itinerary day; or click **Set as Stay Base**.
- **Persistent Camera & Toolbar-Cleared Focus**: Remembers your exact center and zoom per destination across tab switches, and centers focused places cleanly below the floating top toolbar.

### 3. Multi-Day Itinerary Planner (`Itinerario`)
- **Global-First Trip Criteria**: Configure trip dates, daily time windows, **Included Lists**, flexible transport modes (`Walk`, `Metro / Bus`, `Taxi / Uber`, `Train`, `Rental Car`, `Private Car`, `Flight` — selecting `Walk` + `Metro / Bus` directly creates a hybrid mix), global **Category Counters** (Museums, Monuments, Restaurants, Cafes, Bars, Shops, Parks) and **Meal Windows** (Breakfast, Lunch, Aperitivo, Dinner), plus overall travel pace.
- **Daily Anchors (Base, Start, Midday Break, Return)**: Set a global Stay Base (from Saved Places, Google Places search, or clicking directly on the map) inherited by all days, with optional per-day anchor overrides and midday return breaks.
- **Collapsible Per-Day Overrides (`+` / `-`) with Clear Inheritance**: Each day inherits global pace presets, routing modes, anchors, category counters, and meal windows with visible active summaries; all four day-override sections start collapsed with prominent square `+` / `-` toggles and 1-click **Inherit global** reset whenever customized.
- **Neighborhood & Seasonal Daylight Optimization**: Favors stops in the same neighborhood (especially when walking only) and prioritizes parks, gardens, and scenic outdoor stops during optimal seasonal daylight hours.
- **Full-Day Lock, Fixed Stops & Duration Locks**:
  - **Lock Day**: Protect any day from both automatic optimizations and manual modifications until unlocked.
  - **Lock Stop (`Fissa`)**: Pin a stop to a specific date, start time, and 15-minute duration; when moving a stop across days while locking it, choose directly inside the modal which affected days (both, destination only, source only, or neither) to re-optimize.
  - **Duration Lock**: Adjust any stop's duration in 15-minute steps and lock/unlock the duration independently so re-optimizations keep your chosen visit length.
- **Interactive Timeline Editing**:
  - High-contrast stop cards with clearly separated transit connectors, logically grouped action bars (`Lock · Day · Duration` and `Must-see · Swap · Trash`), and a compact horizontal **Booking Status** row.
  - Insert a stop **between any two consecutive stops** (`Insert a stop between these two`) or at the end of the day.
  - Reorder stops within a day or move stops across days with automatic timing recalculation and a centered conflict confirmation dialog offering a direct **Go to Day** jump option.
  - **Stop Alternative Finder**: Replace or insert stops using smart nearby proposals, a search across your own Saved Places, or a live Google Maps Places search (with option to save the new place to your lists).
- **Global Itinerary Search**: Search stops across all trip days by name, address, category, or list and jump directly to the matching card.
- **Live Opening Hours & Booking Checks**: Batch-verify opening hours for scheduled stops (highlighting closed-day conflicts) and check booking requirements (`Mandatory`, `Recommended`, `Not needed`, `Unknown`) with manual override support.
- **Saved Library & Calendar Export**: Save, rename, reload, export, and import full multi-day trips or individual days as `.json`, and export the itinerary as an `.ics` file for Google Calendar, Apple Calendar, or Outlook.

### 4. Summary Table & CSV Export (`Tabella`)
- **Complete Multi-Day Overview**: Vertically scrolling summary table showing Day, Date, Stop #, Time Slot, Duration, Duration Lock, Fixed Status, Place Name, Neighborhood, Category, List, Must-see, Booking Status, Transport Mode, Transit Time, Address, and Notes.
- **Persistent Column Chooser**: Toggle any subset of columns on or off; your column selection automatically persists across tab switches until a full workspace reset.
- **Full CSV Export**: Download a clean `.csv` file ready for Excel, Google Sheets, or Numbers — always exporting **all complete columns**, even those currently hidden in the on-screen view.

### 5. Travel Group (`Gruppo`)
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
2. **Set your Stay Base**: open **Lists & Places** (filter by your `Hotel` list) or **right-click** your hotel's teal bed pin on the **Map**, then click **Set as Stay Base**.
   - The app immediately sets it as your global morning start and evening return across all days and switches you to the **Itinerary** tab.
   - Need a different departure point on Day 1 (e.g., arriving at *Gare de Lyon*)? Open **Day 1**, click **`+`** next to **Start / Break / Return Anchors**, and customize only Day 1's morning start — your global hotel Base stays intact for Days 2–4.
3. **Tune Global Categories & Meals**: in the **Global** panel adjust your default daily counts (Museums, Monuments, Restaurants, Parks, etc.) and meal windows — every day automatically inherits them and shows the active summary even while collapsed.
4. **Focus on a specific area (optional)**: on the **Map**, click **Lasso** (freehand drag) or **Polygon** (click vertices) around a neighborhood (e.g., *Le Marais + Latin Quarter*) to replan strictly inside that perimeter.
5. **Prioritize Must-sees or Lock Timed Tickets**: **right-click** a favorite museum or restaurant pin on the Map -> click **Must-see** (confirm the inline prompt to re-optimize) or click **Lock (`Fissa`)** to pin an exact date, entry time, and duration.

### Example 3 · Fine-Tuning a Day, Locking Schedules & Swapping Stops
1. In **Itinerary**, select a day (e.g., **Day 2**).
2. Click **Verify opening hours** to check live opening times via Google Places and catch closed days (e.g., museums closed on Mondays/Tuesdays).
3. Need to add a stop between Stop #2 and Stop #3? Click **Insert a stop between these two** on the connector between them, or click **Swap / Alternative** on any stop to replace it from Smart Proposals, Saved Places Search, or live Google Maps Search.
4. Adjust any stop's duration in 15-minute increments and click the duration lock icon to preserve that visit length during future optimizations. Once a day is finalized, click **Lock Day** to freeze it completely.
5. Use drag-and-drop or the **Day** selector to move a stop — if the move causes an opening-hours or meal-window clash, a centered dialog warns you before confirming and lets you jump directly to the destination day.

### Example 4 · Inspecting Routes, Unvisited Gems & Adding Places on the Map
1. **Inspect any leg**: in **Map**, **left-click** any piece of a route line, a transport badge, or a numbered stop marker to highlight and auto-center the entire leg between those two stops. **Right-click** the same leg or stop at any time to open its full horizontal popup.
2. **Find unvisited gems**: click **Unvisited only** in the top toolbar to hide scheduled routes and view only the saved places not yet included in any day.
3. **Add a saved place or native POI directly to the active day**: **right-click** any non-itinerary saved pin (or toggle **Maps POIs: Visible** and **right-click** any café, museum, or shop icon on the map) and click **Add to Day** — the app saves the POI if needed and automatically re-optimizes the day (asking confirmation first if the place was already scheduled on another day).

### Example 5 · Summary Table, CSV/Calendar Export & Transferring Devices
- **Review & export as spreadsheet**: open the **Table (`Tabella`)** tab, customize which columns you want visible on screen, and click **Export CSV** to download a complete spreadsheet (all columns included) ready for Excel or Google Sheets.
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

### 2026-12-27 — Fixed Stops, Summary Table & CSV Export, Neighborhood & Daylight Optimization, Collapsible Global-First Controls, and Right-Click Map UX
*Changes since the `2026-12-26` public release:*

- **Unified Fixed Stops (`Lock` / `Fissa`) Across Map, Lists & Itinerary**
  - Standardized the action label to **Lock** (`Fissa`) everywhere and introduced a unified **Lock Stop modal** (`FixedStopModal`) allowing selection of exact date, start time, dwell duration, and optional booking notes across Map, Lists & Places, and Itinerary.
  - Locking a place onto a different day than its current itinerary slot moves it automatically and lets you choose directly inside the modal whether to re-optimize both affected days, only the source day, only the destination day, or neither.
  - Added an inline guard informing users to save native Map POIs to a list before locking them, plus overlap and out-of-range fixed-stop safeguards.
  - Upgraded itinerary cross-day move conflict alerts to a centered modal directly in view with an optional **Go to Day** jump action.
- **New Summary Table View (`Tabella`) & Full CSV Export**
  - Added a dedicated vertically scrolling **Table** tab summarizing every scheduled stop, time slot, duration, lock state, neighborhood, category, booking status, and transit leg across all trip days.
  - Added a persistent column-visibility selector (preserved across tab switches until full reset) and 1-click **CSV Export** that always includes all complete columns for Excel or Google Sheets.
- **Neighborhood Affinity & Seasonal Daylight-Aware Optimizer**
  - Added district/neighborhood clustering so daily route optimization favors stops in the same neighborhood (especially in Walk-only mode) while respecting verified opening and closing hours.
  - Added latitude- and season-aware daylight scoring for parks, gardens, viewpoints, and outdoor attractions so open-air visits are scheduled during optimal natural light windows.
- **Full-Day Locks, 15-Minute Duration Locks, Between-Stop Insertion & Card Readability**
  - Added **Lock / Unlock Day** in Itinerary to freeze an entire day against both automatic re-optimizations and manual edits.
  - Enforced 15-minute visit duration increments everywhere and added per-stop **Duration Lock** so the optimizer preserves your chosen duration even when adjusting schedules.
  - Added **Insert a stop between these two** (`Inserisci una tappa tra queste due`) on every inter-stop connector alongside end-of-day insertion.
  - Improved itinerary scrolling clarity with higher-contrast stop cards, cleanly separated transit connectors, logically grouped stop controls (`Lock · Day · Duration` and `Must-see · Swap · Trash`), a compact horizontal **Booking Status** row, and removal of the duplicate Lock button inside Booking Status.
- **Global-First Category Counters & Meal Windows + Collapsible `+/-` Day Overrides**
  - Promoted the 7 daily category counters and 4 meal window toggles to the **Global** trip settings panel (open by default) with transparent inheritance into every day.
  - Wrapped per-day **Day Pace Preset**, **Routing Mode**, **Start / Break / Return Anchors**, and **Categories & Meal Windows** inside consistent **collapsed-by-default** sections featuring prominent square **`+` / `-`** toggle buttons, inline active inherited-vs-customized summaries, and per-section **Inherit global** reset controls.
  - Removed the redundant `Walk + Metro Mix` routing button (selecting `Walk` + `Metro / Bus` produces that mix directly) and removed the redundant `List Strategy` section from the Global bar, leaving only **Included Lists**.
- **Map Add-to-Day, Zero-Scroll Horizontal Popups & Left-Click Highlight vs Right-Click Popups**
  - Added **Add to Day** directly inside Map popups for non-itinerary saved places and native Google Maps POIs (auto-saving new POIs into the chosen list, optimizing the target day and neighboring stops, and prompting before moving a place already scheduled on another day).
  - Redesigned all 4 Map InfoWindow popups (Saved Place, New POI, Route Segment, Stay Base/Anchor) into wide, 2-column horizontal layouts eliminating internal scrollbars.
  - Switched all Map popups to **right-click** everywhere, while **left-click** highlights and automatically centers the map camera on the full route leg (clicking any route line piece, transport badge, or numbered stop marker's incoming leg) or highlights/centers non-itinerary pins and POIs, with `Esc`, empty-map click, or the legend bar button to clear.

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
