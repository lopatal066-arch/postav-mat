(function () {
  "use strict";

  const START_FEN = "r2qkb1r/1p1ppp1p/2n3b1/r2N2n1/p7/1P6/P1PPQPPP/RNB1KB1R w KQkq - 0 1";
  const TOTAL_MS = 30 * 1000;
  const LOW_MS = 10 * 1000;
  const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const PIECE_BOX = { k: "K", q: "Q", r: "R", b: "B", n: "N", p: "P" };

  const PART1 = "https://lopatal066-arch.github.io/game-";
  const PART2 = "question/";
  const FULL_LINK = "https://lopatal066-arch.github.io/game-question/";
  const TRIAL_ANSWER = "question";

  const boardEl = document.getElementById("board");
  const boardWrap = document.getElementById("board-wrap");
  const introEl = document.getElementById("intro");
  const startBtn = document.getElementById("start-btn");
  const timerEl = document.getElementById("timer");
  const timerCard = document.getElementById("timer-card");
  const timerFill = document.getElementById("timer-fill");
  const timerHint = document.getElementById("timer-hint");
  const statusEl = document.getElementById("status");
  const resetBtn = document.getElementById("reset");

  const stepEls = [null, document.getElementById("step1"), document.getElementById("step2"), document.getElementById("step3")];

  const rewardEl = document.getElementById("reward");
  const winTextEl = document.getElementById("win-text");
  const rewardResetBtn = document.getElementById("reward-reset");
  const confettiEl = document.getElementById("confetti");
  const trialInput = document.getElementById("trial-input");
  const trialBtn = document.getElementById("trial-btn");
  const trialMsg = document.getElementById("trial-msg");
  const trialReward = document.getElementById("trial-reward");

  const timeoutEl = document.getElementById("timeout");
  const timeoutResetBtn = document.getElementById("timeout-reset");

  let game = new Chess(START_FEN);
  let selected = null;
  let legalTargets = new Map();
  let lastMove = null;
  let drag = null;
  let revertTimeout = null;

  const state = {
    started: false,
    over: false,
    reverting: false,
    result: null, // "win" | "timeout"
    trialSolved: false,
  };

  const timer = {
    status: "idle", // idle | running | done
    remaining: TOTAL_MS,
    deadline: 0,
  };

  /* ---------- Board setup ---------- */

  const squares = new Map();

  function buildBoard() {
    for (let r = 8; r >= 1; r--) {
      for (let f = 0; f < 8; f++) {
        const file = FILES[f];
        const square = file + r;
        const sq = document.createElement("div");
        sq.className = "square " + ((f + r) % 2 === 0 ? "light" : "dark");
        sq.dataset.square = square;

        if (r === 1) {
          const c = document.createElement("span");
          c.className = "coord file";
          c.textContent = file;
          sq.appendChild(c);
        }
        if (f === 0) {
          const c = document.createElement("span");
          c.className = "coord rank";
          c.textContent = String(r);
          sq.appendChild(c);
        }

        boardEl.appendChild(sq);
        squares.set(square, sq);
      }
    }
  }

  function render() {
    const check = game.isCheck();
    const turn = game.turn();
    let kingSquare = null;

    if (check) {
      for (const [sqName] of squares) {
        const p = game.get(sqName);
        if (p && p.type === "k" && p.color === turn) {
          kingSquare = sqName;
          break;
        }
      }
    }

    for (const [sqName, sq] of squares) {
      sq.classList.toggle("last-move", !!lastMove && (lastMove.from === sqName || lastMove.to === sqName));
      sq.classList.toggle("selected", selected === sqName);
      sq.classList.toggle("check", check && kingSquare === sqName);

      sq.querySelectorAll(".dot, .ring").forEach(function (n) { n.remove(); });

      const piece = game.get(sqName);
      let img = sq.querySelector(".piece");

      if (piece) {
        const src = "pieces/" + piece.color + PIECE_BOX[piece.type] + ".svg";
        if (!img) {
          img = document.createElement("img");
          img.className = "piece";
          img.draggable = false;
          img.alt = "";
          sq.appendChild(img);
        }
        if (img.getAttribute("src") !== src) img.setAttribute("src", src);
        img.style.visibility = "";
      } else if (img) {
        img.remove();
      }

      if (selected && legalTargets.has(sqName)) {
        const move = legalTargets.get(sqName);
        const isCapture =
          move.flags.indexOf("c") !== -1 ||
          move.flags.indexOf("e") !== -1 ||
          !!game.get(sqName);
        const marker = document.createElement("span");
        marker.className = isCapture ? "ring" : "dot";
        sq.appendChild(marker);
      }
    }
  }

  /* ---------- Timer ---------- */

  function formatClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function formatElapsed(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m > 0 ? m + " мин " + s + " сек" : s + " сек";
  }

  function renderTimer() {
    timerEl.textContent = formatClock(timer.remaining);
    const pct = Math.max(0, Math.min(100, (timer.remaining / TOTAL_MS) * 100));
    timerFill.style.width = pct + "%";

    const low = timer.status === "running" && timer.remaining <= LOW_MS;
    timerCard.classList.toggle("running", timer.status === "running");
    timerCard.classList.toggle("low", low);
    timerCard.classList.toggle("dead", timer.status === "done" && timer.remaining <= 0);

    if (timer.status === "idle") {
      timerHint.textContent = "Нажми «Начать»";
    } else if (timer.status === "running") {
      timerHint.textContent = low ? "Скорее! Время на исходе!" : "Время идёт";
    } else if (timer.remaining <= 0) {
      timerHint.textContent = "Время вышло";
    } else if (state.result === "win") {
      timerHint.textContent = "Мат найден — красиво!";
    } else {
      timerHint.textContent = "Партия окончена";
    }
  }

  function startGame() {
    if (state.started) return;
    state.started = true;
    introEl.classList.add("hidden");
    timer.status = "running";
    timer.deadline = Date.now() + timer.remaining;
    renderTimer();
    updateStatus();
  }

  function stopTimer() {
    if (timer.status === "running") {
      timer.remaining = Math.max(0, timer.deadline - Date.now());
      timer.status = "done";
    }
    renderTimer();
  }

  function onTimeout() {
    if (state.over) return;
    clearTimeout(revertTimeout);
    timer.remaining = 0;
    timer.status = "done";
    state.over = true;
    state.reverting = false;
    state.result = "timeout";
    clearSelection();
    hideFlight();
    renderTimer();
    render();
    updateStatus();
    showModal(timeoutEl);
  }

  setInterval(function () {
    if (timer.status !== "running") return;
    timer.remaining = Math.max(0, timer.deadline - Date.now());
    if (timer.remaining <= 0) {
      onTimeout();
    } else {
      renderTimer();
    }
  }, 100);

  /* ---------- Status / steps ---------- */

  function updateStatus() {
    statusEl.classList.remove("check", "bad", "idle");

    if (state.over) {
      if (state.result === "win") statusEl.textContent = "Мат! 🏆";
      else if (state.result === "timeout") statusEl.textContent = "Время вышло";
      return;
    }

    if (!state.started || timer.status === "idle") {
      statusEl.textContent = "Нажми «Начать»";
      statusEl.classList.add("idle");
      return;
    }

    if (state.reverting) {
      statusEl.textContent = game.isCheck() ? "Шах, но не мат! Попробуй ещё" : "Не мат! Попробуй ещё";
      statusEl.classList.add("bad");
      return;
    }

    if (game.isCheck()) {
      statusEl.textContent = "Шах!";
      statusEl.classList.add("check");
    } else {
      statusEl.textContent = "Ход белых";
    }
  }

  function setSteps(active) {
    for (let i = 1; i <= 3; i++) {
      const el = stepEls[i];
      el.classList.toggle("done", i < active);
      el.classList.toggle("active", i === active);
    }
  }

  /* ---------- Moves ---------- */

  function canInteract() {
    return state.started && !state.over && !state.reverting && timer.status === "running";
  }

  function selectSquare(square) {
    selected = square;
    legalTargets = new Map();
    game.moves({ square: square, verbose: true }).forEach(function (m) {
      legalTargets.set(m.to, m);
    });
    render();
  }

  function clearSelection() {
    selected = null;
    legalTargets = new Map();
  }

  function tryMove(from, to) {
    if (!canInteract()) return false;
    const piece = game.get(from);
    if (!piece || piece.color !== "w") return false;

    const options = { from: from, to: to };
    if (piece.type === "p" && (to[1] === "8" || to[1] === "1")) {
      options.promotion = "q";
    }

    let move = null;
    try {
      move = game.move(options);
    } catch (err) {
      move = null;
    }
    if (!move) return false;

    clearSelection();
    lastMove = { from: move.from, to: move.to };
    render();

    if (game.isCheckmate()) {
      onMate();
      return true;
    }

    // Особый ход: пешка на f3.
    if (move.piece === "p" && move.to === "f3") {
      triggerHorror();
      return true;
    }

    // Не мат — ход возвращается назад, таймер продолжает идти.
    state.reverting = true;
    updateStatus();
    boardWrap.classList.remove("shake");
    void boardWrap.offsetWidth;
    boardWrap.classList.add("shake");

    clearTimeout(revertTimeout);
    revertTimeout = setTimeout(function () {
      if (state.over) return;
      game.undo();
      lastMove = null;
      state.reverting = false;
      render();
      updateStatus();
    }, 700);

    return true;
  }

  function handleSquare(square) {
    if (!canInteract()) return;

    if (selected && legalTargets.has(square)) {
      if (tryMove(selected, square)) return;
    }

    const piece = game.get(square);
    if (piece && piece.color === "w") {
      if (selected === square) {
        clearSelection();
        render();
      } else {
        selectSquare(square);
      }
    } else if (selected) {
      clearSelection();
      render();
    }
  }

  /* ---------- Mate: knight flight & reward ---------- */

  function onMate() {
    stopTimer();
    state.over = true;
    state.result = "win";
    renderTimer();
    updateStatus();
    setSteps(2);

    boardWrap.classList.add("win-glow");
    setTimeout(flyKnight, 140);
    setTimeout(showReward, 1850);
  }

  function flyKnight() {
    const sqEl = squares.get("f6");
    const img = sqEl ? sqEl.querySelector(".piece") : null;
    if (!img) {
      showReward();
      return;
    }

    const rect = img.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const clone = document.createElement("img");
    clone.className = "flying-knight";
    clone.src = img.getAttribute("src");
    clone.alt = "";
    clone.style.left = rect.left + "px";
    clone.style.top = rect.top + "px";
    clone.style.width = rect.width + "px";
    clone.style.height = rect.height + "px";
    document.body.appendChild(clone);
    img.style.visibility = "hidden";

    const ring = document.createElement("div");
    ring.className = "flash-ring";
    ring.style.left = cx + "px";
    ring.style.top = cy + "px";
    const ringSize = rect.width * 1.5;
    ring.style.width = ringSize + "px";
    ring.style.height = ringSize + "px";
    document.body.appendChild(ring);

    for (let i = 0; i < 34; i++) {
      const s = document.createElement("span");
      s.className = "sparkle";
      const size = 5 + Math.random() * 12;
      const angle = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 1.6;
      const dist = 40 + Math.random() * 260;
      s.style.left = cx + "px";
      s.style.top = cy + "px";
      s.style.width = size + "px";
      s.style.height = size + "px";
      s.style.setProperty("--tx", Math.cos(angle) * dist + "px");
      s.style.setProperty("--ty", Math.sin(angle) * dist + "px");
      s.style.setProperty("--dur", (0.7 + Math.random() * 0.9) + "s");
      s.style.animationDelay = (Math.random() * 0.25) + "s";
      document.body.appendChild(s);
    }

    setTimeout(function () {
      if (clone.parentNode) clone.remove();
      if (ring.parentNode) ring.remove();
      document.querySelectorAll(".sparkle").forEach(function (n) { n.remove(); });
    }, 2300);
  }

  function hideFlight() {
    document.querySelectorAll(".flying-knight, .sparkle, .flash-ring").forEach(function (n) { n.remove(); });
    boardWrap.classList.remove("win-glow", "shake");
  }

  function showReward() {
    if (!state.over || state.result !== "win") return;
    const elapsed = TOTAL_MS - timer.remaining;
    const timeText = elapsed < 1000 ? "меньше чем за секунду" : "за " + formatElapsed(elapsed);
    winTextEl.textContent = "Ты поставил мат " + timeText + ". Конь взлетел — забирай награду.";
    showModal(rewardEl);
    spawnConfetti();
  }

  /* ---------- Trial ---------- */

  function submitTrial() {
    if (state.trialSolved) return;
    const raw = trialInput.value || "";
    const normalized = raw.toLowerCase().replace(/[^a-z]/g, "");

    if (!normalized) {
      trialMsg.textContent = "Сначала введи ответ.";
      trialMsg.classList.remove("ok");
      shakeInput();
      return;
    }

    if (normalized === TRIAL_ANSWER) {
      state.trialSolved = true;
      trialMsg.textContent = "Верно! Держи вторую часть ссылки.";
      trialMsg.classList.add("ok");
      trialReward.classList.remove("hidden");
      trialInput.disabled = true;
      trialBtn.disabled = true;
      setSteps(3);
      spawnConfetti();
    } else {
      trialMsg.textContent = "Не то. Подсказка: сдвигай буквы на 3 назад по алфавиту (t → q, x → u…).";
      trialMsg.classList.remove("ok");
      shakeInput();
    }
  }

  function shakeInput() {
    trialInput.classList.remove("shake");
    void trialInput.offsetWidth;
    trialInput.classList.add("shake");
  }

  /* ---------- Pointer: click + drag ---------- */

  boardEl.addEventListener("pointerdown", function (e) {
    if (!canInteract()) return;
    const sqEl = e.target.closest(".square");
    if (!sqEl) return;
    const square = sqEl.dataset.square;
    const piece = game.get(square);

    if (piece && piece.color === "w") {
      drag = {
        from: square,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        ghost: null,
        pieceEl: sqEl.querySelector(".piece"),
      };
      e.preventDefault();
    } else {
      handleSquare(square);
    }
  });

  window.addEventListener("pointermove", function (e) {
    if (!drag) return;
    if (!canInteract()) {
      drag = null;
      return;
    }
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
      drag.active = true;
      selectSquare(drag.from);
      drag.pieceEl = boardEl.querySelector('.square[data-square="' + drag.from + '"] .piece');
      if (drag.pieceEl) drag.pieceEl.classList.add("dragging");

      const piece = game.get(drag.from);
      if (!piece) return;
      const ghost = document.createElement("img");
      ghost.className = "drag-ghost";
      ghost.alt = "";
      ghost.src = "pieces/" + piece.color + PIECE_BOX[piece.type] + ".svg";
      const rect = boardEl.getBoundingClientRect();
      ghost.style.width = rect.width / 8 + "px";
      ghost.style.height = rect.height / 8 + "px";
      document.body.appendChild(ghost);
      drag.ghost = ghost;
    }
    if (drag.ghost) {
      drag.ghost.style.left = e.clientX + "px";
      drag.ghost.style.top = e.clientY + "px";
    }
    e.preventDefault();
  });

  window.addEventListener("pointerup", function (e) {
    if (!drag) return;
    const d = drag;
    drag = null;

    if (d.active) {
      if (d.ghost) d.ghost.remove();
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const sqEl = el && el.closest ? el.closest(".square") : null;
      if (sqEl && tryMove(d.from, sqEl.dataset.square)) return;
      clearSelection();
      render();
    } else {
      if (selected === d.from) {
        clearSelection();
        render();
      } else {
        selectSquare(d.from);
      }
    }
  });

  window.addEventListener("pointercancel", function () {
    if (!drag) return;
    if (drag.ghost) drag.ghost.remove();
    drag = null;
  });

  /* ---------- Modals, confetti, copy ---------- */

  function showModal(el) {
    el.classList.remove("hidden");
  }

  function spawnConfetti() {
    confettiEl.innerHTML = "";
    const colors = ["#f2b23e", "#7bd88f", "#ef5350", "#5aa9e6", "#ffffff", "#e879f9"];
    for (let i = 0; i < 80; i++) {
      const bit = document.createElement("i");
      bit.style.left = Math.random() * 100 + "%";
      bit.style.background = colors[Math.floor(Math.random() * colors.length)];
      bit.style.animationDuration = (2.2 + Math.random() * 2.2) + "s";
      bit.style.animationDelay = (Math.random() * 0.7) + "s";
      bit.style.width = (6 + Math.random() * 6) + "px";
      bit.style.height = (10 + Math.random() * 8) + "px";
      confettiEl.appendChild(bit);
    }
  }

  function copyText(text, btn) {
    function done() {
      const old = btn.textContent;
      btn.textContent = "Скопировано!";
      setTimeout(function () { btn.textContent = old; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch (err) { /* ignore */ }
    ta.remove();
  }

  document.querySelectorAll(".copy-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const el = document.getElementById(btn.dataset.copy);
      copyText(el ? el.textContent.trim() : "", btn);
    });
  });

  /* ---------- Horror ---------- */

  function triggerHorror() {
    clearTimeout(revertTimeout);
    stopTimer();
    state.over = true;
    state.reverting = false;
    state.result = "horror";
    clearSelection();
    render();

    // оставить только королей
    FILES.forEach(function(file) {
      for (var r = 1; r <= 8; r++) {
        var sq = file + r;
        var p = game.get(sq);
        if (p && p.type !== "k") game.remove(sq);
      }
    });
    // на всякий случай убрать подсветки/историю визуально
    lastMove = null;
    render();

    document.body.classList.add("horror");
    document.querySelector(".layout").classList.add("horror-hide-ui");
    boardWrap.classList.add("horror-board");

    const w = document.getElementById("horror-whisper");
    w.classList.remove("hidden");
    w.setAttribute("aria-hidden", "false");
    w.textContent = "попроси бота подсказку";
    const hr = document.getElementById("horror-reset");
    if (hr) hr.classList.remove("hidden");
    statusEl.textContent = "";
    timerHint.textContent = "";
  }

  /* ---------- Reset ---------- */

  function resetGame() {
    clearTimeout(revertTimeout);

    game = new Chess(START_FEN);
    selected = null;
    legalTargets = new Map();
    lastMove = null;
    drag = null;

    state.started = false;
    state.over = false;
    state.reverting = false;
    state.result = null;
    state.trialSolved = false;

    timer.status = "idle";
    timer.remaining = TOTAL_MS;
    timer.deadline = 0;

    hideFlight();
    document.body.classList.remove("horror");
    document.querySelector(".layout").classList.remove("horror-hide-ui");
    boardWrap.classList.remove("horror-board");
    const hw = document.getElementById("horror-whisper");
    if (hw) { hw.classList.add("hidden"); hw.setAttribute("aria-hidden", "true"); hw.textContent = ""; }
    const hreset = document.getElementById("horror-reset");
    if (hreset) hreset.classList.add("hidden");
    rewardEl.classList.add("hidden");
    timeoutEl.classList.add("hidden");
    introEl.classList.remove("hidden");
    confettiEl.innerHTML = "";

    trialInput.value = "";
    trialInput.disabled = false;
    trialBtn.disabled = false;
    trialMsg.textContent = "";
    trialMsg.classList.remove("ok");
    trialReward.classList.add("hidden");

    setSteps(1);
    renderTimer();
    render();
    updateStatus();
  }

  /* ---------- Wiring ---------- */

  startBtn.addEventListener("click", startGame);
  resetBtn.addEventListener("click", resetGame);
  rewardResetBtn.addEventListener("click", resetGame);
  timeoutResetBtn.addEventListener("click", resetGame);
  trialBtn.addEventListener("click", submitTrial);
  trialInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") submitTrial();
  });

  buildBoard();
  render();
  resetGame();
})();
