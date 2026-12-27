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

The holiday (+40%) and weekend (+15%) uplifts are starting guesses, not measured values. The forecast has not been compared with real daily visitor counts.
