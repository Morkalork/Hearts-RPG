# Hearts RPG

A roguelike tournament built on the card game Hearts. Every point you take at a
table is damage to your run. See [PLAN.md](PLAN.md) for the design.

## Running

```bash
npm install
npm run dev        # play in the browser
npm test           # unit tests
npm run sim        # balance reports (tables, archetypes, relics, runs)
npm run sim -- runs  # a single report
npm run build      # typecheck and production build into dist/
```

## Layout

- `src/engine/` — pure, seeded Hearts rules with a modifier pipeline. No DOM.
- `src/ai/` — opponent AI: archetypes, quirks and intents.
- `src/content/` — relics, enchantments, consumables, bosses, elite traits, events.
- `src/run/` — run state, map generation, opponents and rivals, table sessions, balance numbers.
- `src/ui/` — the web UI (plain DOM and CSS).
- `sim/` — headless simulation harness.
- `tests/` — Vitest tests.

## Deploying

`npm start` serves the built `dist/` folder with a small dependency-free Node
server (`server.js`) on `$PORT`. On Heroku the Node buildpack runs
`npm run build` during the build, and the `Procfile` starts the server.
