# Grade check

Upload the design surface and the latest drone scan as one grid. Grade check shows where the ground is off, lot by lot, how much dirt has to move, and which lots are ready for the next trade. An agent turns that into the crew week and a message for the superintendent.

Built for land developers and homebuilders who fly sites and still compare plans to scans by hand. The sample site is invented.

## What you get

- A heat map of scan minus design with lot outlines, and a live cross-section you can move by clicking.
- Lots ready, cut and fill in cubic yards beyond tolerance, and net export. The tolerance and the ready threshold are sliders; everything recomputes.
- A status for every lot: Ready, Fine grade, Cut, Fill, Cut and fill, Not scanned.
- An agent (optional) that reads the lots with tools, orders the crew's work, answers a question, and writes the message. The server writes every lot name and quantity from the data; the model only chooses the order and the reason.

## The file

CSV, TSV, semicolon or pipe delimited. One row per grid cell, in feet, square and evenly spaced:

`x, y, design, scan` and optionally `lot`. Leave `scan` blank where the drone saw nothing. Without a lot column the site is cut into equal blocks. Column names are matched loosely (`easting`, `finished grade`, `existing ground`, and so on). Up to 40,000 cells.

## Run it

```
npm test
npm start          # builds docs/ and serves http://localhost:3000
```

The page works on its own with no backend: everything except the agent runs in the browser, and the rule-based plan runs there too.

## Put it online

1. **Page**: GitHub Pages, branch `main`, folder `/docs`.
2. **Agent backend** (pick one):
   - Cloudflare: `npx wrangler deploy`, then `npx wrangler secret put GROQ_API_KEY` and `ACCESS_CODE`.
   - Render: New Blueprint from this repo (`render.yaml`), then set `GROQ_API_KEY` and `ACCESS_CODE` in its environment settings.
3. Open the page once with `?api=https://your-backend`, or paste the address into "Connect an agent backend". Or set `apiBase` in `docs/config.js`.

Keys live only in the host's secret settings. Visitors never bring keys. `ACCESS_CODE` gates the agent and the live feed, and each address is limited to `RUNS_PER_HOUR` runs.

To load a live scan, set `DATA_URL` to a CSV your pipeline writes (and `DATA_AUTH` if it needs a header), then use "Load latest scan".

## What is not proven

Volumes are scan minus design times cell area, summed beyond tolerance. They ignore swell, shrink and haul. This is a screening tool, not a survey. It has not been run on a real customer scan.
