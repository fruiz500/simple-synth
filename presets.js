/* Simple Synth — presets.js
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});

const SCHEMA = {
  voiceMode:     { type: 'enum', options: ['poly', 'mono'], default: 'poly', label: 'Voice Mode' },
  legato:        { type: 'bool', default: false, label: 'Legato' },
  glide:         { type: 'num', min: 0, max: 1.0, step: 0.005, default: 0, curve: 'lin', label: 'Glide', unit: 's' },
  transposeOct:  { type: 'int', min: -3, max: 3, step: 1, default: 0, curve: 'lin', label: 'Transpose Oct', unit: 'oct' },
  transposeSemi: { type: 'int', min: -11, max: 11, step: 1, default: 0, curve: 'lin', label: 'Transpose Semi', unit: 'st' },

  osc1Wave:      { type: 'enum', options: ['sine', 'triangle', 'sawtooth', 'square', 'pulse25', 'pulse12', 'supersaw', 'vowelAh', 'vowelEe', 'vowelOo', 'pluck', 'custom'], default: 'sawtooth', label: 'Osc 1 Wave' },
  osc1Octave:    { type: 'int', min: -2, max: 2, step: 1, default: 0, curve: 'lin', label: 'Osc 1 Octave', unit: 'oct' },
  osc1Detune:    { type: 'num', min: -50, max: 50, step: 1, default: 0, curve: 'lin', label: 'Osc 1 Detune', unit: 'ct' },
  osc1Level:     { type: 'num', min: 0, max: 1, step: 0.01, default: 0.8, curve: 'lin', label: 'Osc 1 Level', unit: '%' },

  osc2Wave:      { type: 'enum', options: ['sine', 'triangle', 'sawtooth', 'square', 'pulse25', 'pulse12', 'supersaw', 'vowelAh', 'vowelEe', 'vowelOo', 'custom'], default: 'square', label: 'Osc 2 Wave' },
  osc2Octave:    { type: 'int', min: -2, max: 2, step: 1, default: -1, curve: 'lin', label: 'Osc 2 Octave', unit: 'oct' },
  osc2Detune:    { type: 'num', min: -50, max: 50, step: 1, default: 7, curve: 'lin', label: 'Osc 2 Detune', unit: 'ct' },
  osc2Level:     { type: 'num', min: 0, max: 1, step: 0.01, default: 0.35, curve: 'lin', label: 'Osc 2 Level', unit: '%' },
  osc2FM:        { type: 'num', min: 0, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'FM Depth', unit: '%' },
  osc2FMRatio:   { type: 'num', min: 0.5, max: 8.0, step: 0.5, default: 2.0, curve: 'lin', label: 'FM Ratio', unit: 'x' },
  noiseLevel:    { type: 'num', min: 0, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'Noise', unit: '%' },

  filterType:    { type: 'enum', options: ['lowpass', 'highpass', 'bandpass', 'notch'], default: 'lowpass', label: 'Filter Type' },
  filterSlope:   { type: 'enum', options: ['12', '24'], default: '12', label: 'Filter Slope' },
  filterCutoff:  { type: 'num', min: 40, max: 18000, step: 1, default: 3200, curve: 'log', label: 'Cutoff', unit: 'Hz' },
  filterRes:     { type: 'num', min: 0.5, max: 18, step: 0.1, default: 1.5, curve: 'lin', label: 'Resonance', unit: 'Q' },
  filterEnv:     { type: 'num', min: -1, max: 1, step: 0.01, default: 0.4, curve: 'lin', label: 'Filter Env', unit: '%' },

  ampA:          { type: 'num', min: 0.005, max: 5, step: 0.001, default: 0.01, curve: 'log', label: 'Amp Attack', unit: 's' },
  ampD:          { type: 'num', min: 0.005, max: 5, step: 0.001, default: 0.25, curve: 'log', label: 'Amp Decay', unit: 's' },
  ampS:          { type: 'num', min: 0, max: 1, step: 0.01, default: 0.75, curve: 'lin', label: 'Amp Sustain', unit: '%' },
  ampR:          { type: 'num', min: 0.005, max: 5, step: 0.001, default: 0.3, curve: 'log', label: 'Amp Release', unit: 's' },

  fltA:          { type: 'num', min: 0.005, max: 5, step: 0.001, default: 0.01, curve: 'log', label: 'Filter Attack', unit: 's' },
  fltD:          { type: 'num', min: 0.005, max: 5, step: 0.001, default: 0.35, curve: 'log', label: 'Filter Decay', unit: 's' },
  fltS:          { type: 'num', min: 0, max: 1, step: 0.01, default: 0.2, curve: 'lin', label: 'Filter Sustain', unit: '%' },
  fltR:          { type: 'num', min: 0.005, max: 5, step: 0.001, default: 0.3, curve: 'log', label: 'Filter Release', unit: 's' },

  lfoTarget:     { type: 'enum', options: ['off', 'pitch', 'filter', 'volume', 'fm', 'pan'], default: 'pitch', label: 'LFO Target' },
  lfoFade:       { type: 'num', min: 0, max: 5, step: 0.05, default: 0, curve: 'lin', label: 'LFO Fade-in', unit: 's' },
  lfoShape:      { type: 'enum', options: ['sine', 'triangle', 'sawtooth', 'square'], default: 'sine', label: 'LFO Shape' },
  lfoRate:       { type: 'num', min: 0.1, max: 20, step: 0.05, default: 5.0, curve: 'log', label: 'LFO Rate', unit: 'Hz' },
  lfoDepth:      { type: 'num', min: 0, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'LFO Depth', unit: '%' },

  velEnabled:    { type: 'bool', default: true, label: 'Velocity' },
  dynVolume:     { type: 'num', min: 0, max: 1, step: 0.01, default: 0.7, curve: 'lin', label: 'Velocity Volume', unit: '%' },
  dynFilter:     { type: 'num', min: 0, max: 1, step: 0.01, default: 0.4, curve: 'lin', label: 'Velocity Filter', unit: '%' },
  dynAttack:     { type: 'num', min: 0, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'Velocity Attack', unit: '%' },

  fxBass:        { type: 'num', min: -12, max: 12, step: 0.5, default: 0, curve: 'lin', label: 'Bass', unit: 'dB' },
  fxTreble:      { type: 'num', min: -12, max: 12, step: 0.5, default: 0, curve: 'lin', label: 'Treble', unit: 'dB' },
  fxAmp:         { type: 'num', min: 0, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'Amp', unit: '%' },
  fxModType:     { type: 'enum', options: ['off', 'chorus', 'phaser', 'flanger', 'rotary', 'tremolo', 'stremolo', 'ringmod'], default: 'off', label: 'Mod FX 1' },
  fxModRate:     { type: 'num', min: 0.1, max: 8.0, step: 0.05, default: 0.8, curve: 'log', label: 'Mod Rate', unit: 'Hz' },
  fxModAmount:   { type: 'num', min: 0, max: 1, step: 0.01, default: 0.5, curve: 'lin', label: 'Mod Amount', unit: '%' },
  fxMod2Type:    { type: 'enum', options: ['off', 'chorus', 'phaser', 'flanger', 'rotary', 'tremolo', 'stremolo', 'ringmod'], default: 'off', label: 'Mod FX 2' },
  fxMod2Rate:    { type: 'num', min: 0.1, max: 8.0, step: 0.05, default: 0.8, curve: 'log', label: 'Mod 2 Rate', unit: 'Hz' },
  fxMod2Amount:  { type: 'num', min: 0, max: 1, step: 0.01, default: 0.5, curve: 'lin', label: 'Mod 2 Amount', unit: '%' },
  fxWidth:       { type: 'num', min: 0, max: 1, step: 0.01, default: 0.25, curve: 'lin', label: 'Stereo Width', unit: '%' },
  fxDelayMix:    { type: 'num', min: 0, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'Delay', unit: '%' },
  fxDelayTime:   { type: 'num', min: 0.05, max: 1.0, step: 0.01, default: 0.32, curve: 'lin', label: 'Delay Time', unit: 's' },
  fxReverbType:  { type: 'enum', options: ['room', 'hall', 'plate', 'cathedral'], default: 'hall', label: 'Reverb Type' },
  fxReverbTime:  { type: 'num', min: 0.3, max: 10.0, step: 0.05, default: 2.2, curve: 'log', label: 'Reverb Time', unit: 's' },
  fxReverb:      { type: 'num', min: 0, max: 1, step: 0.01, default: 0.2, curve: 'lin', label: 'Reverb', unit: '%' },
  fxComp:        { type: 'num', min: 0, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'Comp', unit: '%' },
  masterPan:     { type: 'num', min: -1, max: 1, step: 0.01, default: 0, curve: 'lin', label: 'Pan', unit: 'pan' },
  masterVol:     { type: 'num', min: 0, max: 2.0, step: 0.01, default: 0.85, curve: 'lin', label: 'Volume', unit: '%' }
};

// 10 drawbar harmonics including 1/2' (16th harmonic) for Church organ
const DRAWBAR_HARMONICS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16];
const DRAWBAR_LABELS = ["8'", "4'", "2⅔'", "2'", "1⅗'", "1⅓'", "1'", "⅘'", "⅔'", "½'"];

function drawbarsToWave(bars, name = 'Drawbars') {
  const real = new Array(17).fill(0);
  const imag = new Array(17).fill(0);
  let max = 0;
  for (let i = 0; i < DRAWBAR_HARMONICS.length; i++) {
    const v = Math.max(0, Math.min(8, Number(bars[i]) || 0)) / 8;
    imag[DRAWBAR_HARMONICS[i]] = v;
    if (v > max) max = v;
  }
  if (max === 0) imag[1] = 1;
  return { name, real, imag, drawbars: DRAWBAR_HARMONICS.map((_, i) => Math.max(0, Math.min(8, Math.round(Number(bars[i]) || 0)))) };
}

function defaultPatch() {
  const p = { name: 'Init Saw', osc1Custom: null, osc2Custom: null };
  for (const k in SCHEMA) p[k] = SCHEMA[k].default;
  return p;
}

function sanitizeCustomWave(w) {
  if (!w || typeof w !== 'object') return null;
  if (!Array.isArray(w.real) || !Array.isArray(w.imag)) return null;
  const len = Math.min(65, Math.min(w.real.length, w.imag.length));
  if (len < 2) return null;
  const real = new Array(len), imag = new Array(len);
  for (let i = 0; i < len; i++) {
    const r = Number(w.real[i]), im = Number(w.imag[i]);
    real[i] = Number.isFinite(r) ? Math.max(-10, Math.min(10, Math.round(r * 10000) / 10000)) : 0;
    imag[i] = Number.isFinite(im) ? Math.max(-10, Math.min(10, Math.round(im * 10000) / 10000)) : 0;
  }
  real[0] = 0; imag[0] = 0;
  const out = { name: String(w.name || 'Custom').slice(0, 48), real, imag };
  if (Array.isArray(w.drawbars) && w.drawbars.length >= 9) {
    out.drawbars = DRAWBAR_HARMONICS.map((_, i) => Math.max(0, Math.min(8, Math.round(Number(w.drawbars[i]) || 0))));
  }
  return out;
}

function sanitizePatch(raw) {
  const out = defaultPatch();
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.name === 'string' && raw.name.trim()) out.name = raw.name.trim().slice(0, 60);
  for (const k in SCHEMA) {
    if (!(k in raw)) continue;
    const s = SCHEMA[k], v = raw[k];
    if (s.type === 'enum') {
      if (s.options.includes(v)) out[k] = v;
    } else if (s.type === 'bool') {
      out[k] = !!v;
    } else {
      let n = Number(v);
      if (!Number.isFinite(n)) continue;
      n = Math.max(s.min, Math.min(s.max, n));
      if (s.type === 'int') n = Math.round(n);
      out[k] = n;
    }
  }
  out.osc1Custom = sanitizeCustomWave(raw.osc1Custom);
  out.osc2Custom = sanitizeCustomWave(raw.osc2Custom);
  if (out.osc1Wave === 'custom' && !out.osc1Custom) out.osc1Wave = 'sawtooth';
  if (out.osc2Wave === 'custom' && !out.osc2Custom) out.osc2Wave = 'square';
  return out;
}

function clonePatch(p) {
  return JSON.parse(JSON.stringify(p));
}

function normToVal(key, t) {
  const s = SCHEMA[key];
  if (!s) return t;
  t = Math.max(0, Math.min(1, Number(t) || 0));
  if (s.type === 'bool') return t >= 0.5;
  if (s.type === 'enum') return s.options[Math.min(s.options.length - 1, Math.floor(t * s.options.length))];
  let v;
  if (s.curve === 'log' && s.min > 0) {
    v = s.min * Math.pow(s.max / s.min, t);
  } else {
    v = s.min + t * (s.max - s.min);
  }
  if (s.type === 'int') return Math.round(v);
  if (s.step && s.curve !== 'log') v = Math.round(v / s.step) * s.step;
  return Math.max(s.min, Math.min(s.max, v));
}

function valToNorm(key, v) {
  const s = SCHEMA[key];
  if (!s) return 0;
  if (s.type === 'bool') return v ? 1 : 0;
  if (s.type === 'enum') {
    const i = s.options.indexOf(v);
    return i < 0 ? 0 : i / Math.max(1, s.options.length - 1);
  }
  const n = Math.max(s.min, Math.min(s.max, Number(v) || 0));
  if (s.curve === 'log' && s.min > 0) {
    return Math.log(n / s.min) / Math.log(s.max / s.min);
  }
  return (n - s.min) / (s.max - s.min);
}

function formatVal(key, v) {
  const s = SCHEMA[key];
  if (!s) return String(v);
  if (s.type === 'bool') return v ? 'On' : 'Off';
  if (s.type === 'enum') return String(v);
  const n = Number(v);
  if (s.unit === 'Hz') return n >= 1000 ? (n / 1000).toFixed(2) + ' kHz' : (n < 10 ? n.toFixed(1) : Math.round(n)) + ' Hz';
  if (s.unit === 's') return n < 0.1 ? Math.round(n * 1000) + ' ms' : (n >= 10 ? n.toFixed(1) : n.toFixed(2)) + ' s';
  if (s.unit === '%') return Math.round(n * 100) + '%';
  if (s.unit === 'pan') return Math.abs(n) < 0.02 ? 'Center' : (n < 0 ? 'L ' : 'R ') + Math.round(Math.abs(n) * 100) + '%';
  if (s.unit === 'dB') return (n > 0 ? '+' : '') + n.toFixed(1) + ' dB';
  if (s.unit === 'ct') return (n > 0 ? '+' : '') + Math.round(n) + ' ct';
  if (s.unit === 'oct' || s.unit === 'st') return (n > 0 ? '+' : '') + Math.round(n);
  if (s.unit === 'x') return n.toFixed(1) + '×';
  if (s.unit === 'Q') return n.toFixed(1);
  return String(Math.round(n * 100) / 100);
}

const FACTORY = [
  sanitizePatch({
    name: 'Warm Pad',
    osc1Wave: 'sawtooth', osc1Octave: 0, osc1Detune: -8, osc1Level: 0.7,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 8, osc2Level: 0.7,
    filterType: 'lowpass', filterCutoff: 1100, filterRes: 1.4, filterEnv: 0.35,
    ampA: 0.65, ampD: 0.6, ampS: 0.85, ampR: 1.4,
    fltA: 0.9, fltD: 1.2, fltS: 0.45, fltR: 1.2,
    lfoTarget: 'filter', lfoShape: 'sine', lfoRate: 0.45, lfoDepth: 0.15,
    velEnabled: true, dynVolume: 0.5, dynFilter: 0.35, dynAttack: 0.3,
    fxBass: 2, fxTreble: -1, fxModType: 'chorus', fxModRate: 0.6, fxModAmount: 0.55,
    fxWidth: 0.6, fxDelayMix: 0.18, fxDelayTime: 0.42, fxReverbType: 'cathedral', fxReverbTime: 4.5, fxReverb: 0.48
  }),
  sanitizePatch({
    name: 'Nylon Pluck (KS)',
    osc1Wave: 'pluck', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.95,
    osc2Wave: 'sine', osc2Octave: 0, osc2Detune: 0, osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 5200, filterRes: 0.8, filterEnv: 0.25,
    ampA: 0.005, ampD: 1.8, ampS: 0.0, ampR: 0.6,
    fltA: 0.005, fltD: 0.6, fltS: 0.35, fltR: 0.5,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.85, dynFilter: 0.7, dynAttack: 0,
    fxBass: 1.5, fxTreble: 1.5, fxWidth: 0.35, fxReverbType: 'room', fxReverbTime: 1.5, fxReverb: 0.26
  }),
  sanitizePatch({
    name: 'FM Glass Bell',
    osc1Wave: 'sine', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.9,
    osc2Wave: 'sine', osc2Octave: 0, osc2Detune: 4, osc2Level: 0.0, osc2FM: 0.55, osc2FMRatio: 3.5,
    filterType: 'lowpass', filterCutoff: 7500, filterRes: 1.0, filterEnv: 0.2,
    ampA: 0.005, ampD: 1.9, ampS: 0.02, ampR: 1.5,
    fltA: 0.005, fltD: 0.9, fltS: 0.05, fltR: 0.9,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.8, dynFilter: 0.65, dynAttack: 0,
    fxBass: -1, fxTreble: 3, fxWidth: 0.5, fxDelayMix: 0.28, fxDelayTime: 0.36,
    fxReverbType: 'plate', fxReverbTime: 3.8, fxReverb: 0.42
  }),
  sanitizePatch({
    name: 'Church Organ',
    osc1Wave: 'custom', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.85,
    osc1Custom: drawbarsToWave([8, 8, 0, 8, 0, 0, 8, 0, 0, 8], 'Church'),
    osc2Wave: 'sine', osc2Octave: -1, osc2Detune: 0, osc2Level: 0.45,
    filterType: 'lowpass', filterCutoff: 8500, filterRes: 0.8, filterEnv: 0.0,
    ampA: 0.015, ampD: 0.05, ampS: 1.0, ampR: 0.14,
    fltA: 0.01, fltD: 0.1, fltS: 1.0, fltR: 0.1,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: false,
    fxBass: 3, fxTreble: 1, fxWidth: 0.55,
    fxReverbType: 'cathedral', fxReverbTime: 5.5, fxReverb: 0.52, fxComp: 0.2
  }),
  sanitizePatch({
    name: 'Rotary Organ',
    osc1Wave: 'custom', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.85,
    osc1Custom: drawbarsToWave([8, 8, 6, 4, 0, 3, 2, 0, 2, 0], 'Jazz'),
    osc2Wave: 'sine', osc2Octave: -1, osc2Detune: 0, osc2Level: 0.45,
    filterType: 'lowpass', filterCutoff: 4200, filterRes: 1.1, filterEnv: 0.0,
    ampA: 0.006, ampD: 0.05, ampS: 1.0, ampR: 0.07,
    fltA: 0.01, fltD: 0.1, fltS: 1.0, fltR: 0.1,
    lfoTarget: 'off', lfoRate: 5, lfoDepth: 0,
    velEnabled: false,
    fxBass: 2, fxTreble: 1, fxAmp: 0.34,
    fxModType: 'rotary', fxModRate: 0.8, fxModAmount: 0.82, fxWidth: 0.4,
    fxReverbType: 'room', fxReverbTime: 1.3, fxReverb: 0.22, fxComp: 0.3
  }),
  sanitizePatch({
    name: 'Electric Piano',
    osc1Wave: 'sine', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.9,
    osc2Wave: 'sine', osc2Octave: 0, osc2Detune: 2, osc2Level: 0.08, osc2FM: 0.24, osc2FMRatio: 2.0,
    filterType: 'lowpass', filterCutoff: 2400, filterRes: 1.0, filterEnv: 0.4,
    ampA: 0.006, ampD: 1.4, ampS: 0.16, ampR: 0.35,
    fltA: 0.005, fltD: 0.4, fltS: 0.12, fltR: 0.3,
    lfoTarget: 'volume', lfoShape: 'sine', lfoRate: 4.5, lfoDepth: 0.1,
    velEnabled: true, dynVolume: 0.85, dynFilter: 0.7, dynAttack: 0.08,
    fxBass: 1.5, fxTreble: 1.5, fxAmp: 0.16, fxModType: 'chorus', fxModRate: 0.9, fxModAmount: 0.28,
    fxWidth: 0.35, fxReverbType: 'room', fxReverbTime: 1.4, fxReverb: 0.24, fxComp: 0.25
  }),
  sanitizePatch({
    name: 'Bright Brass',
    osc1Wave: 'sawtooth', osc1Octave: 0, osc1Detune: -5, osc1Level: 0.8,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 6, osc2Level: 0.75,
    filterType: 'lowpass', filterCutoff: 950, filterRes: 2.2, filterEnv: 0.65,
    ampA: 0.07, ampD: 0.25, ampS: 0.85, ampR: 0.25,
    fltA: 0.11, fltD: 0.4, fltS: 0.45, fltR: 0.25,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.5, lfoDepth: 0.04,
    velEnabled: true, dynVolume: 0.7, dynFilter: 0.65, dynAttack: 0.25,
    fxBass: 1, fxTreble: 2, fxAmp: 0.12, fxWidth: 0.45, fxReverbType: 'hall', fxReverbTime: 2.2, fxReverb: 0.28, fxComp: 0.2
  }),
  sanitizePatch({
    name: 'Sub Bass',
    voiceMode: 'mono', legato: true, glide: 0.06,
    osc1Wave: 'sawtooth', osc1Octave: -1, osc1Detune: 0, osc1Level: 0.75,
    osc2Wave: 'sine', osc2Octave: -2, osc2Detune: 0, osc2Level: 0.85,
    filterType: 'lowpass', filterCutoff: 420, filterRes: 3.5, filterEnv: 0.55,
    ampA: 0.008, ampD: 0.28, ampS: 0.65, ampR: 0.14,
    fltA: 0.005, fltD: 0.22, fltS: 0.12, fltR: 0.15,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.75, dynFilter: 0.55, dynAttack: 0,
    fxBass: 4.5, fxTreble: -2, fxAmp: 0.22, fxWidth: 0.0, fxReverbType: 'room', fxReverbTime: 0.6, fxReverb: 0.04, fxComp: 0.45
  }),
  sanitizePatch({
    name: 'Ondes — Principal',
    osc1Wave: 'sine', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.9,
    osc2Wave: 'triangle', osc2Octave: 0, osc2Detune: 2, osc2Level: 0.22,
    filterType: 'lowpass', filterCutoff: 4200, filterRes: 0.8, filterEnv: 0.05,
    ampA: 0.02, ampD: 0.2, ampS: 1.0, ampR: 0.28,
    voiceMode: 'mono', legato: true, glide: 0.015, velEnabled: false,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.4, lfoDepth: 0.06,
    fxReverbType: 'hall', fxReverb: 0.34, fxReverbTime: 2.6, masterVol: 1.05
  }),
  sanitizePatch({
    name: 'Ondes — Métallique',
    osc1Wave: 'sine', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.85,
    osc2Wave: 'sine', osc2Octave: 0, osc2Detune: 0, osc2Level: 0.0,
    osc2FM: 0.28, osc2FMRatio: 3.45,
    filterType: 'lowpass', filterCutoff: 6500, filterRes: 2.6, filterEnv: 0.12,
    ampA: 0.025, ampD: 0.4, ampS: 0.95, ampR: 1.4,
    voiceMode: 'mono', legato: true, glide: 0.02, velEnabled: false,
    fxModType: 'flanger', fxModRate: 0.35, fxModAmount: 0.45, fxWidth: 0.45,
    fxReverbType: 'plate', fxReverb: 0.58, fxReverbTime: 4.8, masterVol: 1.05
  }),
  sanitizePatch({
    name: 'Ondes — Palme',
    osc1Wave: 'triangle', osc1Octave: 0, osc1Detune: -3, osc1Level: 0.82,
    osc2Wave: 'sawtooth', osc2Octave: 1, osc2Detune: 4, osc2Level: 0.25,
    filterType: 'bandpass', filterCutoff: 1900, filterRes: 2.2, filterEnv: 0.1,
    ampA: 0.03, ampD: 0.3, ampS: 0.95, ampR: 1.8,
    voiceMode: 'mono', legato: true, glide: 0.02, velEnabled: false,
    fxModType: 'chorus', fxModRate: 0.9, fxModAmount: 0.55, fxWidth: 0.65,
    fxReverbType: 'cathedral', fxReverb: 0.62, fxReverbTime: 5.5, masterVol: 1.15
  }),
  sanitizePatch({
    name: 'Ondes — Souffle',
    osc1Wave: 'sine', osc1Octave: 0, osc1Detune: 0, osc1Level: 0.78,
    osc2Wave: 'triangle', osc2Octave: -1, osc2Detune: 0, osc2Level: 0.18,
    noiseLevel: 0.26,
    filterType: 'lowpass', filterCutoff: 2800, filterRes: 1.2, filterEnv: 0.08,
    ampA: 0.04, ampD: 0.25, ampS: 1.0, ampR: 0.45,
    voiceMode: 'mono', legato: true, glide: 0.02, velEnabled: false,
    fxReverbType: 'hall', fxReverb: 0.42, fxReverbTime: 3.2, masterVol: 1.05
  }),
  // ----- Keys -----
  sanitizePatch({
    name: 'Clavinet',
    osc1Wave: 'square', osc1Level: 0.75, osc1Detune: 0,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 0, osc2Level: 0.3,
    filterType: 'lowpass', filterCutoff: 1800, filterRes: 4, filterEnv: 0.7,
    ampA: 0.004, ampD: 0.35, ampS: 0.1, ampR: 0.12,
    fltA: 0.004, fltD: 0.18, fltS: 0.1, fltR: 0.12,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.7, dynFilter: 0.8, dynAttack: 0,
    fxTreble: 1, fxAmp: 0.15, fxWidth: 0.2, fxReverbType: 'room', fxReverbTime: 0.8, fxReverb: 0.12, fxComp: 0.3
  }),
  sanitizePatch({
    name: 'Harpsichord',
    osc1Wave: 'sawtooth', osc1Level: 0.7, osc1Detune: 0,
    osc2Wave: 'square', osc2Octave: 1, osc2Detune: 4, osc2Level: 0.2,
    filterType: 'lowpass', filterCutoff: 3800, filterRes: 1.5, filterEnv: 0.5,
    ampA: 0.003, ampD: 0.9, ampS: 0.0, ampR: 0.12,
    fltA: 0.003, fltD: 0.2, fltS: 0.2, fltR: 0.12,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: false,
    fxBass: -1, fxTreble: 1.5, fxWidth: 0.35, fxReverbType: 'room', fxReverbTime: 1.6, fxReverb: 0.25
  }),
  sanitizePatch({
    name: 'Vibraphone',
    osc1Wave: 'sine', osc1Level: 0.9,
    osc2Wave: 'sine', osc2Level: 0.0, osc2FM: 0.22, osc2FMRatio: 4,
    filterType: 'lowpass', filterCutoff: 6000, filterRes: 0.8, filterEnv: 0.1,
    ampA: 0.005, ampD: 2.6, ampS: 0.0, ampR: 0.9,
    fltA: 0.005, fltD: 0.5, fltS: 0.3, fltR: 0.5,
    lfoTarget: 'volume', lfoShape: 'sine', lfoRate: 5.2, lfoDepth: 0.3,
    velEnabled: true, dynVolume: 0.8, dynFilter: 0.5, dynAttack: 0,
    fxWidth: 0.4, fxReverbType: 'plate', fxReverbTime: 2.2, fxReverb: 0.28
  }),
  sanitizePatch({
    name: 'Music Box',
    osc1Wave: 'sine', osc1Octave: 1, osc1Level: 0.85,
    osc2Wave: 'sine', osc2Level: 0.0, osc2FM: 0.35, osc2FMRatio: 5,
    filterType: 'lowpass', filterCutoff: 8000, filterRes: 0.8, filterEnv: 0.1,
    ampA: 0.004, ampD: 1.2, ampS: 0.0, ampR: 0.8,
    fltA: 0.005, fltD: 0.4, fltS: 0.3, fltR: 0.4,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.7, dynFilter: 0.4, dynAttack: 0,
    fxTreble: 1, fxWidth: 0.5, fxDelayMix: 0.15, fxDelayTime: 0.3, fxReverbType: 'hall', fxReverbTime: 2.6, fxReverb: 0.3
  }),
  // ----- Organ -----
  sanitizePatch({
    name: 'Gospel Organ',
    osc1Wave: 'custom', osc1Level: 0.85, osc1Custom: drawbarsToWave([8, 8, 8, 6, 0, 0, 0, 0, 0, 0], 'Gospel'),
    osc2Wave: 'sine', osc2Octave: -1, osc2Level: 0.3,
    filterType: 'lowpass', filterCutoff: 6000, filterRes: 0.9, filterEnv: 0.0,
    ampA: 0.008, ampD: 0.05, ampS: 1.0, ampR: 0.1,
    fltA: 0.01, fltD: 0.1, fltS: 1.0, fltR: 0.1,
    lfoTarget: 'off', lfoDepth: 0, velEnabled: false,
    fxBass: 2, fxModType: 'chorus', fxModRate: 0.7, fxModAmount: 0.4, fxWidth: 0.5,
    fxReverbType: 'hall', fxReverbTime: 2.4, fxReverb: 0.3, fxComp: 0.25
  }),
  sanitizePatch({
    name: 'Reed Organ',
    osc1Wave: 'custom', osc1Level: 0.85, osc1Custom: drawbarsToWave([8, 0, 6, 0, 4, 0, 3, 0, 0, 0], 'Reed'),
    osc2Wave: 'sine', osc2Octave: 0, osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 3000, filterRes: 1.0, filterEnv: 0.0,
    ampA: 0.05, ampD: 0.1, ampS: 1.0, ampR: 0.15,
    fltA: 0.01, fltD: 0.1, fltS: 1.0, fltR: 0.1,
    lfoTarget: 'off', lfoDepth: 0, velEnabled: false,
    fxWidth: 0.3, fxReverbType: 'room', fxReverbTime: 1.4, fxReverb: 0.2
  }),
  sanitizePatch({
    name: 'Pipe Flute',
    osc1Wave: 'custom', osc1Level: 0.9, osc1Custom: drawbarsToWave([8, 2, 0, 0, 0, 0, 0, 0, 0, 0], 'Flute'),
    osc2Wave: 'sine', osc2Level: 0.0, noiseLevel: 0.05,
    filterType: 'lowpass', filterCutoff: 5000, filterRes: 0.8, filterEnv: 0.0,
    ampA: 0.05, ampD: 0.1, ampS: 1.0, ampR: 0.2,
    fltA: 0.01, fltD: 0.1, fltS: 1.0, fltR: 0.1,
    lfoTarget: 'pitch', lfoRate: 5, lfoDepth: 0.03, velEnabled: false,
    fxWidth: 0.4, fxReverbType: 'hall', fxReverbTime: 3.0, fxReverb: 0.35
  }),
  // ----- Strings & Plucked -----
  sanitizePatch({
    name: 'Warm Strings',
    osc1Wave: 'sawtooth', osc1Detune: -9, osc1Level: 0.65,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 9, osc2Level: 0.65,
    filterType: 'lowpass', filterCutoff: 2600, filterRes: 0.9, filterEnv: 0.2,
    ampA: 0.45, ampD: 0.5, ampS: 0.9, ampR: 1.0,
    fltA: 0.5, fltD: 0.8, fltS: 0.6, fltR: 0.8,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.5, lfoDepth: 0.03,
    velEnabled: true, dynVolume: 0.6, dynFilter: 0.4, dynAttack: 0.3,
    fxModType: 'chorus', fxModRate: 0.5, fxModAmount: 0.6, fxWidth: 0.7,
    fxReverbType: 'hall', fxReverbTime: 2.8, fxReverb: 0.3
  }),
  sanitizePatch({
    name: 'Steel Guitar',
    osc1Wave: 'pluck', osc1Level: 0.95, osc2Wave: 'sine', osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 7500, filterRes: 0.8, filterEnv: 0.2,
    ampA: 0.004, ampD: 2.6, ampS: 0.0, ampR: 0.8,
    fltA: 0.005, fltD: 0.6, fltS: 0.4, fltR: 0.5,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.85, dynFilter: 0.7, dynAttack: 0,
    fxBass: 1, fxTreble: 2, fxWidth: 0.4, fxReverbType: 'room', fxReverbTime: 1.5, fxReverb: 0.22
  }),
  sanitizePatch({
    name: 'Harp',
    osc1Wave: 'pluck', osc1Level: 0.95, osc2Wave: 'sine', osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 6000, filterRes: 0.7, filterEnv: 0.15,
    ampA: 0.004, ampD: 3.0, ampS: 0.0, ampR: 1.2,
    fltA: 0.005, fltD: 0.8, fltS: 0.4, fltR: 0.6,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.8, dynFilter: 0.6, dynAttack: 0,
    fxTreble: 1, fxWidth: 0.55, fxDelayMix: 0.12, fxDelayTime: 0.4, fxReverbType: 'hall', fxReverbTime: 3.0, fxReverb: 0.35
  }),
  sanitizePatch({
    name: 'Ukulele',
    osc1Wave: 'pluck', osc1Level: 0.95, osc2Wave: 'sine', osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 3600, filterRes: 0.8, filterEnv: 0.25,
    ampA: 0.004, ampD: 0.9, ampS: 0.0, ampR: 0.4,
    fltA: 0.005, fltD: 0.3, fltS: 0.3, fltR: 0.3,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.85, dynFilter: 0.7, dynAttack: 0,
    fxBass: -1, fxTreble: 1, fxWidth: 0.3, fxReverbType: 'room', fxReverbTime: 1.2, fxReverb: 0.2
  }),
  sanitizePatch({
    name: 'Pizzicato',
    osc1Wave: 'pluck', osc1Level: 0.95, osc2Wave: 'sine', osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 3000, filterRes: 0.8, filterEnv: 0.2,
    ampA: 0.004, ampD: 0.35, ampS: 0.0, ampR: 0.15,
    fltA: 0.005, fltD: 0.2, fltS: 0.3, fltR: 0.2,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.9, dynFilter: 0.7, dynAttack: 0,
    fxWidth: 0.35, fxReverbType: 'room', fxReverbTime: 1.0, fxReverb: 0.2
  }),
  // ----- Bowed (best with Fretboard > Play > Bow) -----
  sanitizePatch({
    name: 'Violin (Bow)',
    osc1Wave: 'sawtooth', osc1Detune: -3, osc1Level: 0.75,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 3, osc2Level: 0.6,
    filterType: 'lowpass', filterCutoff: 3400, filterRes: 0.8, filterEnv: 0.15,
    ampA: 0.06, ampD: 0.2, ampS: 0.95, ampR: 0.18,
    fltA: 0.1, fltD: 0.3, fltS: 0.8, fltR: 0.2,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.5, lfoDepth: 0.0,
    velEnabled: false,
    fxTreble: 0.5, fxWidth: 0.35, fxReverbType: 'hall', fxReverbTime: 2.2, fxReverb: 0.25, masterVol: 1.1
  }),
  sanitizePatch({
    name: 'Cello (Bow)',
    osc1Wave: 'sawtooth', osc1Detune: -4, osc1Level: 0.8,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 4, osc2Level: 0.55,
    filterType: 'lowpass', filterCutoff: 1800, filterRes: 0.9, filterEnv: 0.15,
    ampA: 0.1, ampD: 0.25, ampS: 0.95, ampR: 0.25,
    fltA: 0.12, fltD: 0.4, fltS: 0.8, fltR: 0.25,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5, lfoDepth: 0.0,
    velEnabled: false,
    fxBass: 1.5, fxWidth: 0.35, fxReverbType: 'hall', fxReverbTime: 2.4, fxReverb: 0.25, masterVol: 1.15
  }),
  // ----- Pads -----
  sanitizePatch({
    name: 'Glass Pad',
    osc1Wave: 'sine', osc1Level: 0.85,
    osc2Wave: 'sine', osc2Level: 0.0, osc2FM: 0.3, osc2FMRatio: 2,
    filterType: 'lowpass', filterCutoff: 5000, filterRes: 1.0, filterEnv: 0.2,
    ampA: 0.8, ampD: 0.8, ampS: 0.9, ampR: 1.8,
    fltA: 1.0, fltD: 1.0, fltS: 0.6, fltR: 1.2,
    lfoTarget: 'filter', lfoShape: 'sine', lfoRate: 0.3, lfoDepth: 0.2,
    velEnabled: true, dynVolume: 0.5, dynFilter: 0.3, dynAttack: 0.2,
    fxModType: 'chorus', fxModRate: 0.4, fxModAmount: 0.5, fxWidth: 0.7,
    fxReverbType: 'plate', fxReverbTime: 4.5, fxReverb: 0.5
  }),
  sanitizePatch({
    name: 'Choir Aah',
    osc1Wave: 'sawtooth', osc1Detune: -4, osc1Level: 0.7,
    osc2Wave: 'triangle', osc2Octave: 1, osc2Detune: 5, osc2Level: 0.4, noiseLevel: 0.05,
    filterType: 'bandpass', filterCutoff: 1000, filterRes: 2.2, filterEnv: 0.0,
    ampA: 0.5, ampD: 0.5, ampS: 0.9, ampR: 1.2,
    fltA: 0.5, fltD: 0.5, fltS: 0.8, fltR: 0.8,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5, lfoDepth: 0.05,
    velEnabled: true, dynVolume: 0.5, dynFilter: 0.2, dynAttack: 0.2,
    fxModType: 'chorus', fxModRate: 0.5, fxModAmount: 0.5, fxWidth: 0.7,
    fxReverbType: 'cathedral', fxReverbTime: 5.0, fxReverb: 0.5, masterVol: 1.1
  }),
  sanitizePatch({
    name: 'Supersaw Pad',
    osc1Wave: 'supersaw', osc1Detune: 0, osc1Level: 0.8,
    osc2Wave: 'supersaw', osc2Octave: -1, osc2Detune: 4, osc2Level: 0.4,
    filterType: 'lowpass', filterCutoff: 3200, filterRes: 1.2, filterEnv: 0.15,
    ampA: 0.8, ampD: 0.6, ampS: 0.85, ampR: 1.6,
    fltA: 0.8, fltD: 0.8, fltS: 0.7, fltR: 1.0,
    velEnabled: false, fxModType: 'chorus', fxModRate: 0.4, fxModAmount: 0.4, fxWidth: 0.8,
    fxReverbType: 'hall', fxReverbTime: 3.5, fxReverb: 0.35, masterVol: 0.9
  }),
  sanitizePatch({
    name: 'Vowel Ooh',
    osc1Wave: 'vowelOo', osc1Detune: -3, osc1Level: 0.85,
    osc2Wave: 'vowelOo', osc2Octave: 1, osc2Detune: 4, osc2Level: 0.3,
    filterType: 'lowpass', filterCutoff: 5000, filterRes: 0.7, filterEnv: 0.0,
    ampA: 0.45, ampD: 0.4, ampS: 0.9, ampR: 1.0,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.2, lfoDepth: 0.06,
    velEnabled: true, dynVolume: 0.5, dynFilter: 0.1, dynAttack: 0.2,
    fxModType: 'chorus', fxModRate: 0.5, fxModAmount: 0.4, fxWidth: 0.7,
    fxReverbType: 'cathedral', fxReverbTime: 4.0, fxReverb: 0.4, masterVol: 1.3
  }),
  sanitizePatch({
    name: 'Supersaw Lead',
    osc1Wave: 'supersaw', osc1Detune: 0, osc1Level: 0.9,
    osc2Wave: 'square', osc2Octave: -1, osc2Level: 0.25,
    filterType: 'lowpass', filterCutoff: 4500, filterRes: 1.5, filterEnv: 0.2,
    ampA: 0.02, ampD: 0.3, ampS: 0.8, ampR: 0.35,
    fltA: 0.01, fltD: 0.4, fltS: 0.6, fltR: 0.4,
    voiceMode: 'mono', legato: true, glide: 0.06,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.5, lfoDepth: 0.05,
    velEnabled: true, dynVolume: 0.4, dynFilter: 0.3, dynAttack: 0.0,
    fxDelayMix: 0.25, fxDelayTime: 0.35, fxReverbType: 'hall', fxReverbTime: 2.2, fxReverb: 0.25, masterVol: 0.9
  }),
  sanitizePatch({
    name: 'Pulse Bass',
    osc1Wave: 'pulse25', osc1Octave: -1, osc1Level: 0.9,
    osc2Wave: 'pulse12', osc2Octave: -2, osc2Detune: 5, osc2Level: 0.5,
    filterType: 'lowpass', filterCutoff: 900, filterRes: 2.5, filterEnv: 0.35,
    ampA: 0.005, ampD: 0.35, ampS: 0.6, ampR: 0.15,
    fltA: 0.005, fltD: 0.25, fltS: 0.15, fltR: 0.2,
    voiceMode: 'mono', velEnabled: true, dynVolume: 0.5, dynFilter: 0.4, dynAttack: 0.0,
    fxReverb: 0.05, masterVol: 1.1
  }),
  sanitizePatch({
    name: 'Dark Drone',
    osc1Wave: 'sawtooth', osc1Octave: -1, osc1Level: 0.7,
    osc2Wave: 'sawtooth', osc2Octave: -2, osc2Detune: 6, osc2Level: 0.7,
    filterType: 'lowpass', filterCutoff: 380, filterRes: 2.2, filterEnv: 0.2,
    ampA: 1.6, ampD: 1.0, ampS: 1.0, ampR: 2.5,
    fltA: 1.5, fltD: 1.5, fltS: 0.7, fltR: 2.0,
    lfoTarget: 'filter', lfoShape: 'sine', lfoRate: 0.15, lfoDepth: 0.35,
    velEnabled: false,
    fxBass: 2, fxWidth: 0.6, fxReverbType: 'hall', fxReverbTime: 6.0, fxReverb: 0.5
  }),
  sanitizePatch({
    name: 'Shimmer Pad',
    osc1Wave: 'triangle', osc1Level: 0.8,
    osc2Wave: 'sawtooth', osc2Octave: 1, osc2Detune: 8, osc2Level: 0.3,
    filterType: 'lowpass', filterCutoff: 3400, filterRes: 1.0, filterEnv: 0.25,
    ampA: 1.1, ampD: 0.8, ampS: 0.9, ampR: 2.2,
    fltA: 1.2, fltD: 1.0, fltS: 0.6, fltR: 1.5,
    lfoTarget: 'filter', lfoShape: 'sine', lfoRate: 0.25, lfoDepth: 0.15,
    velEnabled: true, dynVolume: 0.5, dynFilter: 0.3, dynAttack: 0.3,
    fxTreble: 1.5, fxModType: 'chorus', fxModRate: 0.5, fxModAmount: 0.55, fxWidth: 0.8,
    fxDelayMix: 0.3, fxDelayTime: 0.5, fxReverbType: 'cathedral', fxReverbTime: 7.0, fxReverb: 0.6
  }),
  // ----- Leads -----
  sanitizePatch({
    name: 'Solo Lead',
    voiceMode: 'mono', legato: true, glide: 0.07,
    osc1Wave: 'sawtooth', osc1Detune: -5, osc1Level: 0.8,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 6, osc2Level: 0.7,
    filterType: 'lowpass', filterCutoff: 1100, filterRes: 2.5, filterEnv: 0.4,
    ampA: 0.02, ampD: 0.2, ampS: 0.8, ampR: 0.25,
    fltA: 0.02, fltD: 0.3, fltS: 0.5, fltR: 0.25,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.5, lfoDepth: 0.05,
    velEnabled: true, dynVolume: 0.6, dynFilter: 0.5, dynAttack: 0,
    fxDelayMix: 0.15, fxDelayTime: 0.35, fxWidth: 0.4, fxReverbType: 'hall', fxReverbTime: 2.0, fxReverb: 0.2
  }),
  sanitizePatch({
    name: 'Soft Sine Lead',
    voiceMode: 'mono', legato: true, glide: 0.04,
    osc1Wave: 'sine', osc1Level: 0.9,
    osc2Wave: 'triangle', osc2Octave: 0, osc2Detune: 3, osc2Level: 0.2,
    filterType: 'lowpass', filterCutoff: 4500, filterRes: 0.8, filterEnv: 0.1,
    ampA: 0.03, ampD: 0.2, ampS: 0.9, ampR: 0.3,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5, lfoDepth: 0.05,
    velEnabled: true, dynVolume: 0.6, dynFilter: 0.3, dynAttack: 0,
    fxWidth: 0.4, fxReverbType: 'hall', fxReverbTime: 2.6, fxReverb: 0.3
  }),
  sanitizePatch({
    name: 'Square Lead',
    voiceMode: 'mono', legato: false, glide: 0,
    osc1Wave: 'square', osc1Level: 0.7,
    osc2Wave: 'square', osc2Octave: 1, osc2Detune: 7, osc2Level: 0.25,
    filterType: 'lowpass', filterCutoff: 3800, filterRes: 1.2, filterEnv: 0.3,
    ampA: 0.005, ampD: 0.15, ampS: 0.8, ampR: 0.15,
    fltA: 0.005, fltD: 0.25, fltS: 0.5, fltR: 0.2,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 6, lfoDepth: 0.03,
    velEnabled: true, dynVolume: 0.5, dynFilter: 0.4, dynAttack: 0,
    fxDelayMix: 0.22, fxDelayTime: 0.3, fxWidth: 0.3, fxReverbType: 'room', fxReverbTime: 1.2, fxReverb: 0.12
  }),
  sanitizePatch({
    name: 'Theremin',
    voiceMode: 'mono', legato: true, glide: 0.1,
    osc1Wave: 'sine', osc1Level: 0.9, osc2Wave: 'sine', osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 6000, filterRes: 0.7, filterEnv: 0.0,
    ampA: 0.06, ampD: 0.1, ampS: 1.0, ampR: 0.25,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5, lfoDepth: 0.06,
    velEnabled: false,
    fxWidth: 0.35, fxReverbType: 'hall', fxReverbTime: 3.0, fxReverb: 0.35
  }),
  // ----- Brass & Winds -----
  sanitizePatch({
    name: 'Mellow Brass',
    osc1Wave: 'sawtooth', osc1Detune: -4, osc1Level: 0.8,
    osc2Wave: 'sawtooth', osc2Octave: 0, osc2Detune: 4, osc2Level: 0.7,
    filterType: 'lowpass', filterCutoff: 650, filterRes: 1.5, filterEnv: 0.55,
    ampA: 0.12, ampD: 0.3, ampS: 0.8, ampR: 0.3,
    fltA: 0.15, fltD: 0.5, fltS: 0.4, fltR: 0.3,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5, lfoDepth: 0.03,
    velEnabled: true, dynVolume: 0.7, dynFilter: 0.6, dynAttack: 0.3,
    fxBass: 1, fxWidth: 0.4, fxReverbType: 'hall', fxReverbTime: 2.4, fxReverb: 0.28, fxComp: 0.2
  }),
  sanitizePatch({
    name: 'Flute',
    voiceMode: 'mono', legato: true, glide: 0.02,
    osc1Wave: 'sine', osc1Level: 0.8,
    osc2Wave: 'triangle', osc2Octave: -1, osc2Level: 0.18, noiseLevel: 0.12,
    filterType: 'lowpass', filterCutoff: 2800, filterRes: 1.0, filterEnv: 0.1,
    ampA: 0.04, ampD: 0.1, ampS: 1.0, ampR: 0.2,
    fltA: 0.04, fltD: 0.2, fltS: 0.8, fltR: 0.2,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5.4, lfoDepth: 0.06,
    velEnabled: true, dynVolume: 0.5, dynFilter: 0.4, dynAttack: 0.2,
    fxWidth: 0.35, fxReverbType: 'hall', fxReverbTime: 2.6, fxReverb: 0.3
  }),
  sanitizePatch({
    name: 'Clarinet',
    voiceMode: 'mono', legato: true, glide: 0.01,
    osc1Wave: 'square', osc1Level: 0.6,
    osc2Wave: 'sine', osc2Octave: 1, osc2Level: 0.12,
    filterType: 'lowpass', filterCutoff: 1500, filterRes: 1.0, filterEnv: 0.2,
    ampA: 0.03, ampD: 0.1, ampS: 0.9, ampR: 0.15,
    fltA: 0.03, fltD: 0.2, fltS: 0.7, fltR: 0.15,
    lfoTarget: 'pitch', lfoShape: 'sine', lfoRate: 5, lfoDepth: 0.03,
    velEnabled: true, dynVolume: 0.6, dynFilter: 0.5, dynAttack: 0.1,
    fxWidth: 0.3, fxReverbType: 'room', fxReverbTime: 1.5, fxReverb: 0.22
  }),
  // ----- Bass -----
  sanitizePatch({
    name: 'Pluck Bass',
    osc1Wave: 'pluck', osc1Octave: -1, osc1Level: 0.95, osc2Wave: 'sine', osc2Level: 0.0,
    filterType: 'lowpass', filterCutoff: 1800, filterRes: 0.8, filterEnv: 0.2,
    ampA: 0.004, ampD: 0.9, ampS: 0.0, ampR: 0.2,
    fltA: 0.005, fltD: 0.4, fltS: 0.3, fltR: 0.2,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.85, dynFilter: 0.6, dynAttack: 0,
    fxBass: 3, fxWidth: 0.0, fxReverbType: 'room', fxReverbTime: 0.6, fxReverb: 0.04, fxComp: 0.4
  }),
  sanitizePatch({
    name: 'Acid Bass',
    voiceMode: 'mono', legato: true, glide: 0.04,
    osc1Wave: 'sawtooth', osc1Octave: -1, osc1Level: 0.8,
    osc2Wave: 'square', osc2Octave: -1, osc2Detune: 0, osc2Level: 0.3,
    filterType: 'lowpass', filterCutoff: 500, filterRes: 9, filterEnv: 0.85,
    ampA: 0.003, ampD: 0.22, ampS: 0.5, ampR: 0.1,
    fltA: 0.003, fltD: 0.2, fltS: 0.0, fltR: 0.12,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.6, dynFilter: 0.7, dynAttack: 0,
    fxBass: 2, fxAmp: 0.35, fxWidth: 0.0, fxDelayMix: 0.2, fxDelayTime: 0.32, fxReverbType: 'room', fxReverbTime: 0.8, fxReverb: 0.06, fxComp: 0.35
  }),
  sanitizePatch({
    name: 'Fretless Bass',
    voiceMode: 'mono', legato: true, glide: 0.05,
    osc1Wave: 'triangle', osc1Octave: -1, osc1Level: 0.85,
    osc2Wave: 'sine', osc2Octave: -1, osc2Detune: 3, osc2Level: 0.4,
    filterType: 'lowpass', filterCutoff: 900, filterRes: 1.0, filterEnv: 0.3,
    ampA: 0.01, ampD: 0.4, ampS: 0.6, ampR: 0.2,
    fltA: 0.01, fltD: 0.3, fltS: 0.3, fltR: 0.2,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.75, dynFilter: 0.6, dynAttack: 0,
    fxBass: 3, fxTreble: -1, fxWidth: 0.0, fxReverbType: 'room', fxReverbTime: 0.7, fxReverb: 0.05, fxComp: 0.4
  }),
  sanitizePatch({
    name: 'Wobble Bass',
    voiceMode: 'mono', legato: true, glide: 0.03,
    osc1Wave: 'sawtooth', osc1Octave: -1, osc1Level: 0.8,
    osc2Wave: 'square', osc2Octave: -1, osc2Detune: 5, osc2Level: 0.4,
    filterType: 'lowpass', filterCutoff: 600, filterRes: 5, filterEnv: 0.0,
    ampA: 0.005, ampD: 0.2, ampS: 1.0, ampR: 0.15,
    fltA: 0.01, fltD: 0.2, fltS: 1.0, fltR: 0.15,
    lfoTarget: 'filter', lfoShape: 'triangle', lfoRate: 3, lfoDepth: 0.8,
    velEnabled: false,
    fxBass: 3, fxAmp: 0.3, fxWidth: 0.0, fxReverbType: 'room', fxReverbTime: 0.6, fxReverb: 0.04, fxComp: 0.5
  }),
  // ----- Bells & Percussion -----
  sanitizePatch({
    name: 'Marimba',
    osc1Wave: 'sine', osc1Level: 0.9,
    osc2Wave: 'sine', osc2Level: 0.0, osc2FM: 0.15, osc2FMRatio: 4,
    filterType: 'lowpass', filterCutoff: 4500, filterRes: 0.8, filterEnv: 0.2,
    ampA: 0.004, ampD: 0.55, ampS: 0.0, ampR: 0.25,
    fltA: 0.004, fltD: 0.2, fltS: 0.2, fltR: 0.2,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.85, dynFilter: 0.6, dynAttack: 0,
    fxBass: 1, fxWidth: 0.35, fxReverbType: 'room', fxReverbTime: 1.4, fxReverb: 0.22
  }),
  sanitizePatch({
    name: 'Tubular Bell',
    osc1Wave: 'sine', osc1Level: 0.9,
    osc2Wave: 'sine', osc2Level: 0.0, osc2FM: 0.5, osc2FMRatio: 2.5,
    filterType: 'lowpass', filterCutoff: 7000, filterRes: 0.9, filterEnv: 0.1,
    ampA: 0.004, ampD: 4.0, ampS: 0.0, ampR: 3.0,
    fltA: 0.005, fltD: 1.5, fltS: 0.2, fltR: 1.0,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.8, dynFilter: 0.5, dynAttack: 0,
    fxTreble: 1, fxWidth: 0.5, fxReverbType: 'hall', fxReverbTime: 4.0, fxReverb: 0.4
  }),
  sanitizePatch({
    name: 'Kalimba',
    osc1Wave: 'sine', osc1Level: 0.9,
    osc2Wave: 'triangle', osc2Octave: 1, osc2Level: 0.0, osc2FM: 0.12, osc2FMRatio: 5.5,
    filterType: 'lowpass', filterCutoff: 5500, filterRes: 0.8, filterEnv: 0.15,
    ampA: 0.004, ampD: 0.8, ampS: 0.0, ampR: 0.3,
    fltA: 0.004, fltD: 0.25, fltS: 0.2, fltR: 0.2,
    lfoTarget: 'off', lfoDepth: 0,
    velEnabled: true, dynVolume: 0.8, dynFilter: 0.5, dynAttack: 0,
    fxWidth: 0.4, fxReverbType: 'room', fxReverbTime: 1.5, fxReverb: 0.25
  }),
  // ----- Effects -----
  sanitizePatch({
    name: 'Wind',
    osc1Wave: 'sine', osc1Level: 0.0, osc2Wave: 'sine', osc2Level: 0.0, noiseLevel: 1.0,
    filterType: 'bandpass', filterCutoff: 900, filterRes: 3, filterEnv: 0.0,
    ampA: 0.7, ampD: 0.5, ampS: 1.0, ampR: 2.0,
    fltA: 0.5, fltD: 0.5, fltS: 1.0, fltR: 1.0,
    lfoTarget: 'filter', lfoShape: 'sine', lfoRate: 0.2, lfoDepth: 0.6,
    velEnabled: false,
    fxWidth: 0.9, fxReverbType: 'hall', fxReverbTime: 4.0, fxReverb: 0.4, masterVol: 1.8
  })
];


// Factory presets grouped for the Presets dialog (the order of FACTORY itself is unchanged)
const FACTORY_GROUPS = [
  ['Keys', ['Electric Piano', 'Clavinet', 'Harpsichord', 'Vibraphone', 'Music Box']],
  ['Organ', ['Church Organ', 'Rotary Organ', 'Gospel Organ', 'Reed Organ', 'Pipe Flute']],
  ['Strings & Plucked', ['Warm Strings', 'Violin (Bow)', 'Cello (Bow)', 'Nylon Pluck (KS)', 'Steel Guitar', 'Harp', 'Ukulele', 'Pizzicato']],
  ['Pads', ['Warm Pad', 'Glass Pad', 'Choir Aah', 'Vowel Ooh', 'Supersaw Pad', 'Shimmer Pad', 'Dark Drone']],
  ['Leads', ['Supersaw Lead', 'Solo Lead', 'Soft Sine Lead', 'Square Lead', 'Theremin']],
  ['Brass & Winds', ['Bright Brass', 'Mellow Brass', 'Flute', 'Clarinet']],
  ['Bass', ['Sub Bass', 'Pulse Bass', 'Pluck Bass', 'Acid Bass', 'Fretless Bass', 'Wobble Bass']],
  ['Bells & Percussion', ['FM Glass Bell', 'Tubular Bell', 'Marimba', 'Kalimba']],
  ['Ondes Martenot', ['Ondes — Principal', 'Ondes — Métallique', 'Ondes — Palme', 'Ondes — Souffle']],
  ['Effects', ['Wind']]
];

// ---------- IndexedDB with localStorage fallback ----------
const LS_KEY = 'simpleSynth_userPatches';
let dbp = null;
function openDB() {
  if (!dbp) dbp = new Promise(res => {
    try {
      const rq = indexedDB.open('simpleSynth', 1);
      rq.onupgradeneeded = () => {
        if (!rq.result.objectStoreNames.contains('patches')) {
          rq.result.createObjectStore('patches', { keyPath: 'name' });
        }
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = rq.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
  return dbp;
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

function lsRead() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (e) { return []; } }
function lsWrite(arr) { try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) {} }

async function listUser() {
  const d = await openDB();
  if (!d) return lsRead().map(sanitizePatch);
  const all = await req(d.transaction('patches').objectStore('patches').getAll());
  return all.map(sanitizePatch).sort((a, b) => a.name.localeCompare(b.name));
}

async function saveUser(patch) {
  const clean = sanitizePatch(patch);
  const d = await openDB();
  if (!d) {
    const arr = lsRead().filter(x => x.name !== clean.name);
    arr.push(clean);
    arr.sort((a, b) => a.name.localeCompare(b.name));
    lsWrite(arr);
    return clean;
  }
  await req(d.transaction('patches', 'readwrite').objectStore('patches').put(clean));
  return clean;
}

async function deleteUser(name) {
  const d = await openDB();
  if (!d) { lsWrite(lsRead().filter(x => x.name !== name)); return; }
  await req(d.transaction('patches', 'readwrite').objectStore('patches').delete(name));
}

SS.Presets = {
  SCHEMA, FACTORY, FACTORY_GROUPS, DRAWBAR_HARMONICS, DRAWBAR_LABELS, drawbarsToWave,
  defaultPatch, sanitizePatch, sanitizeCustomWave,
  clonePatch, normToVal, valToNorm, formatVal,
  listUser, saveUser, deleteUser
};
})();
