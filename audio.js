// Zero-dependency Web Audio API synthesizer for SkyPulse: Reflex Arena.
// Generates crisp arcade/esports sound effects offline at event booths.

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== "undefined") {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration = 0.09, type = "triangle", gainVal = 0.14, slideTo = null) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  hit(combo = 1) {
    const pitch = Math.min(1100, 440 + combo * 24);
    this.tone(pitch, 0.08, "triangle", 0.14, pitch * 1.25);
  }

  goldHit() {
    this.tone(660, 0.09, "sine", 0.16, 990);
    setTimeout(() => this.tone(990, 0.13, "triangle", 0.14, 1320), 55);
  }

  decoyHit() {
    this.tone(170, 0.22, "sawtooth", 0.16, 75);
  }

  miss() {
    this.tone(210, 0.08, "square", 0.06, 150);
  }

  overdrive() {
    [440, 554, 659, 880].forEach((f, idx) => {
      setTimeout(() => this.tone(f, 0.16, "sawtooth", 0.1), idx * 65);
    });
  }

  finish() {
    [523, 659, 784, 1046].forEach((f, idx) => {
      setTimeout(() => this.tone(f, 0.22, "triangle", 0.14), idx * 90);
    });
  }
}
