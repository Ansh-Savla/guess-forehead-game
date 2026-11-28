/* Synthesised tactile sound engine for Rung — Web Audio API, zero external files. */
(function (global) {
  "use strict";

  const STORAGE_KEY = "rung_sound_enabled";
  let ctx = null;
  let master = null;
  let enabled = true;
  let noiseBuffer = null;

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) enabled = saved === "1";
  } catch (_) {}

  function ensure() {
    if (ctx) return ctx;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.5 : 0;
    master.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 0.4);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.08));
    }
    return ctx;
  }

  function resume() {
    const c = ensure();
    if (c && c.state === "suspended") {
      c.resume().catch(() => {});
    }
    return c;
  }

  function tone(opts) {
    if (!enabled) return;
    const c = resume();
    if (!c) return;
    const t0 = c.currentTime + (opts.delay || 0);
    const dur = opts.dur || 0.1;
    const osc = c.createOscillator();
    const g = c.createGain();

    osc.type = opts.type || "sine";
    osc.frequency.setValueAtTime(opts.from, t0);
    if (opts.to && opts.to !== opts.from) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + dur);
    }

    const peak = opts.gain == null ? 0.2 : opts.gain;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.014, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noiseClick(freq, dur, gain) {
    if (!enabled) return;
    const c = resume();
    if (!c || !noiseBuffer) return;
    const t0 = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = c.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq, t0);
    filter.Q.value = 1.6;

    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.01);
  }

  const AudioFX = {
    isEnabled() {
      return enabled;
    },
    setEnabled(val) {
      enabled = !!val;
      if (master) master.gain.value = enabled ? 0.5 : 0;
      try {
        localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
      } catch (_) {}
      if (enabled) this.toggle();
    },
    unlock() {
      resume();
    },
    tap(index) {
      const pitch = 440 + ((index || 0) % 6) * 28;
      noiseClick(2200, 0.028, 0.09);
      tone({ from: pitch, to: pitch * 0.72, dur: 0.042, type: "triangle", gain: 0.09 });
    },
    erase() {
      noiseClick(1100, 0.024, 0.06);
      tone({ from: 290, to: 210, dur: 0.045, type: "sine", gain: 0.08 });
    },
    step(stepCount) {
      const base = 440 * Math.pow(1.045, Math.min(stepCount || 1, 10));
      tone({ from: base, dur: 0.11, type: "triangle", gain: 0.17 });
      tone({ from: base * 1.5, dur: 0.14, type: "sine", gain: 0.09, delay: 0.045 });
    },
    error() {
      tone({ from: 210, to: 155, dur: 0.09, type: "triangle", gain: 0.16 });
      tone({ from: 175, to: 130, dur: 0.11, type: "triangle", gain: 0.14, delay: 0.075 });
    },
    undo() {
      tone({ from: 520, to: 340, dur: 0.09, type: "triangle", gain: 0.12 });
      tone({ from: 380, to: 280, dur: 0.08, type: "sine", gain: 0.07, delay: 0.04 });
    },
    hint() {
      tone({ from: 659.25, dur: 0.12, type: "sine", gain: 0.13 });
      tone({ from: 880, dur: 0.16, type: "sine", gain: 0.12, delay: 0.065 });
      tone({ from: 1174.66, dur: 0.22, type: "triangle", gain: 0.08, delay: 0.13 });
    },
    toggle() {
      tone({ from: 600, to: 760, dur: 0.055, type: "sine", gain: 0.1 });
    },
    win() {
      const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
      notes.forEach((freq, i) => {
        tone({ from: freq, dur: 0.26, type: "triangle", gain: 0.15, delay: i * 0.085 });
      });
      tone({ from: 1567.98, dur: 0.55, type: "sine", gain: 0.09, delay: 0.42 });
    }
  };

  global.AudioFX = AudioFX;
})(window);
