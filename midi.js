/* Simple Synth — midi.js
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});

const MAP_KEY = 'simpleSynth_ccMap';
let access = null;
let selectedInput = 'all';
let selectedChannel = 0; // 0 = Omni, 1..16
let ccMap = {};          // { [ccNumber]: paramKey }
let learnMode = false;
let armedParam = null;
let cb = {};
let statusText = 'Not initialized';

try {
  const saved = JSON.parse(localStorage.getItem(MAP_KEY) || '{}');
  if (saved && typeof saved === 'object') ccMap = saved;
} catch (e) {}

function saveMap() {
  try { localStorage.setItem(MAP_KEY, JSON.stringify(ccMap)); } catch (e) {}
}

function handleMessage(ev) {
  if (!ev.data || ev.data.length < 2) return;
  const st = ev.data[0], d1 = ev.data[1], d2 = ev.data.length > 2 ? ev.data[2] : 0;
  const cmd = st & 0xF0, ch = (st & 0x0F) + 1;
  if (cmd >= 0xF0) return; // ignore realtime clock/active sensing
  if (selectedChannel !== 0 && ch !== selectedChannel) return;

  cb.onActivity && cb.onActivity();

  if (cmd === 0x90) {
    if (d2 > 0) cb.onNoteOn && cb.onNoteOn(d1, d2 / 127);
    else cb.onNoteOff && cb.onNoteOff(d1);
  } else if (cmd === 0x80) {
    cb.onNoteOff && cb.onNoteOff(d1);
  } else if (cmd === 0xE0) {
    const val = ((d2 << 7) | d1) - 8192;
    cb.onPitchBend && cb.onPitchBend(val / 8192);
  } else if (cmd === 0xB0) {
    const cc = d1, norm = d2 / 127;
    if (cc === 123 || cc === 120) {
      cb.onPanic && cb.onPanic();
      return;
    }
    if (learnMode && armedParam) {
      for (const k in ccMap) if (ccMap[k] === armedParam) delete ccMap[k];
      ccMap[cc] = armedParam;
      saveMap();
      const bound = armedParam;
      armedParam = null;
      cb.onLearnBound && cb.onLearnBound(bound, cc);
      return;
    }
    if (cc === 64) {
      cb.onSustain && cb.onSustain(d2 >= 64);
      return;
    }
    if (ccMap[cc]) {
      cb.onCCParam && cb.onCCParam(ccMap[cc], norm);
      return;
    }
    if (cc === 1) {
      cb.onModWheel && cb.onModWheel(norm);
    }
  }
}

function attachInputs() {
  if (!access) return;
  for (const input of access.inputs.values()) {
    input.onmidimessage = (selectedInput === 'all' || input.id === selectedInput) ? handleMessage : null;
  }
  const list = getInputs();
  statusText = list.length ? list.length + ' MIDI input' + (list.length > 1 ? 's' : '') + ' connected' : 'No MIDI devices connected';
  cb.onStateChange && cb.onStateChange(list, statusText);
}

function getInputs() {
  if (!access) return [];
  const out = [];
  for (const input of access.inputs.values()) {
    out.push({ id: input.id, name: input.name || 'MIDI Device', state: input.state });
  }
  return out;
}

async function init(callbacks) {
  cb = callbacks || {};
  if (!navigator.requestMIDIAccess) {
    statusText = location.protocol === 'file:'
      ? 'Web MIDI requires HTTPS or localhost (use on-screen keyboard here).'
      : 'Web MIDI is not supported by this browser (use Chrome/Edge or on-screen keyboard).';
    cb.onStateChange && cb.onStateChange([], statusText);
    return;
  }
  try {
    access = await navigator.requestMIDIAccess({ sysex: false });
    access.onstatechange = attachInputs;
    attachInputs();
  } catch (e) {
    statusText = 'MIDI access denied or unavailable (' + (e.message || e) + ').';
    cb.onStateChange && cb.onStateChange([], statusText);
  }
}

function setInput(id) { selectedInput = id || 'all'; attachInputs(); }
function setChannel(ch) { selectedChannel = Math.max(0, Math.min(16, parseInt(ch, 10) || 0)); }
function setLearnMode(on) { learnMode = !!on; if (!learnMode) armedParam = null; }
function armParam(key) { if (learnMode) armedParam = key; }

function unbindParam(key) {
  let changed = false;
  for (const cc in ccMap) if (ccMap[cc] === key) { delete ccMap[cc]; changed = true; }
  if (changed) saveMap();
  return changed;
}

function getCCForParam(key) {
  for (const cc in ccMap) if (ccMap[cc] === key) return Number(cc);
  return null;
}

function setMap(map) {
  const clean = {};
  if (map && typeof map === 'object') {
    for (const k in map) {
      const cc = parseInt(k, 10);
      if (cc >= 0 && cc <= 127 && SS.Presets.SCHEMA[map[k]]) clean[cc] = map[k];
    }
  }
  ccMap = clean;
  saveMap();
}

function clearMap() { ccMap = {}; saveMap(); }

SS.MIDI = {
  init, getInputs, setInput, setChannel,
  getInput: () => selectedInput,
  getChannel: () => selectedChannel,
  getStatus: () => statusText,
  setLearnMode, isLearnMode: () => learnMode,
  armParam, getArmedParam: () => armedParam,
  unbindParam, getCCForParam,
  getMap: () => Object.assign({}, ccMap),
  setMap, clearMap
};
})();
