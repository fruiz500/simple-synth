/* Simple Synth — app.js
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});
const $ = id => document.getElementById(id);

const VERSION = '2026-12-01b';
const SET_KEY = 'simpleSynth_ui';

const uiSettings = {
  theme: 'dark',
  textSize: 15,
  showKeys: true,
  baseOctave: 2,
  maxVoices: 16,
  audioBuffer: (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) ? 'balanced' : 'interactive',
  bendRange: 2
};
try { Object.assign(uiSettings, JSON.parse(localStorage.getItem(SET_KEY) || '{}')); } catch (e) {}
if (uiSettings.theme !== 'light' && uiSettings.theme !== 'dark') uiSettings.theme = 'dark';

let patch = SS.Presets.clonePatch(SS.Presets.FACTORY[0]);
let history = [SS.Presets.clonePatch(patch)];
let histIx = 0;

function saveUISettings() {
  try { localStorage.setItem(SET_KEY, JSON.stringify(uiSettings)); } catch (e) {}
}

function applyUISettings() {
  document.body.dataset.theme = uiSettings.theme;
  document.documentElement.style.setProperty('--ui-size', uiSettings.textSize + 'px');
  $('fsVal').textContent = uiSettings.textSize;
  $('voicesSel').value = String(uiSettings.maxVoices);
  $('bufSel').value = uiSettings.audioBuffer;
  SS.audioLatencyHint = uiSettings.audioBuffer;
  $('bendRangeSel').value = String(uiSettings.bendRange);
  SS.Engine.setMaxVoices(uiSettings.maxVoices);
  SS.Engine.setBendRange(uiSettings.bendRange);
  $('kbdWrap').classList.toggle('hidden', !uiSettings.showKeys);
  $('keysBtn').classList.toggle('active', uiSettings.showKeys);
  if (!uiSettings.showKeys) {
    document.body.classList.remove('play-full');
  } else if (SS.Play && SS.Play.render) {
    SS.Play.render();
  }
  document.querySelectorAll('[data-theme-btn]').forEach(b => b.classList.toggle('active', b.dataset.themeBtn === uiSettings.theme));
  saveUISettings();
}

let hintTimer = 0;
function showHint(msg, ms = 1800) {
  const h = $('hint');
  clearTimeout(hintTimer);
  h.textContent = msg;
  h.classList.remove('hidden');
  hintTimer = setTimeout(() => h.classList.add('hidden'), ms);
}

// ---------- Undo / Redo ----------
function pushHistory() {
  history = history.slice(0, histIx + 1);
  history.push(SS.Presets.clonePatch(patch));
  if (history.length > 50) history.shift();
  histIx = history.length - 1;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  $('undoBtn').disabled = histIx <= 0;
  $('redoBtn').disabled = histIx >= history.length - 1;
}

function undo() {
  if (histIx <= 0) return;
  histIx--;
  loadPatch(history[histIx], false);
  showHint('Undid change', 900);
}

function redo() {
  if (histIx >= history.length - 1) return;
  histIx++;
  loadPatch(history[histIx], false);
  showHint('Redid change', 900);
}

// ---------- Sync Patch <-> UI ----------
// While a slider is being dragged, the page is updated at most once per screen frame, and the slider's own
// position is left alone (writing it back during a drag makes touch sliders stutter on iPads)
const pendingSync = new Set();
let syncRaf = 0;
function syncControlSoon(key) {
  pendingSync.add(key);
  if (!syncRaf) syncRaf = requestAnimationFrame(() => {
    syncRaf = 0;
    const keys = [...pendingSync]; pendingSync.clear();
    for (const k of keys) syncControl(k, true);
  });
}
function syncControl(key, fromUI) {
  const el = document.querySelector('[data-param="' + key + '"]');
  const valEl = document.querySelector('[data-val="' + key + '"]');
  const v = patch[key];
  if (el) {
    if (el.type === 'range') {
      const norm = SS.Presets.valToNorm(key, v);
      if (!fromUI) el.value = Math.round(norm * 1000);
      el.style.setProperty('--pct', (norm * 100).toFixed(1) + '%');
      const kUpd = knobRegistry.get(key);
      if (kUpd) kUpd(norm);
    } else if (el.type === 'checkbox') {
      el.checked = !!v;
    } else {
      el.value = v;
    }
  }
  if (valEl) valEl.textContent = SS.Presets.formatVal(key, v);
  // For the ring modulator the Rate control sets the carrier frequency, so show that
  const ringRate = { fxModRate: 'fxModType', fxMod2Rate: 'fxMod2Type' }[key];
  if (valEl && ringRate && patch[ringRate] === 'ringmod') {
    valEl.textContent = Math.round(40 * Math.pow(50, Math.log(Math.max(0.1, v) / 0.1) / Math.log(80))) + ' Hz';
  }
}

function updateRotaryToggle() {
  const isRot = patch.fxModType === 'rotary';
  const btn = $('rotarySpeedBtn');
  btn.classList.toggle('hidden', !isRot);
  const fast = patch.fxModRate >= 3.0;
  btn.textContent = fast ? 'Fast' : 'Slow';
  btn.classList.toggle('active', fast);
}

function syncAllUI() {
  for (const k in SS.Presets.SCHEMA) syncControl(k);
  $('patchLabel').textContent = patch.name;
  $('legatoWrap').classList.toggle('dimmed', patch.voiceMode !== 'mono');
  $('velSliders').classList.toggle('dimmed', !patch.velEnabled);
  $('osc1CustomName').textContent = patch.osc1Custom ? '(' + patch.osc1Custom.name + ')' : '';
  $('osc2CustomName').textContent = patch.osc2Custom ? '(' + patch.osc2Custom.name + ')' : '';
  updateRotaryToggle();
  refreshCCBadges();
}

function loadPatch(newPatch, recordHistory = true) {
  patch = SS.Presets.sanitizePatch(newPatch);
  SS.Engine.applyPatch(patch);
  syncAllUI();
  if (recordHistory) pushHistory();
}

function setParamLive(key, val, recordHistory, fromUI) {
  patch[key] = val;
  SS.Engine.setParam(key, val);
  if (fromUI) syncControlSoon(key); else syncControl(key);
  if (key === 'voiceMode') $('legatoWrap').classList.toggle('dimmed', val !== 'mono');
  if (key === 'velEnabled') $('velSliders').classList.toggle('dimmed', !val);
  if (key === 'fxModType' || key === 'fxModRate') updateRotaryToggle();
  if (key === 'fxModType') syncControl('fxModRate');
  if (key === 'fxMod2Type') syncControl('fxMod2Rate');
  if (recordHistory) pushHistory();
}

// ---------- Dice: randomize one card, within limits that always give a usable sound ----------
// Each entry is [lowest, highest] in the slider's 0..1 travel, or a list of choices for a menu.
const DICE = {
  osc: {
    osc1Wave: ['sine', 'triangle', 'sawtooth', 'square', 'pulse25', 'pulse12', 'supersaw', 'vowelAh', 'vowelEe', 'vowelOo'],
    osc2Wave: ['sine', 'triangle', 'sawtooth', 'square', 'pulse25', 'pulse12', 'vowelAh', 'vowelOo'],
    osc1Octave: [-1, 0, 0, 1], osc2Octave: [-1, 0, 0, 1],
    osc1Detune: [0.4, 0.6], osc2Detune: [0.4, 0.6],
    osc1Level: [0.55, 0.9], osc2Level: [0, 0.8],
    osc2FM: [0, 0.35], osc2FMRatio: [1, 2, 3, 4], noiseLevel: [0, 0.15]
  },
  filter: {
    filterType: ['lowpass', 'lowpass', 'lowpass', 'bandpass', 'highpass'], filterSlope: ['12', '24'],
    filterCutoff: [0.45, 0.9], filterRes: [0, 0.45], filterEnv: [0, 0.6],
    ampA: [0, 0.45], ampD: [0.2, 0.7], ampS: [0.35, 1], ampR: [0.15, 0.6],
    fltA: [0, 0.5], fltD: [0.2, 0.7], fltS: [0.1, 0.8], fltR: [0.15, 0.6]
  },
  voice: {
    voiceMode: ['poly', 'poly', 'poly', 'mono'], legato: [true, false], glide: [0, 0.12],
    velEnabled: [true, true, false], dynVolume: [0.3, 0.9], dynFilter: [0, 0.6], dynAttack: [0, 0.4],
    lfoTarget: ['off', 'pitch', 'filter', 'volume', 'fm', 'pan'], lfoShape: ['sine', 'sine', 'triangle', 'square', 'sawtooth'],
    lfoRate: [0.2, 0.7], lfoDepth: [0, 0.35], lfoFade: [0, 0.3]
  },
  fx: {
    fxBass: [0.4, 0.6], fxTreble: [0.4, 0.6], fxAmp: [0, 0.3],
    fxModType: ['off', 'off', 'chorus', 'phaser', 'flanger', 'rotary', 'tremolo', 'stremolo'], fxModRate: [0.1, 0.6], fxModAmount: [0.2, 0.7],
    fxMod2Type: ['off', 'off', 'off', 'chorus', 'phaser', 'tremolo', 'stremolo'], fxMod2Rate: [0.1, 0.6], fxMod2Amount: [0.2, 0.6],
    fxWidth: [0.3, 0.8], fxDelayMix: [0, 0.35], fxDelayTime: [0.2, 0.7],
    fxReverbType: ['room', 'hall', 'plate', 'cathedral'], fxReverb: [0.05, 0.45], fxReverbTime: [0.2, 0.6]
  }
};
function rollCard(id) {
  const spec = DICE[id];
  if (!spec) return;
  const S = SS.Presets.SCHEMA;
  for (const key in spec) {
    if (!S[key]) continue;
    const r = spec[key];
    let val;
    const isRange = r.length === 2 && typeof r[0] === 'number' && S[key].type === 'num';
    if (isRange) val = SS.Presets.normToVal(key, r[0] + Math.random() * (r[1] - r[0]));
    else val = r[Math.floor(Math.random() * r.length)];
    setParamLive(key, val, false);
  }
  pushHistory();
  showHint('Randomized. Undo (\u21b6) takes it back.', 1600);
}
document.querySelectorAll('.dice-btn').forEach(b => b.addEventListener('click', e => {
  e.stopPropagation();
  rollCard(b.dataset.dice);
  b.classList.remove('roll'); void b.offsetWidth; b.classList.add('roll');
}));

// ---------- Wire controls & Tap-to-reset ----------
function wireControls() {
  document.querySelectorAll('[data-param]').forEach(el => {
    const key = el.dataset.param;
    const armIfLearning = () => {
      if (!SS.MIDI.isLearnMode()) return;
      SS.MIDI.armParam(key);
      refreshLearnVisuals();
      showHint('Move a MIDI knob or fader to bind “' + SS.Presets.SCHEMA[key].label + '”', 2600);
    };

    el.addEventListener('pointerdown', armIfLearning);

    if (el.type === 'range') {
      el.min = '0'; el.max = '1000'; el.step = '1';
      const resetSlider = () => {
        const def = SS.Presets.SCHEMA[key].default;
        setParamLive(key, def, true);
        showHint(SS.Presets.SCHEMA[key].label + ' reset to ' + SS.Presets.formatVal(key, def), 1000);
      };
      el.addEventListener('input', () => {
        const val = SS.Presets.normToVal(key, Number(el.value) / 1000);
        setParamLive(key, val, false, true);
      });
      el.addEventListener('change', () => pushHistory());
      el.addEventListener('dblclick', e => { e.preventDefault(); resetSlider(); });
      let lastTap = 0;
      el.addEventListener('pointerup', e => {
        if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
        const now = Date.now();
        if (now - lastTap < 320) { lastTap = 0; resetSlider(); }
        else lastTap = now;
      });
    } else if (el.type === 'checkbox') {
      el.addEventListener('change', () => setParamLive(key, el.checked, true));
    } else {
      el.addEventListener('change', () => {
        if ((key === 'osc1Wave' && el.value === 'custom' && !patch.osc1Custom) ||
            (key === 'osc2Wave' && el.value === 'custom' && !patch.osc2Custom)) {
          const which = key === 'osc1Wave' ? 'osc1' : 'osc2';
          syncControl(key);
          SS.Extractor.open(which, onWaveExtracted);
          return;
        }
        setParamLive(key, el.value, true);
      });
    }
  });

  document.querySelectorAll('[data-val]').forEach(el => {
    const key = el.dataset.val;
    el.title = 'Tap to reset to default';
    el.addEventListener('click', () => {
      const def = SS.Presets.SCHEMA[key].default;
      setParamLive(key, def, true);
      showHint(SS.Presets.SCHEMA[key].label + ' reset to ' + SS.Presets.formatVal(key, def), 1000);
    });
  });

  document.querySelectorAll('[data-cc]').forEach(el => {
    const key = el.dataset.cc;
    el.addEventListener('click', () => {
      if (!SS.MIDI.isLearnMode()) return;
      if (SS.MIDI.unbindParam(key)) {
        refreshCCBadges();
        showHint('Unbound ' + SS.Presets.SCHEMA[key].label, 1000);
      }
    });
  });

  $('rotarySpeedBtn').onclick = () => {
    const fast = patch.fxModRate < 3.0;
    setParamLive('fxModRate', fast ? 6.2 : 0.8, true);
    showHint(fast ? 'Rotary spinning up (Fast)' : 'Rotary slowing down (Slow)', 1200);
  };
}

function refreshCCBadges() {
  document.querySelectorAll('[data-cc]').forEach(el => {
    const cc = SS.MIDI.getCCForParam(el.dataset.cc);
    if (cc !== null) {
      el.textContent = 'CC' + cc;
      el.classList.remove('hidden');
      el.title = SS.MIDI.isLearnMode() ? 'Tap to unbind CC' + cc : 'Controlled by MIDI CC' + cc;
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  });
}

function refreshLearnVisuals() {
  const on = SS.MIDI.isLearnMode();
  const armed = SS.MIDI.getArmedParam();
  document.body.classList.toggle('learning', on);
  $('learnBtn').classList.toggle('active', on);
  document.querySelectorAll('.ctrl').forEach(c => {
    const p = c.querySelector('[data-param]');
    c.classList.toggle('armed', !!(on && p && p.dataset.param === armed));
  });
  refreshCCBadges();
}

// ---------- Extractor & Drawbars callbacks ----------
function onWaveExtracted(which, wave, record = true) {
  patch[which + 'Custom'] = wave;
  patch[which + 'Wave'] = 'custom';
  SS.Engine.setParam(which + 'Custom', wave);
  SS.Engine.setParam(which + 'Wave', 'custom');
  syncAllUI();
  if (record) {
    pushHistory();
    showHint('Loaded “' + wave.name + '” into ' + (which === 'osc1' ? 'Osc 1' : 'Osc 2'), 1500);
  }
}

$('extOsc1').onclick = () => SS.Extractor.open('osc1', (w, wave) => onWaveExtracted(w, wave, true));
$('extOsc2').onclick = () => SS.Extractor.open('osc2', (w, wave) => onWaveExtracted(w, wave, true));
$('dbOsc1').onclick = () => SS.Extractor.openDrawbars('osc1', patch.osc1Custom,
  (w, wave) => onWaveExtracted(w, wave, false),
  (w, wave) => onWaveExtracted(w, wave, true));
$('dbOsc2').onclick = () => SS.Extractor.openDrawbars('osc2', patch.osc2Custom,
  (w, wave) => onWaveExtracted(w, wave, false),
  (w, wave) => onWaveExtracted(w, wave, true));

// ---------- Presets Dialog & Import/Export ----------
function saveJsonFile(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

async function renderPatchDialog() {
  $('patchName').value = patch.name;
  const fList = $('factoryList'); fList.replaceChildren();
  const byName = new Map(SS.Presets.FACTORY.map(fp => [fp.name, fp]));
  for (const [cat, names] of SS.Presets.FACTORY_GROUPS) {
    const det = document.createElement('details');
    det.className = 'preset-cat';
    const sum = document.createElement('summary');
    sum.textContent = cat + ' (' + names.length + ')';
    const grid = document.createElement('div');
    grid.className = 'patch-grid';
    for (const nm of names) {
      const fp = byName.get(nm);
      if (!fp) continue;
      const b = document.createElement('button');
      b.className = 'patch-item'; b.textContent = fp.name;
      if (fp.name === patch.name) { b.classList.add('active'); det.open = true; }
      b.onclick = () => { loadPatch(fp, true); $('patchDlg').close(); };
      grid.append(b);
    }
    det.append(sum, grid);
    fList.append(det);
  }
  const uList = $('userList'); uList.replaceChildren();
  const user = await SS.Presets.listUser();
  if (!user.length) {
    const s = document.createElement('small'); s.className = 'dim'; s.textContent = 'No saved presets yet.';
    uList.append(s);
  } else {
    for (const up of user) {
      const row = document.createElement('div'); row.className = 'user-row';
      const b = document.createElement('button'); b.className = 'patch-item'; b.textContent = up.name;
      b.onclick = () => { loadPatch(up, true); $('patchDlg').close(); };
      const del = document.createElement('button'); del.className = 'del-btn'; del.textContent = '✕'; del.title = 'Delete preset';
      del.onclick = async () => {
        if (confirm('Delete preset “' + up.name + '”?')) {
          await SS.Presets.deleteUser(up.name);
          renderPatchDialog();
        }
      };
      row.append(b, del); uList.append(row);
    }
  }
}

$('patchBtn').onclick = () => { renderPatchDialog(); $('patchDlg').showModal(); };
$('initPatchBtn').onclick = () => {
  loadPatch(SS.Presets.defaultPatch(), true);
  $('patchDlg').close();
  showHint('Loaded Init Saw', 1000);
};
$('patchSave').onclick = async () => {
  const name = $('patchName').value.trim() || 'My Preset';
  patch.name = name;
  await SS.Presets.saveUser(patch);
  syncAllUI();
  renderPatchDialog();
  showHint('Saved “' + name + '”', 1200);
};
$('exportPatchBtn').onclick = () => saveJsonFile({ type: 'simple-synth-patch', version: 1, patch }, patch.name.replace(/[^\w-]+/g, '_') + '.json');
$('exportBankBtn').onclick = async () => {
  const user = await SS.Presets.listUser();
  saveJsonFile({ type: 'simple-synth-bank', version: 1, patches: user }, 'simple-synth-bank.json');
};
$('exportCCBtn').onclick = () => saveJsonFile({ type: 'simple-synth-ccmap', version: 1, ccMap: SS.MIDI.getMap() }, 'simple-synth-ccmap.json');
$('importJsonBtn').onclick = () => $('importJsonIn').click();
$('importJsonIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.type === 'simple-synth-ccmap' && data.ccMap) {
      SS.MIDI.setMap(data.ccMap);
      refreshCCBadges();
      showHint('Imported MIDI CC map', 1500);
    } else if (data.type === 'simple-synth-bank' && Array.isArray(data.patches)) {
      for (const p of data.patches) await SS.Presets.saveUser(p);
      renderPatchDialog();
      showHint('Imported ' + data.patches.length + ' presets', 1500);
    } else if (data.patch) {
      loadPatch(data.patch, true);
      $('patchDlg').close();
      showHint('Loaded “' + patch.name + '”', 1500);
    } else {
      loadPatch(data, true);
      $('patchDlg').close();
      showHint('Loaded “' + patch.name + '”', 1500);
    }
  } catch (err) {
    alert('Could not import JSON: ' + (err.message || err));
  }
};

// ---------- MIDI Dialog ----------
function renderMidiDialog() {
  $('midiStatus').textContent = SS.MIDI.getStatus();
  const sel = $('midiInputSel'); sel.replaceChildren();
  const allOpt = document.createElement('option'); allOpt.value = 'all'; allOpt.textContent = 'All connected inputs'; sel.append(allOpt);
  for (const inp of SS.MIDI.getInputs()) {
    const o = document.createElement('option'); o.value = inp.id; o.textContent = inp.name; sel.append(o);
  }
  sel.value = SS.MIDI.getInput();
  $('midiChanSel').value = String(SS.MIDI.getChannel());
  $('bendRangeSel').value = String(uiSettings.bendRange);

  const list = $('midiMapList'); list.replaceChildren();
  const map = SS.MIDI.getMap();
  const keys = Object.keys(map).sort((a, b) => Number(a) - Number(b));
  if (!keys.length) {
    list.textContent = 'No CC mappings yet. Tap Learn in the top bar, tap any slider, then move a MIDI knob.';
  } else {
    for (const cc of keys) {
      const pKey = map[cc], lbl = (SS.Presets.SCHEMA[pKey] && SS.Presets.SCHEMA[pKey].label) || pKey;
      const row = document.createElement('div'); row.className = 'row';
      const span = document.createElement('span'); span.textContent = 'CC' + cc + ' → ' + lbl;
      const del = document.createElement('button'); del.textContent = '✕';
      del.onclick = () => { SS.MIDI.unbindParam(pKey); refreshCCBadges(); renderMidiDialog(); };
      row.append(span, del); list.append(row);
    }
  }
}

$('midiBtn').onclick = () => { renderMidiDialog(); $('midiDlg').showModal(); };
$('midiInputSel').onchange = () => SS.MIDI.setInput($('midiInputSel').value);
$('midiChanSel').onchange = () => SS.MIDI.setChannel($('midiChanSel').value);
$('bendRangeSel').onchange = () => { uiSettings.bendRange = parseInt($('bendRangeSel').value, 10) || 2; applyUISettings(); };
$('midiClearMap').onclick = () => { SS.MIDI.clearMap(); refreshCCBadges(); renderMidiDialog(); };

$('learnBtn').onclick = () => {
  SS.MIDI.setLearnMode(!SS.MIDI.isLearnMode());
  refreshLearnVisuals();
  if (SS.MIDI.isLearnMode()) showHint('MIDI Learn ON: tap a slider, then move a hardware control', 2400);
};

// ---------- Play Surface Delegation (Piano / Scale Bars / Chords + Lead) ----------
$('keysBtn').onclick = () => { uiSettings.showKeys = !uiSettings.showKeys; applyUISettings(); };

// ---------- Oscilloscope & Clipping Indicator ----------
let clipHoldUntil = 0;
function startScope() {
  const canvas = $('scope');
  const g = canvas.getContext('2d');
  const clipLed = $('clipLed');
  let buf = null, lastDraw = 0, colLine = '', colAccent = '', colTheme = '', flat = false;
  function draw(now) {
    if (!document.hidden && now - lastDraw >= 33) {
      lastDraw = now;
      const W = canvas.width, H = canvas.height;
      const analyser = SS.FX.getAnalyser();
      // When the output is silent and the flat line is already drawn, there is nothing to redraw
      if (analyser) {
        if (!buf || buf.length !== analyser.fftSize) buf = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(buf);
        let pk = 0; for (let i = 0; i < buf.length; i += 8) { const d = Math.abs(buf[i] - 128); if (d > pk) pk = d; }
        const silent = pk <= 1 && now >= clipHoldUntil;
        if (silent && flat && colTheme === document.body.dataset.theme) { requestAnimationFrame(draw); return; }
        flat = silent;
      }
      g.clearRect(0, 0, W, H);
      if (colTheme !== document.body.dataset.theme) {
        const cs = getComputedStyle(document.body); colTheme = document.body.dataset.theme;
        colLine = cs.getPropertyValue('--line').trim() || 'rgba(128,128,128,0.4)'; colAccent = cs.getPropertyValue('--accent').trim() || '#0284c7';
      }
      g.strokeStyle = colLine; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
      if (analyser) {
        let peak = 0;
        for (let i = 0; i < buf.length; i++) {
          const d = Math.abs(buf[i] - 128);
          if (d > peak) peak = d;
        }
        const gr = SS.FX.getLimiterReduction();
        // Chrome's limiter reports phantom gain reduction for ~1 s after audio starts,
        // so only trust it when the output is actually loud
        if ((gr < -1.5 && peak > 90) || peak >= 124) clipHoldUntil = now + 260;
        clipLed.classList.toggle('hot', now < clipHoldUntil);

        let start = 0;
        for (let i = 1; i < buf.length / 2; i++) {
          if (buf[i - 1] < 128 && buf[i] >= 128) { start = i; break; }
        }
        const slice = Math.min(256, buf.length - start);
        g.strokeStyle = now < clipHoldUntil ? '#ef4444' : colAccent;
        g.lineWidth = 1.6;
        g.beginPath();
        for (let i = 0; i < slice; i++) {
          const x = (i / (slice - 1)) * W;
          const y = (buf[start + i] / 255) * H;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
  startLoadMeter();
}

// ---------- Load meter ----------
// Browsers don't report CPU use, so this estimates how busy the app's main thread is: a timer that should fire
// every 100 ms is late by however long the thread was busy. Where the browser reports the audio thread's load
// (Chrome's renderCapacity), the higher of the two is shown.
function startLoadMeter() {
  const el = $('loadVal'); if (!el) return;
  let last = performance.now(), busy = 0, audio = -1, shown = '';
  try {
    const ctx = SS.Engine.init();
    if (ctx && ctx.renderCapacity && ctx.renderCapacity.start) {
      ctx.renderCapacity.addEventListener('update', e => { audio = e.averageLoad; });
      ctx.renderCapacity.start({ updateInterval: 1 });
    }
  } catch (e) {}
  const tick = () => {
    const t = performance.now(), lag = Math.max(0, t - last - 100);
    last = t;
    if (!document.hidden) {
      busy += (Math.min(1, lag / 100) - busy) * 0.2;
      const v = Math.round(Math.max(busy, audio) * 100);
      const txt = v + '%';
      if (txt !== shown) {
        shown = txt; el.textContent = txt;
        el.parentElement.classList.toggle('warm', v >= 35 && v < 70);
        el.parentElement.classList.toggle('hot', v >= 70);
      }
    }
    setTimeout(tick, 100);
  };
  setTimeout(tick, 100);
}

// ---------- MIDI Activity Blink ----------
let midiBlinkTimer = 0;
function blinkMidi() {
  const dot = $('midiDot');
  dot.classList.add('blink');
  clearTimeout(midiBlinkTimer);
  midiBlinkTimer = setTimeout(() => dot.classList.remove('blink'), 110);
}

// ---------- Top bar & dialogs ----------
$('panicBtn').onclick = () => {
  if (SS.Recorder) SS.Recorder.stopMidi();
  SS.Engine.panic();
  SS.Play.clearAllVisuals();
  showHint('All notes off', 900);
};
$('undoBtn').onclick = undo;
$('redoBtn').onclick = redo;
$('setBtn').onclick = () => $('setDlg').showModal();
$('fsUp').onclick = () => { uiSettings.textSize = Math.min(22, uiSettings.textSize + 1); applyUISettings(); };
$('fsDown').onclick = () => { uiSettings.textSize = Math.max(12, uiSettings.textSize - 1); applyUISettings(); };
$('bufSel').onchange = () => { uiSettings.audioBuffer = $('bufSel').value; applyUISettings(); showHint('Audio buffer changes after you reload the page', 2600); };
$('voicesSel').onchange = () => { uiSettings.maxVoices = parseInt($('voicesSel').value, 10) || 16; applyUISettings(); };
document.querySelectorAll('[data-theme-btn]').forEach(b => b.onclick = () => { uiSettings.theme = b.dataset.themeBtn; applyUISettings(); });

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => {
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
}));

// ---------- Self-updater & Service Worker ----------
$('ver').textContent = 'Simple Synth · version ' + VERSION + ' · Copyright © 2026 Francisco Ruiz · GNU GPL v3';
async function checkUpdate() {
  if (!/^https?:$/.test(location.protocol) || !navigator.onLine) return;
  try {
    const r = await fetch('app.js?check=' + Date.now(), { cache: 'no-store' });
    const m = r.ok && /VERSION = '([\w.-]+)'/.exec(await r.text());
    if (m && m[1] > VERSION) {
      $('upd').textContent = 'A new version (' + m[1] + ') is available. Tap to update.';
      $('upd').classList.remove('hidden');
    }
  } catch (e) {}
}
$('upd').onclick = () => location.reload();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
setTimeout(checkUpdate, 2000);
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}


// ---------- Fullscreen toggle ----------
if (!document.documentElement.requestFullscreen) {
  $('fullBtn').classList.add('hidden');
} else {
  $('fullBtn').onclick = () => {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen();
    } catch (e) {}
  };
  document.addEventListener('fullscreenchange', () => {
    $('fullBtn').classList.toggle('active', !!document.fullscreenElement);
  });
}


// ---------- SoundFont & Multi-Sample Dialog ----------
function updateSFButtonLabel() {
  const m = SS.SoundFont.getMode();
  const btn = $('sfBtn');
  const lbl = $('sfLabel');
  btn.classList.toggle('active', m !== 'synth');
  if (m === 'synth') {
    lbl.textContent = 'SF2 / Samples';
  } else if (m === 'sf2') {
    const p = SS.SoundFont.getActivePreset();
    lbl.textContent = p ? 'SF2: ' + p.name : 'SF2 (No preset)';
  } else if (m === 'samples') {
    const z = SS.SoundFont.getSampleZones();
    lbl.textContent = z.length ? 'Samples (' + z.length + ')' : 'Samples';
  } else {
    const p = SS.SoundFont.getActivePreset();
    lbl.textContent = p ? 'Layer: ' + p.name : 'Layer: Samples';
  }
}

function populateSFPresets(bank) {
  const sel = $('sfPresetSel');
  sel.replaceChildren();
  if (!bank || !bank.presets.length) {
    sel.disabled = true;
    return;
  }
  for (let i = 0; i < bank.presets.length; i++) {
    const pr = bank.presets[i];
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = String(pr.bank).padStart(3, '0') + ':' + String(pr.preset).padStart(3, '0') + '  ' + pr.name;
    sel.append(opt);
  }
  sel.disabled = false;
}

async function handleSFBankLoaded(bank) {
  $('sfStatus').textContent = bank.name + ' (' + bank.presets.length + ' presets)';
  populateSFPresets(bank);
  if (bank.presets.length) {
    const ctx = SS.Engine.init();
    await SS.SoundFont.selectPreset(ctx, bank.presets[0]);
    if (SS.SoundFont.getMode() === 'synth') {
      SS.SoundFont.setMode('sf2');
      $('sfModeSel').value = 'sf2';
    }
  }
  updateSFButtonLabel();
}

SS.SoundFont.onStatus(msg => {
  $('sfStatus').textContent = msg;
  showHint(msg, 1800);
});

$('sfBtn').onclick = async () => {
  $('sfModeSel').value = SS.SoundFont.getMode();
  const pct = Math.round(SS.SoundFont.getMix() * 100);
  $('sfMixRange').value = String(pct);
  $('sfMixVal').textContent = pct + '%';
  const hasH = await SS.SoundFont.hasSavedHandle();
  $('sfReopenBtn').classList.toggle('hidden', !hasH || !!SS.SoundFont.getBank());
  $('sfDlg').showModal();
};

$('sfModeSel').onchange = () => {
  SS.SoundFont.setMode($('sfModeSel').value);
  updateSFButtonLabel();
};

$('sfMixRange').oninput = () => {
  const pct = parseInt($('sfMixRange').value, 10) || 0;
  $('sfMixVal').textContent = pct + '%';
  SS.SoundFont.setMix(pct / 100);
};

$('sfOpenBtn').onclick = async () => {
  try {
    const bank = await SS.SoundFont.pickSoundFontFile();
    if (bank) {
      await handleSFBankLoaded(bank);
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  $('sfFileIn').click();
};

$('sfFileIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const bank = await SS.SoundFont.openFileObject(f, null);
    await handleSFBankLoaded(bank);
  } catch (err) {
    $('sfStatus').textContent = 'Error: ' + (err.message || err);
  }
};

$('sfReopenBtn').onclick = async () => {
  try {
    const bank = await SS.SoundFont.reconnectSavedHandle();
    if (bank) {
      $('sfReopenBtn').classList.add('hidden');
      await handleSFBankLoaded(bank);
    }
  } catch (err) {
    $('sfStatus').textContent = 'Could not reconnect: ' + (err.message || err);
  }
};

$('sfPresetSel').onchange = async () => {
  const bank = SS.SoundFont.getBank();
  const idx = parseInt($('sfPresetSel').value, 10);
  if (!bank || isNaN(idx) || !bank.presets[idx]) return;
  const ctx = SS.Engine.init();
  await SS.SoundFont.selectPreset(ctx, bank.presets[idx]);
  updateSFButtonLabel();
};

let samplesBooted = false;
const samplesReady = (n, boot) => {
  // Samples kept from an earlier visit are ready but don't take over; new ones switch to Samples mode
  if (n && !boot && SS.SoundFont.getMode() === 'synth') { SS.SoundFont.setMode('samples'); $('sfModeSel').value = 'samples'; }
  $('smpStatus').textContent = n ? n + ' sample' + (n === 1 ? '' : 's') + ' ready. Edit them in the Sample Editor.' : 'No samples loaded.';
  updateSFButtonLabel();
};
SS.Samples.init(n => samplesReady(n, !samplesBooted), (which, data, rate, name) => {
  $('sampleDlg').close();
  SS.Extractor.openWith(data, rate, name, which, (w, wave) => onWaveExtracted(w, wave, true));
}).then(() => { samplesBooted = true; });
$('smpBlend').checked = SS.SoundFont.getBlend();
$('smpBlend').onchange = () => SS.SoundFont.setBlend($('smpBlend').checked);
$('smpEditBtn').onclick = () => SS.Samples.open();
$('smpOpenBtn').onclick = () => $('smpFileIn').click();
$('smpFileIn').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  try {
    const r = await SS.Samples.addFiles(files);
    if (r.errors.length) $('smpStatus').textContent = 'Could not open: ' + r.errors.join('; ');
    showHint('Loaded ' + r.added + ' audio sample' + (r.added === 1 ? '' : 's'), 1500);
  } catch (err) {
    $('smpStatus').textContent = 'Error: ' + (err.message || err);
  }
};

$('smpClearBtn').onclick = () => {
  if (SS.Samples.count() && !confirm('Delete all samples kept in this browser?')) return;
  SS.Samples.clear();
  $('smpStatus').textContent = 'Cleared all samples.';
  updateSFButtonLabel();
};


// ---------- Audio (.wav) & MIDI (.mid) Recording ----------
function downloadBlob(blob, filename) {
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

SS.Recorder.onState(active => {
  const btn = $('recBtn');
  btn.classList.toggle('rec-live', active);
  btn.textContent = active ? '■ Stop' : '● Rec';
});

$('recBtn').onclick = () => {
  if (!SS.Recorder.isRecording()) {
    SS.Recorder.start();
    showHint('Recording Audio + MIDI… tap ■ Stop when finished', 2000);
  } else {
    const res = SS.Recorder.stop();
    if (!res) return;
    $('recSummary').textContent = 'Recorded ' + res.duration.toFixed(1) + ' s (' + res.midiCount + ' MIDI events).';
    const audioEl = $('recAudioPreview');
    if (audioEl.src) URL.revokeObjectURL(audioEl.src);
    audioEl.src = URL.createObjectURL(res.wav);
    $('dlMidBtn').disabled = res.midiCount === 0;
    $('recExportSec').classList.remove('hidden');
    $('recDlg').showModal();
  }
};

$('dlWavBtn').onclick = () => {
  const last = SS.Recorder.getLast();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadBlob(last.wav, 'simple-synth-' + stamp + '.wav');
};

$('dlMidBtn').onclick = () => {
  const last = SS.Recorder.getLast();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadBlob(last.mid, 'simple-synth-' + stamp + '.mid');
};


// ---------- Standard MIDI (.mid) File Playback UI ----------
SS.Recorder.onPlayState(playing => {
  $('playMidTopBtn').classList.toggle('active', playing);
  $('playMidTopBtn').textContent = playing ? '■ MIDI' : '▶ MIDI';
  $('playMidBtn').disabled = playing || !SS.Recorder.getMidiInfo();
  $('stopMidBtn').disabled = !playing;
});

$('playMidTopBtn').onclick = () => {
  if (SS.Recorder.isPlayingMidi()) {
    SS.Recorder.stopMidi();
  } else {
    const hasRec = !!SS.Recorder.getLast().wav;
    $('recExportSec').classList.toggle('hidden', !hasRec);
    $('recDlg').showModal();
  }
};

$('loadMidBtn').onclick = () => $('loadMidIn').click();
$('loadMidIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const info = await SS.Recorder.loadMidiFile(f);
    const sel = $('midTrackSel');
    sel.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = '-1';
    allOpt.textContent = 'All Tracks (' + info.tracks.length + ')';
    sel.append(allOpt);
    for (const tr of info.tracks) {
      const o = document.createElement('option');
      o.value = String(tr.index);
      o.textContent = tr.name + ' (' + tr.noteCount + ' notes)';
      sel.append(o);
    }
    sel.disabled = false;
    $('playMidBtn').disabled = false;
    $('midToolsSec').classList.remove('hidden');
    $('mtStatus').textContent = '';
    $('mtFrom').value = 'major';
    $('stopMidBtn').disabled = true;
    $('midPlayStatus').textContent = info.name + ' · ' + info.durationSec.toFixed(1) + ' s · ' + info.tracks.length + ' track' + (info.tracks.length === 1 ? '' : 's') +
      (info.drumNotes ? ' · drum channel 10 skipped' : '');
    showHint('Loaded MIDI: ' + info.name, 1400);
  } catch (err) {
    $('midPlayStatus').textContent = 'Error: ' + (err.message || err);
  }
};

$('playMidBtn').onclick = () => {
  const tr = parseInt($('midTrackSel').value, 10);
  SS.Recorder.playMidi(isNaN(tr) ? -1 : tr, $('loopMidChk').checked);
};

$('stopMidBtn').onclick = () => SS.Recorder.stopMidi();


// ---------- MIDI Tools dialog ----------
(function initMidiTools() {
  const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const modes = SS.Recorder.MIDI_MODES;
  const fill = (sel, items) => { sel.replaceChildren(); items.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); }); };
  fill($('mtKey'), names.map((n, i) => [i, n]));
  const modeItems = Object.keys(modes).map(k => [k, modes[k].name]);
  fill($('mtFrom'), modeItems); fill($('mtTo'), modeItems);
  $('mtFrom').value = 'major'; $('mtTo').value = 'minor';

  const status = t => { $('mtStatus').textContent = t; };
  const afterChange = msg => {
    const m = SS.Recorder.getMidiInfo();
    status(msg + (m ? ' (' + m.durationSec.toFixed(1) + ' s)' : ''));
    $('midPlayStatus').textContent = m ? m.name + ' · changed · ' + m.durationSec.toFixed(1) + ' s' : '';
  };

  $('mtDown').onclick = () => { $('mtSemis').value = Math.max(-24, (parseInt($('mtSemis').value, 10) || 0) - 1); };
  $('mtUp').onclick = () => { $('mtSemis').value = Math.min(24, (parseInt($('mtSemis').value, 10) || 0) + 1); };
  $('mtTransBtn').onclick = () => {
    const s = parseInt($('mtSemis').value, 10) || 0;
    SS.Recorder.midiTranspose(s);
    $('mtSemis').value = 0;
    afterChange('Transposed by ' + (s > 0 ? '+' : '') + s + ' semitones.');
  };
  $('mtDetect').onclick = () => {
    const k = SS.Recorder.midiDetectKey();
    if (!k) { status('No notes to analyze.'); return; }
    $('mtKey').value = String(k.tonic);
    $('mtFrom').value = k.mode;
    status('Best guess: ' + names[k.tonic] + ' ' + (k.mode === 'major' ? 'major' : 'minor') + '. Check it by ear before changing mode.');
  };
  $('mtModeBtn').onclick = () => {
    const from = $('mtFrom').value, to = $('mtTo').value;
    if (from === to) { status('Choose two different modes.'); return; }
    SS.Recorder.midiChangeMode(parseInt($('mtKey').value, 10), from, to);
    const key = names[parseInt($('mtKey').value, 10)];
    afterChange('Changed from ' + key + ' ' + modes[from].name + ' to ' + key + ' ' + modes[to].name + '. Set From to match, and Apply again, to continue.');
    $('mtFrom').value = to;
  };
  $('mtSpeedBtn').onclick = () => {
    const p = Math.max(25, Math.min(400, parseFloat($('mtSpeed').value) || 100));
    SS.Recorder.midiScaleSpeed(p / 100);
    $('mtSpeed').value = 100;
    afterChange('Speed changed to ' + p + '% of the previous.');
  };
  $('mtReset').onclick = () => { SS.Recorder.midiReset(); $('mtFrom').value = 'major'; afterChange('Back to the original file.'); };
  $('mtSave').onclick = () => {
    const blob = SS.Recorder.midiExport();
    if (!blob) return;
    const m = SS.Recorder.getMidiInfo();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (m.name || 'midi') + '-edited.mid';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    status('Saved ' + a.download + '.');
  };
})();


// ---------- Interactive SVG Rotary Knobs ----------
const knobRegistry = new Map(); // paramKey -> updateFn(norm)

function polarXY(cx, cy, r, deg) {
  const rad = (deg - 90) * Math.PI / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  const [x1, y1] = polarXY(cx, cy, r, startDeg);
  const [x2, y2] = polarXY(cx, cy, r, endDeg);
  const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return 'M ' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' A ' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x2.toFixed(2) + ' ' + y2.toFixed(2);
}

function initRotaryKnobs() {
  document.querySelectorAll('.ctrl.is-knob').forEach(ctrl => {
    const input = ctrl.querySelector('input[type="range"][data-param]');
    if (!input) return;
    const key = input.dataset.param;
    const dial = document.createElement('div');
    dial.className = 'knob-dial';
    dial.title = 'Drag up/down to adjust; double-click to reset';
    const trackPath = describeArc(32, 32, 24, -135, 135);
    dial.innerHTML =
      '<svg viewBox="0 0 64 64" aria-hidden="true">' +
        '<path class="k-track" d="' + trackPath + '"/>' +
        '<path class="k-arc" d="' + trackPath + '"/>' +
        '<circle class="k-bg" cx="32" cy="32" r="17"/>' +
        '<line class="k-ptr" x1="32" y1="32" x2="32" y2="18"/>' +
      '</svg>';

    const arcEl = dial.querySelector('.k-arc');
    const ptrEl = dial.querySelector('.k-ptr');

    const renderNorm = norm => {
      const t = Math.max(0, Math.min(1, Number(norm) || 0));
      const ang = -135 + t * 270;
      if (t <= 0.002) {
        arcEl.setAttribute('d', '');
      } else {
        arcEl.setAttribute('d', describeArc(32, 32, 24, -135, ang));
      }
      const [px, py] = polarXY(32, 32, 13.5, ang);
      ptrEl.setAttribute('x2', px.toFixed(2));
      ptrEl.setAttribute('y2', py.toFixed(2));
    };

    knobRegistry.set(key, renderNorm);

    let dragStartY = 0, dragStartNorm = 0, dragging = false, lastTap = 0;

    const resetKnob = () => {
      const def = SS.Presets.SCHEMA[key].default;
      setParamLive(key, def, true);
      showHint(SS.Presets.SCHEMA[key].label + ' reset to ' + SS.Presets.formatVal(key, def), 1000);
    };

    dial.addEventListener('pointerdown', e => {
      if (SS.MIDI.isLearnMode()) {
        SS.MIDI.armParam(key);
        refreshLearnVisuals();
        showHint('Move a MIDI knob or fader to bind “' + SS.Presets.SCHEMA[key].label + '”', 2600);
        return;
      }
      e.preventDefault();
      try { dial.setPointerCapture(e.pointerId); } catch (err) {}
      dragging = true;
      dragStartY = e.clientY;
      dragStartNorm = SS.Presets.valToNorm(key, patch[key]);
    });

    dial.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dy = dragStartY - e.clientY;
      const nextNorm = Math.max(0, Math.min(1, dragStartNorm + dy / 140));
      const val = SS.Presets.normToVal(key, nextNorm);
      setParamLive(key, val, false, true);
    });

    const endDrag = e => {
      if (!dragging) return;
      dragging = false;
      pushHistory();
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        const now = Date.now();
        if (now - lastTap < 320) { lastTap = 0; resetKnob(); }
        else lastTap = now;
      }
    };
    dial.addEventListener('pointerup', endDrag);
    dial.addEventListener('pointercancel', endDrag);
    dial.addEventListener('dblclick', e => { e.preventDefault(); resetKnob(); });

    ctrl.append(dial);
  });
}

// ---------- Recipes: the manual's "Try it" buttons ----------
// Each recipe loads a factory preset (or Init), changes some settings, and sets up the play surface.
const RECIPES = {
  leslie: { name: 'Classic Leslie jazz organ', preset: 'Rotary Organ', play: { surface: 'piano' },
    hint: 'Tap Slow / Fast beside Mod FX 1 to change the rotor speed.' },
  cathedral: { name: 'Cathedral pipe organ', preset: 'Church Organ',
    params: { osc2Wave: 'sine', osc2Octave: -1, osc2Level: 0.45, velEnabled: false, fxReverbType: 'cathedral', fxReverbTime: 5.5 },
    play: { surface: 'piano', tall: true, pianoManuals: 2 }, hint: 'Play one hand on each manual of the Tall piano.' },
  pluck: { name: 'Plucked guitar or harp',
    params: { osc1Wave: 'pluck', osc2Level: 0, ampD: 1.8, ampS: 0, filterCutoff: 3500 },
    play: { surface: 'fretboard', fretMode: 'strum' }, hint: 'Hold a chord shape on the neck and brush across the pads at the side.' },
  dx: { name: 'DX-style electric piano', preset: 'Electric Piano', play: { surface: 'piano' },
    hint: 'Velocity is on: play softly and hard to hear the tone change.' },
  bell: { name: 'Glass bell', preset: 'FM Glass Bell', params: { fxDelayMix: 0.25, fxReverbType: 'plate' }, play: { surface: 'piano' },
    hint: 'Lower FM Depth for a gentler chime, raise FM Ratio for a more metallic one.' },
  lead: { name: 'Solo lead that sings',
    params: { voiceMode: 'mono', legato: true, glide: 0.07, osc1Wave: 'sawtooth', osc1Detune: -5, osc2Wave: 'sawtooth', osc2Detune: 6,
      filterCutoff: 1100, filterRes: 2.5, lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.5, lfoDepth: 0.04 },
    play: { surface: 'bars', slide: true, yAxis: 'filter', scale: 'major' }, hint: 'Slide on the bars; up and down opens the filter.' },
  theremin: { name: 'Theremin',
    params: { voiceMode: 'mono', legato: true, glide: 0.1, osc1Wave: 'sine', osc2Level: 0, lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5, lfoDepth: 0.05 },
    play: { surface: 'bars', slide: true, yAxis: 'volume', scale: 'chromatic' }, hint: 'Left and right set pitch; up and down set loudness.' },
  pad: { name: 'Warm analog pad', preset: 'Warm Pad', play: { surface: 'piano' }, hint: 'Hold a chord and let it bloom.' },
  subbass: { name: 'Sub bass', preset: 'Sub Bass', play: { surface: 'piano', baseOctave: 1 }, hint: 'Mono with legato: slides between notes are smooth.' },
  flute: { name: 'Breathy flute',
    params: { osc1Wave: 'sine', osc2Wave: 'triangle', osc2Octave: -1, osc2Level: 0.18, noiseLevel: 0.25, ampA: 0.04, ampS: 1,
      voiceMode: 'mono', legato: true, filterCutoff: 2800, lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.4, lfoDepth: 0.06,
      fxReverbType: 'hall' },
    play: { surface: 'piano' }, hint: 'Play single notes with a smooth touch.' },
  arp: { name: 'Instant accompaniment with the arpeggiator', preset: 'Electric Piano',
    play: { surface: 'piano', arpMode: 'updown', arpFrom: 'chord' },
    hint: 'Hold one key for its major chord, two keys (C + E♭, C + B♭…) for minor, 7th and more, or play the whole chord.' },
  comping: { name: 'Keyboard-style comping with Chords + Lead', preset: 'Electric Piano',
    play: { surface: 'chordion', chordLayout: 'chordion', arpMode: 'updown', arpBpm: 100, chordVol: 0.35 },
    hint: 'Hold a chord pad and slide between pads; solo on the lead strip.' }
};
function applyRecipe(id) {
  const r = RECIPES[id];
  if (!r) return false;
  const base = r.preset
    ? SS.Presets.clonePatch(SS.Presets.FACTORY.find(f => f.name === r.preset) || SS.Presets.defaultPatch())
    : SS.Presets.defaultPatch();
  Object.assign(base, r.params || {});
  if (!r.preset) base.name = r.name;
  SS.Engine.panic();
  loadPatch(base, true);
  SS.Play.setState(Object.assign({ tall: false, arpMode: 'off', slide: false, fretMode: 'fingered' }, r.play || {}));
  showHint(r.name + ' loaded. ' + (r.hint || ''), 7000);
  return true;
}
// The manual opens the app with #try=name (or sends it to a tab that is already open)
function checkTryHash() {
  const m = /[#&]try=([\w-]+)/.exec(location.hash);
  if (!m) return;
  applyRecipe(m[1]);
  window.history.replaceState(null, '', location.pathname + location.search);
}
window.name = 'ss-app';
window.addEventListener('hashchange', checkTryHash);

// ---------- Boot ----------
wireControls();
initRotaryKnobs();

// Vertical faders are drawn here instead of relying on the browser's vertical range input,
// which older iPadOS Safari cannot draw or drag
function initVFaders() {
  document.querySelectorAll('input.vfader[data-param]').forEach(input => {
    const key = input.dataset.param;
    const fd = document.createElement('div');
    fd.className = 'vf';
    fd.title = 'Drag up/down to adjust; double-click to reset';
    fd.innerHTML = '<div class="vf-track"><div class="vf-fill"></div></div><div class="vf-thumb"></div>';
    const fill = fd.querySelector('.vf-fill'), thumb = fd.querySelector('.vf-thumb');
    const render = norm => {
      const t = Math.max(0, Math.min(1, Number(norm) || 0));
      fill.style.height = (t * 100).toFixed(2) + '%';
      thumb.style.bottom = 'calc(' + (t * 100).toFixed(2) + '% - ' + (t * 1.85).toFixed(3) + 'em)';
    };
    knobRegistry.set(key, render);
    let dragging = false, lastTap = 0;
    const setFromY = y => {
      const r = fd.getBoundingClientRect();
      const half = thumb.getBoundingClientRect().height / 2 || 12;
      const norm = 1 - (y - r.top - half) / Math.max(1, r.height - 2 * half);
      setParamLive(key, SS.Presets.normToVal(key, Math.max(0, Math.min(1, norm))), false, true);
    };
    const reset = () => setParamLive(key, SS.Presets.SCHEMA[key].default, true);
    fd.addEventListener('pointerdown', e => {
      if (SS.MIDI.isLearnMode()) { SS.MIDI.armParam(key); refreshLearnVisuals(); return; }
      e.preventDefault();
      try { fd.setPointerCapture(e.pointerId); } catch (err) {}
      dragging = true; setFromY(e.clientY);
    });
    fd.addEventListener('pointermove', e => { if (dragging) setFromY(e.clientY); });
    const end = e => {
      if (!dragging) return;
      dragging = false; pushHistory();
      if (e.pointerType !== 'mouse') { const now = Date.now(); if (now - lastTap < 320) { lastTap = 0; reset(); } else lastTap = now; }
    };
    fd.addEventListener('pointerup', end);
    fd.addEventListener('pointercancel', end);
    fd.addEventListener('dblclick', e => { e.preventDefault(); reset(); });
    input.after(fd);
    render(SS.Presets.valToNorm(key, patch[key]));
  });
}
initVFaders();

// Start the audio engine as the page opens (silently suspended), and wake it on the very first touch,
// click or key press anywhere, so the first note is never lost while it starts up
try { SS.Engine.init(); } catch (e) {}
['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(t =>
  document.addEventListener(t, () => { try { SS.Engine.init(); } catch (e) {} }, { capture: true, passive: true }));
applyUISettings();
SS.Play.init(uiSettings.playState || { baseOctave: uiSettings.baseOctave || 2 }, st => { uiSettings.playState = st; saveUISettings(); });
SS.Extractor.init();
SS.AI.init(() => patch, p => loadPatch(p, true));
checkTryHash();

const midiSounding = new Map();
SS.MIDI.init({
  onActivity: blinkMidi,
  // The Lefty piano mirrors incoming keys; remember what each key started, so its release matches
  onNoteOn: (n, v) => { const m = SS.Play.mirrorNote(n); midiSounding.set(n, m); SS.Play.setKeyVisual(m, true); SS.Play.noteIn(m, v); },
  onNoteOff: n => { const m = midiSounding.has(n) ? midiSounding.get(n) : n; midiSounding.delete(n); SS.Play.setKeyVisual(m, false); SS.Play.noteOut(m); },
  onSustain: on => SS.Engine.setSustain(on),
  onPitchBend: v => SS.Engine.setPitchBend(v),
  onModWheel: v => SS.Engine.setModWheel(v),
  onPanic: () => SS.Engine.panic(),
  onCCParam: (key, norm) => {
    const val = SS.Presets.normToVal(key, norm);
    setParamLive(key, val, false);
  },
  onStateChange: (inputs) => {
    $('midiDot').classList.toggle('on', inputs.length > 0);
    if ($('midiDlg').open) renderMidiDialog();
  },
  onLearnBound: (key, cc) => {
    refreshLearnVisuals();
    showHint('Bound CC' + cc + ' → ' + SS.Presets.SCHEMA[key].label, 1600);
  }
});

loadPatch(patch, false);
updateHistoryButtons();
startScope();
})();
