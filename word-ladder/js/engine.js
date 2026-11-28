/* Graph & BFS Puzzle Engine for Rung. */
(function (global) {
  "use strict";

  const DIFFICULTIES = {
    easy: { key: "easy", label: "Easy", length: 3, minPar: 3, maxPar: 5 },
    medium: { key: "medium", label: "Medium", length: 4, minPar: 4, maxPar: 6 },
    hard: { key: "hard", label: "Hard", length: 5, minPar: 4, maxPar: 7 }
  };

  const CLASSIC_SEEDS = {
    easy: [
      ["CAT", "DOG"],
      ["ICE", "SUN"],
      ["HOT", "WET"],
      ["SKY", "SEA"],
      ["MAN", "BOY"],
      ["RED", "TAN"],
      ["OWL", "FOX"],
      ["DAY", "EVE"]
    ],
    medium: [
      ["COLD", "WARM"],
      ["HEAD", "TAIL"],
      ["LOVE", "HATE"],
      ["DARK", "DAWN"],
      ["FIRE", "SNOW"],
      ["SEED", "TREE"],
      ["WORD", "PLAY"],
      ["MOON", "STAR"],
      ["SLOW", "FAST"],
      ["RAIN", "WIND"]
    ],
    hard: [
      ["SLEEP", "DREAM"],
      ["BLACK", "WHITE"],
      ["STONE", "WATER"],
      ["HEART", "BRAVE"],
      ["FLAME", "SPARK"],
      ["LIGHT", "SHADE"],
      ["PLAIN", "CROWN"],
      ["SOUND", "MUSIC"]
    ]
  };

  const cache = {};

  function getGraph(length) {
    if (cache[length]) return cache[length];

    const rawValid = (global.WORD_DATA && global.WORD_DATA.VALID_WORDS && global.WORD_DATA.VALID_WORDS[length]) || [];
    const rawTargets = (global.WORD_DATA && global.WORD_DATA.PUZZLE_TARGETS && global.WORD_DATA.PUZZLE_TARGETS[length]) || [];

    const validSet = new Set(rawValid);
    const targetSet = new Set(rawTargets.filter((w) => validSet.has(w)));
    const buckets = new Map();

    for (const w of rawValid) {
      for (let i = 0; i < length; i++) {
        const key = w.slice(0, i) + "*" + w.slice(i + 1);
        let arr = buckets.get(key);
        if (!arr) {
          arr = [];
          buckets.set(key, arr);
        }
        arr.push(w);
      }
    }

    const adj = new Map();
    for (const w of rawValid) adj.set(w, []);

    for (const group of buckets.values()) {
      if (group.length < 2) continue;
      for (let i = 0; i < group.length; i++) {
        const a = group[i];
        const listA = adj.get(a);
        for (let j = 0; j < group.length; j++) {
          if (i !== j) listA.push(group[j]);
        }
      }
    }

    const graph = {
      length,
      validSet,
      targets: Array.from(targetSet),
      targetSet,
      adj
    };
    cache[length] = graph;
    return graph;
  }

  function diffIndex(a, b) {
    if (!a || !b || a.length !== b.length) return { count: -1, index: -1 };
    let count = 0;
    let index = -1;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        count++;
        index = i;
      }
    }
    return { count, index };
  }

  function findShortestPath(start, end, length, avoidSet) {
    const graph = getGraph(length);
    if (!graph.validSet.has(start) || !graph.validSet.has(end)) return null;
    if (start === end) return [start];

    const visited = new Set();
    if (avoidSet) {
      for (const w of avoidSet) {
        if (w !== start && w !== end) visited.add(w);
      }
    }
    visited.add(start);

    const parent = new Map();
    const queue = [start];
    let head = 0;

    while (head < queue.length) {
      const cur = queue[head++];
      const neighbors = graph.adj.get(cur) || [];
      for (let i = 0; i < neighbors.length; i++) {
        const nb = neighbors[i];
        if (visited.has(nb)) continue;
        visited.add(nb);
        parent.set(nb, cur);
        if (nb === end) {
          const path = [end];
          let step = cur;
          while (step !== undefined) {
            path.push(step);
            step = parent.get(step);
          }
          path.reverse();
          return path;
        }
        queue.push(nb);
      }
    }
    return null;
  }

  function bfsDistances(start, length) {
    const graph = getGraph(length);
    const dist = new Map();
    const parent = new Map();
    dist.set(start, 0);
    const queue = [start];
    let head = 0;

    while (head < queue.length) {
      const cur = queue[head++];
      const d = dist.get(cur);
      const neighbors = graph.adj.get(cur) || [];
      for (let i = 0; i < neighbors.length; i++) {
        const nb = neighbors[i];
        if (!dist.has(nb)) {
          dist.set(nb, d + 1);
          parent.set(nb, cur);
          queue.push(nb);
        }
      }
    }
    return { dist, parent };
  }

  function reconstructPath(end, parent) {
    const path = [end];
    let cur = parent.get(end);
    while (cur !== undefined) {
      path.push(cur);
      cur = parent.get(cur);
    }
    path.reverse();
    return path;
  }

  function generatePuzzle(diffKey, recentPairs, preferClassic) {
    const cfg = DIFFICULTIES[diffKey] || DIFFICULTIES.medium;
    const graph = getGraph(cfg.length);
    const recent = new Set(recentPairs || []);

    if (preferClassic) {
      const seeds = (CLASSIC_SEEDS[cfg.key] || []).slice();
      for (let i = seeds.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [seeds[i], seeds[j]] = [seeds[j], seeds[i]];
      }
      for (const [s, e] of seeds) {
        const pairKey = `${s}->${e}`;
        if (recent.has(pairKey)) continue;
        const path = findShortestPath(s, e, cfg.length);
        if (path && path.length - 1 >= 2 && path.length - 1 <= cfg.maxPar + 2) {
          return {
            difficulty: cfg.key,
            length: cfg.length,
            start: s,
            end: e,
            optimalPath: path,
            par: path.length - 1
          };
        }
      }
    }

    const targets = graph.targets;
    if (!targets.length) return null;

    for (let attempt = 0; attempt < 40; attempt++) {
      const start = targets[Math.floor(Math.random() * targets.length)];
      const { dist, parent } = bfsDistances(start, cfg.length);

      const candidates = [];
      for (let i = 0; i < targets.length; i++) {
        const end = targets[i];
        if (end === start) continue;
        const d = dist.get(end);
        if (d === undefined || d < cfg.minPar || d > cfg.maxPar) continue;
        if (recent.has(`${start}->${end}`) || recent.has(`${end}->${start}`)) continue;
        const sameChars = countMatchingPositions(start, end);
        if (sameChars <= cfg.length - 2) {
          candidates.push(end);
        }
      }

      if (candidates.length > 0) {
        const end = candidates[Math.floor(Math.random() * candidates.length)];
        const path = reconstructPath(end, parent);
        return {
          difficulty: cfg.key,
          length: cfg.length,
          start,
          end,
          optimalPath: path,
          par: path.length - 1
        };
      }
    }

    // Fallback to any classic seed
    const fallbackSeeds = CLASSIC_SEEDS[cfg.key] || CLASSIC_SEEDS.medium;
    for (const [s, e] of fallbackSeeds) {
      const path = findShortestPath(s, e, cfg.length);
      if (path) {
        return {
          difficulty: cfg.key,
          length: cfg.length,
          start: s,
          end: e,
          optimalPath: path,
          par: path.length - 1
        };
      }
    }
    return null;
  }

  function countMatchingPositions(a, b) {
    let matches = 0;
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
      if (a[i] === b[i]) matches++;
    }
    return matches;
  }

  function validateMove(rawWord, chain, target, length) {
    const word = String(rawWord || "").trim().toUpperCase();
    if (word.length < length) {
      return { ok: false, reason: "short", message: `Enter all ${length} letters` };
    }
    if (word.length > length || !/^[A-Z]+$/.test(word)) {
      return { ok: false, reason: "chars", message: "Use letters A–Z only" };
    }

    const prev = chain[chain.length - 1];
    if (word === prev) {
      return { ok: false, reason: "same", message: "Same as previous word — change 1 letter" };
    }

    const { count, index } = diffIndex(prev, word);
    if (count !== 1) {
      return {
        ok: false,
        reason: "distance",
        message: `Change only 1 letter (you changed ${count})`
      };
    }

    if (chain.includes(word)) {
      return { ok: false, reason: "duplicate", message: `"${word}" is already in your chain` };
    }

    const graph = getGraph(length);
    if (!graph.validSet.has(word)) {
      return { ok: false, reason: "dict", message: `"${word}" is not in word list` };
    }

    const isWin = word === target;
    let isDeadEnd = false;
    if (!isWin) {
      const pathFromHere = findShortestPath(word, target, length, new Set(chain));
      if (!pathFromHere) {
        // Retry without avoidSet in case only path revisits
        const anyPath = findShortestPath(word, target, length);
        isDeadEnd = !anyPath;
      }
    }

    return {
      ok: true,
      word,
      changedIndex: index,
      fromChar: prev[index],
      toChar: word[index],
      isWin,
      isDeadEnd
    };
  }

  function getHint(chain, target, length) {
    const current = chain[chain.length - 1];
    if (current === target) return { reachable: true, alreadyDone: true };

    let path = findShortestPath(current, target, length, new Set(chain));
    let requiresUndo = false;

    if (!path) {
      path = findShortestPath(current, target, length);
      if (!path) {
        return { reachable: false, requiresUndo: true };
      }
      requiresUndo = true;
    }

    const nextWord = path[1];
    const { index } = diffIndex(current, nextWord);
    return {
      reachable: true,
      requiresUndo,
      nextWord,
      changedIndex: index,
      fromChar: current[index],
      toChar: nextWord[index],
      remainingSteps: path.length - 1
    };
  }

  global.LadderEngine = {
    DIFFICULTIES,
    getGraph,
    diffIndex,
    countMatchingPositions,
    findShortestPath,
    generatePuzzle,
    validateMove,
    getHint
  };
})(window);
