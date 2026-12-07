// Pure scoring, rank evaluation, and kiosk leaderboard engine for SkyPulse: Reflex Arena.

export const GAME_MODES = {
  flick: {
    id: "flick",
    name: "Precision Flick",
    durationSec: 45,
    subtitle: "Hit blue & gold pulse cores before they decay. Avoid red decoys!",
  },
  defuse: {
    id: "defuse",
    name: "Utility Defuse",
    durationSec: 45,
    subtitle: "Intercept moving tactical arcs before they reach the center core.",
  },
  blitz: {
    id: "blitz",
    name: "Micro-Draft Blitz",
    durationSec: 45,
    subtitle: "Clear numbered 1 -> 2 -> 3 -> 4 combo chains in order for pro APM.",
  },
};

export function computeHitPoints({ kind, combo, overdrive, reactionMs }) {
  if (kind === "decoy") {
    return -150;
  }
  const base = kind === "gold" ? 250 : kind === "chain" ? 180 : 100;
  const speedBonus = reactionMs <= 350 ? 60 : reactionMs <= 550 ? 30 : 0;
  const comboMult = Math.min(4.0, 1 + Math.floor(combo / 5) * 0.25);
  const overdriveMult = overdrive ? 2.0 : 1.0;
  return Math.round((base + speedBonus) * comboMult * overdriveMult);
}

export function evaluateRank(score, accuracyPct) {
  if (score >= 9500 && accuracyPct >= 82) return { tier: "SKY CHALLENGER", badge: "👑", color: "#fbbf24" };
  if (score >= 7000 && accuracyPct >= 75) return { tier: "APEX IMMORTAL", badge: "⚡", color: "#c084fc" };
  if (score >= 4800) return { tier: "DIAMOND PRO", badge: "💎", color: "#38bdf8" };
  if (score >= 2800) return { tier: "PLATINUM ACE", badge: "🛡️", color: "#34d399" };
  if (score >= 1400) return { tier: "GOLD CONTENDER", badge: "🔥", color: "#fb923c" };
  return { tier: "ROOKIE CHALLENGER", badge: "🎯", color: "#94a3b8" };
}

export function summarizeRun({ score, hits, misses, maxCombo, reactionSamples }) {
  const totalClicks = hits + misses;
  const accuracyPct = totalClicks > 0 ? Math.round((hits / totalClicks) * 100) : 0;
  const avgReactionMs =
    reactionSamples.length > 0
      ? Math.round(reactionSamples.reduce((a, b) => a + b, 0) / reactionSamples.length)
      : 0;
  const rank = evaluateRank(score, accuracyPct);
  return {
    score: Math.max(0, Math.round(score)),
    hits,
    misses,
    accuracyPct,
    maxCombo,
    avgReactionMs,
    rank,
  };
}

export const DEFAULT_LEADERBOARD = [
  { tag: "STRATOS_9", mode: "flick", score: 8420, accuracyPct: 91, avgReactionMs: 312, tier: "APEX IMMORTAL" },
  { tag: "JET_VEX", mode: "defuse", score: 7150, accuracyPct: 86, avgReactionMs: 348, tier: "APEX IMMORTAL" },
  { tag: "KIRA_GG", mode: "blitz", score: 5640, accuracyPct: 84, avgReactionMs: 385, tier: "DIAMOND PRO" },
  { tag: "NOVA_PULSE", mode: "flick", score: 4210, accuracyPct: 79, avgReactionMs: 410, tier: "PLATINUM ACE" },
];

export function mergeLeaderboard(current, entry, limit = 8) {
  const cleanTag = String(entry.tag || "PLAYER")
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 12) || "PLAYER";
  const next = [
    ...current,
    {
      tag: cleanTag,
      mode: entry.mode,
      score: Math.max(0, Math.round(entry.score)),
      accuracyPct: entry.accuracyPct,
      avgReactionMs: entry.avgReactionMs,
      tier: entry.tier,
    },
  ];
  next.sort((a, b) => b.score - a.score || b.accuracyPct - a.accuracyPct);
  return next.slice(0, limit);
}
