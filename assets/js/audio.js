/* Tiny synthesised sound engine — no audio files, works offline. */
(function () {
  "use strict";

  var ctx = null;
  var master = null;
  var enabled = true;
  var noiseBuffer = null;

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);

    var len = Math.floor(ctx.sampleRate * 1.2);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = noiseBuffer.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function now() {
    return ctx ? ctx.currentTime : 0;
  }

  function tone(opts) {
    if (!enabled) return;
    var c = ensure();
    if (!c) return;
    if (c.state === "suspended") c.resume();
    var t0 = now() + (opts.delay || 0);
    var dur = opts.dur || 0.12;
    var osc = c.createOscillator();
    var g = c.createGain();
    osc.type = opts.type || "sine";
    osc.frequency.setValueAtTime(opts.from, t0);
    if (opts.to && opts.to !== opts.from) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + dur);
    }
    var peak = opts.gain == null ? 0.25 : opts.gain;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(opts) {
    if (!enabled) return;
    var c = ensure();
    if (!c || !noiseBuffer) return;
    if (c.state === "suspended") c.resume();
    var t0 = now() + (opts.delay || 0);
    var dur = opts.dur || 0.2;
    var src = c.createBufferSource();
    src.buffer = noiseBuffer;
    var filt = c.createBiquadFilter();
    filt.type = opts.filter || "lowpass";
    filt.frequency.setValueAtTime(opts.from || 1800, t0);
    if (opts.to) filt.frequency.exponentialRampToValueAtTime(Math.max(60, opts.to), t0 + dur);
    filt.Q.value = opts.q || 0.8;
    var g = c.createGain();
    var peak = opts.gain == null ? 0.18 : opts.gain;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  var SFX = {
    unlock: function () {
      var c = ensure();
      if (c && c.state === "suspended") c.resume();
    },
    setEnabled: function (v) {
      enabled = !!v;
      if (master) master.gain.value = enabled ? 0.55 : 0;
    },
    isEnabled: function () {
      return enabled;
    },
    click: function () {
      tone({ from: 520, to: 380, dur: 0.05, type: "triangle", gain: 0.12 });
    },
    newWord: function () {
      tone({ from: 620, to: 880, dur: 0.07, type: "triangle", gain: 0.16 });
      tone({ from: 980, to: 1180, dur: 0.06, type: "sine", gain: 0.08, delay: 0.045 });
    },
    correct: function () {
      tone({ from: 784, dur: 0.08, type: "triangle", gain: 0.22 });
      tone({ from: 1046, dur: 0.1, type: "triangle", gain: 0.2, delay: 0.06 });
      tone({ from: 1318, dur: 0.12, type: "sine", gain: 0.12, delay: 0.12 });
    },
    skip: function () {
      noise({ from: 2400, to: 300, dur: 0.26, gain: 0.14, filter: "lowpass" });
      tone({ from: 300, to: 170, dur: 0.2, type: "sawtooth", gain: 0.07 });
    },
    tick: function () {
      tone({ from: 1250, dur: 0.035, type: "square", gain: 0.07 });
    },
    countdown: function (n) {
      if (n > 0) {
        tone({ from: 440, dur: 0.12, type: "triangle", gain: 0.2 });
      } else {
        tone({ from: 880, dur: 0.22, type: "triangle", gain: 0.24 });
        tone({ from: 1320, dur: 0.28, type: "sine", gain: 0.14, delay: 0.02 });
      }
    },
    timeUp: function () {
      tone({ from: 420, to: 110, dur: 0.85, type: "sawtooth", gain: 0.18 });
      tone({ from: 210, to: 70, dur: 0.9, type: "square", gain: 0.08 });
      noise({ from: 1200, to: 120, dur: 0.7, gain: 0.1, delay: 0.05 });
    },
    fanfare: function () {
      var notes = [523, 659, 784, 1046];
      notes.forEach(function (f, i) {
        tone({ from: f, dur: 0.22, type: "triangle", gain: 0.18, delay: i * 0.11 });
      });
      tone({ from: 1568, dur: 0.5, type: "sine", gain: 0.1, delay: 0.46 });
    }
  };

  window.SFX = SFX;
})();