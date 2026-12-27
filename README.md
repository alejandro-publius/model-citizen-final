# Model Citizen

[![CI](https://github.com/alejandro-publius/model-citizen-final/actions/workflows/ci.yml/badge.svg)](https://github.com/alejandro-publius/model-citizen-final/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white)](package.json)

Type any San Francisco intersection. GPT-5.6 surveys available street-level and satellite
imagery without seeing city records. Model Citizen compares its observations with nearby
crash and 311 records, then shows the district office and legislative history. Residents
can explore a 3D street model, preview priced interventions and edit a draft before
opening it in their own email app.

![Model Citizen judge-mode result for 16th St & Mission St: evidence metrics, the LOOK/CHECK/FIX/ACT pipeline feed, and the intersection brief](docs/screenshot-intersection-result.png)

Built for **OpenAI Build Week 2026**, track **Apps for Your Life**.

**[Watch the 2:07 public demo](https://youtu.be/cmlYN-MHelA)**

## Why it is different

The product does not show an AI a scary crash history and ask it to find a matching
problem. Stage 1 is firewalled: GPT-5.6 receives only four street-level images plus an
optional north-up satellite view and must
report only visible conditions in fixed street zones. Crash and 311 records are fetched
separately and introduced afterward. The satellite view improves crossing-geometry
coverage without revealing the location name or record history.

```text
intersection search
    ├── Nominatim geocode
    ├── parallel: Street View + satellite · crashes · 311 · OSM · district · Legistar
    ├── LOOK   GPT-5.6 blind vision pass (images only)
    ├── CHECK  whole-word code matcher → CONFIRMED / CANDIDATE / REPORTED
    ├── FIX    deterministic cost + grant rules
    ├── ACT    GPT-5.6 selects a focus and question → editable drafts
    └── Three.js real-street diorama → TODAY / PROPOSED
```

The server streams real stage completions over Server-Sent Events: counts appear only
after the corresponding source or stage completes. The UI also exposes warnings rather
than hiding partial-source failures.

## Civic action and discovery

- A point-in-polygon lookup against DataSF's current Supervisor Districts dataset resolves
  the district and current officeholder. Contact details are linked to the official Board
  roster. **Take action** lets you check the recipient, edit the letter and post, and
  add your own experience and signature. The email link uses your edited text.
  Edits stay in browser memory until another result loads or you leave the page.
  Model Citizen never sends a message.
- A district leaderboard groups reversed street pairs under one canonical intersection
  and ranks returned injury-crash records with a published score: `12× fatal + 5× severe +
  2× pedestrian + crash count`. In judge mode, non-demo corners are visibly disabled;
  live mode opens any ranked corner with one click.
- The legislative paper trail uses the official Legistar API and shows file number,
  recorded status, action, and date. The product never interprets an empty match as proof
  that no City action occurred.
- **Export postcard** captures the WebGL scene in TODAY and PROPOSED states and downloads
  a 1600×1000 share card with evidence counts, official, interventions, and planning cost.

The 3D scene is data-derived rather than decorative: OSM polylines become rounded road
segments, real footprints become extruded pastel buildings, and mapped crossing/signal
nodes become street furniture. Findings use stable named zones, so a finding can anchor
to the model even when image dimensions change.

| TODAY | PROPOSED |
| --- | --- |
| ![3D digital twin of the intersection in its existing, TODAY state](docs/screenshot-3d-diorama.png) | ![Same 3D digital twin with the PROPOSED toggle on, showing funded interventions with cost and grant labels](docs/screenshot-proposed-fixes.png) |

## Judge mode — no keys required

```bash
npm install
DEMO_MODE=1 npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The app opens directly on a complete
16th Street & Mission Street run with real DataSF, district, legislative, and OSM records
refreshed on July 21, 2026. The fixture deliberately omits licensed Street View and
satellite pixels; its visual
findings and advocacy copy are clearly disclosed as a representative cached judge-mode
response. Its historical sample wording predates the live draft controls described below.
Check the current recipient and evidence before using it. The TODAY / PROPOSED toggle
adds visible crosswalk, bulb-out, and protected-bike-lane geometry.

## Live setup

Requirements: Node.js 20+ and npm.

```bash
cp .env.example .env
# Set DEMO_MODE=0, then add OPENAI_API_KEY and GOOGLE_MAPS_KEY
npm install
npm run dev
```

The web app runs at `http://localhost:5173`; Vite proxies `/api` to Express on port 8787.
For a production-style run:

```bash
npm run build
DEMO_MODE=1 npm start
# open http://localhost:8787
```

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DEMO_MODE` | No | `1` serves the complete sample for every analysis request |
| `OPENAI_API_KEY` | Live AI only | Blind vision pass and draft planning |
| `OPENAI_MODEL` | No | Defaults to `gpt-5.6` |
| `GOOGLE_MAPS_KEY` | Live vision only | Four Street View headings + one Maps Static satellite image |
| `DATASF_APP_TOKEN` | No | Optional Socrata token for higher public-data limits |
| `PORT` | No | Express port, default `8787` |

Never expose keys to the browser. Both OpenAI and Google calls are server-side, `.env` is
ignored, and only `.env.example` is committed.

## GPT-5.6 integration

The exact current identifier was checked against the official OpenAI model guidance before
implementation. The docs state that `gpt-5.6` is the family alias routing to the flagship
`gpt-5.6-sol`; the app intentionally uses the alias and keeps it configurable through
`OPENAI_MODEL`. Both AI stages use the Responses API with low reasoning effort:

- **Stage 1** receives up to four street-level inputs, optional north-up satellite
  context and the blind site-survey prompt. No location name, crash record, complaint
  or OSM tag is included.
- **Stage 4** receives eligible findings, proposed fixes, source availability, the record
  summary, up to 25 crash and 25 311 excerpts and up to 3 legislative matches. It selects
  one eligible finding ID (or `null` when none exist) and one question about timing,
  accessibility or prior work. The server rejects extra fields and unknown selections.

Both model stages retry malformed JSON once with a narrow correction instruction, then
fall back without crashing. Record-only evidence remains visible as `REPORTED` even when
Street View or the blind pass is unavailable.

### How live drafts use evidence

The server writes both drafts from fixed text. When any finding has a topic match,
the model chooses among those findings. Otherwise it can choose an image-only lead.
It cannot insert prose or sign for a resident. Only recognized hazard
labels appear in the draft. Other image findings are identified by zone. The server
counts the complete returned records, distinguishes a failed query from zero results,
and checks the selected finding's linked rows before naming a proposed fix, planning
cost or possible grant. Image-only leads ask for field review.

When model selection fails, the default planner uses the same rendering rules.
Topic matches cannot establish the cause of a collision, prove an image observation
or establish grant eligibility. A person still needs to check the underlying records
and current site conditions.

Run `node --test test/lastmile-grounding.test.js` for offline examples with invented
claims, unrelated funding requests, missing sources and a match beyond the model's
record excerpt. These tests check draft behavior using synthetic model replies.

Official reference: [Using GPT-5.6](https://developers.openai.com/api/docs/guides/model-guidance?model=gpt-5.6).

## Public data integrations

- **Traffic crashes:** DataSF Socrata dataset `ubvf-ztfx`, 100-meter
  `within_circle(point, …)` query, newest 50 records.
- **District leaderboard:** the same crash dataset, current Supervisor District field,
  intersection-only records since 2021, and canonicalized street-pair grouping.
- **Civic routing:** DataSF `cqbw-m5m3` current district polygons with a local
  point-in-polygon lookup; contact data is paired with the official Board roster.
- **Legislative records:** Legistar's official `sfgov` API. Results are exact two-street
  matches and preserve official statuses without interpreting gaps.
- **311:** DataSF dataset `vw6y-z8j6`, recent records in an approximately 100-meter
  latitude/longitude box, then a whole-word street-safety filter. The current dataset's
  numeric `lat`/`long` fields work reliably; the older `within_circle(point, …)` recipe
  currently returns a Socrata argument error.
- **Street geometry:** OpenStreetMap via Overpass, 95-meter road/building/furniture query,
  with `overpass.kumi.systems` as a fallback.
- **Geocoding:** Nominatim with a named User-Agent and San Francisco scoping.
- **Imagery:** Google Street View Static API metadata check followed by four 640×640 views,
  plus a north-up 640×640 Maps Static satellite image at zoom 20.

Public services can rate-limit or time out. Each source has a graceful empty/error state;
OSM retries a second endpoint. For a reliable review, use judge mode first.

## Corroboration and fix rules

Matching is deterministic and tested. Terms must match at whole-word boundaries, preventing
errors such as `king` matching `parking`. Pedestrian observations can match
`Vehicle/Pedestrian` crash types and curb/crosswalk/sidewalk reports; visibility findings
can match broadside/head-on crashes and sign/signal/visibility reports. At least one
relevant official record makes a visual finding `CONFIRMED`; otherwise it stays
`CANDIDATE`. Unmatched official records are preserved as `REPORTED`.

| Hazard | 3D treatment | Cost | Funding match |
| --- | --- | --- | --- |
| Faded/unmarked crosswalk | Continental crosswalk | $4k | SS4A Demonstration |
| Uncontrolled wide crossing | RRFB | $30k | HSIP |
| Missing/obstructed signal | Signal or interim all-way stop | $350k | SS4A Implementation |
| Speeding approach | Speed cushions | $15k | CA Active Transportation Program |
| Long crossing distance | Corner bulb-outs | $90k | SS4A Implementation |
| Missing bike protection | Protected bike lane segment | $120k/block | CA ATP |

Costs are planning-level values for advocacy, not construction bids. A field engineering
review remains necessary before implementation.

## Quality checks

```bash
npm run lint
npm test
npm run build
```

Tests cover:

- projection displacement and coordinate orientation;
- whole-word corroboration and reported-only records;
- deterministic fix/cost/grant mapping;
- cache rejection of empty payloads;
- concurrent inferior payload protection;
- completeness of the keyless judge fixture.
- district point-in-polygon resolution and current-office contact routing;
- canonical street-pair grouping and severity-weighted leaderboard ranking;
- exact legislative matching and non-inaction disclosure;
- satellite request/prompt isolation and postcard planning-cost totals;
- real HTTP requests against the Express app: malformed-query rejection, per-IP rate
  limiting, and forwarding a client's SSE disconnect into the analyzer's abort signal.

The live cache keys each file by the entire trimmed geocoding query. A hit requires
the same query, a non-demo result and schema 4. Earlier prototypes used schema 3
for unchecked letters. Old filenames are ignored and left on disk. The first live
request for each intersection will run the analysis again. The historical demo
fixture stays separate. Writes are atomic and serialized per key within a process.
For the same query, mode and schema the cache keeps the fuller payload.

## Project structure

```text
server/                  Express API and analysis pipeline
  pipeline.js            orchestrates the four stages
  vision.js              blind GPT-5.6 image pass
  datasf.js              crash/311 clients + district leaderboard
  civic.js               district polygon + current office resolver
  legislative.js         official Legistar paper trail
  corroborate.js         independent evidence matching
  fixes.js               intervention, cost, and grant rules
  osm.js                  Overpass client with fallback
  cache.js                non-empty, best-payload-wins JSON cache
  lastmile.js             bounded model selection and resident draft rendering
web/src/
  App.jsx                 search, evidence brief, findings, advocacy UI
  postcard.js            side-by-side 3D share-card exporter
  three/city.js           OSM-to-Three.js road/building renderer
  three/props.js          signals, zebra, RRFB, cushions, bulb-outs, bike lane
  three/orbit.js          hand-rolled pointer, wheel, and pinch camera
sample/
  16th-and-mission.json   complete no-key judge fixture
test/                     Node test suite
```

## Built with Codex

Concrete acceleration moments from the build session:

- verified the live GPT-5.6 alias in official OpenAI guidance before wiring the Responses
  API, avoiding a speculative model slug;
- found and corrected the current DataSF 311 spatial-query mismatch while preserving the
  intended 100-meter behavior;
- generated the OSM projection, footprint extrusion, real crossing furniture, hand-rolled
  orbit controls, and remodel prop layer as one cohesive Three.js system;
- turned the known empty-response cache race into a scored, atomic best-payload-wins cache
  with regression tests;
- exercised the actual browser scene in both TODAY and PROPOSED states, not only the unit
  layer.

The remodel reveal is deliberately staged: improvements pop into the miniature 350 ms
apart with their intervention, cost, and grant labels, while fatal-crash locations shift
from a restrained red base rim to green in the proposed state.

## API

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Mode, model, and server-side key readiness |
| `GET` | `/api/demo` | Complete 16th & Mission sample |
| `GET` | `/api/analyze/stream?query=…` | Real stage telemetry plus final result over SSE |
| `POST` | `/api/analyze` | `{ "query": "16th St & Mission St" }` full pipeline |

## Credits and license

The original Model Citizen demo was built during OpenAI Build Week. The resident draft
controls were added later. The OSM-derived 3D remodel layer is original to Model Citizen.

OpenStreetMap data is © OpenStreetMap contributors, ODbL. DataSF records are provided by
the City and County of San Francisco. Street View content remains subject to Google's
terms and is not embedded in the public fixture.

Released under the [MIT License](LICENSE).
