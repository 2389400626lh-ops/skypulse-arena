import test from "node:test";
import assert from "node:assert/strict";

import {
  computeHitPoints,
  evaluateRank,
  summarizeRun,
  mergeLeaderboard,
  DEFAULT_LEADERBOARD,
} from "../scoring.js";

test("computeHitPoints applies speed bonus, combo multiplier, overdrive, and decoy penalty", () => {
  const normal = computeHitPoints({ kind: "core", combo: 0, overdrive: false, reactionMs: 600 });
  assert.equal(normal, 100);

  const fastGoldOverdrive = computeHitPoints({ kind: "gold", combo: 10, overdrive: true, reactionMs: 280 });
  // (250 + 60) * 1.5 * 2 = 930
  assert.equal(fastGoldOverdrive, 930);

  const decoy = computeHitPoints({ kind: "decoy", combo: 15, overdrive: true, reactionMs: 200 });
  assert.equal(decoy, -150);
});

test("summarizeRun computes accuracy, average reaction ms, and Challenger rank", () => {
  const res = summarizeRun({
    score: 9800,
    hits: 45,
    misses: 5,
    maxCombo: 24,
    reactionSamples: [280, 320, 300],
  });
  assert.equal(res.accuracyPct, 90);
  assert.equal(res.avgReactionMs, 300);
  assert.equal(res.rank.tier, "SKY CHALLENGER");
});

test("mergeLeaderboard sanitizes gamer tag, sorts descending, and caps at 8 entries", () => {
  const updated = mergeLeaderboard(DEFAULT_LEADERBOARD, {
    tag: "cloud9_mvp!!",
    mode: "flick",
    score: 9999,
    accuracyPct: 95,
    avgReactionMs: 275,
    tier: "SKY CHALLENGER",
  });
  assert.equal(updated[0].tag, "CLOUD9_MVP");
  assert.equal(updated[0].score, 9999);
  assert.ok(updated.length <= 8);
});
