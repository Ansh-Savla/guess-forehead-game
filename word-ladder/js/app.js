/* Main UI controller & state management for Rung. */
(function (global) {
  "use strict";

  const STORAGE_KEYS = {
    theme: "rung_theme",
    diff: "rung_difficulty",
    stats: "rung_stats_v1",
    session: "rung_session_v1"
  };

  const KEYBOARD_ROWS = [
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["ENTER", "Z", "X", "C", "V", "B", "N", "M", "BACK"]
  ];

  const DEFAULT_STATS = {
    played: 0,
    won: 0,
    optimal: 0,
    streak: 0,
    bestStreak: 0
  };

  const state = {
    difficulty: "medium",
    puzzle: null,
    chain: [],
    changedIndices: [],
    draft: "",
    status: "playing", // "playing" | "won" | "revealed"
    hintsUsed: 0,
    activeHint: null, // { stage: 1 | 2, data: ... }
    recentPairs: [],
    stats: { ...DEFAULT_STATS }
  };

  let feedbackTimer = null;
  let shakeTimer = null;

  const $ = (id) => document.getElementById(id);

  const els = {
    bannerStart: $("bannerStart"),
    bannerEnd: $("bannerEnd"),
    stepCount: $("stepCount"),
    parCount: $("parCount"),
    ladderScroll: $("ladderScroll"),
    ladder: $("ladder"),
    goalDock: $("goalDock"),
    feedbackPill: $("feedbackPill"),
    keyboard: $("keyboard"),
    btnUndo: $("btnUndo"),
    btnHint: $("btnHint"),
    btnReset: $("btnReset"),
    btnSolve: $("btnSolve"),
    btnNew: $("btnNew"),
    btnSound: $("btnSound"),
    btnTheme: $("btnTheme"),
    btnHelp: $("btnHelp"),
    btnStats: $("btnStats"),
    resultModal: $("resultModal"),
    resultBadge: $("resultBadge"),
    resultTitle: $("resultTitle"),
    resultSubtitle: $("resultSubtitle"),
    resultChain: $("resultChain"),
    optimalBox: $("optimalBox"),
    optimalPar: $("optimalPar"),
    optimalPath: $("optimalPath"),
    btnShare: $("btnShare"),
    btnNextPuzzle: $("btnNextPuzzle"),
    helpModal: $("helpModal"),
    statsModal: $("statsModal"),
    statsGrid: $("statsGrid"),
    btnResetStats: $("btnResetStats"),
    confirmModal: $("confirmModal"),
    btnConfirmReveal: $("btnConfirmReveal")
  };

  function safeGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (_) {}
  }

  function loadStats() {
    const raw = safeGet(STORAGE_KEYS.stats);
    if (!raw) return { ...DEFAULT_STATS };
    try {
      return { ...DEFAULT_STATS, ...JSON.parse(raw) };
    } catch (_) {
      return { ...DEFAULT_STATS };
    }
  }

  function saveStats() {
    safeSet(STORAGE_KEYS.stats, JSON.stringify(state.stats));
  }

  function saveSession() {
    if (!state.puzzle) return;
    const payload = {
      difficulty: state.difficulty,
      puzzle: state.puzzle,
      chain: state.chain,
      changedIndices: state.changedIndices,
      status: state.status,
      hintsUsed: state.hintsUsed
    };
    safeSet(STORAGE_KEYS.session, JSON.stringify(payload));
  }

  function loadSession() {
    const raw = safeGet(STORAGE_KEYS.session);
    if (!raw) return false;
    try {
      const data = JSON.parse(raw);
      if (!data || !data.puzzle || !Array.isArray(data.chain) || !data.chain.length) return false;
      const len = data.puzzle.length;
      const graph = global.LadderEngine.getGraph(len);
      if (!graph.validSet.has(data.puzzle.start) || !graph.validSet.has(data.puzzle.end)) return false;

      state.difficulty = global.LadderEngine.DIFFICULTIES[data.difficulty] ? data.difficulty : "medium";
      state.puzzle = data.puzzle;
      state.chain = data.chain;
      state.changedIndices = Array.isArray(data.changedIndices) ? data.changedIndices : [-1];
      state.status = data.status === "won" || data.status === "revealed" ? data.status : "playing";
      state.hintsUsed = Number(data.hintsUsed) || 0;
      state.draft = "";
      state.activeHint = null;
      return true;
    } catch (_) {
      return false;
    }
  }

  function applyTheme(theme) {
    const isDark = theme === "dark";
    if (isDark) {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? "#111318" : "#f6f1e7");
    safeSet(STORAGE_KEYS.theme, isDark ? "dark" : "light");
  }

  function syncSoundIcon() {
    const muted = !global.AudioFX.isEnabled();
    document.body.classList.toggle("is-muted", muted);
    els.btnSound.setAttribute("aria-pressed", muted ? "true" : "false");
  }

  function showFeedback(message, tone = "info", duration = 2600) {
    clearTimeout(feedbackTimer);
    els.feedbackPill.textContent = message;
    els.feedbackPill.className = `feedback-pill is-visible is-${tone}`;
    if (duration > 0) {
      feedbackTimer = setTimeout(() => {
        els.feedbackPill.classList.remove("is-visible");
      }, duration);
    }
  }

  function clearFeedback() {
    clearTimeout(feedbackTimer);
    els.feedbackPill.classList.remove("is-visible");
  }

  function startNewPuzzle(diffKey, preferClassic = false) {
    const diff = diffKey || state.difficulty;
    state.difficulty = diff;
    safeSet(STORAGE_KEYS.diff, diff);

    const puzzle = global.LadderEngine.generatePuzzle(diff, state.recentPairs, preferClassic);
    if (!puzzle) return;

    state.puzzle = puzzle;
    state.chain = [puzzle.start];
    state.changedIndices = [-1];
    state.draft = "";
    state.status = "playing";
    state.hintsUsed = 0;
    state.activeHint = null;

    state.recentPairs.push(`${puzzle.start}->${puzzle.end}`);
    if (state.recentPairs.length > 24) state.recentPairs.shift();

    saveSession();
    renderAll();
    showFeedback(`Change 1 letter per step to reach ${puzzle.end}`, "info", 2800);
  }

  function restartPuzzle() {
    if (!state.puzzle) return;
    if (state.status !== "playing" && state.chain.length <= 1) return;
    global.AudioFX.undo();
    state.chain = [state.puzzle.start];
    state.changedIndices = [-1];
    state.draft = "";
    state.status = "playing";
    state.activeHint = null;
    saveSession();
    renderAll();
    showFeedback("Puzzle restarted", "info", 1600);
  }

  function undoMove() {
    if (state.status !== "playing") return;
    if (state.chain.length <= 1) {
      if (state.draft.length > 0) {
        state.draft = "";
        global.AudioFX.erase();
        renderLadder();
      }
      return;
    }
    global.AudioFX.undo();
    state.chain.pop();
    state.changedIndices.pop();
    state.draft = "";
    state.activeHint = null;
    clearFeedback();
    saveSession();
    renderAll();
  }

  function handleHint() {
    if (!state.puzzle || state.status !== "playing") return;

    const hint = global.LadderEngine.getHint(state.chain, state.puzzle.end, state.puzzle.length);
    if (!hint.reachable) {
      global.AudioFX.error();
      showFeedback("Dead end — undo a step to get back on track", "error", 3200);
      return;
    }

    if (hint.requiresUndo) {
      global.AudioFX.error();
      showFeedback("This branch loops — try Undo, or change to " + hint.nextWord, "hint", 3400);
      return;
    }

    global.AudioFX.hint();

    if (!state.activeHint || state.activeHint.stage === 1 && state.activeHint.wordAnchor !== state.chain[state.chain.length - 1]) {
      state.activeHint = {
        stage: 1,
        wordAnchor: state.chain[state.chain.length - 1],
        data: hint
      };
      state.hintsUsed++;
      saveSession();
      renderLadder();
      showFeedback(
        `Hint: Replace letter ${hint.changedIndex + 1} ('${hint.fromChar}')`,
        "hint",
        3800
      );
    } else if (state.activeHint.stage === 1) {
      state.activeHint.stage = 2;
      state.draft = hint.nextWord;
      state.hintsUsed++;
      saveSession();
      renderLadder();
      showFeedback(`Hint filled: ${hint.nextWord} — press Enter`, "hint", 3200);
    } else {
      showFeedback(`Hint filled: ${hint.nextWord} — press Enter`, "hint", 2400);
    }
  }

  function submitDraft() {
    if (!state.puzzle || state.status !== "playing") return;
    const len = state.puzzle.length;

    const res = global.LadderEngine.validateMove(
      state.draft,
      state.chain,
      state.puzzle.end,
      len
    );

    if (!res.ok) {
      global.AudioFX.error();
      triggerRowShake();
      showFeedback(res.message, "error", 2400);
      return;
    }

    state.chain.push(res.word);
    state.changedIndices.push(res.changedIndex);
    state.draft = "";
    state.activeHint = null;

    if (res.isWin) {
      state.status = "won";
      const steps = state.chain.length - 1;
      state.stats.played++;
      state.stats.won++;
      state.stats.streak++;
      if (state.stats.streak > state.stats.bestStreak) {
        state.stats.bestStreak = state.stats.streak;
      }
      if (steps <= state.puzzle.par) {
        state.stats.optimal++;
      }
      saveStats();
      saveSession();
      global.AudioFX.win();
      clearFeedback();
      renderAll();
      setTimeout(() => openResultModal(false), 520);
      return;
    }

    global.AudioFX.step(state.chain.length - 1);
    saveSession();
    renderAll();

    if (res.isDeadEnd) {
      showFeedback(`Valid word, but no path to ${state.puzzle.end} — try Undo`, "error", 3200);
    } else {
      const rem = global.LadderEngine.countMatchingPositions(res.word, state.puzzle.end);
      if (rem === len - 1) {
        showFeedback("One letter away from the goal!", "info", 2000);
      } else {
        clearFeedback();
      }
    }
  }

  function triggerRowShake() {
    const activeRow = els.ladder.querySelector(".rung-row.is-active-input");
    if (!activeRow) return;
    activeRow.classList.remove("is-shake");
    void activeRow.offsetWidth;
    activeRow.classList.add("is-shake");
    clearTimeout(shakeTimer);
    shakeTimer = setTimeout(() => activeRow.classList.remove("is-shake"), 380);
  }

  function typeLetter(letter) {
    if (!state.puzzle || state.status !== "playing") return;
    if (state.draft.length >= state.puzzle.length) return;
    global.AudioFX.tap(state.draft.length);
    state.draft += letter;
    renderLadder();
  }

  function eraseLetter() {
    if (!state.puzzle || state.status !== "playing") return;
    if (state.draft.length === 0) return;
    global.AudioFX.erase();
    state.draft = state.draft.slice(0, -1);
    renderLadder();
  }

  function revealSolution() {
    if (!state.puzzle) return;
    closeModal("confirmModal");
    if (state.status === "playing") {
      state.status = "revealed";
      state.stats.played++;
      state.stats.streak = 0;
      state.draft = "";
      state.activeHint = null;
      saveStats();
      saveSession();
      renderAll();
    }
    openResultModal(true);
  }

  function renderDifficultyPills() {
    document.querySelectorAll(".diff-pill").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.diff === state.difficulty);
    });
  }

  function renderBanner() {
    if (!state.puzzle) return;
    const steps = Math.max(0, state.chain.length - 1);
    els.bannerStart.textContent = state.puzzle.start;
    els.bannerEnd.textContent = state.puzzle.end;
    els.stepCount.textContent = String(steps);
    els.parCount.textContent = String(state.puzzle.par);
  }

  function renderControls() {
    const playing = state.status === "playing";
    const canUndo = playing && (state.chain.length > 1 || state.draft.length > 0);
    const canRestart = state.chain.length > 1 || state.status !== "playing";

    els.btnUndo.disabled = !canUndo;
    els.btnHint.disabled = !playing;
    els.btnReset.disabled = !canRestart;
    els.btnSolve.disabled = !playing;
  }

  function createTile(char, classes = [], extraEl = null, animDelayMs = 0) {
    const div = document.createElement("div");
    div.className = ["tile", ...classes].join(" ");
    div.textContent = char || "";
    if (animDelayMs > 0) {
      div.style.animationDelay = `${animDelayMs}ms`;
    }
    if (extraEl) div.appendChild(extraEl);
    return div;
  }

  function renderLadder() {
    if (!state.puzzle) return;
    const len = state.puzzle.length;
    const frag = document.createDocumentFragment();

    // Update responsive tile sizing slightly for 5 letters on narrow screens
    document.documentElement.style.setProperty(
      "--tile-size",
      len >= 5 ? (window.innerWidth <= 440 ? "44px" : "50px") : (window.innerWidth <= 440 ? "48px" : "54px")
    );

    // Committed rungs
    state.chain.forEach((word, idx) => {
      const row = document.createElement("div");
      row.className = "rung-row";

      const tag = document.createElement("div");
      const isStart = idx === 0;
      const isWinRow = state.status === "won" && idx === state.chain.length - 1;
      tag.className = "rung-tag" + (isStart ? " is-start" : isWinRow ? " is-goal" : "");
      tag.textContent = isStart ? "START" : isWinRow ? "GOAL" : String(idx).padStart(2, "0");

      const tiles = document.createElement("div");
      tiles.className = "tiles";
      const changedIdx = state.changedIndices[idx];

      for (let i = 0; i < len; i++) {
        const cls = [];
        if (isStart) cls.push("is-start");
        else if (isWinRow) cls.push("is-win");
        else if (i === changedIdx) cls.push("is-changed");

        tiles.appendChild(createTile(word[i], cls, null, isWinRow ? i * 55 : 0));
      }

      const meta = document.createElement("div");
      meta.className = "rung-meta";
      if (!isStart && !isWinRow) {
        const prevWord = state.chain[idx - 1];
        if (changedIdx >= 0) {
          meta.textContent = `${prevWord[changedIdx]}→${word[changedIdx]}`;
        }
      }

      row.appendChild(tag);
      row.appendChild(tiles);
      row.appendChild(meta);
      frag.appendChild(row);
    });

    // Active input row if playing
    if (state.status === "playing") {
      const row = document.createElement("div");
      row.className = "rung-row is-active-input";

      const tag = document.createElement("div");
      tag.className = "rung-tag is-active";
      tag.textContent = String(state.chain.length).padStart(2, "0");

      const tiles = document.createElement("div");
      tiles.className = "tiles";

      const hintForCurrent =
        state.activeHint && state.activeHint.wordAnchor === state.chain[state.chain.length - 1]
          ? state.activeHint
          : null;

      for (let i = 0; i < len; i++) {
        const ch = state.draft[i] || "";
        const cls = ["is-input"];
        if (ch) cls.push("is-filled");
        if (i === state.draft.length) cls.push("is-cursor");

        let badge = null;
        if (hintForCurrent && i === hintForCurrent.data.changedIndex) {
          cls.push("is-hinted");
          if (!ch) {
            badge = document.createElement("span");
            badge.className = "tile-hint-badge";
            badge.textContent = "?";
          }
        }
        tiles.appendChild(createTile(ch, cls, badge));
      }

      const meta = document.createElement("div");
      meta.className = "rung-meta";
      if (state.draft.length > 0) {
        meta.textContent = `${state.draft.length}/${len}`;
      }

      row.appendChild(tag);
      row.appendChild(tiles);
      row.appendChild(meta);
      frag.appendChild(row);
    }

    els.ladder.innerHTML = "";
    els.ladder.appendChild(frag);

    renderGoalDock();

    requestAnimationFrame(() => {
      els.ladderScroll.scrollTop = els.ladderScroll.scrollHeight;
    });
  }

  function renderGoalDock() {
    if (!state.puzzle) return;
    const len = state.puzzle.length;
    const latest = state.chain[state.chain.length - 1];
    const target = state.puzzle.end;

    if (state.status === "won") {
      els.goalDock.innerHTML = "";
      els.goalDock.style.display = "none";
      return;
    }

    els.goalDock.style.display = "flex";
    const row = document.createElement("div");
    row.className = "rung-row";

    const tag = document.createElement("div");
    tag.className = "rung-tag is-goal";
    tag.textContent = "GOAL";

    const tiles = document.createElement("div");
    tiles.className = "tiles";
    let matches = 0;
    for (let i = 0; i < len; i++) {
      const isMatch = latest[i] === target[i];
      if (isMatch) matches++;
      tiles.appendChild(createTile(target[i], ["is-goal-tile", isMatch ? "is-match" : ""]));
    }

    const meta = document.createElement("div");
    meta.className = "rung-meta" + (matches === len - 1 ? " is-close" : "");
    meta.textContent = `${matches}/${len}`;

    row.appendChild(tag);
    row.appendChild(tiles);
    row.appendChild(meta);

    els.goalDock.innerHTML = "";
    els.goalDock.appendChild(row);
  }

  function renderKeyboard() {
    const frag = document.createDocumentFragment();
    KEYBOARD_ROWS.forEach((rowKeys) => {
      const rowEl = document.createElement("div");
      rowEl.className = "kb-row";
      rowKeys.forEach((k) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.key = k;
        btn.className = "kb-key";
        if (k === "ENTER") {
          btn.classList.add("is-wide", "is-enter");
          btn.textContent = "ENTER";
        } else if (k === "BACK") {
          btn.classList.add("is-wide");
          btn.textContent = "⌫";
          btn.setAttribute("aria-label", "Backspace");
        } else {
          btn.textContent = k;
        }
        rowEl.appendChild(btn);
      });
      frag.appendChild(rowEl);
    });
    els.keyboard.innerHTML = "";
    els.keyboard.appendChild(frag);
  }

  function flashKey(key) {
    const btn = els.keyboard.querySelector(`[data-key="${key}"]`);
    if (!btn) return;
    btn.classList.add("is-pressed");
    setTimeout(() => btn.classList.remove("is-pressed"), 110);
  }

  function renderAll() {
    renderDifficultyPills();
    renderBanner();
    renderLadder();
    renderControls();
  }

  function formatWordChip(word, changedIdx, isGoal) {
    const chip = document.createElement("span");
    chip.className = "chain-chip" + (isGoal ? " is-goal" : "");
    for (let i = 0; i < word.length; i++) {
      if (i === changedIdx) {
        const b = document.createElement("b");
        b.textContent = word[i];
        chip.appendChild(b);
      } else {
        chip.appendChild(document.createTextNode(word[i]));
      }
    }
    return chip;
  }

  function openModal(id) {
    const el = $(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.hidden = true;
  }

  function openResultModal(isRevealed) {
    if (!state.puzzle) return;
    const steps = state.chain.length - 1;
    const par = state.puzzle.par;

    els.resultTitle.textContent = `${state.puzzle.start} → ${state.puzzle.end}`;
    els.resultBadge.className = "result-badge" + (isRevealed ? " is-revealed" : "");

    if (isRevealed) {
      els.resultBadge.textContent = "Solution Revealed";
      els.resultSubtitle.textContent = `Optimal path takes ${par} step${par === 1 ? "" : "s"}.`;
    } else {
      if (steps <= par) {
        els.resultBadge.textContent = "Optimal Chain!";
      } else if (steps <= par + 2) {
        els.resultBadge.textContent = "Clean Bridge";
      } else {
        els.resultBadge.textContent = "Ladder Complete";
      }
      const hintNote = state.hintsUsed ? ` · ${state.hintsUsed} hint${state.hintsUsed > 1 ? "s" : ""}` : "";
      els.resultSubtitle.textContent = `Solved in ${steps} step${steps === 1 ? "" : "s"} (Par ${par})${hintNote}`;
    }

    const displayChain = isRevealed ? state.puzzle.optimalPath : state.chain;
    els.resultChain.innerHTML = "";
    displayChain.forEach((w, idx) => {
      if (idx > 0) {
        const sep = document.createElement("span");
        sep.className = "chain-sep";
        sep.textContent = "→";
        els.resultChain.appendChild(sep);
      }
      let cIdx = -1;
      if (idx > 0) {
        cIdx = global.LadderEngine.diffIndex(displayChain[idx - 1], w).index;
      }
      const isGoal = idx === displayChain.length - 1;
      els.resultChain.appendChild(formatWordChip(w, cIdx, isGoal));
    });

    if (!isRevealed && steps > par && state.puzzle.optimalPath) {
      els.optimalBox.hidden = false;
      els.optimalPar.textContent = String(par);
      els.optimalPath.textContent = state.puzzle.optimalPath.join(" → ");
    } else {
      els.optimalBox.hidden = true;
    }

    els.btnShare.textContent = isRevealed ? "Copy Path" : "Share Chain";
    openModal("resultModal");
  }

  function renderStatsModal() {
    const s = state.stats;
    const winPct = s.played > 0 ? Math.round((s.won / s.played) * 100) : 0;
    const cards = [
      { num: s.won, lbl: "Solved" },
      { num: `${winPct}%`, lbl: "Win Rate" },
      { num: s.streak, lbl: "Streak" },
      { num: s.bestStreak, lbl: "Best Streak" },
      { num: s.optimal, lbl: "Optimal (Par)" },
      { num: s.played, lbl: "Attempted" }
    ];
    els.statsGrid.innerHTML = cards
      .map(
        (c) => `
        <div class="stat-card">
          <div class="stat-num">${c.num}</div>
          <div class="stat-lbl">${c.lbl}</div>
        </div>`
      )
      .join("");
  }

  function buildShareText() {
    const p = state.puzzle;
    const chain = state.status === "won" ? state.chain : p.optimalPath;
    const steps = chain.length - 1;
    const diffLabel = global.LadderEngine.DIFFICULTIES[state.difficulty].label;
    const header =
      state.status === "won"
        ? `Rung (${diffLabel}) · ${p.start} → ${p.end} in ${steps}/${p.par} steps`
        : `Rung (${diffLabel}) · ${p.start} → ${p.end} (Par ${p.par})`;

    const rows = chain.map((w, idx) => {
      if (idx === 0) return "⬜".repeat(w.length) + `  ${w}`;
      const cIdx = global.LadderEngine.diffIndex(chain[idx - 1], w).index;
      const isLast = idx === chain.length - 1;
      const blocks = Array.from({ length: w.length }, (_, i) =>
        isLast ? "🟩" : i === cIdx ? "🟧" : "⬜"
      ).join("");
      return `${blocks}  ${w}`;
    });

    return [header, "", ...rows].join("\n");
  }

  function copyShareText() {
    const text = buildShareText();
    const done = () => {
      els.btnShare.textContent = "Copied!";
      setTimeout(() => {
        els.btnShare.textContent = state.status === "won" ? "Share Chain" : "Copy Path";
      }, 1800);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, onDone) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      onDone();
    } catch (_) {}
    document.body.removeChild(ta);
  }

  function hasOpenModal() {
    return (
      !els.resultModal.hidden ||
      !els.helpModal.hidden ||
      !els.statsModal.hidden ||
      !els.confirmModal.hidden
    );
  }

  function closeTopModal() {
    ["confirmModal", "resultModal", "statsModal", "helpModal"].forEach((id) => closeModal(id));
  }

  function bindEvents() {
    // Difficulty switches
    document.querySelectorAll(".diff-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        global.AudioFX.unlock();
        const nextDiff = btn.dataset.diff;
        if (nextDiff === state.difficulty && state.status === "playing" && state.chain.length === 1) return;
        global.AudioFX.toggle();
        startNewPuzzle(nextDiff, false);
      });
    });

    // On-screen keyboard
    els.keyboard.addEventListener("click", (e) => {
      const btn = e.target.closest(".kb-key");
      if (!btn) return;
      global.AudioFX.unlock();
      const key = btn.dataset.key;
      if (key === "ENTER") submitDraft();
      else if (key === "BACK") eraseLetter();
      else if (/^[A-Z]$/.test(key)) typeLetter(key);
    });

    // Physical keyboard
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && hasOpenModal()) {
        e.preventDefault();
        closeTopModal();
        return;
      }

      if (hasOpenModal()) {
        if (e.key === "Enter" && !els.resultModal.hidden) {
          e.preventDefault();
          closeModal("resultModal");
          startNewPuzzle(state.difficulty, false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undoMove();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      global.AudioFX.unlock();

      if (e.key === "Enter") {
        e.preventDefault();
        flashKey("ENTER");
        submitDraft();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        flashKey("BACK");
        eraseLetter();
      } else if (e.key === "?" ) {
        e.preventDefault();
        openModal("helpModal");
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        const up = e.key.toUpperCase();
        flashKey(up);
        typeLetter(up);
      }
    });

    // Paste support
    window.addEventListener("paste", (e) => {
      if (hasOpenModal() || !state.puzzle || state.status !== "playing") return;
      const text = (e.clipboardData && e.clipboardData.getData("text")) || "";
      const cleaned = text.trim().toUpperCase().replace(/[^A-Z]/g, "");
      if (!cleaned) return;
      e.preventDefault();
      state.draft = cleaned.slice(0, state.puzzle.length);
      global.AudioFX.tap(state.draft.length);
      renderLadder();
    });

    // Control buttons
    els.btnUndo.addEventListener("click", () => {
      global.AudioFX.unlock();
      undoMove();
    });

    els.btnHint.addEventListener("click", () => {
      global.AudioFX.unlock();
      handleHint();
    });

    els.btnReset.addEventListener("click", () => {
      global.AudioFX.unlock();
      restartPuzzle();
    });

    els.btnSolve.addEventListener("click", () => {
      global.AudioFX.unlock();
      if (state.status !== "playing") return;
      openModal("confirmModal");
    });

    els.btnConfirmReveal.addEventListener("click", () => {
      global.AudioFX.unlock();
      revealSolution();
    });

    els.btnNew.addEventListener("click", () => {
      global.AudioFX.unlock();
      global.AudioFX.toggle();
      startNewPuzzle(state.difficulty, false);
    });

    // Header buttons
    els.btnSound.addEventListener("click", () => {
      global.AudioFX.setEnabled(!global.AudioFX.isEnabled());
      syncSoundIcon();
    });

    els.btnTheme.addEventListener("click", () => {
      global.AudioFX.unlock();
      global.AudioFX.toggle();
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      applyTheme(isDark ? "light" : "dark");
    });

    els.btnHelp.addEventListener("click", () => {
      global.AudioFX.toggle();
      openModal("helpModal");
    });

    els.btnStats.addEventListener("click", () => {
      global.AudioFX.toggle();
      renderStatsModal();
      openModal("statsModal");
    });

    els.btnResetStats.addEventListener("click", () => {
      state.stats = { ...DEFAULT_STATS };
      saveStats();
      renderStatsModal();
      global.AudioFX.undo();
    });

    els.btnShare.addEventListener("click", copyShareText);
    els.btnNextPuzzle.addEventListener("click", () => {
      closeModal("resultModal");
      global.AudioFX.toggle();
      startNewPuzzle(state.difficulty, false);
    });

    // Modal close buttons & backdrop clicks
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });

    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.hidden = true;
      });
    });

    window.addEventListener("resize", () => {
      renderLadder();
    });
  }

  function init() {
    const savedTheme = safeGet(STORAGE_KEYS.theme);
    applyTheme(savedTheme === "dark" ? "dark" : "light");

    state.stats = loadStats();
    syncSoundIcon();
    renderKeyboard();
    bindEvents();

    const restored = loadSession();
    if (restored) {
      renderAll();
    } else {
      const savedDiff = safeGet(STORAGE_KEYS.diff);
      const startDiff = global.LadderEngine.DIFFICULTIES[savedDiff] ? savedDiff : "medium";
      startNewPuzzle(startDiff, true);
    }
  }

  init();
})(window);
