(function () {
  "use strict";

  const START_FEN = "r2qkb1r/1p1ppp1p/2n3b1/r2N2n1/p7/1P6/P1PPQPPP/RNB1KB1R w KQkq - 0 1";
  const TOTAL_MS = 5 * 60 * 1000;
  const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const PIECE_BOX = { k: "K", q: "Q", r: "R", b: "B", n: "N", p: "P" };

  const boardEl = document.getElementById("board");
  const overlayEl = document.getElementById("overlay");
  const overlayEmoji = document.getElementById("overlay-emoji");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayText = document.getElementById("overlay-text");
  const overlayBtn = document.getElementById("overlay-btn");
  const confettiEl = document.getElementById("confetti");
  const timerEl = document.getElementById("timer");
  const timerCard = document.getElementById("timer-card");
  const timerFill = document.getElementById("timer-fill");
  const timerHint = document.getElementById("timer-hint");
  const statusEl = document.getElementById("status");
  const movesEl = document.getElementById("moves");
  const undoBtn = document.getElementById("undo");
  const resetBtn = document.getElementById("reset");

  let game = new Chess(START_FEN);
  let selected = null;
  let legalTargets = new Map();
  let lastMove = null;
  let drag = null;

  const state = {
    over: false,
    result: null, // "win" | "lose" | "draw" | "timeout"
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

      // remove dynamic markers
      const old = sq.querySelectorAll(".dot, .ring");
      old.forEach((n) => n.remove());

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

    const low = timer.status === "running" && timer.remaining <= 30000;
    timerCard.classList.toggle("running", timer.status === "running");
    timerCard.classList.toggle("low", low);
    timerCard.classList.toggle("dead", timer.status === "done" && timer.remaining <= 0);

    if (timer.status === "idle") {
      timerHint.textContent = "Таймер пойдёт после первого хода";
    } else if (timer.status === "running") {
      timerHint.textContent = low ? "Осталось меньше 30 секунд!" : "Время идёт";
    } else if (timer.remaining <= 0) {
      timerHint.textContent = "Время вышло";
    } else if (state.result === "win") {
      timerHint.textContent = "Мат найден — красиво!";
    } else {
      timerHint.textContent = "Партия окончена";
    }
  }

  function startTimer() {
    if (timer.status !== "idle") return;
    timer.status = "running";
    timer.deadline = Date.now() + timer.remaining;
    renderTimer();
  }

  function stopTimer() {
    if (timer.status === "running") {
      timer.remaining = Math.max(0, timer.deadline - Date.now());
      timer.status = "done";
    }
    renderTimer();
  }

  function onTimeout() {
    timer.remaining = 0;
    timer.status = "done";
    state.over = true;
    state.result = "timeout";
    selected = null;
    legalTargets.clear();
    renderTimer();
    render();
    updateStatus();
    updateButtons();
    showOverlay("lose", "⏰", "Время вышло!", "Мат так и не случился. Попробуй ещё раз — у тебя снова 5 минут.");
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

  /* ---------- Moves ---------- */

  function updateMoves() {
    const history = game.history();
    movesEl.innerHTML = "";
    if (history.length === 0) {
      const empty = document.createElement("span");
      empty.className = "moves-empty";
      empty.textContent = "Пока пусто";
      movesEl.appendChild(empty);
      return;
    }
    for (let i = 0; i < history.length; i += 2) {
      const row = document.createElement("div");
      row.className = "move-pair";

      const num = document.createElement("span");
      num.className = "move-num";
      num.textContent = (i / 2 + 1) + ".";
      row.appendChild(num);

      const w = document.createElement("span");
      w.className = "move-san w";
      w.textContent = history[i];
      row.appendChild(w);

      if (history[i + 1]) {
        const b = document.createElement("span");
        b.className = "move-san b";
        b.textContent = history[i + 1];
        row.appendChild(b);
      }
      movesEl.appendChild(row);
    }
    movesEl.scrollTop = movesEl.scrollHeight;
  }

  function updateStatus() {
    statusEl.classList.remove("check");

    if (state.over) {
      if (state.result === "win") {
        statusEl.textContent = "Мат! Ты победил 🏆";
      } else if (state.result === "lose") {
        statusEl.textContent = "Мат тебе 💀";
      } else if (state.result === "draw") {
        statusEl.textContent = "Ничья";
      } else {
        statusEl.textContent = "Время вышло";
      }
      return;
    }

    if (game.isCheck()) {
      statusEl.textContent = "Шах!";
      statusEl.classList.add("check");
    } else {
      statusEl.textContent = game.turn() === "w" ? "Ход белых" : "Ход чёрных";
    }
  }

  function updateButtons() {
    undoBtn.disabled = state.over || game.history().length === 0;
  }

  function selectSquare(square) {
    selected = square;
    legalTargets = new Map();
    const moves = game.moves({ square: square, verbose: true });
    moves.forEach(function (m) {
      legalTargets.set(m.to, m);
    });
    render();
  }

  function clearSelection() {
    selected = null;
    legalTargets = new Map();
  }

  function tryMove(from, to) {
    if (state.over) return false;
    const piece = game.get(from);
    if (!piece) return false;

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

    if (timer.status === "idle") startTimer();

    render();
    updateMoves();
    checkGameEnd();
    updateStatus();
    updateButtons();
    return true;
  }

  function checkGameEnd() {
    if (game.isCheckmate()) {
      stopTimer();
      state.over = true;
      const whiteWon = game.turn() === "b";
      state.result = whiteWon ? "win" : "lose";

      if (whiteWon) {
        const elapsed = TOTAL_MS - timer.remaining;
        const n = game.history().length;
        const timeText = elapsed < 1000 ? "меньше чем за секунду" : "за " + formatElapsed(elapsed);
        renderTimer();
        showOverlay(
          "win",
          "🏆",
          "Мат!",
          "Ты поставил мат " + timeText + ". Ходов: " + n + ". Красиво!"
        );
      } else {
        showOverlay("lose", "💀", "Мат тебе", "Чёрные успели первыми. Нажми «Ещё раз» и попробуй снова.");
      }
      return;
    }

    if (game.isStalemate()) {
      stopTimer();
      state.over = true;
      state.result = "draw";
      showOverlay("draw", "🤝", "Пат", "Ничья: у соперника нет ходов, но и шаха тоже нет.");
      return;
    }

    if (game.isDraw()) {
      stopTimer();
      state.over = true;
      state.result = "draw";
      showOverlay("draw", "🤝", "Ничья", "Партия окончилась вничью. Попробуй ещё раз!");
    }
  }

  function handleSquare(square) {
    if (state.over) return;

    if (selected && legalTargets.has(square)) {
      if (tryMove(selected, square)) return;
    }

    const piece = game.get(square);
    if (piece && piece.color === game.turn()) {
      if (selected === square) {
        clearSelection();
        render();
      } else {
        selectSquare(square);
      }
    } else {
      clearSelection();
      render();
    }
  }

  /* ---------- Pointer: click + drag ---------- */

  boardEl.addEventListener("pointerdown", function (e) {
    if (state.over) return;
    const sqEl = e.target.closest(".square");
    if (!sqEl) return;
    const square = sqEl.dataset.square;
    const piece = game.get(square);

    if (piece && piece.color === game.turn()) {
      drag = {
        from: square,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        ghost: null,
        pieceEl: sqEl.querySelector(".piece"),
        pointerId: e.pointerId,
      };
      e.preventDefault();
    } else {
      handleSquare(square);
    }
  });

  window.addEventListener("pointermove", function (e) {
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
      drag.active = true;
      selectSquare(drag.from);
      drag.pieceEl = boardEl.querySelector('.square[data-square="' + drag.from + '"] .piece');
      if (drag.pieceEl) drag.pieceEl.classList.add("dragging");

      const piece = game.get(drag.from);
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

  /* ---------- Overlay & confetti ---------- */

  function spawnConfetti() {
    confettiEl.innerHTML = "";
    const colors = ["#f2b23e", "#7bd88f", "#ef5350", "#5aa9e6", "#ffffff", "#e879f9"];
    for (let i = 0; i < 70; i++) {
      const bit = document.createElement("i");
      const duration = 2.2 + Math.random() * 2.2;
      const delay = Math.random() * 0.6;
      bit.style.left = Math.random() * 100 + "%";
      bit.style.background = colors[Math.floor(Math.random() * colors.length)];
      bit.style.animationDuration = duration + "s";
      bit.style.animationDelay = delay + "s";
      bit.style.width = 6 + Math.random() * 6 + "px";
      bit.style.height = 10 + Math.random() * 8 + "px";
      confettiEl.appendChild(bit);
    }
  }

  function showOverlay(kind, emoji, title, text) {
    overlayEmoji.textContent = emoji;
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayBtn.textContent = kind === "win" ? "Сыграть ещё раз" : "Ещё раз";
    confettiEl.innerHTML = "";
    if (kind === "win") spawnConfetti();
    overlayEl.classList.remove("hidden");
  }

  /* ---------- Reset / undo ---------- */

  function resetGame() {
    game = new Chess(START_FEN);
    selected = null;
    legalTargets = new Map();
    lastMove = null;
    drag = null;
    state.over = false;
    state.result = null;

    timer.status = "idle";
    timer.remaining = TOTAL_MS;
    timer.deadline = 0;

    overlayEl.classList.add("hidden");
    confettiEl.innerHTML = "";
    renderTimer();
    render();
    updateMoves();
    updateStatus();
    updateButtons();
  }

  function undoMove() {
    if (state.over || game.history().length === 0) return;
    game.undo();
    clearSelection();
    const verbose = game.history({ verbose: true });
    if (verbose.length > 0) {
      const last = verbose[verbose.length - 1];
      lastMove = { from: last.from, to: last.to };
    } else {
      lastMove = null;
    }
    render();
    updateMoves();
    updateStatus();
    updateButtons();
  }

  /* ---------- Wiring ---------- */

  overlayBtn.addEventListener("click", resetGame);
  resetBtn.addEventListener("click", resetGame);
  undoBtn.addEventListener("click", undoMove);

  buildBoard();
  resetGame();
})();
