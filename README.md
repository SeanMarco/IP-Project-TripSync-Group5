# TripSync

TripSync is a travel planning platform that makes organizing trips easier. Users plan their trips, build a day-by-day itinerary with where to stay, get directions between stops, find places to visit at their destination, and keep everything in one place.

**Group name:** FAKNAAN DEVS
**Subject:** Integrative Programming

**Group members**
- Sean Marco D. Barcenilla
- Jaden Charles A. Dacanay
- Joseff Vin Leo P. Paclibar
- Enrique Ray Rodriguez

## Features

Pages, in order: **Overview → Trips → Itinerary → Where to Go → Saved**. They all use the same trip: pick a trip once and every page opens on it.

| Page | What it does |
|---|---|
| Login / Sign up | Supabase accounts, email verification code, remember me, forgot and reset password, dark mode |
| Overview | Upcoming, ongoing, completed and total trips, coming-up activities, recently saved places, map and weather for the next trip, checklist, Plan trip |
| Trips | Create, edit, delete and restore trips with notes, search, sort, Planning / Ongoing / Completed filters, **Plan →** to continue in Itinerary |
| Itinerary | Stays (hotel name with auto-search, address, dates); day-by-day view with the stay for each night and check-out → check-in days; activities with times, notes and reordering; a timeline view; 🗺 Directions from one stop to the next |
| Where to Go | 18 kinds of places (landmarks, attractions, museums, restaurants, cafés, bars, hotels, malls, markets, parks, beaches, nature, churches, entertainment, spas, activities, essentials, transport) near your stay, your location or the city center; search; save; ＋ Itinerary asks which trip and which day |
| Saved | Places, restaurants, attractions, hotels, destinations and travel ideas; filter, search, remove, and add to a trip on a chosen day |

### Trip rules

- A trip's status comes from its dates: **Planning** before it starts, **Ongoing** while it's happening, **Completed** after it ends.
- New trips can't start in the past. Trips that already started can still be edited.
- Your trips can't overlap. The browser and the database both check this.
- A trip can be up to 60 days long.
- If you shorten a trip, plans outside the new dates are never deleted. You get a warning, and they show up as "Outside trip dates" so you can move them. Stays have to be moved first.

### Stays and directions

- **Stays:** check-in counts as a night, check-out doesn't. A stay from June 10 to June 12 covers the nights of June 10 and 11. Check-out can be the day after the trip ends. Stays can't overlap, and nights without a stay get a warning.
- **Directions:** each day's stops are, in order, where you woke up, every activity with a place or address, and where you sleep that night. 🗺 Directions on a day shows them as numbered pins with each leg (1 → 2, 2 → 3…); 🗺 on an activity opens the leg that ends there, and 🗺 on a hotel-change day goes from the old hotel to the new one. Places without saved coordinates are looked up once and saved.
- **Routes:** walking, cycling and driving routes come from OpenStreetMap routing (walking is picked when the stops are under 1.5 km apart). Public transport opens in Google Maps. Times and distances are labelled as estimates.
- Activities with times can't be reordered out of time order; change the time instead.

## Tech stack

- HTML, CSS and JavaScript (no framework)
- Supabase: authentication, PostgreSQL database with row level security, Edge Functions
- Leaflet + OpenFreeMap for maps

## APIs used

| API | Used for | Key needed |
|---|---|---|
| Google Gemini (through a Supabase Edge Function) | Trip name and tagline suggestions | Yes, stored as a Supabase secret |
| Groq (through a Supabase Edge Function) | AI destination picks on Overview | Yes, stored as a Supabase secret |
| Open-Meteo | Finding places on the map, weather forecast | No |
| Wikipedia | Cover photos, descriptions, nearby places | No |
| Countries GraphQL | Flag, capital, currency, languages | No |
| Frankfurter | Exchange rates | No |
| Nager.Date | Public holidays during a trip | No |
| OpenStreetMap Nominatim | Searching for your hotel | No |
| OpenFreeMap | Map tiles with English labels | No |

## Setup

### 1. Database

In Supabase, open **SQL Editor** and run, in this order:

1. `supabase/schema.sql` (only needed for a brand-new project)
2. `supabase/migrations/20261125_audit_fixes.sql`
3. `supabase/migrations/20261125b_trip_workflow.sql`

The second migration adds the `accommodations` table, activity order/notes/coordinates, trip notes and saved-item categories, each with row level security. (It also creates `transport_segments` and expense links from an earlier version; the app no longer uses them, and nothing in them is deleted.) Both migrations are safe to run more than once and keeps all existing trips, plans, expenses and saved places. It:

- switches trip status to planning / ongoing / completed (the old value is kept in `legacy_status`)
- makes the database reject past start dates, overlapping trips and blank names
- stops plans, checklist items and expenses from being attached to someone else's trip
- adds indexes and a few checks for new data

If it prints `saved_places has duplicates`, remove the extra copies on the Saved page and run it again.

### 2. Supabase connection

Put your project URL and publishable key in `supabase/supabase-config.js`. Never put a service role or secret key in browser code.

### 3. Authentication settings

- **Authentication → Sign In / Providers → Email:** turn on **Confirm email**.
- **Authentication → Emails → Confirm signup:** the email must contain the code. Use a template like:
  ```html
  <h2>Confirm your TripSync account</h2>
  <p>Your verification code is:</p>
  <h1>{{ .Token }}</h1>
  ```
- **Authentication → URL Configuration:** set **Site URL** to where the app is hosted and add these to **Redirect URLs**:
  - `http://127.0.0.1:5500/**` and `http://localhost:5500/**` for local work
  - your hosted address, for example `https://<user>.github.io/<repo>/**`
- Google, Facebook and Apple buttons are hidden until you set up the provider in Supabase **and** add it to `OAUTH_PROVIDERS` in `supabase/supabase-config.js`, for example `["google"]`.

### 4. AI suggestions

Trip name and tagline suggestions use Gemini. Deploy the Edge Function in `supabase/functions/suggest-trip-name` and add the secret `GEMINI_API_KEY` under **Edge Functions → Secrets**. You can set `GEMINI_MODEL` to choose the model.

```
supabase functions deploy suggest-trip-name
```

Overview's **For you** destination picks use Groq. Add `GROQ_API_KEY` under **Edge Functions → Secrets**, then deploy:

```
supabase functions deploy suggest-destinations
```

The function uses `openai/gpt-oss-120b` and falls back to `openai/gpt-oss-20b`. Set `GROQ_MODEL` to override the primary model.

### 5. More places in Where to Go (free)

Where to Go uses OpenStreetMap, Wikipedia and Wikidata with no setup. For many more tourist spots, add two free keys (no credit card):

- OpenTripMap: sign up at https://dev.opentripmap.org (free plan: 5,000 requests a day, non-commercial)
- Geoapify: sign up at https://myprojects.geoapify.com (free plan: 3,000 requests a day)

Add them as Edge Function secrets `OPENTRIPMAP_KEY` and `GEOAPIFY_KEY`, then deploy:

```
supabase secrets set OPENTRIPMAP_KEY=your-key GEOAPIFY_KEY=your-key
supabase functions deploy find-places
```

The keys stay on the server. Without them, Where to Go still works with the other sources.

### 6. Run it

```
npm install
npm start
```

Then open `http://localhost:5500/index/index.html`. The VS Code Live Server extension also works.

`npm run check` checks every script for syntax errors.

## Design

- One logo everywhere: `assets/logo-mark.svg` (also the browser-tab icon, `assets/favicon.svg`).
- Look and layout live in `assets/theme.css`, loaded last on every page: ocean blue + coral, white rounded cards, Plus Jakarta Sans.
- Desktop has a left sidebar; tablets and phones get a top bar and a bottom tab bar. Dark mode follows the moon button.

## Folder structure

```
assets/                 logo, favicon and the shared theme
index/                  login, sign up, verification, reset password, terms and privacy
  password.js           password rules shared by sign up and reset
dashboard/              overview page
  common.js             shared helpers: session check, dates, money, toasts, expandable maps
  trip-form.js          the Plan a trip / Edit trip form used by Overview and My trips
  travel-api.js         weather, places, country, rates and holidays (with timeouts)
  trip-ai.js            ✨ Suggest and 📷 Wikipedia buttons
  trip-data.js          loads a trip's stays and activities; stay rules
  add-to-trip.js        the "which trip and which day?" picker used by Where to Go and Saved
  trips/                my trips
  itinerary/            day-by-day plans
  nearby/               where to go
  saved/                saved places
supabase/
  schema.sql            tables, columns and security policies
  migrations/           changes to run after schema.sql
  supabase-config.js    Supabase connection, remember me, sign-in providers
  functions/            Gemini and Groq Edge Functions
docs/TEST-PLAN.md       manual test cases
```

## Known limitations

- Walking times on Where to Go cards are estimates from straight-line distance. Use 🗺 Directions in Itinerary for a real route.
- Ratings aren't shown: the free map data (OpenStreetMap, Wikipedia) has no reviews. Hotel stars show when OpenStreetMap has them, and most places have no photos.
- Restaurants, hotels and other categories use the public Overpass API and routes use the public routing.openstreetmap.de server. Both are free, shared and can be slow or busy; TripSync shows a message and you can still type things in yourself.
- There is no live public transport data (schedules, fares, delays). The Public transport button opens Google Maps.
- Address lookups use the free Nominatim server (about 1 request a second), so the first time you open a day with many new places it takes a moment.
- Exchange rates and holidays come from free APIs and can be a day behind.
- The AI rate limit (10 suggestions a minute per user) is kept in the Edge Function's memory, so it resets when the function restarts.
- Deleting your whole account has to be done by the team in Supabase.
