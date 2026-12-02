/* Simple Synth — extractor.js (Single-Cycle Extractor + 10-Bar Harmonic Drawbars)
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});
const $ = id => document.getElementById(id);

// ==================== Single-Cycle Extractor ====================
let targetOsc = 'osc1';
let applyCb = null;
let samples = null;
let sampleRate = 44100;
let fileName = '';
let cursorFrac = 0.25;
let extracted = null;
let dragging = false;

function findRisingZero(data, idx, maxSearch) {
  const n = data.length;
  const start = Math.max(1, Math.min(n - 2, idx));
  for (let d = 0; d < maxSearch; d++) {
    const i1 = start + d;
    if (i1 < n - 1 && data[i1 - 1] <= 0 && data[i1] > 0) return i1;
    const i2 = start - d;
    if (i2 > 0 && data[i2 - 1] <= 0 && data[i2] > 0) return i2;
  }
  return start;
}

function estimatePeriod(data, start, sr) {
  const minLag = Math.max(16, Math.floor(sr / 1200));
  const maxLag = Math.min(Math.floor(sr / 50), Math.floor((data.length - start) / 2));
  if (maxLag <= minLag) return Math.min(256, Math.max(32, data.length - start - 1));
  const win = Math.min(maxLag, data.length - start - maxLag);
  if (win < 32) return minLag;

  let bestLag = minLag, bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const step = lag > 256 ? 2 : 1;
    for (let i = 0; i < win; i += step) sum += data[start + i] * data[start + i + lag];
    if (sum > bestScore) { bestScore = sum; bestLag = lag; }
  }
  return bestLag;
}

function extractCycleAt(frac) {
  if (!samples || samples.length < 64) return null;
  const rawIdx = Math.floor(Math.max(0.01, Math.min(0.95, frac)) * samples.length);
  const start = findRisingZero(samples, rawIdx, 512);
  const period = estimatePeriod(samples, start, sampleRate);
  const rawEnd = Math.min(samples.length - 1, start + period);
  const end = findRisingZero(samples, rawEnd, Math.max(16, Math.floor(period * 0.2)));
  const N = end - start;
  if (N < 16) return null;

  const cyc = new Float32Array(N);
  let mean = 0;
  for (let i = 0; i < N; i++) { cyc[i] = samples[start + i]; mean += cyc[i]; }
  mean /= N;
  let peak = 0;
  for (let i = 0; i < N; i++) { cyc[i] -= mean; peak = Math.max(peak, Math.abs(cyc[i])); }
  if (peak < 1e-5) return null;
  for (let i = 0; i < N; i++) cyc[i] /= peak;

  const H = Math.min(64, Math.floor(N / 2));
  const real = new Array(H + 1).fill(0);
  const imag = new Array(H + 1).fill(0);
  let maxMag = 0;
  for (let k = 1; k <= H; k++) {
    let re = 0, im = 0;
    const w = (2 * Math.PI * k) / N;
    for (let n = 0; n < N; n++) {
      const a = w * n;
      re += cyc[n] * Math.cos(a);
      im -= cyc[n] * Math.sin(a);
    }
    re = (2 * re) / N;
    im = (2 * im) / N;
    real[k] = re;
    imag[k] = im;
    maxMag = Math.max(maxMag, Math.hypot(re, im));
  }
  if (maxMag > 0) {
    for (let k = 1; k <= H; k++) {
      real[k] = Math.round((real[k] / maxMag) * 10000) / 10000;
      imag[k] = Math.round((imag[k] / maxMag) * 10000) / 10000;
    }
  }
  return { name: fileName || 'Extracted', real, imag, start, end, cyc, freq: Math.round(sampleRate / N) };
}

function drawOverview() {
  const c = $('extCanvas');
  if (!c) return;
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg') || '#f4f6f9';
  g.fillRect(0, 0, W, H);
  if (!samples) {
    g.fillStyle = '#888'; g.font = '14px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('Choose an audio file (.wav, .mp3, .ogg, .m4a)', W / 2, H / 2 + 5);
    return;
  }
  const step = Math.max(1, Math.floor(samples.length / W));
  g.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent') || '#2563eb';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x < W; x++) {
    let lo = 1, hi = -1;
    const off = x * step;
    for (let i = 0; i < step && off + i < samples.length; i++) {
      const v = samples[off + i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    g.moveTo(x, (1 - hi) * H * 0.5);
    g.lineTo(x, (1 - lo) * H * 0.5);
  }
  g.stroke();

  const cx = Math.round(cursorFrac * W);
  g.strokeStyle = '#d97706'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke();
}

function drawCycle() {
  const c = $('extCycleCanvas');
  if (!c) return;
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg') || '#f4f6f9';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(128,128,128,0.25)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  if (!extracted || !extracted.cyc) return;
  const cyc = extracted.cyc;
  g.strokeStyle = '#d97706'; g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x < W; x++) {
    const idx = Math.floor((x / W) * cyc.length);
    const y = (0.5 - cyc[idx] * 0.42) * H;
    if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
}

function updateExtraction() {
  extracted = extractCycleAt(cursorFrac);
  drawOverview();
  drawCycle();
  $('extPreview').disabled = !extracted;
  $('extUse').disabled = !extracted;
  $('extInfo').textContent = extracted
    ? 'Extracted 1 cycle (' + (extracted.end - extracted.start) + ' samples, ~' + extracted.freq + ' Hz, ' + (extracted.real.length - 1) + ' harmonics).'
    : (samples ? 'Signal is too quiet at this spot. Drag to a louder part of the waveform.' : 'Load an audio file, then tap or drag on the waveform to pick a slice.');
}

function setCursorFromEvent(e) {
  if (!samples) return;
  const r = $('extCanvas').getBoundingClientRect();
  cursorFrac = Math.max(0.01, Math.min(0.95, (e.clientX - r.left) / r.width));
  updateExtraction();
}

// ==================== Live 10-Bar Harmonic Drawbars ====================
// Bars: [8', 4', 2⅔', 2', 1⅗', 1⅓', 1', ⅘', ⅔', ½']
const DB_PRESETS = {
  'Church': [8, 8, 0, 8, 0, 0, 8, 0, 0, 8],
  'Jazz':   [8, 8, 6, 4, 0, 3, 2, 0, 2, 0],
  'Gospel': [8, 8, 8, 6, 4, 5, 6, 4, 8, 0],
  'Full':   [8, 8, 8, 8, 8, 8, 8, 8, 8, 8],
  'Flute':  [8, 4, 2, 0, 0, 0, 0, 0, 0, 0],
  'Reed':   [6, 0, 8, 0, 6, 0, 4, 0, 2, 0],
  'Clear':  [8, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
let dbTarget = 'osc1';
let dbBars = [8, 0, 0, 0, 0, 0, 0, 0, 0, 0];
let dbName = 'Drawbars';
let dbLiveCb = null;
let dbDoneCb = null;

function renderDrawbarWave() {
  const c = $('dbWaveCanvas');
  if (!c) return;
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg') || '#f4f6f9';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(128,128,128,0.25)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();

  const wave = SS.Presets.drawbarsToWave(dbBars, dbName);
  const pts = new Float32Array(W);
  let peak = 0;
  for (let x = 0; x < W; x++) {
    const ph = (x / W) * 2 * Math.PI;
    let s = 0;
    for (let k = 1; k < wave.imag.length; k++) {
      if (wave.imag[k]) s += wave.imag[k] * Math.sin(k * ph);
    }
    pts[x] = s;
    peak = Math.max(peak, Math.abs(s));
  }
  if (peak < 1e-5) peak = 1;
  g.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent') || '#2563eb';
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x < W; x++) {
    const y = (0.5 - (pts[x] / peak) * 0.42) * H;
    if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
}

function syncDrawbarUI(applyLive) {
  const inputs = $('dbBars').querySelectorAll('input[type="range"]');
  inputs.forEach((inp, i) => {
    inp.value = dbBars[i] || 0;
    if (inp._render) inp._render((dbBars[i] || 0) / 8);
    const lbl = inp.parentElement.querySelector('.db-val');
    if (lbl) lbl.textContent = dbBars[i] || 0;
  });
  renderDrawbarWave();
  if (applyLive && dbLiveCb) {
    dbLiveCb(dbTarget, SS.Presets.drawbarsToWave(dbBars, dbName));
  }
}

function initDrawbars() {
  const wrap = $('dbBars');
  wrap.replaceChildren();
  SS.Presets.DRAWBAR_LABELS.forEach((lbl, i) => {
    const col = document.createElement('div');
    col.className = 'db-col';
    const val = document.createElement('span');
    val.className = 'db-val'; val.textContent = '0';
    const inp = document.createElement('input');
    inp.type = 'range'; inp.min = '0'; inp.max = '8'; inp.step = '1'; inp.value = '0';
    inp.className = 'vfader';
    inp.setAttribute('orient', 'vertical');
    inp.addEventListener('input', () => {
      dbBars[i] = parseInt(inp.value, 10) || 0;
      dbName = 'Drawbars';
      syncDrawbarUI(true);
    });
    // Drawn fader (older iPadOS Safari cannot draw or drag a vertical range input)
    inp.style.display = 'none';
    const fd = document.createElement('div');
    fd.className = 'vf';
    fd.innerHTML = '<div class="vf-track"><div class="vf-fill"></div></div><div class="vf-thumb"></div>';
    const fill = fd.querySelector('.vf-fill'), thumb = fd.querySelector('.vf-thumb');
    inp._render = t => {
      fill.style.height = (t * 100).toFixed(2) + '%';
      thumb.style.bottom = 'calc(' + (t * 100).toFixed(2) + '% - ' + (t * 1.85).toFixed(3) + 'em)';
    };
    let drag = false;
    const setY = y => {
      const r = fd.getBoundingClientRect();
      const half = thumb.getBoundingClientRect().height / 2 || 12;
      const t = 1 - (y - r.top - half) / Math.max(1, r.height - 2 * half);
      const v = Math.max(0, Math.min(8, Math.round(t * 8)));
      if (v !== dbBars[i]) { inp.value = String(v); inp.dispatchEvent(new Event('input')); }
    };
    fd.addEventListener('pointerdown', e => { e.preventDefault(); try { fd.setPointerCapture(e.pointerId); } catch (err) {} drag = true; setY(e.clientY); });
    fd.addEventListener('pointermove', e => { if (drag) setY(e.clientY); });
    fd.addEventListener('pointerup', () => { drag = false; });
    fd.addEventListener('pointercancel', () => { drag = false; });
    const name = document.createElement('span');
    name.className = 'db-lbl'; name.textContent = lbl;
    col.append(val, inp, fd, name);
    wrap.append(col);
  });

  const pRow = $('dbPresets');
  pRow.replaceChildren();
  for (const name in DB_PRESETS) {
    const b = document.createElement('button');
    b.textContent = name;
    b.onclick = () => {
      dbBars = DB_PRESETS[name].slice();
      dbName = name;
      syncDrawbarUI(true);
    };
    pRow.append(b);
  }

  $('dbPreview').onclick = () => {
    const w = SS.Presets.drawbarsToWave(dbBars, dbName);
    SS.Engine.previewWave(w.real, w.imag);
  };
  $('dbDone').onclick = () => {
    const w = SS.Presets.drawbarsToWave(dbBars, dbName);
    dbDoneCb && dbDoneCb(dbTarget, w);
    $('drawbarDlg').close();
  };
}

function openDrawbars(which, currentCustom, onLive, onDone) {
  dbTarget = which;
  dbLiveCb = onLive;
  dbDoneCb = onDone;
  if (currentCustom && Array.isArray(currentCustom.drawbars)) {
    dbBars = SS.Presets.DRAWBAR_HARMONICS.map((_, i) => currentCustom.drawbars[i] || 0);
    dbName = currentCustom.name || 'Drawbars';
  } else {
    dbBars = [8, 4, 2, 0, 0, 0, 0, 0, 0, 0];
    dbName = 'Drawbars';
  }
  $('dbTitle').textContent = 'Harmonic Drawbars (' + (which === 'osc1' ? 'Osc 1' : 'Osc 2') + ')';
  syncDrawbarUI(true);
  $('drawbarDlg').showModal();
}

function init() {
  const c = $('extCanvas');
  c.addEventListener('pointerdown', e => { dragging = true; c.setPointerCapture(e.pointerId); setCursorFromEvent(e); });
  c.addEventListener('pointermove', e => { if (dragging) setCursorFromEvent(e); });
  c.addEventListener('pointerup', () => { dragging = false; });
  c.addEventListener('pointercancel', () => { dragging = false; });

  $('extFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    $('extInfo').textContent = 'Decoding audio…';
    try {
      const ctx = SS.Engine.init();
      const buf = await SS.SoundFont.decodeAudioFile(ctx, f);
      samples = buf.getChannelData(0).slice();
      sampleRate = buf.sampleRate;
      fileName = f.name.replace(/\.[^.]*$/, '').slice(0, 32);
      let best = 0, bestIdx = Math.floor(samples.length * 0.25);
      const stride = Math.max(1, Math.floor(samples.length / 4000));
      for (let i = 0; i < samples.length; i += stride) {
        const a = Math.abs(samples[i]);
        if (a > best) { best = a; bestIdx = i; }
      }
      cursorFrac = Math.max(0.02, Math.min(0.9, bestIdx / samples.length));
      updateExtraction();
    } catch (err) {
      samples = null; extracted = null;
      drawOverview(); drawCycle();
      $('extInfo').textContent = 'Could not decode that audio file (' + (err.message || err) + ').';
    }
  };

  $('extPreview').onclick = () => { if (extracted) SS.Engine.previewWave(extracted.real, extracted.imag); };
  $('extUse').onclick = () => {
    if (!extracted) return;
    applyCb && applyCb(targetOsc, { name: extracted.name, real: extracted.real, imag: extracted.imag });
    $('extractDlg').close();
  };

  initDrawbars();
}

function open(which, onApply) {
  targetOsc = which;
  applyCb = onApply;
  $('extTitle').textContent = 'Extract Single-Cycle Waveform (' + (which === 'osc1' ? 'Osc 1' : 'Osc 2') + ')';
  updateExtraction();
  $('extractDlg').showModal();
}

// Open the extractor on audio that is already in memory (from the Sample Editor)
function openWith(data, rate, name, which, onApply) {
  samples = data; sampleRate = rate; fileName = String(name || '').slice(0, 32);
  let best = 0, bestIdx = Math.floor(samples.length * 0.25);
  const stride = Math.max(1, Math.floor(samples.length / 4000));
  for (let i = 0; i < samples.length; i += stride) { const a = Math.abs(samples[i]); if (a > best) { best = a; bestIdx = i; } }
  cursorFrac = Math.max(0.02, Math.min(0.9, bestIdx / samples.length));
  open(which, onApply);
}

SS.Extractor = { init, open, openWith, openDrawbars };
})();
