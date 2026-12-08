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
| 11. Table boons and hand feats | Done (no opponent feats yet) | `src/content/boons.ts`, `src/run/feats.ts`, `src/run/boons.ts` |

### Simulation results (current balance)

AI in every seat, including the player's. The player AI never uses
consumables or information relics, so a human should do somewhat better.

- 50-point table: 4.5 hands on average (p10 3, p90 6). 100-point boss table: 9.5 hands.
- Full runs, random path, with table boons: 59% of runs win (177 of 300).
  Deaths: act 1 18%, act 2 16%, act 3 7%. The same sim without boons, after
  the opponent AI update, wins 47%.
- The skip heal is the strongest lever: the simulated player skips every offer
  once it holds 3 boons. At 6 HP per skip runs won 76%, at 3 HP 59%, at 0 HP 44%.
- Relics, in points saved per 50-point table: Lucky Jack 7, Gravity Well 5,
  Iron Stomach 3, Thorns 2, Thick Skin 2. Lunatic, Ringleader and the
  information relics show nothing because the AI player cannot use them.

### Player profiles

`npm run sim -- profiles` (`SIM_RUNS` sets the runs per profile, default 200)
plays whole runs in eight styles, defined in `sim/profiles.ts`. Card play is
one of the opponent archetypes, the same AI you meet at the table. Boon and
relic tastes come from `src/content/styles.ts` (`PLAY_STYLES`), one entry per
archetype, so opponents can use the same lists once they pick boons. Path,
rest, shop and skip habits are run choices only the player makes.

| Profile | Card play | Boons | Path | Won (300 runs) |
| --- | --- | --- | --- | --- |
| Careful | Counter | rarest, skip when full | random | 75% |
| Dodger | Coward | style, swaps weakest | avoids elites, rests often | 54% |
| Moon shooter | Shark | style | seeks elites | 56% |
| Aggressor | Bully | style | seeks elites | 27% |
| Hoarder | Hoarder | style | random | 47% |
| Greedy | Counter | gold boons | seeks shops, buys consumables | 64% |
| Skipper | Counter | never takes one | random | 88% |
| Replacer | Counter | always takes, always swaps | random | 77% |

Findings:

- **Skipping beats taking boons.** Skipper wins 88%, Careful (takes 3, then
  skips) 75%. The 3 HP skip heal over about 30 offers a run is worth more than
  any boon. The skip heal or the boons need tuning.
- Card play matters most: the three Counter profiles that differ only in boons
  win 75–88%; Bully card play wins 27%.
- The Shark shoots about 2.8 moons a run, the others about 0.5.
- Tell, Sleight and Second Sight are never taken: the AI cannot use information.
- Feats per 100 hands, Counter play: Clean hand 29, Queen dodge 28,
  Hunter's mark 20, Last laugh 3, Delivery 3, Moon shot 1, Spoiler 1.

### Changes from the plan made during the build

- **Starting HP is 120**, not 150. At 150 the baseline AI won about 70% of runs.
- **Healing between acts**: beating a boss heals half of your missing HP.
- **Opponents scale by act**: act 1 favours Hoarders and Cowards, act 3
  favours Counters and Sharks.
- **Moon shot** is taking all 13 hearts and the Queen, whatever modifiers do
  to their point values.
- **Surviving a boss table** is what advances the act; placement only
  decides the reward.
- **Rewards**: relics come from elites, bosses and shops, as in Slay the Spire.
  First place at a normal table offers three consumables to choose from;
  second and third offer two. Elites and bosses offer three relics.
- **Information relics** (Marked Deck, Spade Sense) and Peek are handled by the
  table session, not the rules engine, since they change what you see rather
  than the rules.

### Next steps

- Teach the player AI to use consumables and information, so simulated win
  rates reflect a skilled human better.
- Playtest relic strength: Lucky Jack looks too strong, and Ringleader and
  Lunatic need a human to judge.
- Milestone 8: run history, unlocks, sound and an art pass.

## 11. Plan: table boons and hand feats

### Why

A Slay the Spire fight is a few minutes long. A table here is 4–6 hands (a
boss table about 9), and today nothing changes between the first hand and the
last. Run-long relics are the only build, and they arrive slowly. The idea is
to give every table its own small arc: you earn things *during* the table and
lose them when you leave it, so each table is a fresh mini-build on top of the
run-long one.

Two pieces, both present at every table of the game:

1. **Hand feats**: things you pull off in a single hand (a clean hand, a moon
   shot, and so on). Always on, always the same list, so players learn them.
2. **Table boons**: after each hand you choose one of three boons. A boon lasts
   until the table ends. Feats make the offer better.

### Hand feats

Checked when a hand is scored. Each one shows on the hand result screen with
a short line ("✨ Clean hand: you took no points").

| Feat | Condition | Effect on the next boon offer |
| --- | --- | --- |
| Clean hand | You took 0 points (before relic adjustments) | One offer is Rare |
| Moon shot | You shot the moon | One offer is Legendary, plus 25 gold |
| Spoiler | Someone was going for the moon, and you took a point card to stop it | One extra choice (4 instead of 3) |
| Queen dodge | The Queen of Spades was passed to you or dealt to you, and someone else took it | One offer is Rare |
| Delivery | You played the Queen onto a trick taken by the table leader (the lowest score) | 10 gold |
| Last laugh | You won the last trick without taking points | One free reroll of the offer |
| Hunter's mark | An opponent hunting you took more points than you | One offer is Rare |

Only the player earns feats in the first version. Feats stack: a clean hand
plus last laugh gives a Rare slot and a reroll.

### Table boons

After every hand except the last, the result screen can show three boon cards
under the standings. Pick one (or skip for 10 gold). Then press Next hand.
Boons lose their effect when the table ends.

Rules:

- **Placement decides the offer**, ranked by the points each seat took in that
  hand (ties share the better place):
  - best hand: a normal offer, any rarity;
  - second best: an offer of Commons only, feats or not;
  - third: no offer;
  - worst: no offer, and you lose one of your boons at random.

- **At most 3 active boons.** Picking a fourth means replacing one. Without a
  cap, a 9-hand boss table would end with 8 boons.
- **Rarity:** Common, Rare and Legendary. A normal offer is three Commons,
  with a small chance of a Rare. Feats upgrade slots as in the table above.
- **No duplicates** of a boon already active, except ones marked as stacking.
- **Seeded** from the table seed and hand number, like the deal, so a saved
  table reloads with the same offer.

#### Kinds of boon, with examples

**Card boons** (one card, or one suit, changes value for you):

- *Lucky Draw* (C): pick a card from your hand; it is worth −3 to you this table.
- *Soft Hearts* (C): the first heart you take each hand scores 0.
- *Queen's Favour* (R): the Queen of Spades is worth 5 to you.
- *Thorned Suit* (R): pick a suit; hearts you play onto tricks of that suit that an opponent wins are worth double to them.
- *Crown Jewel* (L): the Jack of Diamonds is worth −10 to you.

**Action boons** (reward playing a certain way):

- *Clean Sweep* (C): each trick you win with no points takes 1 off your hand score (minimum 0).
- *Cutpurse* (C): 3 gold for each clean trick you win.
- *First Blood* (C): if you win the first trick of a hand, take 2 off your score.
- *Last Word* (R): points in the last trick do not count for you.
- *Dead Weight* (R): when you play the Queen onto someone else's trick, they take 5 more.

**Information boons**:

- *Tell* (C): one opponent's hidden quirk is revealed now.
- *Sleight* (C): see one random card from each opponent's hand at the start of each hand.
- *Second Sight* (R): you always know who holds the Queen of Spades.

**Rule boons**:

- *Free Lead* (R): you may lead hearts before they are broken.
- *Overreach* (L): your moon shots give 39 to everyone else.
- *Quiet Table* (R): no passing for the rest of the table (good if you like your hands).

**Gambles** (an upside with a cost):

- *All In* (R): hearts are worth 2 to you, but a clean hand gives −10.
- *Glass Jaw* (C): 15 gold now; the Queen is worth 3 more to you.

About half of these are short-lived versions of existing relics. That makes
them cheap to build, since they are the same Modifier objects, and it lets a
player try a relic idea for one table. Relic boons must not be offered when
the player already owns that relic.

### What changes elsewhere

- **Relics become rarer and stronger.** With boons carrying the moment-to-moment
  variety, relics can be the long-term spine. Proposal: elites and bosses still
  give relics, normal tables give gold and consumables. Revisit after playtesting.
- **Table length stays at 50.** Boons give a 4–6 hand table 3–5 choices, which
  is about right. Boss tables at 100 lean on the cap of 3.
- **Opponent feats (later).** Opponents earning their own small boons ("Wren
  is emboldened after her moon shot: her hearts are worth double for the rest
  of the table") would fit "getting to know them", but it doubles the content
  to balance. Leave it for a second pass.

### Technical approach

- **Engine:** `TableState` gains `boons: ActiveBoon[]` and `pendingOffer: BoonOffer | null`.
  `table.rules` is rebuilt from the base modifiers plus the boons' modifiers
  whenever a boon is added or replaced. Boon modifiers have owner 0 and
  priority 25 (after relics).
- **Feats:** a pure `detectFeats(hand, result, rules, intents)` in the engine,
  with unit tests for each feat.
- **Content:** `src/content/boons.ts`, shaped like relics: id, name, rarity,
  description, `modifier(owner, choice)`, and an optional `choice` (a card or
  a suit the player picks when taking it).
- **Offer:** `rollOffer(seed, handNumber, feats, active)` in `src/run/`, seeded.
- **Session:** `TableSession.chooseBoon(index, choice?)`, `rerollOffer()`,
  `skipOffer()`. The table save (already written after every card) includes
  boons and the pending offer.
- **UI:** a boon picker in the hand result overlay. Active boons appear as
  chips by "You", and tap to explain like relics. A feat banner on the result
  screen.
- **Simulation:** the player AI picks boons with a simple value estimate. Report
  win rate, points per table and how often each boon is picked. Compare
  against the build without boons.

### Milestones

1. **Engine plumbing:** table-scoped modifiers and rules rebuild, save format,
   tests. No content yet.
2. **Feats:** detection for the seven feats, with tests, shown on the result screen.
3. **First boons:** 10 Commons and 4 Rares, the picker UI and the active boon chips.
4. **Balance:** simulation with the boon-picking AI, the cap, and offer odds. Retune
   starting HP and relic rewards if needed.
5. **Full content:** Legendaries, gambles, choice-based boons (pick a card or suit).
6. **Later:** opponent feats and boons; rework relic rewards.

### Decisions

- **A boon after every hand** except the last, with feats improving the offer.
- **At most 3 active boons**; a fourth replaces one you choose.
- **Skipping heals** (3 HP, paid when the table ends). Only when you would be at
  full HP anyway does it pay 10 gold instead.
- **Relics only from elites** (and bosses and shops). Normal tables give
  consumables and gold.

### As built

- 7 feats and 20 boons (8 Common, 9 Rare, 3 Legendary), in `src/run/feats.ts`
  and `src/content/boons.ts`. Odds and amounts are in `src/run/balance.ts`.
- Boons are picked between hands, when you hold no cards, so "pick a card"
  boons get their card when they are offered (Lucky Draw: "the 5♦ is worth −3
  to you"). The suit-picking Thorned Suit became a plain Thorns boon.
- The hand result explains scores with the boons that were active when the
  hand was played, not ones picked afterwards.
- Opponent feats and boons are not built yet.
