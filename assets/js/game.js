/* Guess? — game controller */
(function () {
  "use strict";

  var $ = function (sel, root) {
    return (root || document).querySelector(sel);
  };
  var $$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };

  var STORE = {
    settings: "guess.settings.v1",
    players: "guess.players.v1",
    cats: "guess.cats.v1"
  };

  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  var DEFAULT_CATS = [
    "dishes",
    "animals",
    "fruits",
    "sports",
    "movies",
    "jobs",
    "objects",
    "cartoons",
    "superheroes",
    "mythology"
  ];

  var S = {
    screen: "home",
    settings: { sound: true, duration: 90, controls: "tilt" },
    selected: {},
    players: [],
    turn: 0,
    deck: [],
    deckPos: 0,
    lastWord: null,
    current: null,
    score: 0,
    skips: 0,
    deadline: 0,
    timerId: null,
    roundActive: false,
    busy: false,
    tapMode: false,
    calibrated: false,
    wakeLock: null,
    started: false
  };

  var RING_LEN = 2 * Math.PI * 27;

  /* ---------------- sound / haptics ---------------- */

  function applySound() {
    if (window.SFX) SFX.setEnabled(S.settings.sound);
    ["soundBtn", "soundBtn2"].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.classList.toggle("is-muted", !S.settings.sound);
    });
    save(STORE.settings, S.settings);
  }

  function buzz(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (e) {}
  }

  /* ---------------- screens ---------------- */

  function show(name) {
    S.screen = name;
    $$(".screen").forEach(function (s) {
      s.classList.toggle("is-active", s.getAttribute("data-screen") === name);
    });
    document.body.setAttribute("data-screen", name);
    try {
      window.scrollTo(0, 0);
    } catch (e) {}
    updateRotate();
    var scroller = $(".setup-scroll");
    if (scroller && name === "setup") scroller.scrollTop = 0;
  }

  function isGameScreen(name) {
    return (
      name === "handoff" ||
      name === "countdown" ||
      name === "playing" ||
      name === "roundEnd"
    );
  }

  function updateRotate() {
    var overlay = document.getElementById("rotateOverlay");
    if (!overlay) return;
    var portrait = window.innerHeight > window.innerWidth;
    var touch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    var small = Math.min(window.innerWidth, window.innerHeight) < 820;
    var on = portrait && isGameScreen(S.screen) && (touch || small);
    overlay.classList.toggle("is-on", on);
  }

  /* ---------------- categories ---------------- */

  function renderCategories() {
    var grid = document.getElementById("catGrid");
    grid.innerHTML = "";
    var cats = window.WORD_CATEGORIES || {};
    Object.keys(cats).forEach(function (id) {
      var cat = cats[id];
      var b = document.createElement("button");
      b.className = "cat" + (S.selected[id] ? " is-on" : "");
      b.setAttribute("data-id", id);
      b.innerHTML =
        '<span class="emoji">' + cat.emoji + "</span>" +
        '<span class="cname">' + cat.name + "</span>" +
        '<span class="count">' + cat.words.length + "</span>";
      b.addEventListener("click", function () {
        if (S.selected[id]) delete S.selected[id];
        else S.selected[id] = true;
        b.classList.toggle("is-on", !!S.selected[id]);
        SFX.click();
        updateSummary();
        save(STORE.cats, S.selected);
      });
      grid.appendChild(b);
    });
  }

  function selectedIds() {
    return Object.keys(S.selected).filter(function (k) {
      return S.selected[k];
    });
  }

  function updateSummary() {
    var ids = selectedIds();
    var total = 0;
    ids.forEach(function (id) {
      var c = window.WORD_CATEGORIES[id];
      if (c) total += c.words.length;
    });
    var summary = document.getElementById("setupSummary");
    summary.textContent =
      ids.length + (ids.length === 1 ? " category" : " categories") + " · " + total + " words";
    document.getElementById("btnStart").disabled = ids.length === 0;
  }

  /* ---------------- players ---------------- */

  function defaultPlayers() {
    return [
      { name: "Player 1", score: 0, correct: 0, skips: 0 },
      { name: "Player 2", score: 0, correct: 0, skips: 0 }
    ];
  }

  function renderPlayers(focusIndex) {
    var list = document.getElementById("playerList");
    list.innerHTML = "";
    S.players.forEach(function (p, i) {
      var row = document.createElement("div");
      row.className = "player-row";

      var idx = document.createElement("span");
      idx.className = "idx";
      idx.textContent = i + 1;

      var input = document.createElement("input");
      input.type = "text";
      input.maxLength = 18;
      input.value = p.name;
      input.placeholder = "Player " + (i + 1);
      input.setAttribute("aria-label", "Player " + (i + 1) + " name");
      input.addEventListener("input", function () {
        p.name = input.value;
        save(STORE.players, S.players.map(function (x) { return x.name; }));
      });

      var rm = document.createElement("button");
      rm.className = "rm";
      rm.setAttribute("aria-label", "Remove player");
      rm.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      rm.addEventListener("click", function () {
        if (S.players.length <= 2) return;
        S.players.splice(i, 1);
        SFX.click();
        renderPlayers();
        save(STORE.players, S.players.map(function (x) { return x.name; }));
      });

      row.appendChild(idx);
      row.appendChild(input);
      row.appendChild(rm);
      list.appendChild(row);
    });

    var add = document.getElementById("addPlayer");
    add.disabled = S.players.length >= 8;

    if (focusIndex != null) {
      var inputs = $$("#playerList input");
      if (inputs[focusIndex]) inputs[focusIndex].focus();
    }
  }

  /* ---------------- deck ---------------- */

  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  function buildDeck() {
    var seen = {};
    var pool = [];
    selectedIds().forEach(function (id) {
      var cat = window.WORD_CATEGORIES[id];
      if (!cat) return;
      cat.words.forEach(function (w) {
        var k = w.toLowerCase();
        if (seen[k]) return;
        seen[k] = true;
        pool.push(w);
      });
    });
    S.deck = shuffle(pool);
    S.deckPos = 0;
    S.lastWord = null;
  }

  function fitWord(text) {
    var el = document.getElementById("wordText");
    var card = document.getElementById("wordCard");
    if (!el || !card || !text) return;

    var cs = getComputedStyle(card);
    var padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    var padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    var maxW = Math.max(120, card.clientWidth - padX - 4);
    var maxH = Math.max(80, card.clientHeight - padY - 4);

    var size = Math.max(24, Math.min(maxH * 0.72, maxW * 0.3, 200));
    el.style.fontSize = size + "px";

    var guard = 0;
    while (guard < 80) {
      var r = el.getBoundingClientRect();
      if (r.width <= maxW + 1 && r.height <= maxH + 1) break;
      var k = Math.min(maxW / Math.max(1, r.width), maxH / Math.max(1, r.height));
      size = Math.max(18, size * Math.min(0.95, k * 0.98));
      el.style.fontSize = size + "px";
      guard++;
    }
    el.style.fontSize = Math.max(18, Math.floor(size)) + "px";
  }

  function nextWord() {
    if (!S.roundActive) return;
    if (S.deckPos >= S.deck.length) {
      var last = S.lastWord;
      S.deck = shuffle(S.deck.slice());
      if (S.deck.length > 1 && S.deck[0] === last) {
        var t = S.deck[0];
        S.deck[0] = S.deck[1];
        S.deck[1] = t;
      }
      S.deckPos = 0;
    }
    var w = S.deck[S.deckPos++];
    if (w == null) return;
    S.lastWord = w;
    S.current = w;

    var el = document.getElementById("wordText");
    el.textContent = w;
    fitWord(w);

    var card = document.getElementById("wordCard");
    if (card.animate) {
      card.animate(
        [
          { transform: "translateY(26px) scale(0.965)", opacity: 0.15 },
          { transform: "translateY(0) scale(1)", opacity: 1 }
        ],
        { duration: 260, easing: "cubic-bezier(.22,.9,.24,1)" }
      );
    }
    if (window.SFX) SFX.newWord();
    buzz(10);
  }

  /* ---------------- hud ---------------- */

  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function updateHud() {
    document.getElementById("hudScore").textContent = S.score;
    document.getElementById("hudPlayer").textContent =
      S.players[S.turn] ? S.players[S.turn].name : "";
  }

  function flash(kind) {
    var f = document.getElementById("flash");
    f.className = "flash";
    void f.offsetWidth;
    f.classList.add(kind);
    if (f.animate) {
      f.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], {
        duration: 380,
        easing: "ease-out"
      });
    }
  }

  function floatScore() {
    var el = document.getElementById("floatScore");
    el.textContent = "+1";
    if (!el.animate) return;
    el.animate(
      [
        { opacity: 0, transform: "translate(-50%, 10px) scale(0.8)" },
        { opacity: 1, transform: "translate(-50%, -8px) scale(1.05)", offset: 0.3 },
        { opacity: 0, transform: "translate(-50%, -46px) scale(1)" }
      ],
      { duration: 620, easing: "cubic-bezier(.2,.8,.3,1)" }
    );
  }

  /* ---------------- round flow ---------------- */

  function correct() {
    if (!S.roundActive || S.busy) return;
    S.busy = true;
    S.score++;
    updateHud();
    flash("good");
    floatScore();
    if (window.SFX) SFX.correct();
    buzz(18);
    setTimeout(function () {
      S.busy = false;
      nextWord();
    }, 110);
  }

  function skip() {
    if (!S.roundActive || S.busy) return;
    S.busy = true;
    S.skips++;
    flash("bad");
    if (window.SFX) SFX.skip();
    buzz(12);
    setTimeout(function () {
      S.busy = false;
      nextWord();
    }, 110);
  }

  function startTimer() {
    var duration = S.settings.duration;
    S.deadline = performance.now() + duration * 1000;
    var lastSecond = duration;
    var wrap = document.getElementById("timerWrap");
    var ring = document.getElementById("ringFg");
    var bar = document.getElementById("progressBar");
    var timeEl = document.getElementById("hudTime");
    var screen = $('[data-screen="playing"]');

    wrap.classList.remove("is-urgent");
    screen.classList.remove("is-urgent");
    bar.classList.remove("is-urgent");
    ring.style.strokeDashoffset = "0";
    timeEl.textContent = fmt(duration);

    clearInterval(S.timerId);
    S.timerId = setInterval(function () {
      if (!S.roundActive) return;
      var remainMs = S.deadline - performance.now();
      var remain = Math.max(0, remainMs / 1000);
      var frac = Math.max(0, Math.min(1, remain / duration));

      ring.style.strokeDashoffset = String(RING_LEN * (1 - frac));
      bar.style.transform = "scaleX(" + frac + ")";
      timeEl.textContent = fmt(remain);

      var urgent = remain <= 10.4;
      wrap.classList.toggle("is-urgent", urgent);
      screen.classList.toggle("is-urgent", urgent);
      bar.classList.toggle("is-urgent", urgent);

      var sec = Math.ceil(remain);
      if (sec !== lastSecond) {
        lastSecond = sec;
        if (sec <= 10 && sec > 0 && window.SFX) SFX.tick();
        if (sec === 10) buzz([20, 40, 20]);
      }

      if (remainMs <= 0) endRound();
    }, 100);
  }

  function stopTimer() {
    clearInterval(S.timerId);
    S.timerId = null;
  }

  function endRound() {
    if (!S.roundActive) return;
    S.roundActive = false;
    stopTimer();
    if (window.Tilt) Tilt.stop();
    releaseWake();

    var p = S.players[S.turn];
    p.score = S.score;
    p.correct = S.score;
    p.skips = S.skips;

    if (window.SFX) SFX.timeUp();
    buzz([70, 50, 140]);

    document.getElementById("endScore").textContent = S.score;
    document.getElementById("endSub").textContent =
      "correct in " + S.settings.duration + " seconds";
    document.getElementById("endStats").innerHTML =
      "<span><b>" + S.skips + "</b> skipped</span><span><b>" +
      (S.turn + 1) +
      "</b> of " +
      S.players.length +
      " turns</span>";

    var last = S.turn >= S.players.length - 1;
    var nb = document.getElementById("btnNext");
    nb.textContent = last
      ? "See final scores"
      : "Next: " + (S.players[S.turn + 1].name || "Player " + (S.turn + 2));

    setTimeout(function () {
      show("roundEnd");
    }, 420);
  }

  /* ---------------- wake lock / fullscreen ---------------- */

  function requestWake() {
    try {
      if ("wakeLock" in navigator) {
        navigator.wakeLock.request("screen").then(function (lock) {
          S.wakeLock = lock;
          lock.addEventListener("release", function () {
            if (S.wakeLock === lock) S.wakeLock = null;
          });
        }).catch(function () {});
      }
    } catch (e) {}
  }

  function releaseWake() {
    try {
      if (S.wakeLock) S.wakeLock.release();
    } catch (e) {}
    S.wakeLock = null;
  }

  async function goFullscreen() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch (e) {}
    try {
      if (screen.orientation && screen.orientation.lock) {
        await screen.orientation.lock("landscape");
      }
    } catch (e) {}
  }

  /* ---------------- calibration ---------------- */

  function wait(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  function setCalibProgress(v) {
    var bar = document.getElementById("calibBar");
    if (bar) bar.style.width = Math.max(0, Math.min(100, v)) + "%";
  }

  var calibToken = 0;

  function setCalibUI(mode) {
    var title = document.getElementById("calibTitle");
    var sub = document.getElementById("calibSub");
    var retry = document.getElementById("calibRetry");
    if (mode === "level") {
      title.textContent = "Hold the phone level";
      sub.textContent =
        "Let the motion sensor settle. You'll calibrate up and down in a moment.";
      retry.hidden = true;
    } else if (mode === "up") {
      title.textContent = "Tilt the top edge up";
      sub.textContent = "Tilt up slowly and hold it there for a moment.";
      retry.hidden = true;
    } else if (mode === "down") {
      title.textContent = "Now tilt it down";
      sub.textContent = "Return to level, then tilt the top edge down and hold.";
      retry.hidden = true;
    } else if (mode === "success") {
      title.textContent = "Got it";
      sub.textContent = "Tilt up for correct, tilt down to skip.";
      retry.hidden = true;
    } else {
      title.textContent = "No motion detected";
      sub.textContent =
        "Motion access may be blocked, or this device has no motion sensor. Allow motion access in your browser settings and try again, or use tap buttons.";
      retry.hidden = false;
    }
  }

  function setCalibProgress(v) {
    var bar = document.getElementById("calibBar");
    if (bar) bar.style.width = Math.max(0, Math.min(100, v)) + "%";
  }

  function setCalibDot(x, y) {
    var dot = document.getElementById("calibDot");
    if (!dot) return;
    var dx = Math.max(-1, Math.min(1, x / 26)) * 34;
    var dy = Math.max(-1, Math.min(1, y / 26)) * 34;
    dot.style.transform = "translate(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px)";
  }

  function hideCalib() {
    var calib = document.getElementById("calib");
    calib.classList.remove("is-on");
    calib.setAttribute("aria-hidden", "true");
  }

  async function runCalibration() {
    var token = ++calibToken;
    var calib = document.getElementById("calib");
    calib.classList.add("is-on");
    calib.setAttribute("aria-hidden", "false");
    setCalibUI("level");
    setCalibProgress(0);
    setCalibDot(0, 0);

    var stage = "level";
    var raf = 0;
    function loop() {
      if (token !== calibToken) return;
      var lvl = Tilt.getLevel();
      setCalibDot(lvl.x, lvl.y);
      setCalibProgress((lvl.mag / 22) * 100);

      if (stage === "level" && lvl.mag > 8 && Tilt.calibPhase === "up") {
        stage = "up";
        setCalibUI("up");
        setCalibProgress(0);
      } else if (Tilt.calibPhase === "down" && stage !== "down") {
        stage = "down";
        setCalibUI("down");
        setCalibProgress(0);
      }
      raf = requestAnimationFrame(loop);
    }
    loop();

    var res = await Tilt.calibrate();
    cancelAnimationFrame(raf);
    if (token !== calibToken) return false;

    if (res) {
      setCalibUI("success");
      setCalibProgress(100);
      setCalibDot(0, 0);
      S.calibrated = true;
      await wait(650);
      if (token !== calibToken) return false;
      hideCalib();
      return true;
    }

    setCalibUI("fail");
    return false;
  }

  /* ---------------- countdown ---------------- */

  function runCountdown() {
    show("countdown");
    var num = document.getElementById("countNum");
    var hint = document.getElementById("countHint");
    var seq = [3, 2, 1, 0];
    var i = 0;

    function step() {
      var n = seq[i];
      num.textContent = n === 0 ? "Go!" : String(n);
      num.classList.remove("pop");
      void num.offsetWidth;
      num.classList.add("pop");
      hint.textContent =
        n === 0 ? (S.tapMode ? "Tap correct" : "Tilt up = correct") : "Get ready";
      if (window.SFX) SFX.countdown(n);
      buzz(n === 0 ? 30 : 12);
      i++;
      if (i < seq.length) {
        setTimeout(step, n === 1 ? 620 : 700);
      } else {
        setTimeout(startRound, 480);
      }
    }
    step();
  }

  function startRound() {
    S.score = 0;
    S.skips = 0;
    S.busy = false;
    S.roundActive = true;
    updateHud();
    document.getElementById("hudScore").textContent = "0";

    var hint = document.getElementById("gestureHint");
    hint.style.opacity = "1";
    document.getElementById("tapControls").hidden = !S.tapMode;
    hint.style.display = S.tapMode ? "none" : "flex";

    if (!S.tapMode && window.Tilt) {
      var lvl = Tilt.getLevel();
      if (lvl.mag < 8) Tilt.rebase();
      Tilt.start({
        onCorrect: correct,
        onSkip: skip
      });
    }

    show("playing");
    requestWake();
    nextWord();
    startTimer();

    setTimeout(function () {
      if (S.roundActive) hint.style.opacity = "0.35";
    }, 5200);
  }

  /* ---------------- final ---------------- */

  function confetti() {
    var box = document.getElementById("confetti");
    box.innerHTML = "";
    var colors = ["#007aff", "#34c759", "#ff3b30", "#8e8e93", "#5ac8fa", "#ffd60a"];
    for (var i = 0; i < 46; i++) {
      var s = document.createElement("i");
      s.style.left = Math.random() * 100 + "%";
      s.style.background = colors[i % colors.length];
      s.style.setProperty("--dx", (Math.random() * 160 - 80).toFixed(0) + "px");
      s.style.animationDuration = (1.6 + Math.random() * 1.6).toFixed(2) + "s";
      s.style.animationDelay = (Math.random() * 0.5).toFixed(2) + "s";
      s.style.width = 5 + Math.random() * 7 + "px";
      s.style.height = 9 + Math.random() * 10 + "px";
      box.appendChild(s);
    }
    setTimeout(function () {
      box.innerHTML = "";
    }, 3800);
  }

  function showFinal() {
    releaseWake();
    if (window.Tilt) Tilt.stop();
    var sorted = S.players
      .map(function (p, i) {
        return { p: p, i: i };
      })
      .sort(function (a, b) {
        return b.p.score - a.p.score || a.i - b.i;
      });

    var top = sorted[0];
    var tie = sorted.length > 1 && sorted[1].p.score === top.p.score;
    var title = document.getElementById("finalTitle");
    if (!S.started || (top.p.score === 0 && sorted.every(function (x) { return x.p.score === 0; }))) {
      title.textContent = "No scores yet";
    } else if (tie) {
      title.textContent = "It's a tie!";
    } else {
      title.textContent = top.p.name || "Player 1";
    }

    var board = document.getElementById("leaderboard");
    board.innerHTML = "";
    sorted.forEach(function (entry, rank) {
      var row = document.createElement("div");
      row.className = "lb-row" + (rank === 0 && !tie ? " is-winner" : "");
      row.style.animationDelay = rank * 0.06 + "s";
      row.innerHTML =
        '<div class="lb-rank">' + (rank + 1) + "</div>" +
        '<div class="lb-name"></div>' +
        '<div class="lb-score">' + entry.p.score + "</div>";
      row.querySelector(".lb-name").textContent = entry.p.name || "Player " + (entry.i + 1);
      board.appendChild(row);
    });

    show("final");
    if (window.SFX) SFX.fanfare();
    confetti();
  }

  /* ---------------- match control ---------------- */

  function resetScores() {
    S.players.forEach(function (p) {
      p.score = 0;
      p.correct = 0;
      p.skips = 0;
    });
  }

  function startMatch() {
    var ids = selectedIds();
    if (!ids.length) return;

    S.players.forEach(function (p, i) {
      p.name = (p.name || "").trim() || "Player " + (i + 1);
    });
    resetScores();
    S.turn = 0;
    S.started = true;
    S.tapMode = S.settings.controls === "tap";
    buildDeck();
    save(STORE.players, S.players.map(function (p) { return p.name; }));
    showHandoff();
  }

  function showHandoff() {
    var p = S.players[S.turn];
    document.getElementById("handoffName").textContent = p.name || "Player " + (S.turn + 1);
    var line = "Turn " + (S.turn + 1) + " of " + S.players.length;
    if (S.turn > 0) {
      var prev = S.players[S.turn - 1];
      line += " · " + prev.name + " scored " + prev.score;
    }
    document.getElementById("handoffScore").textContent = line;
    show("handoff");
  }

  async function beginTurn() {
    if (window.SFX) {
      SFX.unlock();
      SFX.click();
    }
    buzz(10);
    requestWake();

    // Call requestPermission synchronously, inside the tap gesture.
    var motion = null;
    if (S.settings.controls === "tilt" && window.Tilt && !S.tapMode) {
      motion = Tilt.enable();
    }

    await goFullscreen();
    document.getElementById("btnReady").disabled = true;
    try {
      if (S.settings.controls === "tap") {
        S.tapMode = true;
        runCountdown();
        return;
      }

      var res = motion ? await motion : { ok: false };
      if (!res || !res.ok) {
        S.tapMode = true;
        runCountdown();
        return;
      }

      if (S.calibrated) {
        runCountdown();
        return;
      }

      var ok = await runCalibration();
      if (ok) runCountdown();
    } finally {
      document.getElementById("btnReady").disabled = false;
    }
  }

  function nextTurn() {
    S.turn++;
    if (S.turn >= S.players.length) {
      showFinal();
    } else {
      showHandoff();
    }
  }

  /* ---------------- wiring ---------------- */

  function init() {
    var savedSettings = load(STORE.settings, null);
    if (savedSettings && typeof savedSettings === "object") {
      S.settings.sound = savedSettings.sound !== false;
      S.settings.duration = [60, 90, 120].indexOf(savedSettings.duration) >= 0
        ? savedSettings.duration
        : 90;
      S.settings.controls = savedSettings.controls === "tap" ? "tap" : "tilt";
    } else {
      var touch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
      S.settings.controls = !touch || window.isSecureContext === false ? "tap" : "tilt";
    }

    var savedCats = load(STORE.cats, null);
    if (savedCats && typeof savedCats === "object") {
      S.selected = savedCats;
    } else {
      DEFAULT_CATS.forEach(function (id) {
        S.selected[id] = true;
      });
    }

    var savedPlayers = load(STORE.players, null);
    if (Array.isArray(savedPlayers) && savedPlayers.length >= 2) {
      S.players = savedPlayers.slice(0, 8).map(function (n, i) {
        return { name: String(n || "Player " + (i + 1)), score: 0, correct: 0, skips: 0 };
      });
      if (S.players.length < 2) S.players = defaultPlayers();
    } else {
      S.players = defaultPlayers();
    }

    applySound();
    renderCategories();
    renderPlayers();
    updateSummary();

    $$("#durSeg button").forEach(function (b) {
      b.classList.toggle("is-on", Number(b.getAttribute("data-dur")) === S.settings.duration);
      b.addEventListener("click", function () {
        S.settings.duration = Number(b.getAttribute("data-dur"));
        $$("#durSeg button").forEach(function (x) {
          x.classList.toggle("is-on", x === b);
        });
        save(STORE.settings, S.settings);
        SFX.click();
      });
    });

    $$("#ctrlSeg button").forEach(function (b) {
      b.classList.toggle("is-on", b.getAttribute("data-ctrl") === S.settings.controls);
      b.addEventListener("click", function () {
        S.settings.controls = b.getAttribute("data-ctrl") === "tap" ? "tap" : "tilt";
        $$("#ctrlSeg button").forEach(function (x) {
          x.classList.toggle("is-on", x === b);
        });
        var note = document.getElementById("ctrlNote");
        if (note) {
          note.textContent =
            S.settings.controls === "tap"
              ? "Two big buttons: Correct on the right, Skip on the left."
              : "Tilt up for correct, tilt down to skip. You'll calibrate once.";
        }
        save(STORE.settings, S.settings);
        SFX.click();
      });
    });

    (function () {
      var note = document.getElementById("ctrlNote");
      if (!note) return;
      note.textContent =
        S.settings.controls === "tap"
          ? "Two big buttons: Correct on the right, Skip on the left."
          : "Tilt up for correct, tilt down to skip. You'll calibrate once.";
    })();

    document.getElementById("btnPlay").addEventListener("click", function () {
      SFX.unlock();
      SFX.click();
      show("setup");
    });
    document.getElementById("btnBackHome").addEventListener("click", function () {
      SFX.click();
      show("home");
    });
    document.getElementById("btnHow").addEventListener("click", function () {
      SFX.click();
      var m = document.getElementById("howModal");
      m.classList.add("is-on");
      m.setAttribute("aria-hidden", "false");
    });
    function closeHow() {
      var m = document.getElementById("howModal");
      m.classList.remove("is-on");
      m.setAttribute("aria-hidden", "true");
    }
    document.getElementById("howClose").addEventListener("click", closeHow);
    document.getElementById("howOk").addEventListener("click", closeHow);
    document.getElementById("howModal").addEventListener("click", function (e) {
      if (e.target.id === "howModal") closeHow();
    });

    ["soundBtn", "soundBtn2"].forEach(function (id) {
      document.getElementById(id).addEventListener("click", function () {
        S.settings.sound = !S.settings.sound;
        applySound();
        if (S.settings.sound) SFX.click();
      });
    });

    document.getElementById("selAll").addEventListener("click", function () {
      var cats = window.WORD_CATEGORIES || {};
      Object.keys(cats).forEach(function (id) {
        S.selected[id] = true;
      });
      renderCategories();
      updateSummary();
      save(STORE.cats, S.selected);
      SFX.click();
    });
    document.getElementById("selNone").addEventListener("click", function () {
      S.selected = {};
      renderCategories();
      updateSummary();
      save(STORE.cats, S.selected);
      SFX.click();
    });

    document.getElementById("addPlayer").addEventListener("click", function () {
      if (S.players.length >= 8) return;
      S.players.push({ name: "Player " + (S.players.length + 1), score: 0, correct: 0, skips: 0 });
      renderPlayers(S.players.length - 1);
      save(STORE.players, S.players.map(function (p) { return p.name; }));
      SFX.click();
    });

    document.getElementById("btnStart").addEventListener("click", function () {
      SFX.unlock();
      SFX.click();
      startMatch();
    });

    document.getElementById("btnReady").addEventListener("click", beginTurn);
    document.getElementById("calibTap").addEventListener("click", function () {
      calibToken++;
      if (window.Tilt) Tilt.cancelCalibrate();
      S.settings.controls = "tap";
      S.tapMode = true;
      S.calibrated = true;
      save(STORE.settings, S.settings);
      hideCalib();
      SFX.click();
      runCountdown();
    });
    document.getElementById("calibRetry").addEventListener("click", function () {
      SFX.click();
      if (window.Tilt && !Tilt.enabled) {
        Tilt.enable().then(function (res) {
          if (res && res.ok) runCalibration();
          else setCalibUI("fail");
        });
      } else {
        runCalibration();
      }
    });

    document.getElementById("btnNext").addEventListener("click", function () {
      SFX.click();
      nextTurn();
    });
    document.getElementById("btnEndMatch").addEventListener("click", function () {
      SFX.click();
      showFinal();
    });
    document.getElementById("btnQuit").addEventListener("click", function () {
      SFX.click();
      showFinal();
    });
    document.getElementById("btnAgain").addEventListener("click", function () {
      SFX.click();
      resetScores();
      S.turn = 0;
      S.started = true;
      buildDeck();
      showHandoff();
    });
    document.getElementById("btnNewCats").addEventListener("click", function () {
      SFX.click();
      show("setup");
    });

    document.getElementById("tapCorrect").addEventListener("click", correct);
    document.getElementById("tapSkip").addEventListener("click", skip);

    document.addEventListener("keydown", function (e) {
      if (S.screen !== "playing") return;
      var k = e.key;
      if (k === "ArrowUp" || k === "w" || k === "W" || k === " " || k === "ArrowRight") {
        e.preventDefault();
        correct();
      } else if (k === "ArrowDown" || k === "s" || k === "S" || k === "ArrowLeft") {
        e.preventDefault();
        skip();
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && S.roundActive) requestWake();
    });

    document.addEventListener(
      "contextmenu",
      function (e) {
        if (e.target.tagName !== "INPUT") e.preventDefault();
      },
      false
    );
    document.addEventListener("gesturestart", function (e) {
      e.preventDefault();
    });

    window.addEventListener("resize", function () {
      updateRotate();
      if (S.roundActive && S.current) fitWord(S.current);
    });
    window.addEventListener("orientationchange", function () {
      setTimeout(function () {
        updateRotate();
        if (S.roundActive) {
          if (S.current) fitWord(S.current);
          if (window.Tilt && !S.tapMode) Tilt.rebase();
        }
      }, 220);
    });

    window.addEventListener("pagehide", releaseWake);

    show("home");
    updateRotate();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();