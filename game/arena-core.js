/* BotArena core engine — deterministic sealed-bid delivery duels.
   Works in the browser (window.ArenaCore) and in Node (module.exports). */
(function (global) {
  "use strict";

  var ORDERS_PER_DUEL = 30;
  var START_CAPACITY = 24;
  var COST_PER_UNIT = 3;

  /* ---------- deterministic RNG (mulberry32 over a string/number seed) ---------- */
  function hashSeed(seed) {
    var s = String(seed), h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function makeRng(seed) {
    var a = hashSeed(seed);
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fnvHash(text) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ("0000000" + (h >>> 0).toString(16)).slice(-8);
  }

  /* ---------- order sequence ---------- */
  function generateOrders(seed) {
    var rng = makeRng("orders:" + seed);
    var orders = [];
    for (var i = 0; i < ORDERS_PER_DUEL; i++) {
      var size = 1 + Math.floor(rng() * 5);            // 1..5 capacity units
      var cost = size * COST_PER_UNIT;
      var lo = Math.max(8, cost + 1);                  // ceiling 8..28, always above cost
      var ceiling = lo + Math.floor(rng() * (28 - lo + 1));
      orders.push({ index: i, size: size, ceiling: ceiling, cost: cost });
    }
    return orders;
  }

  /* ---------- bots ----------
     A bot is a function(state) -> integer bid | null (pass).
     state: { orderIndex, ordersLeft, size, ceiling, cost, capacityLeft,
              score, rng }  — rng is seeded per bot per leg, so bots that
              use it stay deterministic. */
  function clampBid(state, bid) {
    if (bid === null || bid === undefined) return null;
    bid = Math.round(bid);
    if (bid <= state.cost || bid > state.ceiling) return null;
    if (state.capacityLeft < state.size) return null;
    return bid;
  }

  var BOT_DEFS = [
    {
      id: "sprint", name: "Sprint", tagline: "Volume hunter — bids the minimum valid price to win almost everything.",
      versions: {
        v1: function (s) { // volume, but not capacity-blind: skip fat orders while the duel is young
          if (s.size >= 4 && s.ordersLeft > 8) return null;
          return clampBid(s, s.cost + s.size);
        },
        v2: function (s) { // v2: skip fat orders late when capacity is scarce
          if (s.size >= 4 && s.capacityLeft <= 6 && s.ordersLeft > 4) return null;
          return clampBid(s, s.cost + s.size);
        }
      }
    },
    {
      id: "marge", name: "Marge", tagline: "Margin snob — only plays when the ceiling leaves real profit, bids just under it.",
      versions: {
        v1: function (s) {
          if (s.ceiling - s.cost < 5) return null;
          return clampBid(s, Math.max(s.cost + 3, s.ceiling - 5));
        },
        v2: function (s) { // v2: lower margin bar, shave more off the ceiling
          if (s.ceiling - s.cost < 4) return null;
          return clampBid(s, Math.max(s.cost + 2, s.ceiling - 3));
        }
      }
    },
    {
      id: "taktik", name: "Taktik", tagline: "Adaptive — prices from remaining capacity vs. orders left; spends late, saves early.",
      versions: {
        v1: function (s) {
          var scarcity = s.capacityLeft / Math.max(1, s.ordersLeft); // units per remaining order
          var frac = scarcity >= 1.6 ? 0.15 : scarcity >= 1.0 ? 0.35 : scarcity >= 0.6 ? 0.55 : 0.8;
          if (s.ordersLeft <= 3 && s.capacityLeft >= s.size) frac = 0.1; // endgame: use it or lose it
          return clampBid(s, s.cost + Math.max(1, Math.round((s.ceiling - s.cost) * frac)));
        },
        v2: function (s) { // v2: efficiency-aware — favour profit per capacity unit
          var profitPerUnit = (s.ceiling - s.cost) / s.size;
          var scarcity = s.capacityLeft / Math.max(1, s.ordersLeft);
          if (profitPerUnit < 1.2 && s.ordersLeft > 5 && scarcity < 1.2) return null;
          var frac = scarcity >= 1.4 ? 0.12 : scarcity >= 0.9 ? 0.3 : 0.6;
          if (s.ordersLeft <= 3 && s.capacityLeft >= s.size) frac = 0.1;
          return clampBid(s, s.cost + Math.max(1, Math.round((s.ceiling - s.cost) * frac)));
        }
      }
    },
    {
      id: "zufall", name: "Zufall-fix", tagline: "Seeded chaos — pseudo-random bids from its own seeded RNG; same seed, same madness.",
      versions: {
        v1: function (s) {
          if (s.rng() < 0.2) return null;
          var span = s.ceiling - s.cost;
          return clampBid(s, s.cost + 1 + Math.floor(s.rng() * span));
        },
        v2: function (s) { // v2: passes less, biases bids low
          if (s.rng() < 0.1) return null;
          var span = s.ceiling - s.cost;
          return clampBid(s, s.cost + 1 + Math.floor(Math.pow(s.rng(), 1.6) * span));
        }
      }
    }
  ];

  function getBot(id, version) {
    for (var i = 0; i < BOT_DEFS.length; i++) {
      if (BOT_DEFS[i].id === id) {
        var v = version || "v1";
        return { id: id, name: BOT_DEFS[i].name, version: v, fn: BOT_DEFS[i].versions[v] };
      }
    }
    throw new Error("unknown bot: " + id);
  }

  /* ---------- one leg: botA in seat 0 (wins ties), botB in seat 1 ---------- */
  function runLeg(orders, botA, botB, seed, legIndex) {
    var seats = [
      { bot: botA, capacity: START_CAPACITY, score: 0, rng: makeRng("bot:" + seed + ":" + legIndex + ":" + botA.id + botA.version + ":seat0") },
      { bot: botB, capacity: START_CAPACITY, score: 0, rng: makeRng("bot:" + seed + ":" + legIndex + ":" + botB.id + botB.version + ":seat1") }
    ];
    var log = [];
    orders.forEach(function (order, i) {
      var bids = seats.map(function (seat) {
        var state = {
          orderIndex: i, ordersLeft: ORDERS_PER_DUEL - i,
          size: order.size, ceiling: order.ceiling, cost: order.cost,
          capacityLeft: seat.capacity, score: seat.score, rng: seat.rng
        };
        var raw = seat.bot.fn(state);
        return clampBid(state, raw); // engine enforces validity whatever the bot returns
      });
      var winner = -1, reason;
      if (bids[0] !== null && bids[1] !== null) {
        if (bids[0] < bids[1]) { winner = 0; reason = "lower bid"; }
        else if (bids[1] < bids[0]) { winner = 1; reason = "lower bid"; }
        else { winner = 0; reason = "tie — seat priority"; }
      } else if (bids[0] !== null) { winner = 0; reason = "only valid bid"; }
      else if (bids[1] !== null) { winner = 1; reason = "only valid bid"; }
      else reason = "both passed / no valid bid";

      var earned = 0;
      if (winner >= 0) {
        earned = bids[winner] - order.cost;
        seats[winner].capacity -= order.size;
        seats[winner].score += earned;
      }
      log.push({
        leg: legIndex, index: i, size: order.size, ceiling: order.ceiling, cost: order.cost,
        bids: bids, winnerSeat: winner, winnerBot: winner >= 0 ? seats[winner].bot.id : null,
        reason: reason, earned: earned,
        capacityAfter: [seats[0].capacity, seats[1].capacity],
        scoreAfter: [seats[0].score, seats[1].score]
      });
    });
    return { log: log, scores: [seats[0].score, seats[1].score], capacityLeft: [seats[0].capacity, seats[1].capacity] };
  }

  /* ---------- full duel: same orders twice, seats swapped ---------- */
  function runDuel(seed, botA, botB) {
    var orders = generateOrders(seed);
    var leg1 = runLeg(orders, botA, botB, seed, 1); // A seat 0, B seat 1
    var leg2 = runLeg(orders, botB, botA, seed, 2); // swapped
    var totalA = leg1.scores[0] + leg2.scores[1];
    var totalB = leg1.scores[1] + leg2.scores[0];
    var duel = {
      seed: String(seed),
      botA: { id: botA.id, name: botA.name, version: botA.version },
      botB: { id: botB.id, name: botB.name, version: botB.version },
      orders: orders,
      legs: [leg1, leg2],
      totals: { A: totalA, B: totalB },
      winner: totalA > totalB ? "A" : totalB > totalA ? "B" : "draw"
    };
    duel.hash = fnvHash(JSON.stringify([duel.seed, duel.botA, duel.botB, leg1.log, leg2.log]));
    return duel;
  }

  /* ---------- leaderboard: round-robin, fixed seed set ---------- */
  function runLeaderboard(seeds) {
    seeds = seeds || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    var table = {};
    BOT_DEFS.forEach(function (d) {
      table[d.id] = { id: d.id, name: d.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0 };
    });
    var matches = [];
    for (var i = 0; i < BOT_DEFS.length; i++) {
      for (var j = i + 1; j < BOT_DEFS.length; j++) {
        var a = getBot(BOT_DEFS[i].id), b = getBot(BOT_DEFS[j].id);
        seeds.forEach(function (seed) {
          var duel = runDuel(seed, a, b); // duel already plays both seat orders
          var ra = table[a.id], rb = table[b.id];
          ra.played++; rb.played++;
          ra.scoreSum += duel.totals.A; rb.scoreSum += duel.totals.B;
          if (duel.winner === "A") { ra.wins++; rb.losses++; ra.points += 3; }
          else if (duel.winner === "B") { rb.wins++; ra.losses++; rb.points += 3; }
          else { ra.draws++; rb.draws++; ra.points += 1; rb.points += 1; }
          matches.push({ a: a.id, b: b.id, seed: String(seed), totals: duel.totals, winner: duel.winner, hash: duel.hash });
        });
      }
    }
    var rows = Object.keys(table).map(function (k) {
      var r = table[k];
      r.avgScore = r.played ? Math.round((r.scoreSum / r.played) * 10) / 10 : 0;
      return r;
    }).sort(function (x, y) { return y.points - x.points || y.avgScore - x.avgScore; });
    return { rows: rows, matches: matches, seeds: seeds };
  }

  /* ---------- version comparison ---------- */
  function compareVersions(botId, seeds) {
    seeds = seeds || [7, 42, 99];
    var opponents = BOT_DEFS.filter(function (d) { return d.id !== botId; }).slice(0, 3);
    var result = { botId: botId, seeds: seeds, opponents: opponents.map(function (o) { return o.id; }), runs: [], totals: { v1: 0, v2: 0 }, wins: { v1: 0, v2: 0 } };
    opponents.forEach(function (opp) {
      seeds.forEach(function (seed) {
        var d1 = runDuel(seed, getBot(botId, "v1"), getBot(opp.id));
        var d2 = runDuel(seed, getBot(botId, "v2"), getBot(opp.id));
        result.totals.v1 += d1.totals.A; result.totals.v2 += d2.totals.A;
        if (d1.winner === "A") result.wins.v1++;
        if (d2.winner === "A") result.wins.v2++;
        // orders where the focal bot's outcome changed between versions
        var changed = [];
        [0, 1].forEach(function (legIdx) {
          for (var i = 0; i < ORDERS_PER_DUEL; i++) {
            var e1 = d1.legs[legIdx].log[i], e2 = d2.legs[legIdx].log[i];
            var focalSeat = legIdx === 0 ? 0 : 1;
            var won1 = e1.winnerSeat === focalSeat, won2 = e2.winnerSeat === focalSeat;
            if (won1 !== won2 || e1.bids[focalSeat] !== e2.bids[focalSeat]) {
              changed.push({ leg: legIdx + 1, index: i, size: e1.size, ceiling: e1.ceiling,
                bidV1: e1.bids[focalSeat], bidV2: e2.bids[focalSeat], wonV1: won1, wonV2: won2 });
            }
          }
        });
        result.runs.push({ opponent: opp.id, seed: String(seed),
          v1: { score: d1.totals.A, oppScore: d1.totals.B, winner: d1.winner, hash: d1.hash },
          v2: { score: d2.totals.A, oppScore: d2.totals.B, winner: d2.winner, hash: d2.hash },
          changedOrders: changed });
      });
    });
    return result;
  }

  var api = {
    ORDERS_PER_DUEL: ORDERS_PER_DUEL, START_CAPACITY: START_CAPACITY, COST_PER_UNIT: COST_PER_UNIT,
    makeRng: makeRng, fnvHash: fnvHash, generateOrders: generateOrders,
    BOT_DEFS: BOT_DEFS, getBot: getBot, runLeg: runLeg, runDuel: runDuel,
    runLeaderboard: runLeaderboard, compareVersions: compareVersions, clampBid: clampBid
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.ArenaCore = api;
})(typeof window !== "undefined" ? window : globalThis);
