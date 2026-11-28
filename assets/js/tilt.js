/* Tilt gestures: tilt up = correct, tilt down = skip.
   Calibrated once against how the phone is actually held, so it works in
   any orientation and on any device. */
(function () {
  "use strict";

  var THRESHOLD = 11; // degrees of projection to fire
  var REARM = 5; // degrees back to neutral before re-arming
  var COOLDOWN = 300; // ms between gestures
  var CAL_MIN = 11; // degrees needed to capture the "up" direction
  var CAL_HOLD = 70; // ms the tilt must be held
  var CAL_TIMEOUT = 9000; // give up calibrating after this
  var FIRST_READING = 2500; // wait this long for the first sensor event

  var Tilt = {
    supported: typeof window.DeviceOrientationEvent !== "undefined",
    available: false,
    enabled: false,
    gotEvent: false,
    hasReading: false,

    beta: 0,
    gamma: 0,
    neutralB: 0,
    neutralG: 0,
    upX: 0,
    upY: -1,

    armed: true,
    needNeutral: false,
    playing: false,
    calibrating: false,

    _handler: null,
    _onCorrect: null,
    _onSkip: null,
    _calResolve: null,
    _calCandidate: null,
    _calCandidateAt: 0,
    _calTimer: null,
    lastFire: 0,

    _wrap: function (d) {
      return ((d + 540) % 360) - 180;
    },

    _delta: function () {
      if (!this.hasReading) return { x: 0, y: 0 };
      return {
        x: this._wrap(this.beta - this.neutralB),
        y: this.gamma - this.neutralG
      };
    },

    getLevel: function () {
      var d = this._delta();
      var mag = Math.sqrt(d.x * d.x + d.y * d.y);
      return {
        x: d.x,
        y: d.y,
        mag: mag,
        proj: d.x * this.upX + d.y * this.upY
      };
    },

    _read: function (e) {
      if (e.beta == null || e.gamma == null) return;
      if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
      this.beta = e.beta;
      this.gamma = e.gamma;
      this.hasReading = true;
      if (!this.gotEvent) {
        this.gotEvent = true;
        this.available = true;
        if (!this.calibrating && !this.playing) {
          this.neutralB = this.beta;
          this.neutralG = this.gamma;
        }
      }
    },

    _tick: function () {
      if (this.calibrating) {
        var d = this._delta();
        var mag = Math.sqrt(d.x * d.x + d.y * d.y);
        if (mag > CAL_MIN) {
          if (!this._calCandidate) {
            this._calCandidate = { x: d.x, y: d.y };
            this._calCandidateAt = Date.now();
          } else if (Date.now() - this._calCandidateAt > CAL_HOLD) {
            var m =
              Math.sqrt(
                this._calCandidate.x * this._calCandidate.x +
                  this._calCandidate.y * this._calCandidate.y
              ) || 1;
            this.upX = this._calCandidate.x / m;
            this.upY = this._calCandidate.y / m;
            this.calibrating = false;
            this._calCandidate = null;
            this.armed = true;
            this.needNeutral = true;
            this._finishCalibrate({ x: this.upX, y: this.upY });
            return;
          }
        } else {
          this._calCandidate = null;
        }
        return;
      }

      if (!this.playing || !this.hasReading) return;

      var delta = this._delta();
      var mag = Math.sqrt(delta.x * delta.x + delta.y * delta.y);

      if (mag < 4) {
        this.neutralB += delta.x * 0.02;
        this.neutralG += delta.y * 0.02;
      }

      var proj = delta.x * this.upX + delta.y * this.upY;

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
      } else if (this._onSkip) {
        this._onSkip();
      }
    },

    _onOrientation: function (e) {
      this._read(e);
      this._tick();
    },

    _finishCalibrate: function (value) {
      if (this._calTimer) {
        clearTimeout(this._calTimer);
        this._calTimer = null;
      }
      if (this._calResolve) {
        var r = this._calResolve;
        this._calResolve = null;
        r(value);
      }
    },

    enable: function () {
      var self = this;
      if (this.enabled) {
        return Promise.resolve({ ok: this.available || this.gotEvent });
      }
      if (!this.supported) {
        return Promise.resolve({ ok: false, unsupported: true });
      }

      var attach = function () {
        if (self._handler) return;
        self._handler = function (e) {
          self._onOrientation(e);
        };
        window.addEventListener("deviceorientation", self._handler, true);
        self.enabled = true;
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
      this.armed = true;
      this.needNeutral = true;

      var begin = function () {
        if (!self.hasReading) return;
        self.neutralB = self.beta;
        self.neutralG = self.gamma;
        self._calCandidate = null;

        if (self._calTimer) clearTimeout(self._calTimer);
        self._calTimer = setTimeout(function () {
          if (self.calibrating) {
            self.calibrating = false;
            self._finishCalibrate(null);
          }
        }, CAL_TIMEOUT);
      };

      if (this.hasReading) {
        begin();
      } else {
        var waited = 0;
        var poll = setInterval(function () {
          waited += 100;
          if (self.hasReading) {
            clearInterval(poll);
            begin();
          } else if (waited >= FIRST_READING) {
            clearInterval(poll);
            self.calibrating = false;
            self._finishCalibrate(null);
          }
        }, 100);
      }

      return new Promise(function (resolve) {
        self._calResolve = resolve;
      });
    },

    cancelCalibrate: function () {
      if (!this.calibrating) return;
      this.calibrating = false;
      this._calCandidate = null;
      this._finishCalibrate(null);
    },

    start: function (opts) {
      this._onCorrect = opts.onCorrect;
      this._onSkip = opts.onSkip;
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
      if (this._calTimer) {
        clearTimeout(this._calTimer);
        this._calTimer = null;
      }
      this._finishCalibrate(null);
    },

    rebase: function () {
      if (!this.hasReading) return;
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
      this.enabled = false;
    }
  };

  window.Tilt = Tilt;
})();