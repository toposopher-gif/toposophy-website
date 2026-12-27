# Visitor Pressure Planner

A static web page that shows which days of 2027 are likely to be crowded in 13 European destinations. It uses Eurostat overnight stays, school and public holidays in each destination's source markets, and events the user adds.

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

- `model.js`: the forecast. `npm test` checks it.
- `app.js`, `index.html`, `style.css`: the page.
- `scripts/build-data.mjs`: fetches and combines the open data.

- `data/events.json`: published events, conferences and exhibitions, with a source for each date. `tentative` means the date comes from a listing site or could not be confirmed. `known` is a published attendance figure, shown as a hint and never added to the score. `data/school-extra.json`: school breaks that the open sources lack. Both were collected by hand for 2027 and need redoing each year.

## Ticketmaster (not connected yet)

`npm run tickets` fetches ticketed events near each destination into `data/ticketmaster.json`. It needs `TICKETMASTER_API_KEY` and, behind a proxy, `NODE_USE_ENV_PROXY=1`. The file is git-ignored because Ticketmaster's terms allow caching only for reasonable periods. The app does not read it yet.

## How far to trust it

The holiday (+20%) and weekend (+15%) uplifts are judgements. Two checks were run in December 2026:

- **Daily airport arrivals, 2023–2025 (Eurocontrol), 12 destinations.** The holiday effect ranged from about 0% to 20%, and was negative for Copenhagen and Vienna. There was no clear weekend effect. Flight counts miss road, rail and how full planes are. The flight data is not included here because Eurocontrol's website terms restrict redistribution.
- **Venice's 72 access-fee days for 2027.** The planner ranks a fee day above another day in the same month 87% of the time. Chance would give 50%. Most fee days are weekends, so this mainly tests the weekend pattern.

The forecast has not been compared with real daily visitor counts.

## Parts of the city

`npm run areas` writes `data/areas.json`: up to 12 walkable areas per destination, ranked half by well-known sights (Wikidata) and half by short-term rental reviews in the last 12 months (Inside Airbnb, CC BY 4.0, credit required). Hotels, shopping and nightlife are missing. The planner works without the file.

# Global Disruption Monitor

A separate tool in `monitor/`. It collects public feeds on travel advice, disease outbreaks, European weather, US airports, natural hazards, software flaws used in attacks, internet outages and cloud incidents, and shows which reports are independently confirmed.

- `npm run monitor` reads all 22 sources once and writes `monitor/data/monitor.json`. A scheduled Claude task runs this every 6 hours and updates the private preview. It does not commit the data, so the copy in this repository goes out of date.
- `monitor/rules.js` and `monitor/travel-rules.js` hold the matching and grading rules, tested in `test/`.
- Serve the repository root and open `/monitor/`.
- Check each source's reuse terms before publishing or selling this.
