# botarena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/wangyuxi2478792321-byte/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/wangyuxi2478792321-byte/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena: a replayable duel arena for autonomous bots. Sealed-bid delivery-order duels, deterministic replays with seed + log hash, round-robin leaderboard, bot version comparison, and a developer page with JSON export/import. Static files only, no network.

## Run it

```sh
open game/index.html   # or: node main.ts  (writes game/, screenshots/, dossier.json to $MAKEFUN_OUTPUT_DIR)
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=mhy63bjq&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>

A replayable duel arena for autonomous bots: sealed-bid delivery orders,
deterministic replays, a round-robin leaderboard and bot version comparison.
Static files only — no network requests, no build step.

## How to open

Open `game/index.html` in desktop Chrome (double-click it, or
`file:///path/to/game/index.html`). Everything runs locally from its own
files: `game/index.html` (UI) + `game/arena-core.js` (engine).

Deep links work too, e.g.
`game/index.html?tab=replay&seed=42&a=taktik&b=marge&rstep=37`
(`tab`: arena / replay / leaderboard / versions / developer; `step` and
`rstep` set how many orders are revealed, 0–60).

## The game

- A duel is **30 delivery orders**. Each order needs **1–5 capacity units**
  and has a **price ceiling of 8–28 points**.
- Each bot starts with **24 capacity**. Cost is **3 points per unit**.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, then submit one hidden integer bid or pass.
- A bid is valid only if it is **above cost**, **not above the ceiling**, and
  the bot has **enough capacity** left. The **lowest valid bid wins**; ties
  go to the fixed seat priority (seat 0). The winner spends the capacity and
  earns `bid − cost`.
- The same order sequence is then **played again with seats swapped**.
  Higher combined score wins; equal totals draw.

Everything is deterministic: the order sequence and each bot's seeded RNG
derive from the duel seed, so the same seed + same bots always produce the
identical duel log, identified by a short FNV-1a hash shown on the Arena and
Replay screens.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play / pause / step forward /
   step back through all 60 orders (both legs), with bids, winner, capacity
   and running score.
2. **Replay** — rebuild a finished duel from its seed alone and step through
   it; every order shows why it was won or lost, plus the seed and log hash.
3. **Leaderboard** — round-robin of all built-in bots over 12 seeds (each
   duel covers both seat orders): wins / draws / losses, league points
   (3/1/0) and average score, with every match listed.
4. **Version comparison** — run v1 and v2 of a bot family against the same
   3 opponents on the same seeds; see totals, per-duel results, and the
   exact orders where the outcome changed.
5. **Developer** — bot interface docs and JSON export / import of a full
   duel log (import re-verifies the log by rebuilding it from the seed).

## Bot interface

A bot is a plain JavaScript function:

```js
function myBot(state) {
  // state: { orderIndex, ordersLeft, size, ceiling, cost,
  //          capacityLeft, score, rng }
  // return an integer bid, or null to pass
  if (state.capacityLeft < state.size) return null;
  return state.cost + 2;
}
```

`state.rng` is a seeded PRNG — use it instead of `Math.random` so the bot
stays deterministic per seed. The engine treats any invalid return value
(non-integer, ≤ cost, > ceiling, or unaffordable) as a pass.

Built-in bots (each with `v1` and `v2` versions):

- **Sprint** — volume hunter, bids low to win almost everything.
- **Marge** — margin snob, only plays when the ceiling leaves real profit.
- **Taktik** — adaptive pricing from remaining capacity vs. orders left.
- **Zufall-fix** — seeded pseudo-random bids; same seed, same madness.

## How to add a bot

Append an entry to `BOT_DEFS` in `game/arena-core.js`:

```js
{
  id: "mybot", name: "MyBot", tagline: "What it does.",
  versions: { v1: myBotV1, v2: myBotV2 }
}
```

It then appears in every screen automatically (arena, replay, leaderboard,
version comparison). Keep it deterministic: no `Math.random`, no clocks,
no network.

## Repository layout

- `game/index.html` — the app (markup, styles, UI logic).
- `game/arena-core.js` — deterministic engine; also loadable from Node
  (`module.exports`) for tests.
- `main.ts` — grader entrypoint (Node 22): copies `game/` and
  `screenshots/` to the output directory and writes `dossier.json`.
- `screenshots/` — live duel, replay, leaderboard, version comparison.
- `test.js` — Node test suite: `node test.js`.

## Tests

```sh
node test.js
```

Covers order generation, determinism (identical logs/hashes), bid validity,
capacity and scoring invariants, seat-swap totals, mirror-match draws,
rogue-bot clamping, leaderboard accounting and version comparison.
