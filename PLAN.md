# Hearts RPG — Design & Build Plan

A roguelike built on the card game Hearts. One run is a long, procedurally
generated tournament: a branching map of tables, each played against three
unique opponents until someone reaches 50 points. Inspired by Balatro (rule-bending
builds) and Slay the Spire (map, opponents with intents, run structure).

Status: milestones 1–7 are implemented and playable (`npm run dev`). See
section 10 for what was built, and where the build differs from the plan.
Numbers are tuned with the simulation harness (`npm run sim`); the current
values live in `src/run/balance.ts`.

## 1. Design pillars

1. **It is still Hearts.** Anyone who knows Hearts can sit down and play. RPG
   elements bend the rules, they do not replace them.
2. **Points are HP.** Avoidance is survival, not a score to minimise in the abstract.
3. **Opponents are characters.** Each table is a small relationship: you learn
   how three specific people play, then exploit it.
4. **Builds change how you play a hand**, not just how much a hand hurts.

## 2. Core loop

```
Map node -> Table (hands until someone hits 50) -> Reward -> Map node -> ... -> Boss -> next act
```

### The table (a room)

- Four seats: the player and three generated opponents.
- Standard Hearts rules as the baseline: 13-card hands, pass left / right /
  across / hold rotation, 2 of clubs leads, hearts must be broken, hearts are
  1 point each, the Queen of Spades is 13.
- The table ends when any seat reaches **50 points**. Expected length is 4–6
  hands, enough to see every pass direction and to learn the opponents.
- Shooting the moon gives 26 to each other seat, as usual. At a 50-point table
  this is a swing big enough to end the room, which is intended.

### Points as HP

- The player has run-wide HP (start: 120, tuned down from 150 in simulation).
- At the end of a table, the player takes **damage equal to their table score**.
- HP at 0 ends the run.
- Placement at the table decides the reward tier:
  - 1st (lowest score): best reward, plus a small heal.
  - 2nd / 3rd: standard reward.
  - 4th, or being the seat that hit 50: no reward.
- Opponents do not have run-wide HP. Their table score is their "health": pushing
  an opponent to 50 is how you end a table early, on your terms.

This gives two ways to play a table: dodge everything and wait, or actively
feed points to one opponent (or shoot the moon) to close it out before you bleed.

## 3. Run structure

- **3 acts.** Each act is a branching map of roughly 8–10 nodes ending in a boss.
- A path through an act visits about 3 tables, 1 boss, and 3–4 other nodes.
- Node types:
  - **Table** — normal opponents, 50 points.
  - **Elite table** — one opponent has a rule-bending trait. Better rewards.
  - **Boss table** — a named boss with a table-wide rule change, played to 100.
  - **Shop** — spend gold on relics, consumables, enchantments, removal of enchantments.
  - **Rest** — heal 30 HP, or upgrade a relic.
  - **Event** — a short choice with a trade-off (HP for a relic, gamble gold, and so on).

### Example boss rules

- **The Widow**: the Queen of Spades is worth 26.
- **The Mute**: no passing phase.
- **The Glass House**: all hands are played face-up.
- **The Gravedigger**: spades are worth 1 point each as well.

## 4. Opponents

Opponents are generated from parts, so each table is a new mix.

- **Archetype** (drives the AI's base strategy):
  - *Hoarder* — never breaks hearts, holds high cards too long.
  - *Shark* — attempts the moon whenever the hand allows.
  - *Coward* — dumps the Queen at the first opportunity, even badly.
  - *Bully* — targets whoever has the lowest score.
  - *Counter* — tracks cards well, the "competent" baseline.
- **Quirks** (1–2 per opponent): small, specific habits, such as "always passes
  their two highest spades" or "leads their shortest suit".
- **Visible intent**: each hand, every opponent shows a rough intent icon
  (playing safe, going for the moon, hunting a seat).
- **Getting to know them**: archetype is visible from the start. Quirks start
  hidden and are revealed as they trigger, then stay on the opponent's card for
  the rest of the table. By hand 3 the player should be able to predict passes
  and plays.
- **Rivals**: an opponent from an earlier table can show up again later in the
  run. They keep their name, archetype and quirks, and any quirks the player
  already revealed stay revealed. Rivals that return may gain an extra quirk, so
  the knowledge is an advantage but not a full solution.

## 5. Build systems

The deck is shared, so there is no personal deckbuilding. Builds come from
three layers.

### Relics (passive, player only)

Rule changes that apply only to the player. Each has an upgraded version (rest sites).

- *Thick Skin* — the first heart taken each hand scores 0.
- *Lucky Jack* — the Jack of Diamonds is worth −10 to you.
- *Ringleader* — you may lead hearts before they are broken.
- *Lunatic* — your moon shots give 39 instead of 26.
- *Marked Deck* — one random card from each opponent is revealed at the start of each hand.
- *Pickpocket* — 2 extra gold for each trick you win without points.
- *Spade Sense* — you always know who holds the Queen of Spades.
- *Iron Stomach* — the Queen of Spades is worth 7 to you.
- *Gravity Well* — the Queen of Spades is worth 5 more to your opponents.
- *Thorns* — hearts you play onto tricks an opponent wins are worth double.

*Long Sleeve* (pass 4) was dropped: passing an extra card leaves seats with
uneven hands. *Marked Deck* was redefined, since you always know where your
own passed cards go.

### Enchantments (on shared cards)

Stickers applied to specific cards in the 52-card deck. They persist for the
run, but anyone can be dealt the card. Examples:

- *Gilded* — whoever takes the trick containing this card gains 5 gold.
- *Barbed* — this card is worth +3 points.
- *Hollow* — this card is worth 0 points.
- *Anchor* — this card cannot be passed.

### Consumables (single use, played during a hand)

- *Switch* — swap one card with a chosen opponent.
- *Void* — trade every card of one suit for random cards of other suits from
  your opponents. (All 52 cards are dealt, so there is no side pile to draw from.)
- *Command* — choose the suit of the next lead.
- *Peek* — reveal one opponent's hand for a trick.

### Target archetypes

- **Dodger** — voids, safe leads, damage reduction.
- **Moon shooter** — control of leads, bonus moon damage, protection on failed attempts.
- **Queen sniper** — spade control and information, aiming the Queen at one seat.
- **Gold greed** — takes clean tricks and Gilded cards, converts gold to power in shops.

### Economy

- Gold from: table placement, clean tricks (tricks taken with no points), Gilded cards.
- Spent in shops. Relics are the main sink, consumables the cheap filler.

## 6. Technical approach

- **TypeScript**, strict mode.
- **Pure rules engine** with no rendering or DOM dependencies: state in, action
  in, new state out. Deterministic with a seeded RNG, so runs are reproducible.
- **Modifier pipeline**: relics, enchantments, boss rules and quirks all hook
  into the same set of engine events (deal, pass, legal plays, trick won,
  scoring, hand end). Baseline Hearts is the pipeline with no modifiers.
- **AI as a strategy interface**: archetypes and quirks are composable policies
  over the same legal-move list the player gets.
- **Headless simulation harness**: AI-vs-AI runs for balancing HP, damage, table
  length and relic strength.
- **UI**: web, built with Vite. Rendering layer to be decided after the engine
  exists (plain DOM/CSS is likely enough for a card game).

## 7. Milestones

1. **Rules engine** — complete baseline Hearts, seeded RNG, unit tests for
   legality and scoring (including moon shots and pass rotation).
2. **AI and simulation** — the *Counter* baseline AI, then two more archetypes.
   Harness reports table length and score distributions. Check that a 50-point
   table lands in the 4–6 hand range.
3. **Playable table** — minimal UI for one full table against three AIs. Fast
   animations and a skip option from the start, since pace is a known risk.
4. **Modifier pipeline and first relics** — 5 relics. Goal: confirm that relics
   change how a hand is played.
5. **Run layer** — HP, map generation, rewards, shop, rest. One act, one boss.
6. **Opponent identity** — generation from archetype and quirks, intents,
   quirk reveal, returning rivals.
7. **Content and balance** — enchantments, consumables, events, acts 2–3,
   more bosses. Tune with the harness.
8. **Meta and polish** — unlocks, run history, sound, art pass.

The first real go/no-go point is the end of milestone 4: if five relics do not
make hands feel different, the build systems need rethinking before any run
layer is built.

## 8. Risks

- **Pace** — 13 tricks times 4 seats is slow. Mitigate with fast animation and
  an optional "Finish hand" button once no points are left in play. The
  player's cards are never played automatically, not even forced moves.
- **AI quality** — opponents must be competent but readable. The archetype and
  quirk split is meant to give both.
- **Variance** — a bad deal should hurt, not kill. Consumables, rest nodes and
  the 150 HP buffer absorb it. Verify with simulation.
- **Shared-deck enchantments** — may be confusing or feel random. Prototype
  early in milestone 7 and cut if they do not land.

## 9. Decisions

- **Damage is the full table score.** Not relative to the table winner.
- **Rivals are in.** Some opponents return later in a run, see section 4.
- **No moon consolation.** A failed moon attempt costs what it costs. The moon
  shooter build has to earn its safety through relics and consumables.
- **Starting bonus is deferred.** No character or class choice for now. Revisit
  after the run layer (milestone 5) is playable.

## 10. Implementation status

| Milestone | State | Where |
| --- | --- | --- |
| 1. Rules engine | Done | `src/engine/` |
| 2. AI and simulation | Done | `src/ai/`, `sim/simulate.ts` |
| 3. Playable table | Done | `src/ui/screens/table.ts` |
| 4. Modifier pipeline and relics | Done, 10 relics | `src/engine/modifiers.ts`, `src/content/relics.ts` |
| 5. Run layer | Done, 3 acts | `src/run/` |
| 6. Opponent identity | Done, incl. rivals | `src/run/opponents.ts`, `src/ai/quirks.ts` |
| 7. Content and balance | First pass | `src/content/`, `src/run/balance.ts` |
| 8. Meta and polish | Only save/continue | — |

### Simulation results (current balance)

AI in every seat, including the player's. The player AI never uses
consumables or information relics, so a human should do somewhat better.

- 50-point table: 4.5 hands on average (p10 3, p90 6). 100-point boss table: 9.5 hands.
- Full runs, random path: about 55% of runs win. Deaths are spread over act 1
  (22%), act 2 (17%) and act 3 (6%).
- Relics, in points saved per 50-point table: Lucky Jack 7, Gravity Well 5,
  Iron Stomach 3, Thorns 2, Thick Skin 2. Lunatic, Ringleader and the
  information relics show nothing because the AI player cannot use them.

### Changes from the plan made during the build

- **Starting HP is 120**, not 150. At 150 the baseline AI won about 70% of runs.
- **Healing between acts**: beating a boss heals half of your missing HP.
- **Opponents scale by act**: act 1 favours Hoarders and Cowards, act 3
  favours Counters and Sharks.
- **Moon shot** is taking all 13 hearts and the Queen, whatever modifiers do
  to their point values.
- **Surviving a boss table** is what advances the act; placement only
  decides the reward.
- **Rewards**: first place at a normal table offers one relic and two
  consumables to choose from; second and third offer two consumables. Elites
  and bosses offer three relics.
- **Information relics** (Marked Deck, Spade Sense) and Peek are handled by the
  table session, not the rules engine, since they change what you see rather
  than the rules.

### Next steps

- Teach the player AI to use consumables and information, so simulated win
  rates reflect a skilled human better.
- Playtest relic strength: Lucky Jack looks too strong, and Ringleader and
  Lunatic need a human to judge.
- Milestone 8: run history, unlocks, sound and an art pass.
