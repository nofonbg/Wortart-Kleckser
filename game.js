'use strict';

/* ================= Konstanten & State ================= */

const gameEl = document.getElementById('game');
const wordsEl = document.getElementById('words');
const projectilesEl = document.getElementById('projectiles');
const floatersEl = document.getElementById('floaters');
const penEl = document.getElementById('pen');
const scoreEl = document.getElementById('score');
const highEl = document.getElementById('high');
const timerArc = document.querySelector('.timer-arc');
const timerText = document.getElementById('timerText');
const startScreenEl = document.getElementById('startScreen');
const startBtn = document.getElementById('startBtn');
const restartBtn = document.getElementById('restartBtn');
const endScreenEl = document.getElementById('endScreen');
const endScoreEl = document.getElementById('endScore');
const endRestartBtn = document.getElementById('endRestart');
const loadErrorEl = document.getElementById('loadError');
const difficultyInput = document.getElementById('difficulty');
const difficultyDesc = document.getElementById('difficultyDesc');
const flagButtons = Array.from(document.querySelectorAll('.flag-btn'));

const PEN_W = 76;
const PEN_H = 172; // SVG-Aspekt 156.46 x 353.12 (ca. 1:2.257)
const PEN_TIP = 0; // Federspitze ist Teil des SVG (oben)
const PEN_SPEED = 420; // px/s (Tastatur)
const TOUCH_SENS = 1.5; // Fingerbewegung → Füllerbewegung (Multiplikator)
const TAP_MAX_MS = 350; // kinderfreundlich: max. Dauer eines Taps zum Feuern
const TAP_MAX_MOVE = 12; // px: max. Bewegung, die ein Tap noch erlaubt

const GAME_DURATION = 60; // Sekunden
const ARC_RADIUS = 42;
const ARC_CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS; // ≈ 263.9
const PENALTY = 10;
const HIGH_KEY = 'stift-schuss-high';

/* ================= Wort-Daten (words.json) ==================== */

const WORDS_URL = './words.json';
const WORDS_LANG = 'de'; // Standard-Sprache (per Spracheinstellung wählbar)

/* Schwierigkeitsgrade: Index 0 = leicht, 1 = mittel, 2 = schwer */
const LETTER_COLORS = ['#e03131', '#1971c2', '#2f9e44', '#e8590c', '#ae3ec9', '#0b7285', '#c2255c', '#5c940d'];

const DIFFICULTY_DESCS = [
  'Wörter werden nach Farbe und Groß- und Kleinschreibung unterschieden',
  'Wörter sind bunt und werden nur nach Groß- und Kleinschreibung unterschieden',
  'Alle Wörter sind bunt und werden klein geschrieben (hohe Fallgeschwindigkeit)',
];

const DIFFICULTY = [
  { name: 'leicht', spawnInterval: 1900, startSpeed: 45, maxSpeed: 140, minInterval: 600, intervalRamp: 25, speedRamp: 0.20 },
  { name: 'mittel', spawnInterval: 1500, startSpeed: 60, maxSpeed: 170, minInterval: 450, intervalRamp: 35, speedRamp: 0.24 },
  { name: 'schwer', spawnInterval: 1050, startSpeed: 85, maxSpeed: 220, minInterval: 380, intervalRamp: 45, speedRamp: 0.30 },
];

let ALL_TYPES = [];
let TYPE_WORDS = {};
let TYPE_POINTS = {};
let WORDS_READY = false;

function renderTypeOptions(types) {
  const container = document.getElementById('typeOptions');
  container.innerHTML = '';
  for (let i = 0; i < types.length; i++) {
    const t = types[i];
    const btn = document.createElement('button');
    btn.className = 'type-option' + (i === 0 ? ' selected' : '');
    btn.dataset.type = t.id;
    btn.type = 'button';
    btn.textContent = t.label;
    btn.addEventListener('click', () => {
      // nur eine Wortart darf ausgewählt sein
      for (const other of container.querySelectorAll('.type-option')) {
        other.classList.toggle('selected', other === btn);
      }
    });
    container.appendChild(btn);
  }
}

let currentLang = WORDS_LANG;
let AVAILABLE_LANGS = [];

function updateLanguageFlags(langs) {
  for (const btn of flagButtons) {
    const available = langs.includes(btn.dataset.lang);
    btn.disabled = !available;
    btn.classList.toggle('disabled', !available);
  }
}

async function loadWords(lang) {
  const langKey = lang || WORDS_LANG;
  const res = await fetch(WORDS_URL);
  if (!res.ok) throw new Error('words.json nicht ladbar (HTTP ' + res.status + ')');
  const data = await res.json();
  AVAILABLE_LANGS = Object.keys(data.languages);
  updateLanguageFlags(AVAILABLE_LANGS);
  const langData = data.languages[langKey];
  if (!langData) throw new Error('Sprache "' + langKey + '" nicht gefunden');

  ALL_TYPES = langData.types.map((t) => t.id);
  TYPE_WORDS = {};
  TYPE_POINTS = {};
  for (const t of langData.types) {
    TYPE_WORDS[t.id] = t.words;
    TYPE_POINTS[t.id] = typeof t.points === 'number' ? t.points : 10;
  }
  renderTypeOptions(langData.types);
  currentLang = langKey;
  WORDS_READY = true;
}

function setLanguage(lang) {
  if (lang === currentLang && WORDS_READY) return; // keine Änderung nötig
  flagButtons.forEach((b) => b.classList.toggle('selected', b.dataset.lang === lang));
  loadErrorEl.classList.add('hidden');
  WORDS_READY = false;
  loadWords(lang)
    .then(() => {
      loadErrorEl.classList.add('hidden');
    })
    .catch((err) => {
      if (err && err.message && err.message.indexOf('nicht gefunden') !== -1) {
        document.getElementById('typeOptions').innerHTML = '';
        loadErrorEl.textContent = 'Sprache wird noch nicht unterstützt. Aktuell verfügbar: Deutsch (de).';
        loadErrorEl.classList.remove('hidden');
      } else {
        showLoadError(err);
      }
    });
}

function showLoadError(err) {
  const el = loadErrorEl;
  if (!el) return;
  if (location.protocol === 'file:') {
    el.textContent =
      'Wortliste konnte ohne Webserver nicht geladen werden (file://). Bitte im Projektordner einen Webserver starten: python3 -m http.server 8642 – dann http://localhost:8642/index.html öffnen.';
  } else {
    el.textContent =
      'Wortliste konnte nicht geladen werden: ' + (err && err.message ? err.message : 'unbekannt') + '. Bitte prüfe, ob words.json vorhanden ist und über einen Webserver geladen wird.';
  }
  el.classList.remove('hidden');
}

const state = {
  running: false,
  allowed: new Set(['noun']),
  score: 0,
  high: Number(localStorage.getItem(HIGH_KEY)) || 0,
  words: [],
  difficulty: 0,
  spawnTimer: null,
  spawnInterval: 1500,
  speed: 60,
  rafId: null,
  lastTime: 0,
  startTime: 0,
  pen: { x: 0, y: 0 },
  keys: new Set(),
  touch: null, // aktiver Touch-Finger: { id, startX, startY, startTime, lastX, lastY, moved }
};

/* ================= Sound ================= */

let audioCtx = null;

function beep(freq, duration = 0.08, type = 'sine', vol = 0.15) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (e) {
    /* Audio nicht verfügbar – ignorieren */
  }
}

/* ================= Score ================= */

function updateScore() {
  scoreEl.textContent = state.score;
  highEl.textContent = state.high;
  if (state.score > state.high) {
    state.high = state.score;
    try {
      localStorage.setItem(HIGH_KEY, String(state.high));
    } catch (e) {
      /* ignore */
    }
  }
}

/* ================= Füller bewegen ================= */

function clampPen() {
  state.pen.x = Math.max(0, Math.min(gameEl.clientWidth - PEN_W, state.pen.x));
  state.pen.y = Math.max(40, Math.min(gameEl.clientHeight - PEN_H - 10, state.pen.y));
}

function applyPen() {
  penEl.style.left = state.pen.x + 'px';
  penEl.style.top = state.pen.y + 'px';
}

function resetPen() {
  state.pen.x = gameEl.clientWidth / 2 - PEN_W / 2;
  state.pen.y = gameEl.clientHeight - PEN_H - 40;
  clampPen();
  applyPen();
}

function movePen(dt) {
  const keys = state.keys;
  let dx = 0;
  let dy = 0;
  if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
  if (keys.has('arrowright') || keys.has('d')) dx += 1;
  if (keys.has('arrowup') || keys.has('w')) dy -= 1;
  if (keys.has('arrowdown') || keys.has('s')) dy += 1;
  if (dx === 0 && dy === 0) return;
  const len = Math.hypot(dx, dy);
  state.pen.x += (dx / len) * PEN_SPEED * dt;
  state.pen.y += (dy / len) * PEN_SPEED * dt;
  clampPen();
  applyPen();
}

/* ================= Fallende Wörter ================= */

function spawnWord() {
  if (!state.running) return;

  const type = ALL_TYPES[Math.floor(Math.random() * ALL_TYPES.length)];
  const rawText = TYPE_WORDS[type][Math.floor(Math.random() * TYPE_WORDS[type].length)];
  // schwer: alle Wörter klein – die Schreibweise gibt ebenfalls keinen Hinweis
  const text = state.difficulty >= 2 ? rawText.toLowerCase() : rawText;

  const el = document.createElement('div');
  el.className = 'word type-' + type;
  if (state.difficulty >= 1) {
    // mittel & schwer: bunte Buchstaben – keine einheitliche Farbe, keine Wortart-Erkennung
    for (const ch of text) {
      const span = document.createElement('span');
      span.textContent = ch;
      span.style.color = LETTER_COLORS[Math.floor(Math.random() * LETTER_COLORS.length)];
      el.appendChild(span);
    }
  } else {
    el.textContent = text;
  }
  wordsEl.appendChild(el);

  const w = {
    id: Date.now() + Math.random(),
    type,
    text,
    el,
    x: 30 + Math.random() * Math.max(60, gameEl.clientWidth - 60),
    y: -60,
    speed: state.speed,
    width: el.offsetWidth,
  };
  w.width = el.offsetWidth;
  el.style.left = w.x - w.width / 2 + 'px';
  el.style.top = w.y + 'px';
  state.words.push(w);

  const diff = DIFFICULTY[state.difficulty];
  state.spawnTimer = setTimeout(spawnWord, state.spawnInterval);
  state.spawnInterval = Math.max(diff.minInterval, state.spawnInterval - diff.intervalRamp);
  state.speed = Math.min(diff.maxSpeed, diff.startSpeed + (diff.spawnInterval - state.spawnInterval) * diff.speedRamp);
}

/* ================= Zeitscheibe ================= */

function updateTimer(remaining) {
  const frac = Math.max(0, remaining / GAME_DURATION);
  timerArc.style.strokeDashoffset = String(ARC_CIRCUMFERENCE * (1 - frac));
  timerText.textContent = Math.ceil(remaining);
  timerArc.style.stroke = remaining <= 10 ? '#ff6b81' : remaining <= 25 ? '#ffd166' : '#7cffb2';
}

/* ================= Loop ================= */

function loop(now) {
  const dt = Math.min(0.05, (now - state.lastTime) / 1000);
  state.lastTime = now;

  if (state.running) {
    const remaining = GAME_DURATION - (now - state.startTime) / 1000;
    updateTimer(remaining);

    if (remaining <= 0) {
      endGame();
    } else {
      movePen(dt);
      for (let i = state.words.length - 1; i >= 0; i--) {
        const w = state.words[i];
        w.y += w.speed * dt;
        w.el.style.top = w.y + 'px';
        if (w.y + w.el.offsetHeight >= gameEl.clientHeight) {
          state.words.splice(i, 1);
          w.el.remove();
          if (state.allowed.has(w.type)) {
            endGame();
            break;
          }
        }
      }
    }
  }

  state.rafId = requestAnimationFrame(loop);
}

/* ================= Tintenklecks ================= */

function splat(x, y, size) {
  const big = document.createElement('div');
  big.className = 'splat';
  const s = Math.max(120, size || 180);
  big.style.width = s + 'px';
  big.style.height = s * 0.95 + 'px';
  big.style.margin = '-' + (s * 0.95 / 2) + 'px 0 0 -' + (s / 2) + 'px';
  big.style.left = x + 'px';
  big.style.top = y + 'px';
  projectilesEl.appendChild(big);
  big.animate(
    [
      { transform: 'scale(0.02)', opacity: 1, offset: 0 },
      { transform: 'scale(1)', opacity: 1, offset: 0.35 },
      { transform: 'scale(1.12)', opacity: 0, offset: 1 },
    ],
    { duration: 1000, easing: 'ease-out' }
  ).onfinish = () => big.remove();

  for (let i = 0; i < 6; i++) {
    const drop = document.createElement('div');
    drop.className = 'splat-drop';
    drop.style.left = x + 'px';
    drop.style.top = y + 'px';
    projectilesEl.appendChild(drop);
    const angle = Math.random() * Math.PI * 2;
    const dist = 60 + Math.random() * 100;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    drop.animate(
      [
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(0.3)', opacity: 0 },
      ],
      { duration: 500 + Math.random() * 300, easing: 'ease-out' }
    ).onfinish = () => drop.remove();
  }
}

function floatText(text, x, y, color) {
  const el = document.createElement('div');
  el.className = 'floater';
  el.textContent = text;
  el.style.color = color;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  floatersEl.appendChild(el);
  el.animate(
    [
      { transform: 'translateY(0)', opacity: 1 },
      { transform: 'translateY(-80px)', opacity: 0, offset: 1 },
    ],
    { duration: 850 }
  ).onfinish = () => el.remove();
}

/* ================= Treffer / Penalty ================= */

function hit(word) {
  const i = state.words.indexOf(word);
  if (i === -1) return;
  state.words.splice(i, 1);

  const cx = word.x;
  const cy = word.y + word.el.offsetHeight / 2;
  word.el.remove();
  const size = Math.max(word.el.offsetWidth, word.el.offsetHeight) * 2.1;
  splat(cx, cy, size);

  if (state.allowed.has(word.type)) {
    const pts = TYPE_POINTS[word.type] ?? 10;
    state.score += pts;
    floatText('+' + pts, cx, word.y - 8, '#7CFFB2');
    beep(520, 0.09, 'sine', 0.2);
  } else {
    state.score = Math.max(0, state.score - PENALTY);
    floatText('-' + PENALTY, cx, word.y - 8, '#FF6B81');
    beep(160, 0.18, 'sawtooth', 0.12);
  }

  updateScore();
}

/* ================= Schuss ================= */

function fire() {
  if (!state.running) return;

  const nibX = state.pen.x + PEN_W / 2;
  const nibY = state.pen.y - PEN_TIP;

  let target = null;
  let bestBottom = -Infinity;
  for (const w of state.words) {
    const bottom = w.y + w.el.offsetHeight;
    const withinX = nibX >= w.x - w.width / 2 && nibX <= w.x + w.width / 2;
    if (withinX && bottom <= nibY + 8 && bottom > bestBottom) {
      target = w;
      bestBottom = bottom;
    }
  }

  if (!target) return; // Fehlschuss ohne Treffer

  const start = { x: nibX, y: nibY };
  const end = { x: target.x, y: target.y + target.el.offsetHeight / 2 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  const duration = Math.max(120, (dist / 1100) * 1000);

  const el = document.createElement('div');
  el.className = 'projectile';
  el.style.left = start.x + 'px';
  el.style.top = start.y + 'px';
  projectilesEl.appendChild(el);
  el.animate(
    [
      { transform: 'translate(0px, 0px)' },
      { transform: 'translate(' + dx + 'px, ' + dy + 'px)', offset: 1 },
    ],
    { duration: duration, easing: 'linear' }
  ).onfinish = () => {
    el.remove();
    hit(target);
  };
}

/* ================= Game Flow ================= */

function clearField() {
  state.words.forEach((w) => w.el.remove());
  state.words = [];
  wordsEl.innerHTML = '';
  projectilesEl.innerHTML = '';
  floatersEl.innerHTML = '';
}

function backToSelection() {
  state.running = false;
  state.keys.clear();
  state.touch = null;
  clearTimeout(state.spawnTimer);
  clearField();
  endScreenEl.classList.add('hidden');
  updateScore();
  startScreenEl.classList.remove('hidden');
}

function endGame() {
  if (!state.running) return;
  state.running = false;
  state.keys.clear();
  state.touch = null;
  clearTimeout(state.spawnTimer);
  clearField();
  updateScore(); // speichert Rekord

  endScoreEl.textContent = state.score;
  endScreenEl.classList.remove('hidden');
  beep(220, 0.45, 'sawtooth', 0.15);
}

function startGame() {
  state.running = true;
  state.score = 0;
  state.words = [];
  state.keys.clear();
  state.touch = null;
  wordsEl.innerHTML = '';
  projectilesEl.innerHTML = '';
  floatersEl.innerHTML = '';
  const diff = DIFFICULTY[state.difficulty];
  state.spawnInterval = diff.spawnInterval;
  state.speed = diff.startSpeed;
  state.startTime = performance.now();
  updateTimer(GAME_DURATION);

  scoreEl.textContent = '0';
  endScreenEl.classList.add('hidden');
  startScreenEl.classList.add('hidden');
  updateScore();
  resetPen();

  cancelAnimationFrame(state.rafId);
  state.lastTime = performance.now();
  state.rafId = requestAnimationFrame(loop);
  spawnWord();
}

/* ================= Startbildschirm ================= */

function selectedTypes() {
  const set = new Set();
  for (const btn of document.querySelectorAll('#typeOptions .type-option')) {
    if (btn.classList.contains('selected')) set.add(btn.dataset.type);
  }
  return set;
}

startBtn.addEventListener('click', async () => {
  if (!WORDS_READY) {
    try {
      await loadWords(currentLang);
    } catch (e) {
      showLoadError(e);
      return;
    }
  }
  const sel = selectedTypes();
  if (sel.size !== 1) return; // genau eine Wortart
  state.allowed = sel;
  startGame();
});

restartBtn.addEventListener('click', () => backToSelection());
endRestartBtn.addEventListener('click', () => backToSelection());

/* ================= Eingabe ================= */

gameEl.addEventListener('pointermove', (e) => {
  if (!state.running) return;
  if (e.pointerType === 'touch') {
    // Swipe: Füller bewegt sich relativ zur Fingerbewegung (Touch hat kein Hover)
    if (!state.touch || e.pointerId !== state.touch.id) return;
    const dx = e.clientX - state.touch.lastX;
    const dy = e.clientY - state.touch.lastY;
    state.touch.lastX = e.clientX;
    state.touch.lastY = e.clientY;
    if (Math.hypot(e.clientX - state.touch.startX, e.clientY - state.touch.startY) > TAP_MAX_MOVE) {
      state.touch.moved = true;
    }
    state.pen.x += dx * TOUCH_SENS;
    state.pen.y += dy * TOUCH_SENS;
  } else {
    const r = gameEl.getBoundingClientRect();
    state.pen.x = e.clientX - r.left - PEN_W / 2;
    state.pen.y = e.clientY - r.top - PEN_H / 2;
  }
  clampPen();
  applyPen();
});

gameEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  if (e.pointerType === 'touch') {
    // Touch: kein sofortiges Feuern – Wischen bewegt den Füller,
    // ein Tap feuert beim Loslassen (siehe endTouch)
    if (state.touch) return; // Multi-Touch ignorieren
    state.touch = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    return;
  }
  if (e.button !== 0) return; // nur linke Maustaste
  fire();
});

function endTouch(e) {
  if (!state.touch || e.pointerId !== state.touch.id) return;
  const tap = !state.touch.moved && performance.now() - state.touch.startTime < TAP_MAX_MS;
  state.touch = null;
  if (tap) fire();
}

gameEl.addEventListener('pointerup', endTouch);
gameEl.addEventListener('pointercancel', endTouch);

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === ' ') {
    if (e.target.closest('button')) return; // Button-Tastaturnavigation zulassen
    e.preventDefault();
    fire();
    return;
  }
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(key)) {
    e.preventDefault();
    state.keys.add(key);
  }
});

window.addEventListener('keyup', (e) => {
  state.keys.delete(e.key.toLowerCase());
});

window.addEventListener('blur', () => state.keys.clear());

/* ================= Schwierigkeit & Sprache ================= */

function setDifficulty(idx) {
  state.difficulty = idx;
  difficultyInput.value = String(idx);
  gameEl.dataset.difficulty = DIFFICULTY[idx].name;
  document.querySelectorAll('.diff-name').forEach((el) => {
    el.classList.toggle('active', Number(el.dataset.diff) === idx);
  });
  difficultyDesc.textContent = DIFFICULTY_DESCS[idx];
}

difficultyInput.addEventListener('input', () => setDifficulty(Number(difficultyInput.value)));

flagButtons.forEach((btn) => {
  btn.addEventListener('click', () => setLanguage(btn.dataset.lang));
});

/* ================= Init ================= */

setDifficulty(0);
flagButtons.forEach((b) => b.classList.toggle('selected', b.dataset.lang === WORDS_LANG));
loadWords(WORDS_LANG).catch(showLoadError);
resetPen();
updateScore();
