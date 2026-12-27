"use strict";
const assert = require("node:assert");
const C = require("./game/arena-core.js");

// orders: 30, size 1-5, ceiling 8-28 and above cost
for (const seed of [1, 42, "hello", 9999]) {
  const orders = C.generateOrders(seed);
  assert.strictEqual(orders.length, 30);
  for (const o of orders) {
    assert.ok(o.size >= 1 && o.size <= 5);
    assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
    assert.ok(o.ceiling > o.cost, "ceiling above cost");
    assert.strictEqual(o.cost, o.size * 3);
  }
  assert.deepStrictEqual(C.generateOrders(seed), orders, "orders deterministic");
}

// determinism: same seed+bots => identical log + hash
const d1 = C.runDuel(42, C.getBot("taktik"), C.getBot("zufall"));
const d2 = C.runDuel(42, C.getBot("taktik"), C.getBot("zufall"));
assert.strictEqual(d1.hash, d2.hash);
assert.deepStrictEqual(d1.legs, d2.legs);
assert.notStrictEqual(C.runDuel(43, C.getBot("taktik"), C.getBot("zufall")).hash, d1.hash);

// scoring / capacity invariants across all bot pairs and several seeds
for (const a of C.BOT_DEFS) for (const b of C.BOT_DEFS) {
  if (a.id === b.id) continue;
  for (const seed of [1, 7, 42, 123]) {
    const duel = C.runDuel(seed, C.getBot(a.id), C.getBot(b.id));
    assert.strictEqual(duel.legs.length, 2);
    let recomputed = { A: 0, B: 0 };
    duel.legs.forEach((leg, legIdx) => {
      assert.strictEqual(leg.log.length, 30);
      const cap = [24, 24], score = [0, 0];
      for (const e of leg.log) {
        e.bids.forEach((bid, seat) => {
          if (bid !== null) {
            assert.ok(Number.isInteger(bid) && bid > e.cost && bid <= e.ceiling, "valid bid range");
            assert.ok(cap[seat] >= e.size, "bidder had capacity");
          }
        });
        if (e.winnerSeat >= 0) {
          const other = 1 - e.winnerSeat;
          if (e.bids[other] !== null) assert.ok(e.bids[e.winnerSeat] <= e.bids[other], "lowest wins");
          if (e.bids[0] !== null && e.bids[0] === e.bids[1]) assert.strictEqual(e.winnerSeat, 0, "tie -> seat 0");
          assert.strictEqual(e.earned, e.bids[e.winnerSeat] - e.cost);
          cap[e.winnerSeat] -= e.size;
          score[e.winnerSeat] += e.earned;
        } else {
          assert.strictEqual(e.earned, 0);
          assert.deepStrictEqual(e.bids, [null, null]);
        }
        assert.deepStrictEqual(e.capacityAfter, cap);
        assert.deepStrictEqual(e.scoreAfter, score);
        assert.ok(cap[0] >= 0 && cap[1] >= 0, "capacity never negative");
      }
      assert.deepStrictEqual(leg.scores, score);
      // seat swap: leg1 seat0 = A, leg2 seat1 = A
      if (legIdx === 0) { recomputed.A += score[0]; recomputed.B += score[1]; }
      else { recomputed.B += score[0]; recomputed.A += score[1]; }
    });
    assert.deepStrictEqual(duel.totals, recomputed);
    assert.strictEqual(duel.winner, duel.totals.A > duel.totals.B ? "A" : duel.totals.B > duel.totals.A ? "B" : "draw");
  }
}

// identical bots: seat priority cancels out over two legs -> draw with equal totals
const mirror = C.runDuel(5, C.getBot("sprint"), C.getBot("sprint"));
assert.strictEqual(mirror.totals.A, mirror.totals.B);

// invalid bids from a rogue bot are clamped to pass
const rogue = { id: "rogue", name: "Rogue", version: "v1", fn: () => 9999 };
const rd = C.runDuel(3, rogue, C.getBot("marge"));
for (const leg of rd.legs) for (const e of leg.log) {
  const rogueSeat = leg === rd.legs[0] ? 0 : 1;
  assert.strictEqual(e.bids[rogueSeat], null);
}

// leaderboard sanity
const lb = C.runLeaderboard();
assert.strictEqual(lb.rows.length, 4);
for (const r of lb.rows) {
  assert.strictEqual(r.played, 36); // 3 opponents x 12 seeds
  assert.strictEqual(r.wins + r.draws + r.losses, r.played);
  assert.strictEqual(r.points, r.wins * 3 + r.draws);
}
console.log("leaderboard:", lb.rows.map(r => `${r.name} ${r.points}pts avg${r.avgScore}`).join(" | "));

// version comparison runs and is deterministic
const cmp1 = C.compareVersions("taktik");
const cmp2 = C.compareVersions("taktik");
assert.deepStrictEqual(cmp1.totals, cmp2.totals);
assert.strictEqual(cmp1.runs.length, 9); // 3 opponents x 3 seeds
console.log("taktik v1 vs v2 totals:", cmp1.totals, "wins:", cmp1.wins);

console.log("ALL TESTS PASSED");
