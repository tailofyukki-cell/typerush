'use strict';

/* ============================================================
   TypeRush - Main Application Logic
   ============================================================ */

// ── DOM References ──────────────────────────────────────────
const screens = {
  title:  document.getElementById('screen-title'),
  play:   document.getElementById('screen-play'),
  result: document.getElementById('screen-result'),
};

const modeGroup       = document.getElementById('mode-group');
const difficultyGroup = document.getElementById('difficulty-group');
const timeGroup       = document.getElementById('time-group');
const backspaceGroup  = document.getElementById('backspace-group');
const btnStart        = document.getElementById('btn-start');
const btnGiveUp       = document.getElementById('btn-give-up');
const btnRetry        = document.getElementById('btn-retry');
const btnTitle        = document.getElementById('btn-title');
const btnDarkToggle   = document.getElementById('btn-dark-toggle');

const timerDisplay    = document.getElementById('timer-display');
const wpmLive         = document.getElementById('wpm-live');
const accLive         = document.getElementById('acc-live');
const missLive        = document.getElementById('miss-live');
const promptArea      = document.getElementById('prompt-area');
const typingInput     = document.getElementById('typing-input');
const progressBar     = document.getElementById('progress-bar');
const highscorePanel  = document.getElementById('highscore-content');
const newRecordBadge  = document.getElementById('new-record-badge');

const resultWpm       = document.getElementById('result-wpm');
const resultAcc       = document.getElementById('result-acc');
const resultMiss      = document.getElementById('result-miss');
const resultTime      = document.getElementById('result-time');
const resultChars     = document.getElementById('result-chars');
const resultPrompts   = document.getElementById('result-prompts');

// ── State ────────────────────────────────────────────────────
let settings = {
  mode:       'sentences',
  difficulty: 'normal',
  time:       60,
  backspace:  true,
};

let gameState = {
  prompts:        [],
  promptIndex:    0,
  currentPrompt:  '',
  inputHistory:   [],
  totalTyped:     0,
  totalCorrect:   0,
  totalMiss:      0,
  completedCount: 0,
  startTime:      null,
  elapsed:        0,
  timerInterval:  null,
  liveInterval:   null,
  running:        false,
};

let allData = null;

// ── Utility ──────────────────────────────────────────────────
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

function getSelected(group) {
  return group.querySelector('.btn-option.active')?.dataset.value ?? null;
}

function setSelected(group, value) {
  group.querySelectorAll('.btn-option').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.value === value);
  });
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Avoid consecutive duplicates when cycling through prompts */
function buildPromptQueue(pool, count = 200) {
  const shuffled = shuffle(pool);
  if (shuffled.length < 2) return shuffled;
  const queue = [...shuffled];
  // Ensure no consecutive duplicates
  for (let i = 1; i < queue.length; i++) {
    if (queue[i] === queue[i - 1]) {
      const swapIdx = (i + 1) % queue.length;
      [queue[i], queue[swapIdx]] = [queue[swapIdx], queue[i]];
    }
  }
  return queue;
}

// ── Data Loading ─────────────────────────────────────────────
async function loadData() {
  if (allData) return allData;
  const res = await fetch('data/prompts.json');
  allData = await res.json();
  return allData;
}

function getPromptText(item, mode) {
  if (mode === 'japanese') {
    return item.romaji;
  }
  return item;
}

function getDisplayText(item, mode) {
  if (mode === 'japanese') {
    return `${item.display}　→　${item.romaji}`;
  }
  return item;
}

// ── Settings UI ──────────────────────────────────────────────
[modeGroup, difficultyGroup, timeGroup, backspaceGroup].forEach(group => {
  group.addEventListener('click', e => {
    const btn = e.target.closest('.btn-option');
    if (!btn) return;
    group.querySelectorAll('.btn-option').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    applySettings();
  });
});

function applySettings() {
  settings.mode       = getSelected(modeGroup)       || 'sentences';
  settings.difficulty = getSelected(difficultyGroup) || 'normal';
  settings.time       = parseInt(getSelected(timeGroup) || '60', 10);
  settings.backspace  = getSelected(backspaceGroup) === 'on';
}

// ── Dark Mode ────────────────────────────────────────────────
function initDarkMode() {
  const saved = localStorage.getItem('typerush_dark');
  if (saved === 'true') {
    document.body.classList.add('dark');
    btnDarkToggle.textContent = '☀️';
  }
}

btnDarkToggle.addEventListener('click', () => {
  const isDark = document.body.classList.toggle('dark');
  btnDarkToggle.textContent = isDark ? '☀️' : '🌙';
  localStorage.setItem('typerush_dark', isDark);
});

// ── High Score ───────────────────────────────────────────────
function getHighScores() {
  try {
    return JSON.parse(localStorage.getItem('typerush_scores') || '{}');
  } catch { return {}; }
}

function saveHighScore(mode, difficulty, time, wpm, acc) {
  const scores = getHighScores();
  const key = `${mode}_${difficulty}_${time}`;
  const prev = scores[key];
  let isNew = false;
  if (!prev || wpm > prev.wpm) {
    scores[key] = { wpm, acc, date: new Date().toLocaleDateString('ja-JP') };
    localStorage.setItem('typerush_scores', JSON.stringify(scores));
    isNew = true;
  }
  return isNew;
}

function renderHighScores() {
  const scores = getHighScores();
  const keys = Object.keys(scores);
  if (keys.length === 0) {
    highscorePanel.textContent = '記録なし';
    return;
  }
  const modeLabel = { sentences: '英文', words: '単語', japanese: '日本語' };
  const lines = keys.map(k => {
    const [m, d, t] = k.split('_');
    const s = scores[k];
    return `${modeLabel[m] || m} / ${d} / ${t}秒 ：WPM ${s.wpm}  正確性 ${s.acc}%  (${s.date})`;
  });
  highscorePanel.innerHTML = lines.join('<br>');
}

// ── Game Start ───────────────────────────────────────────────
btnStart.addEventListener('click', startGame);

async function startGame() {
  applySettings();
  const data = await loadData();

  // Build prompt pool
  const pool = data[settings.mode]?.[settings.difficulty] ?? [];
  if (pool.length === 0) {
    alert('問題データが見つかりません。');
    return;
  }

  gameState = {
    prompts:        buildPromptQueue(pool),
    promptIndex:    0,
    currentPrompt:  '',
    inputHistory:   [],
    totalTyped:     0,
    totalCorrect:   0,
    totalMiss:      0,
    completedCount: 0,
    startTime:      null,
    elapsed:        0,
    timerInterval:  null,
    liveInterval:   null,
    running:        false,
  };

  showScreen('play');
  loadNextPrompt();
  typingInput.value = '';
  typingInput.focus();

  timerDisplay.textContent = settings.time;
  timerDisplay.classList.remove('timer-warning');
  wpmLive.textContent = '0';
  accLive.textContent = '100%';
  missLive.textContent = '0';
  progressBar.style.width = '0%';
}

// ── Prompt Loading ───────────────────────────────────────────
function loadNextPrompt() {
  if (gameState.promptIndex >= gameState.prompts.length) {
    // Reshuffle and continue
    gameState.prompts = buildPromptQueue(gameState.prompts);
    gameState.promptIndex = 0;
  }

  const raw = gameState.prompts[gameState.promptIndex];
  gameState.currentPrompt = getPromptText(raw, settings.mode);
  const display = getDisplayText(raw, settings.mode);

  gameState.promptIndex++;
  renderPrompt(gameState.currentPrompt, display);
}

function renderPrompt(target, display) {
  // For Japanese mode, show display text above and romaji chars below
  if (settings.mode === 'japanese') {
    const parts = display.split('　→　');
    const kana = parts[0];
    const romaji = parts[1] || target;

    promptArea.innerHTML = '';

    // Kana line
    const kanaDiv = document.createElement('div');
    kanaDiv.style.fontSize = '1.6rem';
    kanaDiv.style.marginBottom = '8px';
    kanaDiv.style.color = 'var(--text)';
    kanaDiv.textContent = kana;
    promptArea.appendChild(kanaDiv);

    // Romaji chars
    const romajiDiv = document.createElement('div');
    [...romaji].forEach((ch, i) => {
      const span = document.createElement('span');
      span.classList.add('char', 'pending');
      span.dataset.index = i;
      span.textContent = ch;
      romajiDiv.appendChild(span);
    });
    promptArea.appendChild(romajiDiv);
  } else {
    promptArea.innerHTML = '';
    [...target].forEach((ch, i) => {
      const span = document.createElement('span');
      span.classList.add('char', 'pending');
      span.dataset.index = i;
      span.textContent = ch;
      promptArea.appendChild(span);
    });
  }

  updateCursor(0);
}

function updateCursor(pos) {
  const chars = promptArea.querySelectorAll('.char');
  chars.forEach((span, i) => {
    if (i === pos) {
      span.classList.remove('pending');
      span.classList.add('cursor');
    } else if (!span.classList.contains('correct') && !span.classList.contains('wrong')) {
      span.classList.remove('cursor');
      span.classList.add('pending');
    }
  });
}

// ── Input Handling ───────────────────────────────────────────
typingInput.addEventListener('keydown', onKeyDown);
typingInput.addEventListener('input', onInput);

function onKeyDown(e) {
  if (!gameState.running && e.key.length === 1) {
    beginTimer();
  }

  if (!settings.backspace && e.key === 'Backspace') {
    e.preventDefault();
  }
}

function onInput() {
  if (!gameState.running) return;

  const typed = typingInput.value;
  const target = gameState.currentPrompt;
  const chars = promptArea.querySelectorAll('.char');

  // Count misses by comparing character by character
  let correctCount = 0;
  let missCount = 0;

  for (let i = 0; i < typed.length; i++) {
    if (i < target.length) {
      if (typed[i] === target[i]) {
        correctCount++;
        chars[i].className = 'char correct';
      } else {
        missCount++;
        chars[i].className = 'char wrong';
      }
    }
  }

  // Reset chars beyond typed length
  for (let i = typed.length; i < target.length; i++) {
    chars[i].className = 'char pending';
  }

  updateCursor(typed.length);

  // Track misses (only count new mistakes, not repeated ones)
  const prevMiss = gameState.inputHistory[gameState.inputHistory.length - 1]?.miss ?? 0;
  const currentMiss = missCount;
  if (currentMiss > prevMiss) {
    gameState.totalMiss += (currentMiss - prevMiss);
  }
  gameState.inputHistory.push({ typed, miss: currentMiss });

  // Check completion
  if (typed === target) {
    gameState.totalCorrect += target.length;
    gameState.totalTyped   += typed.length;
    gameState.completedCount++;
    gameState.inputHistory = [];
    typingInput.value = '';
    loadNextPrompt();
    updateLiveStats();
  }

  updateLiveStats();
}

// ── Timer ────────────────────────────────────────────────────
function beginTimer() {
  gameState.running   = true;
  gameState.startTime = Date.now();

  gameState.timerInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - gameState.startTime) / 1000);
    const remaining = settings.time - elapsed;

    if (remaining <= 0) {
      gameState.elapsed = settings.time;
      endGame();
      return;
    }

    timerDisplay.textContent = remaining;
    if (remaining <= 10) {
      timerDisplay.classList.add('timer-warning');
    }

    // Update progress bar based on time
    const pct = (elapsed / settings.time) * 100;
    progressBar.style.width = `${pct}%`;
  }, 200);

  gameState.liveInterval = setInterval(updateLiveStats, 500);
}

function stopTimers() {
  clearInterval(gameState.timerInterval);
  clearInterval(gameState.liveInterval);
  gameState.timerInterval = null;
  gameState.liveInterval  = null;
}

// ── Live Stats ───────────────────────────────────────────────
function calcWPM(correctChars, elapsedSec) {
  if (elapsedSec <= 0) return 0;
  return Math.round((correctChars / 5) / (elapsedSec / 60));
}

function calcAccuracy(correct, total) {
  if (total <= 0) return 100;
  return Math.round((correct / total) * 100);
}

function updateLiveStats() {
  if (!gameState.startTime) return;
  const elapsed = (Date.now() - gameState.startTime) / 1000;

  // Include currently typed correct chars
  const typed = typingInput.value;
  const target = gameState.currentPrompt;
  let inProgressCorrect = 0;
  for (let i = 0; i < typed.length && i < target.length; i++) {
    if (typed[i] === target[i]) inProgressCorrect++;
  }

  const totalCorrect = gameState.totalCorrect + inProgressCorrect;
  const totalTyped   = gameState.totalTyped + typed.length;
  const totalMiss    = gameState.totalMiss;

  const wpm = calcWPM(totalCorrect, elapsed);
  const acc = calcAccuracy(totalCorrect, totalCorrect + totalMiss);

  wpmLive.textContent  = wpm;
  accLive.textContent  = `${acc}%`;
  missLive.textContent = totalMiss;
}

// ── End Game ─────────────────────────────────────────────────
btnGiveUp.addEventListener('click', () => {
  if (!gameState.running) {
    showScreen('title');
    return;
  }
  endGame();
});

function endGame() {
  stopTimers();
  gameState.running = false;

  const elapsed = gameState.startTime
    ? Math.min(Math.floor((Date.now() - gameState.startTime) / 1000), settings.time)
    : 0;
  gameState.elapsed = elapsed;

  // Final stats
  const typed = typingInput.value;
  const target = gameState.currentPrompt;
  let inProgressCorrect = 0;
  for (let i = 0; i < typed.length && i < target.length; i++) {
    if (typed[i] === target[i]) inProgressCorrect++;
  }

  const totalCorrect = gameState.totalCorrect + inProgressCorrect;
  const totalMiss    = gameState.totalMiss;
  const wpm          = calcWPM(totalCorrect, elapsed);
  const acc          = calcAccuracy(totalCorrect, totalCorrect + totalMiss);

  // Save high score
  const isNew = saveHighScore(settings.mode, settings.difficulty, settings.time, wpm, acc);

  // Show result
  resultWpm.textContent     = wpm;
  resultAcc.textContent     = `${acc}%`;
  resultMiss.textContent    = totalMiss;
  resultTime.textContent    = `${elapsed}秒`;
  resultChars.textContent   = totalCorrect;
  resultPrompts.textContent = gameState.completedCount;

  newRecordBadge.classList.toggle('hidden', !isNew);

  showScreen('result');
}

// ── Result Buttons ───────────────────────────────────────────
btnRetry.addEventListener('click', startGame);

btnTitle.addEventListener('click', () => {
  renderHighScores();
  showScreen('title');
});

// ── Init ─────────────────────────────────────────────────────
function init() {
  initDarkMode();
  renderHighScores();
  applySettings();
  showScreen('title');

  // Preload data
  loadData().catch(err => console.warn('Data preload failed:', err));
}

init();
