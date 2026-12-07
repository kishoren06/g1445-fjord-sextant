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
  log: document.getElementById('log'),
  overlay: document.getElementById('overlay'),
  oTitle: document.getElementById('overlay-title'),
  oBody: document.getElementById('overlay-body'),
  oBtn: document.getElementById('overlay-btn'),
};

const TOTAL_STATIONS = 5;
const ROUND_TIME = 110;
const HOLD_NEED = 1.0;
const TOLERANCE = 0.25; // degrees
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
};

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
  return Math.sin(state.time * 0.72) * 1.8 + Math.sin(state.time * 1.83 + 0.6) * 0.65;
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
}

function syncHud() {
  el.stations.textContent = state.completed + ' / ' + TOTAL_STATIONS;
  el.clock.textContent = Math.max(0, Math.ceil(state.clock)) + 's';
  el.score.textContent = String(state.score);
  el.drum.textContent = formatAngle(state.drum);
  el.sway.textContent = '±' + Math.abs(state.roll).toFixed(1) + '°';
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
  newStation();
  syncHud();
  setLog('Bring the reflected horizon down onto the true horizon.');
  el.overlay.classList.add('hidden');
}

/* --------------------------------------------------------------- action */

function lockStation() {
  const err = Math.abs(state.alignError);
  const quality = Math.max(0, 1 - err / TOLERANCE);
  const points = Math.round(120 + quality * 180);
  state.score += points;
  state.completed += 1;
  state.best.push(err);
  state.hold = 0;
  state.flash = 1;
  syncHud();

  setLog('Station ' + state.completed + ' fixed at ' + formatAngle(state.trueAngle) +
    ' · ' + err.toFixed(2) + '° error · +' + points + ' pts.');

  if (state.completed >= TOTAL_STATIONS) {
    state.mode = 'won';
    const mean = state.best.reduce((s, v) => s + v, 0) / state.best.length;
    showOverlay(
      'Channel charted',
      'Five stations fixed with a mean alignment error of <b>' + mean.toFixed(2) +
        '°</b>.<br />Score <b>' + state.score + '</b>.',
      'Sail again'
    );
    return;
  }

  state.station += 1;
  newStation();
}

function endRound() {
  state.mode = 'lost';
  showOverlay(
    'Sunset on the fjord',
    'Fixed <b>' + state.completed + ' of ' + TOTAL_STATIONS + '</b> stations · score <b>' +
      state.score + '</b>.',
    'Try again'
  );
}

/* --------------------------------------------------------------- update */

function update(dt) {
  state.time += dt;
  state.flash = Math.max(0, state.flash - dt * 1.6);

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

  if (Math.abs(state.alignError) <= TOLERANCE) {
    state.hold += dt;
    if (state.hold >= HOLD_NEED) lockStation();
  } else {
    state.hold = Math.max(0, state.hold - dt * 1.8);
  }

  syncHud();
}

/* ----------------------------------------------------------------- draw */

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
  ctx.fillStyle = Math.abs(err) <= TOLERANCE ? '#6fd3c4' : Math.abs(err) < 4 ? '#e0c07a' : '#ff8f7a';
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
  ctx.fillStyle = '#070f10';
  ctx.fillRect(0, 0, W, H);
  drawScope();

  if (state.flash > 0) {
    ctx.fillStyle = 'rgba(111, 211, 196, ' + state.flash * 0.18 + ')';
    ctx.fillRect(0, 0, W, H);
  }
}

/* ----------------------------------------------------------------- loop */

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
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
