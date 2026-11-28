/* Tilt gestures: tilt up = correct, tilt down = skip.
   Calibrated once against how the phone is actually held, so it works in
   any orientation and on any device. */
(function () {
  "use strict";

  var THRESHOLD = 15; // degrees of projection to fire
  var REARM = 6; // degrees back to neutral before re-arming
  var COOLDOWN = 340; // ms between gestures
  var CALIBRATE_MIN = 14; // degrees needed to capture the "up" direction
  var CALIBRATE_HOLD = 90; // ms the tilt must be held

  var Tilt = {
    supported: typeof window.DeviceOrientationEvent !== "undefined",
    available: false,
    enabled: false,
    lastEventAt: 0,
    gotEvent: false,

    _handler: null,
    _onCorrect: null,
    _onSkip: null,
    _onFallback: null,

    beta: 0,
    gamma: 0,
    neutralB: 0,
    neutralG: 0,
    upX: 0,
    upY: -1,
    armed: true,
    needNeutral: false,
    lastFire: 0,
    playing: false,
    calibrating: false,
    _calResolve: null,
    _calStart: 0,
    _calCandidate: null,
    _calCandidateAt: 0,
    _fallbackTimer: null,

    _wrap: function (d) {
      return ((d + 540) % 360) - 180;
    },

    _delta: function () {
      return {
        x: this._wrap(this.beta - this.neutralB),
        y: this.gamma - this.neutralG
      };
    },

    _read: function (e) {
      if (e.beta == null || e.gamma == null) return;
      this.beta = e.beta;
      this.gamma = e.gamma;
      this.lastEventAt = Date.now();
      if (!this.gotEvent) {
        this.gotEvent = true;
        this.available = true;
      }
    },

    _tick: function () {
      var d = this._delta();
      var mag = Math.sqrt(d.x * d.x + d.y * d.y);

      if (this.calibrating) {
        if (mag > CALIBRATE_MIN) {
          if (!this._calCandidate) {
            this._calCandidate = d;
            this._calCandidateAt = Date.now();
          } else if (Date.now() - this._calCandidateAt > CALIBRATE_HOLD) {
            var m = Math.sqrt(
              this._calCandidate.x * this._calCandidate.x +
                this._calCandidate.y * this._calCandidate.y
            ) || 1;
            this.upX = this._calCandidate.x / m;
            this.upY = this._calCandidate.y / m;
            this.calibrating = false;
            this._calCandidate = null;
            this.armed = true;
            this.needNeutral = true;
            if (this._calResolve) {
              var r = this._calResolve;
              this._calResolve = null;
              r({ x: this.upX, y: this.upY });
            }
            return;
          }
        } else {
          this._calCandidate = null;
        }
        return;
      }

      if (!this.playing) return;

      // slow drift correction of neutral while the phone is roughly still
      if (mag < 4) {
        this.neutralB += d.x * 0.02;
        this.neutralG += d.y * 0.02;
      }

      var proj = d.x * this.upX + d.y * this.upY;

      if (this.needNeutral) {
        if (Math.abs(proj) < REARM) this.needNeutral = false;
        return;
      }

      if (!this.armed) {
        if (Math.abs(proj) < REARM) this.armed = true;
        return;
      }

      if (Math.abs(proj) < THRESHOLD) return;
      if (Date.now() - this.lastFire < COOLDOWN) return;

      this.lastFire = Date.now();
      this.armed = false;
      if (proj > 0) {
        if (this._onCorrect) this._onCorrect();
      } else {
        if (this._onSkip) this._onSkip();
      }
    },

    _onOrientation: function (e) {
      this._read(e);
      this._tick();
    },

    enable: function () {
      var self = this;
      if (this.enabled) return Promise.resolve({ ok: this.available });
      if (!this.supported) return Promise.resolve({ ok: false, unsupported: true });

      var attach = function () {
        if (self._handler) return;
        self._handler = function (e) {
          self._onOrientation(e);
        };
        window.addEventListener("deviceorientation", self._handler, true);
        self.enabled = true;

        self._fallbackTimer = setTimeout(function () {
          if (!self.gotEvent && self._onFallback) self._onFallback();
        }, 2200);
      };

      var req =
        typeof window.DeviceOrientationEvent.requestPermission === "function"
          ? window.DeviceOrientationEvent.requestPermission()
          : Promise.resolve("granted");

      return Promise.resolve(req)
        .then(function (res) {
          if (res === "granted" || res === undefined || res === true) {
            attach();
            return { ok: true };
          }
          return { ok: false, denied: true };
        })
        .catch(function () {
          return { ok: false, error: true };
        });
    },

    calibrate: function () {
      var self = this;
      this.calibrating = true;
      this._calCandidate = null;
      this._calStart = Date.now();
      this.neutralB = this.beta;
      this.neutralG = this.gamma;
      return new Promise(function (resolve) {
        self._calResolve = resolve;
        setTimeout(function () {
          if (self.calibrating && self._calResolve) {
            self.calibrating = false;
            self._calResolve = null;
            resolve(null);
          }
        }, 6000);
      });
    },

    cancelCalibrate: function () {
      if (!this.calibrating) return;
      this.calibrating = false;
      this._calCandidate = null;
      if (this._calResolve) {
        var r = this._calResolve;
        this._calResolve = null;
        r(null);
      }
    },

    start: function (opts) {
      this._onCorrect = opts.onCorrect;
      this._onSkip = opts.onSkip;
      this._onFallback = opts.onFallback;
      this.playing = true;
      this.armed = true;
      this.needNeutral = true;
      this.lastFire = 0;
    },

    stop: function () {
      this.playing = false;
      this.calibrating = false;
      this._calCandidate = null;
      this._onCorrect = null;
      this._onSkip = null;
    },

    rebase: function () {
      this.neutralB = this.beta;
      this.neutralG = this.gamma;
      this.armed = true;
      this.needNeutral = true;
    },

    destroy: function () {
      this.stop();
      if (this._handler) {
        window.removeEventListener("deviceorientation", this._handler, true);
        this._handler = null;
      }
      if (this._fallbackTimer) clearTimeout(this._fallbackTimer);
      this.enabled = false;
    }
  };

  window.Tilt = Tilt;
})();