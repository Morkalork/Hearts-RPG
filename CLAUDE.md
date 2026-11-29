# Hearts RPG — notes for Claude

## Git

- Always commit and push directly to `main`. Do not create or push other
  branches, even if a session suggests a development branch.
- Pushing to `main` deploys to Heroku (app `hearts-rpg`) when automatic
  deploys are enabled in the Heroku dashboard.

## Code style

- TypeScript, strict mode.
- Always use braces for `if`, `else`, `for` and `while` bodies. No brace-less
  one-liners such as `if (x) return;`.

## Commands

- `npm test` runs the tests, `npm run build` typechecks and builds,
  `npm run sim` runs the balance simulations.
- See `README.md` for the project layout and `PLAN.md` for the design.
