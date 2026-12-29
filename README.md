# Destination Overview

A static web app for tourism authorities. It opens on a home page with no place chosen. People pick the cities or countries they look after and get four views:

- **Overview**: current alerts there and in the visitor markets, what other governments say about travelling there, and the next 8 weeks of crowds, busy areas, events and school holidays.
- **Pressure check**: scores exposure (open data) and preparedness (15 answers), recommends actions and includes a toolkit.
- **Crowd calendar**: which days of 2027 are likely to be crowded in 13 European destinations, and where.
- **Disruptions**: the worldwide list and map.

Chosen places and added events are saved in the browser only. The crowd forecast uses Eurostat overnight stays, school and public holidays in each destination's source markets, and events the user adds.

## Run it

```bash
npm start
```

Then open http://localhost:8000. The page needs no build step, so any static host can serve it.

## Refresh the data

```bash
npm install
npm run data
```

This rewrites `data/planner.json`. For another year, use `npm run data -- 2028`. Behind a proxy, set `NODE_USE_ENV_PROXY=1`. Destinations are listed at the top of `scripts/build-data.mjs`, and corrections to source errors are in `repair()`.

## Files

- `style.css` follows the TOPOSOPHY brand guidelines (2024): black, white and silver, pomegranate and vermilion, Roboto online. The colours are variables at the top.
- `model.js`: the forecast. `npm test` checks it.
- `index.html`, `style.css`, `app.js`: the page, the place picker and the overview. `calendar.js` and `world.js` are the other two views, and `dom.js` holds shared helpers.
- `overview.js`: picks out what matters to one place. Tested in `test/overview.test.js`.
- `scripts/build-data.mjs`: fetches and combines the open data.
- `data/events.json`: published events, conferences and exhibitions, with a source for each date. `tentative` means the date comes from a listing site or could not be confirmed. `known` is a published attendance figure, shown as a hint and never added to the score. `at` links an event to `venues` in the same file; `usual` means the place comes from earlier editions, `wide` means the whole city, and `mass` marks races, parades and large open-air events. `approx` venues have hand-placed coordinates. `data/school-extra.json`: school breaks that the open sources lack. Both were collected by hand for 2027 and need redoing each year.

## Ticketmaster (not connected yet)

`npm run tickets` fetches ticketed events near each destination into `data/ticketmaster.json`. It needs `TICKETMASTER_API_KEY` and, behind a proxy, `NODE_USE_ENV_PROXY=1`. The file is git-ignored because Ticketmaster's terms allow caching only for reasonable periods. The app does not read it yet.

## How far to trust it

The holiday (+20%) and weekend (+15%) uplifts are judgements. Two checks were run in December 2026:

- **Daily airport arrivals, 2023–2025 (Eurocontrol), 12 destinations.** The holiday effect ranged from about 0% to 20%, and was negative for Copenhagen and Vienna. There was no clear weekend effect. Flight counts miss road, rail and how full planes are. The flight data is not included here because Eurocontrol's website terms restrict redistribution.
- **Venice's 72 access-fee days for 2027.** The planner ranks a fee day above another day in the same month 87% of the time. Chance would give 50%. Most fee days are weekends, so this mainly tests the weekend pattern.

The forecast has not been compared with real daily visitor counts.

## Parts of the city

`npm run areas` writes `data/areas.json`: up to 12 walkable areas per destination, ranked half by well-known sights (Wikidata) and half by short-term rental reviews in the last 12 months (Inside Airbnb, CC BY 4.0, credit required). Hotels, shopping and nightlife are missing. The planner works without the file. On a given day, places with the user's own events come first, then places with a `mass` event or a known attendance of 10,000 or more, then the usual order.

## Assessments

`assess.js` scores and ranks, `check.js` shows it. The questions, actions and toolkit are data in `data/private/`, which is git-ignored because this repository is public. The live copy is kept with the private app. Without it, the page still works and says the content is missing.

`npm run benchmarks` writes `data/benchmarks.json` from Eurostat. Exposure is the plain average of three percentiles for the destination's local area (NUTS 3), compared with all EU areas that have at least 1 million nights a year:

- overnight visitors per 100 residents in the busiest month. Monthly figures exist only for the wider region, so its seasonal pattern is assumed for the local area
- nights per square km
- short-term rental nights per resident. Some of these may also be in the other two, so they are never added together

The regional season and growth since 2019 are shown and shape the advice, but are not in the score. Day visitors are missing.

## Disruption data

`monitor/` collects public feeds on travel advice, disease outbreaks, European weather, US airports, natural hazards, software flaws used in attacks, internet outages and cloud incidents, and marks which reports are independently confirmed.

- `npm run monitor` reads all 22 sources once and writes `monitor/data/monitor.json`. `data/monitor.json` is a link to it. A scheduled Claude task runs this every 6 hours and updates the private preview. It does not commit the data, so the copy in this repository goes out of date.
- Entries carry country codes in `cc`. `advice` holds what each government says about every country.
- `monitor/rules.js` and `monitor/travel-rules.js` hold the matching and grading rules, tested in `test/`.
- Check each source's reuse terms before publishing or selling this.
