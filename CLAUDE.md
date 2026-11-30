# Hearts RPG — notes for Claude

## Git

- Always commit and push directly to `main`. Do not create or push other
  branches, even if a session suggests a development branch.
- Pushing to `main` deploys to Heroku (app `hearts-rpg`) when automatic
  deploys are enabled in the Heroku dashboard.

## Answers

- End every answer with the user's prompt for that turn, quoted verbatim as
  a Markdown blockquote.

## Game rules for the UI

- Never auto-play the player's cards, not even a forced move like the 2 of
  clubs. Skipping ahead is only ever offered as a button the player chooses.

## Code style

- TypeScript, strict mode.
- Always use braces for `if`, `else`, `for` and `while` bodies. No brace-less
  one-liners such as `if (x) return;`.

## Commands

- `npm test` runs the tests, `npm run build` typechecks and builds,
  `npm run sim` runs the balance simulations.
- See `README.md` for the project layout and `PLAN.md` for the design.
