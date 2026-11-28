/* Tilt gestures: tilt up = correct, tilt down = skip.
   Two-direction calibration (up and down are learned separately) plus a
   stable-neutral re-arm so one small tilt can never fire twice. */
(function () {
  "use strict";

  var THRESHOLD = 13; // degrees of projection to fire
  var REARM = 6; // degrees considered "back at level"
  var STABLE = 120; // ms that must be spent at level before re-arming
  var COOLDOWN = 420; // ms between gestures
  var CAL_MIN = 12; // degrees needed to capture a direction
  var CAL_HOLD = 120; // ms the tilt must be held while averaging
  var CAL_TIMEOUT = 12000;
  var FIRST_READING = 2500;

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
    downX: 0,
    downY: 1,

    armed: false,
    needNeutral: true,
    stableSince: 0,
    playing: false,
    calibrating: false,
    calibPhase: "up",
    downArmed: false,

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
        up: d.x * this.upX + d.y * this.upY,
        down: d.x * this.downX + d.y * this.downY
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

    _avg: function (d) {
      if (!this._calCandidate) {
        this._calCandidate = { x: d.x, y: d.y, n: 1 };
        this._calCandidateAt = Date.now();
      } else {
        this._calCandidate.x += d.x;
        this._calCandidate.y += d.y;
        this._calCandidate.n++;
      }
    },

    _takeAvg: function () {
      var c = this._calCandidate;
      var n = c ? c.n : 1;
      var x = c ? c.x / n : 0;
      var y = c ? c.y / n : 0;
      var m = Math.sqrt(x * x + y * y) || 1;
      return { x: x / m, y: y / m };
    },

    _tick: function () {
      var now = Date.now();

      if (this.calibrating) {
        var d = this._delta();
        var mag = Math.sqrt(d.x * d.x + d.y * d.y);

        if (this.calibPhase === "up") {
          if (mag > CAL_MIN) {
            this._avg(d);
            if (now - this._calCandidateAt > CAL_HOLD) {
              var u = this._takeAvg();
              this.upX = u.x;
              this.upY = u.y;
              this.downX = -u.x;
              this.downY = -u.y;
              this.calibPhase = "down";
              this._calCandidate = null;
              this.downArmed = false;
              this.stableSince = 0;
              return;
            }
          } else {
            this._calCandidate = null;
          }
          return;
        }

        // phase down: wait until the phone is back at level first
        if (!this.downArmed) {
          if (mag < REARM) this.downArmed = true;
          return;
        }
        if (mag < REARM) {
          this._calCandidate = null;
          return;
        }

        // ignore a tilt that is still the "up" direction
        if (d.x * this.upX + d.y * this.upY > -4) {
          this._calCandidate = null;
          return;
        }

        if (mag > CAL_MIN) {
          this._avg(d);
          if (now - this._calCandidateAt > CAL_HOLD) {
            var v = this._takeAvg();
            this.downX = v.x;
            this.downY = v.y;
            this.calibrating = false;
            this._calCandidate = null;
            this.armed = false;
            this.needNeutral = true;
            this.stableSince = 0;
            this._finishCalibrate({ up: { x: this.upX, y: this.upY }, down: { x: v.x, y: v.y } });
          }
        } else {
          this._calCandidate = null;
        }
        return;
      }

      if (!this.playing || !this.hasReading) return;

      var delta = this._delta();
      var m = Math.sqrt(delta.x * delta.x + delta.y * delta.y);

      if (m < 4) {
        this.neutralB += delta.x * 0.02;
        this.neutralG += delta.y * 0.02;
      }

      var pu = delta.x * this.upX + delta.y * this.upY;
      var pd = delta.x * this.downX + delta.y * this.downY;
      var near = Math.abs(pu) < REARM && Math.abs(pd) < REARM;

      if (this.needNeutral) {
        if (near) {
          this.needNeutral = false;
          this.armed = true;
          this.stableSince = 0;
        }
        return;
      }

      if (!this.armed) {
        if (near) {
          this.armed = true;
          this.stableSince = 0;
        }
        return;
      }

      if (near) {
        this.stableSince = 0;
        return;
      }

      if (now - this.lastFire < COOLDOWN) return;

      if (pu > THRESHOLD && pu >= pd) {
        this.lastFire = now;
        this.armed = false;
        this.stableSince = 0;
        if (this._onCorrect) this._onCorrect();
      } else if (pd > THRESHOLD && pd > pu) {
        this.lastFire = now;
        this.armed = false;
        this.stableSince = 0;
        if (this._onSkip) this._onSkip();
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
      this.calibPhase = "up";
      this.downArmed = false;
      this._calCandidate = null;
      this.armed = false;
      this.needNeutral = true;
      this.stableSince = 0;

      var begin = function () {
        if (!self.hasReading) return;
        self.neutralB = self.beta;
        self.neutralG = self.gamma;
        self._calCandidate = null;
        self.downArmed = false;
        self.stableSince = 0;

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
      this.armed = false;
      this.needNeutral = true;
      this.stableSince = 0;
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
      this.armed = false;
      this.needNeutral = true;
      this.stableSince = 0;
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