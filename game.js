// 60fps Canvas gameplay engine for SkyPulse: Reflex Arena.

import {
  GAME_MODES,
  DEFAULT_LEADERBOARD,
  computeHitPoints,
  summarizeRun,
  mergeLeaderboard,
} from "./scoring.js";
import { SoundFX } from "./audio.js";

const STORAGE_KEY = "skypulse_booth_leaderboard_v1";

class ReflexArenaGame {
  constructor() {
    this.canvas = document.getElementById("arenaCanvas");
    this.ctx = this.canvas.getContext("2d");
    this.sfx = new SoundFX();

    this.mode = "flick";
    this.running = false;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.misses = 0;
    this.reactionSamples = [];
    this.timeLeft = 45;
    this.overdriveActive = false;
    this.lastFrameTs = 0;
    this.spawnTimer = 0;

    this.targets = [];
    this.particles = [];
    this.floaters = [];
    this.nextChainNum = 1;
    this.lastSummary = null;

    this.leaderboard = this.loadLeaderboard();
    this.bindUI();
    this.renderLeaderboard();
    this.drawIdleBackground(0);
  }

  loadLeaderboard() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [...DEFAULT_LEADERBOARD];
  }

  saveLeaderboard() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.leaderboard));
    } catch {}
  }

  bindUI() {
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.running) return;
        this.mode = btn.dataset.mode;
        document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const cfg = GAME_MODES[this.mode];
        document.getElementById("overlayModeTitle").textContent = cfg.name;
        document.getElementById("overlayModeDesc").textContent =
          `${cfg.subtitle} Last 10 seconds = 2x OVERDRIVE.`;
      });
    });

    document.getElementById("startBtn").addEventListener("click", () => this.startRound());
    document.getElementById("playAgainBtn").addEventListener("click", () => this.startRound());

    document.getElementById("muteBtn").addEventListener("click", (e) => {
      this.sfx.muted = !this.sfx.muted;
      e.currentTarget.textContent = this.sfx.muted ? "🔇 SFX: OFF" : "🔊 SFX: ON";
    });

    document.getElementById("kioskBtn").addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    document.getElementById("saveScoreForm").addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!this.lastSummary) return;
      const tagInput = document.getElementById("playerTag");
      this.leaderboard = mergeLeaderboard(this.leaderboard, {
        tag: tagInput.value,
        mode: this.mode,
        score: this.lastSummary.score,
        accuracyPct: this.lastSummary.accuracyPct,
        avgReactionMs: this.lastSummary.avgReactionMs,
        tier: this.lastSummary.rank.tier,
      });
      this.saveLeaderboard();
      this.renderLeaderboard();
      tagInput.value = "";
      tagInput.placeholder = "Posted! Play again ->";
    });

    this.canvas.addEventListener("pointerdown", (ev) => this.handlePointer(ev));

    window.addEventListener("keydown", (ev) => {
      if (ev.code === "Space" && document.activeElement?.tagName !== "INPUT") {
        ev.preventDefault();
        if (!this.running) this.startRound();
      }
    });
  }

  startRound() {
    this.running = true;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.misses = 0;
    this.reactionSamples = [];
    this.timeLeft = GAME_MODES[this.mode].durationSec;
    this.overdriveActive = false;
    this.targets = [];
    this.particles = [];
    this.floaters = [];
    this.spawnTimer = 0;
    this.nextChainNum = 1;

    document.getElementById("startOverlay").classList.add("hidden");
    document.getElementById("resultOverlay").classList.add("hidden");
    document.getElementById("canvasWrap").classList.remove("overdrive");
    document.querySelector(".timer-box").classList.remove("overdrive");

    if (this.mode === "blitz") {
      this.spawnBlitzChain();
    } else {
      this.spawnTarget();
      this.spawnTarget();
    }

    this.updateHud();
    this.lastFrameTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  spawnTarget() {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const pad = 68;
    const now = performance.now();

    if (this.mode === "defuse") {
      const edge = Math.floor(Math.random() * 4);
      let x, y;
      if (edge === 0) { x = pad + Math.random() * (w - pad * 2); y = 40; }
      else if (edge === 1) { x = w - 40; y = pad + Math.random() * (h - pad * 2); }
      else if (edge === 2) { x = pad + Math.random() * (w - pad * 2); y = h - 40; }
      else { x = 40; y = pad + Math.random() * (h - pad * 2); }

      const cx = w / 2;
      const cy = h / 2;
      const dx = cx - x;
      const dy = cy - y;
      const dist = Math.hypot(dx, dy) || 1;
      const speed = (this.overdriveActive ? 145 : 105) + Math.random() * 45;
      const isGold = Math.random() < 0.22;
      this.targets.push({
        kind: isGold ? "gold" : "core",
        x,
        y,
        vx: (dx / dist) * speed,
        vy: (dy / dist) * speed,
        r: isGold ? 28 : 34,
        born: now,
        ttl: 4200,
      });
      return;
    }

    // Precision Flick mode
    const roll = Math.random();
    const kind = roll < 0.16 ? "decoy" : roll < 0.36 ? "gold" : "core";
    const r = kind === "gold" ? 27 : kind === "decoy" ? 30 : 35;
    let x = pad + Math.random() * (w - pad * 2);
    let y = pad + Math.random() * (h - pad * 2);
    // Avoid immediate overlap
    for (let tries = 0; tries < 8; tries++) {
      const overlap = this.targets.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r + 18);
      if (!overlap) break;
      x = pad + Math.random() * (w - pad * 2);
      y = pad + Math.random() * (h - pad * 2);
    }
    this.targets.push({
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      r,
      born: now,
      ttl: kind === "gold" ? 1500 : kind === "decoy" ? 1900 : 2200,
    });
  }

  spawnBlitzChain() {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const pad = 80;
    const now = performance.now();
    this.targets = [];
    this.nextChainNum = 1;
    const pts = [];
    for (let n = 1; n <= 4; n++) {
      let x = pad + Math.random() * (w - pad * 2);
      let y = pad + Math.random() * (h - pad * 2);
      for (let tries = 0; tries < 12; tries++) {
        if (!pts.some((p) => Math.hypot(p.x - x, p.y - y) < 115)) break;
        x = pad + Math.random() * (w - pad * 2);
        y = pad + Math.random() * (h - pad * 2);
      }
      pts.push({ x, y });
      this.targets.push({
        kind: "chain",
        num: n,
        x,
        y,
        vx: 0,
        vy: 0,
        r: 34,
        born: now,
        ttl: 5200,
      });
    }
  }

  handlePointer(ev) {
    if (!this.running) return;
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    const px = (ev.clientX - rect.left) * scaleX;
    const py = (ev.clientY - rect.top) * scaleY;
    const now = performance.now();

    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      if (Math.hypot(px - t.x, py - t.y) <= t.r + 6) {
        if (this.mode === "blitz" && t.num !== this.nextChainNum) {
          this.misses += 1;
          this.combo = 0;
          this.sfx.miss();
          this.addFloater(t.x, t.y - 18, `HIT #${this.nextChainNum} FIRST!`, "#f43f5e");
          this.updateHud();
          return;
        }

        const reactionMs = Math.max(80, Math.round(now - t.born));
        const pts = computeHitPoints({
          kind: t.kind,
          combo: this.combo,
          overdrive: this.overdriveActive,
          reactionMs,
        });

        this.targets.splice(i, 1);

        if (t.kind === "decoy") {
          this.score = Math.max(0, this.score + pts);
          this.combo = 0;
          this.misses += 1;
          this.sfx.decoyHit();
          this.burst(t.x, t.y, "#f43f5e", 16);
          this.addFloater(t.x, t.y, `${pts} DECOY`, "#f43f5e");
        } else {
          this.hits += 1;
          this.combo += 1;
          this.maxCombo = Math.max(this.maxCombo, this.combo);
          this.score += pts;
          this.reactionSamples.push(reactionMs);
          if (t.kind === "gold") {
            this.sfx.goldHit();
            this.burst(t.x, t.y, "#fbbf24", 20);
          } else {
            this.sfx.hit(this.combo);
            this.burst(t.x, t.y, "#00aeef", 14);
          }
          this.addFloater(t.x, t.y, `+${pts}`, t.kind === "gold" ? "#fbbf24" : "#38bdf8");

          if (this.mode === "blitz") {
            this.nextChainNum += 1;
            if (this.targets.length === 0) {
              this.spawnBlitzChain();
            }
          }
        }
        this.updateHud();
        return;
      }
    }

    // Clicked empty space
    this.misses += 1;
    this.combo = 0;
    this.sfx.miss();
    this.addFloater(px, py, "MISS", "#94a3b8");
    this.updateHud();
  }

  burst(x, y, color, count = 14) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 70 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.42 + Math.random() * 0.2,
        maxLife: 0.62,
        color,
      });
    }
  }

  addFloater(x, y, text, color) {
    this.floaters.push({ x, y, text, color, life: 0.75 });
  }

  loop(ts) {
    if (!this.running) return;
    const dt = Math.min(0.05, (ts - this.lastFrameTs) / 1000);
    this.lastFrameTs = ts;

    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (!this.overdriveActive && this.timeLeft <= 10 && this.timeLeft > 0) {
      this.overdriveActive = true;
      this.sfx.overdrive();
      document.getElementById("canvasWrap").classList.add("overdrive");
      document.querySelector(".timer-box").classList.add("overdrive");
      this.addFloater(this.canvas.width / 2, 70, "⚡ 2X OVERDRIVE ACTIVATED ⚡", "#fbbf24");
    }

    if (this.timeLeft <= 0) {
      this.finishRound();
      return;
    }

    // Spawn pacing
    if (this.mode !== "blitz") {
      this.spawnTimer += dt;
      const interval = this.overdriveActive ? 0.48 : 0.68;
      const maxTargets = this.overdriveActive ? 5 : 4;
      if (this.spawnTimer >= interval && this.targets.length < maxTargets) {
        this.spawnTimer = 0;
        this.spawnTarget();
      }
    }

    // Update targets
    const now = performance.now();
    const cx = this.canvas.width / 2;
    const cy = this.canvas.height / 2;
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      const age = now - t.born;
      const hitCore = this.mode === "defuse" && Math.hypot(t.x - cx, t.y - cy) < 42;
      if (age >= t.ttl || hitCore) {
        if (t.kind !== "decoy") {
          this.combo = 0;
        }
        this.targets.splice(i, 1);
      }
    }
    if (this.mode === "blitz" && this.targets.length === 0) {
      this.spawnBlitzChain();
    }

    // Update particles & floaters
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.y -= 42 * dt;
      f.life -= dt;
      if (f.life <= 0) this.floaters.splice(i, 1);
    }

    this.renderFrame(now);
    this.updateHud();
    requestAnimationFrame((nextTs) => this.loop(nextTs));
  }

  drawIdleBackground(ts) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.fillStyle = "#040712";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(0, 174, 239, 0.08)";
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 45) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 45) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Center energy core ring
    const pulse = 36 + Math.sin(ts / 350) * 4;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, pulse, 0, Math.PI * 2);
    ctx.strokeStyle = this.overdriveActive ? "rgba(236, 72, 153, 0.45)" : "rgba(0, 174, 239, 0.28)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  renderFrame(now) {
    this.drawIdleBackground(now);
    const ctx = this.ctx;

    if (this.overdriveActive) {
      ctx.save();
      ctx.fillStyle = "rgba(236, 72, 153, 0.09)";
      ctx.font = "900 44px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("⚡ 2X OVERDRIVE ⚡", this.canvas.width / 2, this.canvas.height / 2 + 16);
      ctx.restore();
    }

    // Draw blitz connector lines
    if (this.mode === "blitz" && this.targets.length > 1) {
      const sorted = [...this.targets].sort((a, b) => a.num - b.num);
      ctx.save();
      ctx.strokeStyle = "rgba(168, 85, 247, 0.45)";
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      sorted.forEach((t, idx) => {
        if (idx === 0) ctx.moveTo(t.x, t.y);
        else ctx.lineTo(t.x, t.y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Draw targets
    for (const t of this.targets) {
      const frac = Math.max(0, 1 - (now - t.born) / t.ttl);
      const primary =
        t.kind === "gold"
          ? "#fbbf24"
          : t.kind === "decoy"
          ? "#f43f5e"
          : t.kind === "chain"
          ? "#a855f7"
          : "#00aeef";

      ctx.save();
      // Decay progress ring
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.strokeStyle = primary;
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Glowing disc
      const grad = ctx.createRadialGradient(t.x - 6, t.y - 6, 4, t.x, t.y, t.r);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.35, primary);
      grad.addColorStop(1, "rgba(5, 8, 20, 0.85)");
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Label inside target
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 18px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lbl =
        t.kind === "decoy" ? "✕" : t.kind === "gold" ? "★" : t.kind === "chain" ? String(t.num) : "●";
      ctx.fillText(lbl, t.x, t.y + 1);
      ctx.restore();
    }

    // Particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floaters
    for (const f of this.floaters) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.life / 0.75);
      ctx.fillStyle = f.color;
      ctx.font = "800 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  updateHud() {
    const total = this.hits + this.misses;
    const acc = total > 0 ? Math.round((this.hits / total) * 100) : 100;
    const avg =
      this.reactionSamples.length > 0
        ? Math.round(this.reactionSamples.reduce((a, b) => a + b, 0) / this.reactionSamples.length)
        : 0;
    document.getElementById("hudScore").textContent = String(this.score);
    document.getElementById("hudCombo").textContent = `${this.combo}x`;
    document.getElementById("hudAcc").textContent = `${acc}%`;
    document.getElementById("hudReact").textContent = avg ? `${avg} ms` : "-- ms";
    document.getElementById("hudTimer").textContent = `${this.timeLeft.toFixed(1)}s`;
  }

  finishRound() {
    this.running = false;
    this.sfx.finish();
    this.lastSummary = summarizeRun({
      score: this.score,
      hits: this.hits,
      misses: this.misses,
      maxCombo: this.maxCombo,
      reactionSamples: this.reactionSamples,
    });
    document.getElementById("resRankBadge").textContent =
      `${this.lastSummary.rank.badge} ${this.lastSummary.rank.tier}`;
    document.getElementById("resScoreBig").textContent = `${this.lastSummary.score} PTS`;
    document.getElementById("resAcc").textContent = `${this.lastSummary.accuracyPct}%`;
    document.getElementById("resReact").textContent = `${this.lastSummary.avgReactionMs} ms`;
    document.getElementById("resCombo").textContent = `${this.lastSummary.maxCombo}x`;
    document.getElementById("resHits").textContent = String(this.lastSummary.hits);
    document.getElementById("resultOverlay").classList.remove("hidden");
  }

  renderLeaderboard() {
    const list = document.getElementById("leaderboardList");
    list.innerHTML = "";
    this.leaderboard.forEach((entry, idx) => {
      const li = document.createElement("li");
      li.className = "lb-item";
      const rCls = idx === 0 ? "top1" : idx === 1 ? "top2" : idx === 2 ? "top3" : "";
      li.innerHTML = `
        <div class="lb-left">
          <span class="lb-rank ${rCls}">${idx + 1}</span>
          <div>
            <strong>${entry.tag}</strong>
            <span class="lb-meta">${entry.mode.toUpperCase()} · ${entry.accuracyPct}% · ${entry.avgReactionMs}ms</span>
          </div>
        </div>
        <span class="lb-score">${entry.score}</span>
      `;
      list.appendChild(li);
    });
  }
}

window.skyPulseGame = new ReflexArenaGame();
