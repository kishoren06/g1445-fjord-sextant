/* Fjord Sextant — G1445
 * Align the reflected horizon with the true horizon across fjord stations.
 */
'use strict';

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');

const el = {
  stations: document.getElementById('stations'),
  clock: document.getElementById('clock'),
  score: document.getElementById('score'),
  drum: document.getElementById('drum'),
  sway: document.getElementById('sway'),
  best: document.getElementById('best'),
  streak: document.getElementById('streak'),
  log: document.getElementById('log'),
  overlay: document.getElementById('overlay'),
  oTitle: document.getElementById('overlay-title'),
  oBody: document.getElementById('overlay-body'),
  oBtn: document.getElementById('overlay-btn'),
};

const TOTAL_STATIONS = 8;
const ROUND_TIME = 140;
const HOLD_NEED = 1.0;
const TOLERANCES = [0.25, 0.24, 0.22, 0.20, 0.18, 0.16, 0.14, 0.12];
const PX_PER_DEG = 9;

let W = 900;
let H = 520;

const state = {
  mode: 'ready', // ready | playing | won | lost
  drum: 24,
  trueAngle: 32,
  station: 0,
  completed: 0,
  score: 0,
  shake: 0,
  clock: ROUND_TIME,
  hold: 0,
  alignError: 0,
  roll: 0,
  time: 0,
  dragging: false,
  lastY: 0,
  keys: new Set(),
  flash: 0,
  best: [],
  tolerance: TOLERANCES[0],
  streak: 0,
  parts: [],
  floats: [],
  freeze: 0,
};

/* ------------------------------------------------ persisted progression */

const STORE_KEY = 'gamehub:g1445:v2';
const prefs = (() => {
  try {
    return Object.assign({ best: 0, muted: false, plays: 0 }, JSON.parse(localStorage.getItem(STORE_KEY)) || {});
  } catch (e) {
    return { best: 0, muted: false, plays: 0 };
  }
})();

function savePrefs() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(prefs)); } catch (e) { /* storage blocked */ }
}

function commitScore(score) {
  prefs.plays += 1;
  const record = score > prefs.best;
  if (record) prefs.best = score;
  savePrefs();
  return record;
}

function ratingHtml(score) {
  const stars = score >= 2200 ? 3 : score >= 1300 ? 2 : 1;
  const label = stars === 3 ? 'Master navigator' : stars === 2 ? 'Steady hand on the drum' : 'Learning the fjord';
  return '<span class="rating">' + '★'.repeat(stars) + '☆'.repeat(3 - stars) + ' · ' + label + '</span><br />';
}

let audio = null;
function tone(freq, dur, type, gain) {
  if (prefs.muted) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(50, freq * 0.7), t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain || 0.06, t + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(audio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  } catch (e) { /* audio unavailable */ }
}

const sfx = {
  gem: () => tone(420, 0.09, 'triangle', 0.05),
  lock: () => { tone(640, 0.14, 'sine', 0.06); setTimeout(() => tone(960, 0.16, 'sine', 0.05), 100); },
  hit: () => tone(150, 0.3, 'sawtooth', 0.07),
  wave: () => [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'triangle', 0.05), i * 90)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'sine', 0.06), i * 110)),
  lose: () => [330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'sawtooth', 0.06), i * 140)),
};

let paused = false;

/* ---------------------------------------------------------------- setup */

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = rect.width;
  H = rect.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function cy() { return H * 0.5; }

function roll() {
  const swell = 1 + state.station * 0.16;
  return (Math.sin(state.time * 0.72) * 1.8 + Math.sin(state.time * 1.83 + 0.6) * 0.65) * swell;
}

// Error in degrees between the drum sighting (compensated for roll) and the true angle.
function alignmentError() {
  return state.drum - state.roll / 2 - state.trueAngle;
}

function formatAngle(deg) {
  const d = Math.max(0, deg);
  const whole = Math.floor(d);
  const minutes = Math.round((d - whole) * 60);
  return String(whole).padStart(2, '0') + '°' + String(minutes === 60 ? 0 : minutes).padStart(2, '0') + '′';
}

function newStation() {
  state.trueAngle = 14 + Math.random() * 34;
  state.drum = Math.max(0, Math.min(70, state.trueAngle + (Math.random() - 0.5) * 26));
  state.hold = 0;
  state.flash = 0;
  state.tolerance = TOLERANCES[Math.min(TOLERANCES.length - 1, state.station)];
}

function syncHud() {
  el.stations.textContent = state.completed + ' / ' + TOTAL_STATIONS;
  el.clock.textContent = Math.max(0, Math.ceil(state.clock)) + 's';
  el.score.textContent = String(state.score);
  el.drum.textContent = formatAngle(state.drum);
  el.sway.textContent = '±' + Math.abs(state.roll).toFixed(1) + '°';
  if (el.best) el.best.textContent = String(prefs.best);
  if (el.streak) el.streak.textContent = String(state.streak);
}

function setLog(text) {
  el.log.textContent = text;
}

function showOverlay(title, body, button) {
  el.oTitle.textContent = title;
  el.oBody.innerHTML = body;
  el.oBtn.textContent = button;
  el.overlay.classList.remove('hidden');
}

function resetGame() {
  state.mode = 'playing';
  state.station = 0;
  state.completed = 0;
  state.score = 0;
  state.clock = ROUND_TIME;
  state.best = [];
  state.streak = 0;
  state.parts = [];
  state.floats = [];
  state.shake = 0;
  state.tolerance = TOLERANCES[0];
  newStation();
  syncHud();
  setLog('Bring the reflected horizon down onto the true horizon.');
  el.overlay.classList.add('hidden');
}

/* --------------------------------------------------------------- action */

function lockStation() {
  const err = Math.abs(state.alignError);
  const quality = Math.max(0, 1 - err / state.tolerance);
  const points = Math.round(120 + quality * 180);
  const perfect = err < 0.08;
  if (perfect) state.streak += 1; else state.streak = 0;
  const streakBonus = perfect ? 50 * state.streak : 0;
  state.score += points + streakBonus;
  state.shake = 10;
  burst(W / 2, H / 2, '#6fd3c4', 16, 220);
  state.floats.push({ x: W / 2, y: H / 2 - 30, text: '+' + (points + streakBonus), life: 0.9, max: 0.9, color: '#6fd3c4', vy: -60 });
  state.freeze = 0.06;
  state.completed += 1;
  state.best.push(err);
  state.hold = 0;
  state.flash = 1;
  sfx.lock();
  syncHud();

  setLog('Station ' + state.completed + ' fixed at ' + formatAngle(state.trueAngle) +
    ' · ' + err.toFixed(2) + '° error · +' + points + (streakBonus ? ' (+' + streakBonus + ' streak)' : '') + ' pts.');

  if (state.completed >= TOTAL_STATIONS) {
    state.mode = 'won';
    const mean = state.best.reduce((s, v) => s + v, 0) / state.best.length;
    const record = commitScore(state.score);
    sfx.win();
    burst(W / 2, H / 2, '#6fd3c4', 26, 260);
    state.floats.push({ x: W / 2, y: H / 2 - 30, text: 'CHANNEL CHARTED', life: 1.0, max: 1.0, color: '#6fd3c4', vy: -60 });
    state.freeze = 0.1;
    showOverlay(
      'Channel charted',
      ratingHtml(state.score) +
        'Eight stations fixed with a mean alignment error of <b>' + mean.toFixed(2) +
        '°</b>.<br />Score <b>' + state.score + '</b>.' +
        (state.streak > 1 ? ' · streak ×' + state.streak : '') + '<br />' +
        (record ? 'New personal best!' : 'Personal best <b>' + prefs.best + '</b>.') +
        '<br />Best run: ' + prefs.best + '.',
      'Sail again'
    );
    return;
  }

  state.station += 1;
  newStation();
}

function endRound() {
  state.mode = 'lost';
  const record = commitScore(state.score);
  sfx.lose();
  burst(W / 2, H / 2, '#ff8f7a', 22, 240);
  state.freeze = 0.12;
  showOverlay(
    'Sunset on the fjord',
    ratingHtml(state.score) +
      'Fixed <b>' + state.completed + ' of ' + TOTAL_STATIONS + '</b> stations · score <b>' +
      state.score + '</b>.' +
      (record ? '<br />New personal best!' : '<br />Personal best <b>' + prefs.best + '</b>.') +
      '<br />Best run: ' + prefs.best + '.',
    'Try again'
  );
}

/* --------------------------------------------------------------- update */

function update(dt) {
  if (state.freeze > 0) { state.freeze = Math.max(0, state.freeze - dt); return; }
  state.time += dt;
  state.flash = Math.max(0, state.flash - dt * 1.6);
  for (const p of state.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 380 * dt; p.life -= dt; }
  state.parts = state.parts.filter((p) => p.life > 0);
  for (const f of state.floats) { f.y += f.vy * dt; f.vy += 40 * dt; f.life -= dt; }
  state.floats = state.floats.filter((f) => f.life > 0);

  if (state.mode !== 'playing') return;

  state.clock -= dt;
  if (state.clock <= 0) {
    state.clock = 0;
    endRound();
    return;
  }

  state.roll = roll();

  // Keyboard drum
  const coarse = state.keys.has('ShiftLeft') || state.keys.has('ShiftRight');
  const step = coarse ? 12 : 2.2;
  if (state.keys.has('ArrowUp') || state.keys.has('KeyW')) state.drum += step * dt;
  if (state.keys.has('ArrowDown') || state.keys.has('KeyS')) state.drum -= step * dt;
  state.drum = Math.max(0, Math.min(70, state.drum));

  state.alignError = alignmentError();

  if (Math.abs(state.alignError) <= state.tolerance) {
    state.hold += dt;
    if (state.hold >= HOLD_NEED) lockStation();
  } else {
    state.hold = Math.max(0, state.hold - dt * 1.8);
  }

  syncHud();
}

/* ----------------------------------------------------------------- draw */

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random() * 0.6);
    state.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, size: 1.5 + Math.random() * 2.5, color, life: 0.5 + Math.random() * 0.3, max: 0.8 });
  }
}

function drawScene(scopeR) {
  const centerY = cy();

  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#123044');
  sky.addColorStop(0.45, '#2c5566');
  sky.addColorStop(1, '#54767c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Distant fells
  ctx.fillStyle = 'rgba(18, 38, 44, 0.85)';
  ctx.beginPath();
  ctx.moveTo(0, centerY + 30);
  for (let x = 0; x <= W; x += 30) {
    ctx.lineTo(x, centerY - 30 - Math.sin(x * 0.006) * 40 - Math.cos(x * 0.013) * 18);
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(10, 26, 30, 0.9)';
  ctx.beginPath();
  ctx.moveTo(0, centerY + 60);
  for (let x = 0; x <= W; x += 24) {
    ctx.lineTo(x, centerY - 4 - Math.sin(x * 0.011 + 2) * 26);
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Water below the true horizon
  const trueY = centerY + state.roll * PX_PER_DEG;
  ctx.fillStyle = '#0d2a30';
  ctx.fillRect(0, trueY, W, H - trueY);
  ctx.strokeStyle = 'rgba(140, 200, 200, 0.18)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    const y = trueY + 10 + i * 14;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= W; x += 24) {
      ctx.lineTo(x, y + Math.sin(x * 0.03 + state.time * 1.6 + i) * 1.8);
    }
    ctx.stroke();
  }

  // Borealis
  ctx.globalAlpha = 0.12;
  const aur = ctx.createLinearGradient(0, 0, W, scopeR);
  aur.addColorStop(0, 'rgba(111, 211, 196, 0)');
  aur.addColorStop(0.5, 'rgba(111, 211, 196, 0.7)');
  aur.addColorStop(1, 'rgba(111, 211, 196, 0)');
  ctx.fillStyle = aur;
  ctx.fillRect(0, 40, W, 60);
  ctx.globalAlpha = 1;

  // True horizon
  ctx.strokeStyle = '#f0d9a6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, trueY);
  ctx.lineTo(W, trueY);
  ctx.stroke();

  // Reflected horizon
  const mirrorY = centerY + 2 * (state.drum - state.trueAngle) * PX_PER_DEG;
  ctx.strokeStyle = 'rgba(111, 211, 196, 0.95)';
  ctx.lineWidth = 2;
  ctx.setLineDash([9, 7]);
  ctx.beginPath();
  ctx.moveTo(0, mirrorY);
  ctx.lineTo(W, mirrorY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Labels
  ctx.font = '11px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(240, 217, 166, 0.9)';
  ctx.fillText('TRUE HORIZON', 16, trueY - 8);
  ctx.fillStyle = 'rgba(111, 211, 196, 0.9)';
  ctx.fillText('MIRROR', 16, mirrorY + 16);
}

function drawScope() {
  const cx = W / 2;
  const centerY = cy();
  const r = Math.min(W, H) * 0.42;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, centerY, r, 0, Math.PI * 2);
  ctx.clip();
  drawScene(r);

  // Alignment error ladder
  const err = state.alignError;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  for (let d = -6; d <= 6; d++) {
    const y = centerY + d * PX_PER_DEG;
    ctx.beginPath();
    ctx.moveTo(cx - 26, y);
    ctx.lineTo(cx - 18, y);
    ctx.moveTo(cx + 18, y);
    ctx.lineTo(cx + 26, y);
    ctx.stroke();
  }

  // Centre marks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.moveTo(cx, centerY - 12);
  ctx.lineTo(cx, centerY + 12);
  ctx.stroke();

  // Error indicator
  ctx.fillStyle = Math.abs(err) <= state.tolerance ? '#6fd3c4' : Math.abs(err) < 4 ? '#e0c07a' : '#ff8f7a';
  ctx.beginPath();
  ctx.arc(cx + r * 0.72, centerY + Math.max(-r + 12, Math.min(r - 12, err * PX_PER_DEG)), 6, 0, Math.PI * 2);
  ctx.fill();

  // Hold arc
  const holdPct = Math.min(1, state.hold / HOLD_NEED);
  if (holdPct > 0) {
    ctx.strokeStyle = '#6fd3c4';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, centerY, r - 12, -Math.PI / 2, -Math.PI / 2 + holdPct * Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();

  // Brass bezel
  ctx.strokeStyle = 'rgba(211, 171, 99, 0.7)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, centerY, r + 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(211, 171, 99, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, centerY, r + 12, 0, Math.PI * 2);
  ctx.stroke();

  // Drum scale at the bottom of the bezel
  const a0 = Math.PI * 0.62;
  const a1 = Math.PI * 2.38;
  ctx.strokeStyle = 'rgba(211, 171, 99, 0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, centerY, r + 22, a0, a1);
  ctx.stroke();

  ctx.strokeStyle = '#d3ab63';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, centerY, r + 22, a0, a0 + (a1 - a0) * (state.drum / 70));
  ctx.stroke();

  ctx.fillStyle = 'rgba(238, 242, 236, 0.85)';
  ctx.textAlign = 'center';
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(formatAngle(state.drum), cx, centerY + r + 42);
}

function draw() {

  state.shake = Math.max(0, (state.shake||0) - 0.6);
  ctx.save();
  if (!prefs.reducedMotion && state.shake > 0.3) ctx.translate((Math.random()-0.5)*state.shake, (Math.random()-0.5)*state.shake);
  ctx.fillStyle = '#070f10';
  ctx.fillRect(0, 0, W, H);
  drawScope();

  for (const p of state.parts) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of state.floats) {
    const a = Math.max(0, f.life / f.max);
    ctx.globalAlpha = a;
    ctx.fillStyle = f.color;
    ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  if (state.flash > 0) {
    ctx.fillStyle = 'rgba(111, 211, 196, ' + state.flash * 0.18 + ')';
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

/* ----------------------------------------------------------------- loop */

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) update(dt);
  draw();
  if (paused) drawPausedFrame();
  requestAnimationFrame(frame);
}

/* ---------------------------------------------------------------- input */

canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'playing') return;
  state.dragging = true;
  state.lastY = e.clientY;
  canvas.setPointerCapture?.(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!state.dragging || state.mode !== 'playing') return;
  const dy = e.clientY - state.lastY;
  state.lastY = e.clientY;
  state.drum += dy * 0.06;
  state.drum = Math.max(0, Math.min(70, state.drum));
});

canvas.addEventListener('pointerup', () => { state.dragging = false; });
canvas.addEventListener('pointercancel', () => { state.dragging = false; });

canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'playing') return;
  e.preventDefault();
  state.drum -= e.deltaY * 0.02;
  state.drum = Math.max(0, Math.min(70, state.drum));
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (state.mode !== 'playing') {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      el.oBtn.click();
    }
    return;
  }
  if (['ArrowUp', 'ArrowDown', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
    e.preventDefault();
    state.keys.add(e.code);
  }
});

window.addEventListener('keyup', (e) => state.keys.delete(e.code));
window.addEventListener('blur', () => state.keys.clear());

el.oBtn.addEventListener('click', resetGame);
window.addEventListener('resize', resize);
resize();
state.roll = roll();
syncHud();
requestAnimationFrame(frame);
/* ------------------------------------------------------- system controls */

const btnPause = document.getElementById('btn-pause');
const btnMute = document.getElementById('btn-mute');

function paintControls() {
  if (btnPause) {
    btnPause.textContent = paused ? 'Resume' : 'Pause';
    btnPause.classList.toggle('is-on', paused);
    btnPause.setAttribute('aria-pressed', String(paused));
  }
  if (btnMute) {
    btnMute.textContent = prefs.muted ? 'Sound off' : 'Sound on';
    btnMute.classList.toggle('is-on', !prefs.muted);
    btnMute.setAttribute('aria-pressed', String(!prefs.muted));
  }
}

function togglePause() {
  if (!paused && state.mode !== 'playing') return;
  paused = !paused;
  paintControls();
}

function toggleMute() {
  prefs.muted = !prefs.muted;
  savePrefs();
  paintControls();
}

function drawPausedFrame() {
  ctx.fillStyle = 'rgba(7, 15, 16, 0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4e8c8';
  ctx.font = '700 30px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('PAUSED', W / 2, H / 2 - 8);
  ctx.font = '500 14px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(244, 232, 200, 0.72)';
  ctx.fillText('P or Esc resumes · R restarts · M mutes', W / 2, H / 2 + 22);
}

if (btnPause) btnPause.addEventListener('click', togglePause);
if (btnMute) btnMute.addEventListener('click', toggleMute);

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyP' || e.code === 'Escape') {
    e.preventDefault();
    togglePause();
  } else if (e.code === 'KeyM') {
    toggleMute();
  } else if (e.code === 'KeyR') {
    e.preventDefault();
    paused = false;
    resetGame();
    paintControls();
  }
});

paintControls();

/* ---------------------------------------------------- Tier 1: pause on blur */
document.addEventListener('visibilitychange', () => { if (document.hidden && typeof paused !== 'undefined' && !paused && typeof togglePause === 'function') togglePause(); });
window.addEventListener('blur', () => { if (typeof paused !== 'undefined' && !paused && typeof togglePause === 'function') togglePause(); });

/* ---------------------------------------------------- Tier 1: touch controls wiring */
(function wireTouchControls() {
  const buttons = document.querySelectorAll('.touch-controls button[data-code]');
  if (!buttons.length) return;
  buttons.forEach((btn) => {
    const code = btn.getAttribute('data-code');
    const key = code === 'Space' ? ' ' : code.replace('Digit', '');
    const fire = (type) => {
      const ev = new KeyboardEvent(type, { code, key, bubbles: true });
      window.dispatchEvent(ev);
      if (type === 'keydown' && ['Space'].includes(code)) {
        // also click primary overlay button if present
        const ob = document.getElementById('overlay-btn');
        if (ob && !ob.disabled) ob.click();
      }
    };
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); fire('keydown'); btn.classList.add('is-on'); }, { passive: false });
    btn.addEventListener('touchend', (e) => { e.preventDefault(); fire('keyup'); btn.classList.remove('is-on'); }, { passive: false });
    btn.addEventListener('touchcancel', () => { fire('keyup'); btn.classList.remove('is-on'); });
    // mouse fallback for testing
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); fire('keydown'); });
    btn.addEventListener('mouseup', () => fire('keyup'));
    btn.addEventListener('mouseleave', () => fire('keyup'));
  });
})();

/* ---------------------------------------------------- Tier 2: settings & accessibility */
(function initSettings() {
  const panel = document.getElementById('settings');
  const openBtn = document.getElementById('btn-settings');
  if (!panel || !openBtn) return;
  const motion = document.getElementById('opt-motion');
  const resetBtn = document.getElementById('opt-reset');
  const closeBtn = document.getElementById('opt-close');
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  if (typeof prefs !== 'undefined' && prefs.reducedMotion === undefined) {
    prefs.reducedMotion = !!(mq && mq.matches);
    try { savePrefs(); } catch (e) { /* storage blocked */ }
  }
  if (motion) motion.checked = !!(typeof prefs !== 'undefined' && prefs.reducedMotion);

  let wasPlaying = false;
  openBtn.addEventListener('click', () => {
    wasPlaying = (typeof paused !== 'undefined' && !paused && typeof togglePause === 'function');
    if (wasPlaying) togglePause();
    panel.classList.remove('hidden');
  });
  if (closeBtn) closeBtn.addEventListener('click', () => {
    panel.classList.add('hidden');
    if (wasPlaying && typeof paused !== 'undefined' && paused && typeof togglePause === 'function') togglePause();
    wasPlaying = false;
  });
  if (motion) motion.addEventListener('change', () => {
    prefs.reducedMotion = motion.checked;
    try { savePrefs(); } catch (e) { /* storage blocked */ }
  });
  if (resetBtn) resetBtn.addEventListener('click', () => {
    prefs.best = 0;
    try { savePrefs(); } catch (e) { /* storage blocked */ }
    const b = document.getElementById('best');
    if (b) b.textContent = '0';
    if (typeof syncHud === 'function') { try { syncHud(); } catch (e) { /* noop */ } }
    resetBtn.textContent = 'Best reset';
    setTimeout(() => { resetBtn.textContent = 'Reset best score'; }, 1200);
  });
})();
