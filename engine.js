/* Simple Synth — engine.js (with FM Ratio, Transpose & Karplus-Strong AudioWorklet)
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});

let maxVoices = 16;
let bendRange = 2;
let ctx = null;
let patch = SS.Presets.defaultPatch();

// Shared buses, LFO & noise generator
let voiceBus = null;
let lfoOsc = null;
let lfoPitchGain = null;
let lfoFilterGain = null;
let lfoVolGain = null;
let lfoFmGain = null;
let lfoPanGain = null;
let lfoEnv = null;
let noiseSource = null;

// Karplus-Strong AudioWorklet state
let ksReady = false;
let ksLoading = false;

const KS_WORKLET_CODE = `
class KSProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'frequency', defaultValue: 220, minValue: 20, maxValue: 4000, automationRate: 'k-rate' },
      { name: 'damping', defaultValue: 0.994, minValue: 0.9, maxValue: 0.9995, automationRate: 'k-rate' }
    ];
  }
  constructor() {
    super();
    this.maxLen = Math.ceil(sampleRate / 20) + 4;
    this.buf = new Float32Array(this.maxLen);
    this.idx = 0;
    this.last = 0;
    this.active = false;
    this.stopped = false;
    this.port.onmessage = e => {
      if (e.data && e.data.cmd === 'stop') { this.stopped = true; return; }
      if (e.data && e.data.cmd === 'pluck') {
        const freq = Math.max(25, Math.min(4000, e.data.freq || 220));
        const len = Math.max(2, Math.min(this.maxLen - 2, Math.round(sampleRate / freq)));
        let mean = 0;
        for (let i = 0; i < len; i++) {
          this.buf[i] = Math.random() * 2 - 1;
          mean += this.buf[i];
        }
        mean /= len;
        // 1-pass smoothing for a warmer plucked string attack
        let prev = 0;
        for (let i = 0; i < len; i++) {
          const x = this.buf[i] - mean;
          this.buf[i] = 0.65 * x + 0.35 * prev;
          prev = x;
        }
        this.idx = 0;
        this.last = 0;
        this.active = true;
      }
    };
  }
  process(inputs, outputs, parameters) {
    if (this.stopped) return false; // lets the browser free this node
    const out = outputs[0][0];
    if (!out || !this.active) return true;
    const freq = parameters.frequency[0];
    const damp = parameters.damping[0];
    const len = Math.max(2, Math.min(this.maxLen - 2, Math.round(sampleRate / Math.max(25, freq))));
    let idx = this.idx, last = this.last;
    for (let i = 0; i < out.length; i++) {
      if (idx >= len) idx = 0;
      const cur = this.buf[idx];
      const next = 0.5 * (cur + last) * damp;
      this.buf[idx] = next;
      last = cur;
      out[i] = cur;
      idx++;
    }
    this.idx = idx;
    this.last = last;
    return true;
  }
}
registerProcessor('ks-string', KSProcessor);
`;

function initKSWorklet(audioCtx) {
  if (ksReady || ksLoading || !audioCtx.audioWorklet) return;
  ksLoading = true;
  try {
    const blob = new Blob([KS_WORKLET_CODE], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    audioCtx.audioWorklet.addModule(url).then(() => {
      ksReady = true;
      URL.revokeObjectURL(url);
    }).catch(() => { ksLoading = false; });
  } catch (e) { ksLoading = false; }
}

// PeriodicWave cache
let waveCache = { osc1: null, osc2: null };

// Performance state
let voices = [];
let heldNotes = [];
let sustainOn = false;
let sustainedNotes = new Set();
let pitchBendNorm = 0;
let continuousCents = 0;
let exprBoostHz = 0;
let exprVolScale = 1.0;
let toucheActive = false;
let toucheLevel = 0.0;
let yVibratoNorm = 0;
let modWheelNorm = 0;
let exprBus = null;

const midiToFreq = n => 440 * Math.pow(2, (n - 69) / 12);
const totalBendCents = () => pitchBendNorm * bendRange * 100 + continuousCents;
// Each held note can carry its own filter, volume and bend (set from the touch that plays it), so one finger's
// slide or fader never moves another note that is still held. Keyed by source + note.
const noteExpr = new Map();
const vBend = v => totalBendCents() + (v.bend || 0);
const exprHzOf = v => (v.exprHz || 0);
const transposeOffset = () => (patch.transposeOct || 0) * 12 + (patch.transposeSemi || 0);

function ensureContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    let hint = 'interactive';
    try { if (SS.audioLatencyHint) hint = SS.audioLatencyHint; ctx = new AC({ latencyHint: hint }); } catch (err) { ctx = new AC(); }
    SS.FX.init(ctx);
    initKSWorklet(ctx);

    voiceBus = ctx.createGain();
    voiceBus.gain.value = 1.0;
    exprBus = ctx.createGain();
    exprBus.gain.value = toucheActive ? (toucheLevel * 1.3) : 1.0;
    voiceBus.connect(exprBus);
    exprBus.connect(SS.FX.getInputNode());

    const nLen = ctx.sampleRate * 2;
    const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nd = nBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;
    noiseSource = ctx.createBufferSource();
    noiseSource.buffer = nBuf;
    noiseSource.loop = true;
    noiseSource.start();

    lfoOsc = ctx.createOscillator();
    lfoOsc.type = patch.lfoShape;
    lfoOsc.frequency.value = patch.lfoRate;

    lfoPitchGain = ctx.createGain();
    lfoFilterGain = ctx.createGain();
    lfoVolGain = ctx.createGain();

    lfoFmGain = ctx.createGain();
    lfoPanGain = ctx.createGain();
    lfoEnv = ctx.createGain();   // fade-in envelope for the whole LFO
    lfoOsc.connect(lfoEnv);
    for (const g of [lfoPitchGain, lfoFilterGain, lfoVolGain, lfoFmGain, lfoPanGain]) lfoEnv.connect(g);
    lfoVolGain.connect(voiceBus.gain);
    const panParam = SS.FX.getPanParam && SS.FX.getPanParam();
    if (panParam) lfoPanGain.connect(panParam);
    lfoOsc.start();

    rebuildWaveCache();
    updateLFO();
    SS.FX.applyPatch(patch);
    setInterval(idleTick, 250);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  wake();
  return ctx;
}

// Idle detection: when nothing has sounded for longer than the effect tails, the effects go to sleep
let lastSound = 0, idleBuf = null;
function wake() { lastSound = performance.now(); if (SS.FX.isAsleep && SS.FX.isAsleep()) SS.FX.setAsleep(false); }
function idleTick() {
  if (!ctx || document.hidden) return;
  const now = performance.now();
  let loud = voices.length > 0 || pendingNotes.length > 0;
  if (!loud) {
    const a = SS.FX.getAnalyser();
    if (a) {
      if (!idleBuf || idleBuf.length !== a.fftSize) idleBuf = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(idleBuf);
      for (let i = 0; i < idleBuf.length; i += 4) if (Math.abs(idleBuf[i]) > 1e-4) { loud = true; break; }
    }
  }
  if (loud) { wake(); return; }
  const tail = 1500 + (patch.fxReverb > 0 ? patch.fxReverbTime * 1000 : 0) + (patch.fxDelayMix > 0 ? 7500 * (patch.fxDelayTime || 0.4) : 0);
  if (now - lastSound > tail && !SS.FX.isAsleep()) SS.FX.setAsleep(true);
}

function rebuildWaveCache() {
  if (!ctx) return;
  waveCache.osc1 = patch.osc1Custom
    ? ctx.createPeriodicWave(new Float32Array(patch.osc1Custom.real), new Float32Array(patch.osc1Custom.imag))
    : null;
  waveCache.osc2 = patch.osc2Custom
    ? ctx.createPeriodicWave(new Float32Array(patch.osc2Custom.real), new Float32Array(patch.osc2Custom.imag))
    : null;
}

// Fixed waveforms built from harmonic series: narrow pulses, and three vowel colors (formant peaks on a saw-like source)
const FIXED_WAVES = {
  pulse25: { pulse: 0.25 }, pulse12: { pulse: 0.125 },
  vowelAh: { formants: [[700, 110, 1], [1100, 140, 0.8], [2500, 250, 0.3]] },
  vowelEe: { formants: [[300, 70, 1], [2300, 200, 0.7], [3000, 250, 0.4]] },
  vowelOo: { formants: [[300, 70, 1], [870, 120, 0.5], [2250, 250, 0.1]] }
};
const fixedCache = {};
function fixedWave(name) {
  if (fixedCache[name]) return fixedCache[name];
  const def = FIXED_WAVES[name], N = 96;
  const real = new Float32Array(N + 1), imag = new Float32Array(N + 1);
  if (def.pulse) {
    for (let n = 1; n <= N; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * def.pulse);
  } else {
    const f0 = 150;   // the formants are fixed for a 150 Hz voice, so the vowel color moves up and down with the pitch
    for (let n = 1; n <= N; n++) {
      const f = n * f0;
      let g = 0;
      for (const [fc, bw, a] of def.formants) g += a / (1 + Math.pow((f - fc) / bw, 2));
      imag[n] = g / n;
    }
  }
  return (fixedCache[name] = ctx.createPeriodicWave(real, imag));
}

function setOscWave(osc, which) {
  const w = patch[which + 'Wave'];
  if (FIXED_WAVES[w]) osc.setPeriodicWave(fixedWave(w));
  else if (w === 'custom' && waveCache[which]) osc.setPeriodicWave(waveCache[which]);
  else if (w === 'supersaw') osc.type = 'sawtooth';
  else if (w === 'pluck') osc.type = 'triangle';
  else osc.type = (w === 'custom') ? 'sawtooth' : w;
}

function updateLFO() {
  if (!ctx || !lfoOsc) return;
  const now = ctx.currentTime;
  lfoOsc.type = patch.lfoShape;
  lfoOsc.frequency.setTargetAtTime(patch.lfoRate, now, 0.02);
  const depth = Math.min(1, patch.lfoDepth + (patch.lfoTarget !== 'off' ? modWheelNorm * 0.65 : 0));
  const pitchCents = (patch.lfoTarget === 'pitch' ? depth * 120 : 0) + yVibratoNorm * 65;
  if (yVibratoNorm > 0.01 && patch.lfoTarget !== 'pitch' && patch.lfoRate < 3.5) {
    lfoOsc.frequency.setTargetAtTime(5.5, now, 0.02);
  }
  lfoPitchGain.gain.setTargetAtTime(pitchCents, now, 0.02);
  lfoFilterGain.gain.setTargetAtTime(patch.lfoTarget === 'filter' ? depth * 2800 : 0, now, 0.02);
  lfoVolGain.gain.setTargetAtTime(patch.lfoTarget === 'volume' ? depth * 0.45 : 0, now, 0.02);
  lfoFmGain.gain.setTargetAtTime(patch.lfoTarget === 'fm' ? depth : 0, now, 0.02);
  lfoPanGain.gain.setTargetAtTime(patch.lfoTarget === 'pan' ? depth : 0, now, 0.02);
  if (!(patch.lfoFade > 0.001)) { lfoEnv.gain.cancelScheduledValues(now); lfoEnv.gain.setTargetAtTime(1, now, 0.02); }
}

// With a fade-in, the LFO restarts from zero when a note starts and nothing else is sounding
function restartLfoFade(t) {
  if (!lfoEnv || !(patch.lfoFade > 0.001)) return;
  if (voices.some(v => !v.releasing && !v.dead)) return;
  lfoEnv.gain.cancelScheduledValues(t);
  lfoEnv.gain.setValueAtTime(0, t);
  lfoEnv.gain.linearRampToValueAtTime(1, t + patch.lfoFade);
}

function osc1Freq(note) {
  return midiToFreq(note + transposeOffset() + patch.osc1Octave * 12);
}

function osc2Freq(note) {
  const base = midiToFreq(note + transposeOffset() + patch.osc2Octave * 12);
  return patch.osc2FM > 0.001 ? osc1Freq(note) * (patch.osc2FMRatio || 2.0) : base;
}

function fmDepthHz(note) {
  return patch.osc2FM * patch.osc2FM * osc1Freq(note) * 6.0;
}

// Supersaw: each oscillator gets four more saws, slightly detuned, that follow it everywhere
const SUPERSAW_OFFSETS = [-17, -7, 7, 17];
function makeExtras(which) {
  if (patch[which + 'Wave'] !== 'supersaw') return [];
  return SUPERSAW_OFFSETS.map(off => {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    return { osc, off };
  });
}
function allOscs(main, extras) { return [main, ...extras.map(x => x.osc)]; }
// Set detune on an oscillator and its companions
function setDet(v, w, bendCents, now, tc) {
  const base = patch['osc' + w + 'Detune'] + bendCents;
  v['osc' + w].detune.setTargetAtTime(base, now, tc);
  for (const x of v['x' + w]) x.osc.detune.setTargetAtTime(base + x.off, now, tc);
}
function setFreqTarget(v, w, f, now, tc) {
  v['osc' + w].frequency.setTargetAtTime(f, now, tc);
  for (const x of v['x' + w]) x.osc.frequency.setTargetAtTime(f, now, tc);
}

function fl(v) { return [v.filter, v.filter2]; }
function routeFilter(v) {
  try { v.filter.disconnect(); v.filter2.disconnect(); } catch (e) {}
  if (patch.filterSlope === '24') { v.filter.connect(v.filter2); v.filter2.connect(v.amp); }
  else v.filter.connect(v.amp);
}

// ---- Chord sound: chord-pad voices (level != 1) can use their own envelope, waveform and brightness ----
// Only a few patch fields are overridden, on top of the lead patch, through a short-lived swap of `patch`
// while a chord voice is created, triggered or released. The voices are the same as the lead's, so there is no extra load.
const CHORD_SOUNDS = {
  pad:     { osc1Wave: 'sawtooth', osc2Wave: 'sawtooth', osc1Octave: 0, osc2Octave: 0, osc1Detune: -9, osc2Detune: 9, osc1Level: 0.7, osc2Level: 0.7, osc2FM: 0, noiseLevel: 0,
             filterType: 'lowpass', filterSlope: '24', filterCutoff: 850, filterRes: 1.6, filterEnv: 0.3, fltA: 0.9, fltD: 1.2, fltS: 0.55, fltR: 1.2,
             ampA: 0.55, ampD: 0.5, ampS: 0.9, ampR: 1.2 },
  strings: { osc1Wave: 'sawtooth', osc2Wave: 'sawtooth', osc1Octave: 0, osc2Octave: 0, osc1Detune: -6, osc2Detune: 6, osc1Level: 0.6, osc2Level: 0.6, osc2FM: 0, noiseLevel: 0.02,
             filterType: 'lowpass', filterSlope: '12', filterCutoff: 1900, filterRes: 0.7, filterEnv: 0.15, fltA: 0.35, fltD: 0.9, fltS: 0.75, fltR: 0.5,
             ampA: 0.28, ampD: 0.35, ampS: 0.85, ampR: 0.55 },
  pluck:   { osc1Wave: 'sawtooth', osc2Wave: 'square', osc1Octave: 0, osc2Octave: 0, osc1Detune: -4, osc2Detune: 4, osc1Level: 0.7, osc2Level: 0.3, osc2FM: 0, noiseLevel: 0,
             filterType: 'lowpass', filterSlope: '12', filterCutoff: 450, filterRes: 1.2, filterEnv: 0.6, fltA: 0.005, fltD: 0.2, fltS: 0.1, fltR: 0.15,
             ampA: 0.005, ampD: 0.4, ampS: 0.05, ampR: 0.2 },
  organ:   { osc1Wave: 'sine', osc2Wave: 'triangle', osc1Octave: 0, osc2Octave: 1, osc1Detune: 0, osc2Detune: 0, osc1Level: 0.8, osc2Level: 0.4, osc2FM: 0, noiseLevel: 0,
             filterType: 'lowpass', filterSlope: '12', filterCutoff: 4500, filterRes: 0.5, filterEnv: 0, fltA: 0.03, fltD: 0.1, fltS: 1, fltR: 0.16,
             ampA: 0.03, ampD: 0.1, ampS: 1, ampR: 0.16 }
};
let chordSound = 'same';
let chordStepSec = 0;   // length of one arpeggio step while a chord is arpeggiated (0 = not arpeggiated)
let inChordPatch = false;
function chordPatch() {
  const base = patch;
  const o = Object.create(base);   // anything not overridden still follows the lead patch, live
  if (chordSound === 'bright') {
    Object.defineProperty(o, 'filterCutoff', { get: () => Math.min(15000, base.filterCutoff * 4) });
  } else {
    Object.assign(o, CHORD_SOUNDS[chordSound]);
  }
  // Arpeggiated chords need their notes to be heard one by one: the slow swells tighten to fit the step
  if (chordStepSec > 0) {
    o.ampA = Math.min(o.ampA, Math.max(0.005, chordStepSec * 0.3));
    o.ampR = Math.min(o.ampR, chordStepSec * 0.9);
    o.fltA = Math.min(o.fltA, Math.max(0.005, chordStepSec * 0.3));
    o.fltR = Math.min(o.fltR, chordStepSec * 0.9);
  }
  return o;
}
function asChord(level, fn) {
  if (level === 1 || chordSound === 'same' || inChordPatch) return fn();
  const saved = patch;
  patch = chordPatch();
  inChordPatch = true;
  try { return fn(); } finally { patch = saved; inChordPatch = false; }
}
function setChordSound(id) { chordSound = (id === 'same' || id === 'bright' || CHORD_SOUNDS[id]) ? id : 'same'; }
function setChordStep(sec) { chordStepSec = Math.max(0, Number(sec) || 0); }

function createVoice(note, vel, prevNote, now, level = 1) {
  return asChord(level, () => createVoiceRaw(note, vel, prevNote, now, level));
}
function createVoiceRaw(note, vel, prevNote, now, level = 1) {
  const useKS = patch.osc1Wave === 'pluck' && ksReady;
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  setOscWave(osc1, 'osc1');
  setOscWave(osc2, 'osc2');
  const x1 = makeExtras('osc1'), x2 = makeExtras('osc2');

  const f1 = osc1Freq(note);
  const f2 = osc2Freq(note);

  const ne = noteExpr.get(srcOf(level) + note);
  const bendCents = totalBendCents() + (ne ? ne.bend : 0);
  const set = (main, extras, which, f, fPrev) => {
    allOscs(main, extras).forEach((o, i) => {
      if (fPrev) {
        o.frequency.setValueAtTime(Math.max(10, fPrev), now);
        o.frequency.exponentialRampToValueAtTime(f, now + patch.glide);
      } else o.frequency.setValueAtTime(f, now);
      o.detune.setValueAtTime(patch[which + 'Detune'] + bendCents + (i ? extras[i - 1].off : 0), now);
      lfoPitchGain.connect(o.detune);
    });
  };
  const glide = prevNote !== null && patch.glide > 0.002;
  set(osc1, x1, 'osc1', f1, glide ? osc1Freq(prevNote) : 0);
  set(osc2, x2, 'osc2', f2, glide ? osc2Freq(prevNote) : 0);

  const fmGain = ctx.createGain();
  fmGain.gain.setValueAtTime(fmDepthHz(note), now);
  osc2.connect(fmGain);
  fmGain.connect(osc1.frequency);
  { const fmLfo = ctx.createGain(); fmLfo.gain.value = Math.max(1, fmDepthHz(note)) * 0.8; lfoFmGain.connect(fmLfo); fmLfo.connect(fmGain.gain); fmGain._lfo = fmLfo; }

  const sfMode = SS.SoundFont ? SS.SoundFont.getMode() : 'synth';
  // Mute the oscillators only when a bank/samples is loaded to take over (otherwise the synth would go silent)
  const muteOscs = (sfMode === 'sf2' || sfMode === 'samples') && SS.SoundFont.hasSound();

  const g1 = ctx.createGain(); g1.gain.value = (useKS || muteOscs) ? 0 : patch.osc1Level * 0.35;
  const g2 = ctx.createGain(); g2.gain.value = muteOscs ? 0 : patch.osc2Level * 0.35;
  const gNoise = ctx.createGain(); gNoise.gain.value = muteOscs ? 0 : patch.noiseLevel * 0.25;

  // Phase 2 hook: SoundFont, Multi-Sample & KS sources connect to sourceOut
  const sourceOut = ctx.createGain();
  osc1.connect(g1); g1.connect(sourceOut);
  osc2.connect(g2); g2.connect(sourceOut);
  for (const x of x1) { const gx = ctx.createGain(); gx.gain.value = 0.5; x.osc.connect(gx); gx.connect(g1); x.gx = gx; }
  for (const x of x2) { const gx = ctx.createGain(); gx.gain.value = 0.5; x.osc.connect(gx); gx.connect(g2); x.gx = gx; }
  noiseSource.connect(gNoise); gNoise.connect(sourceOut);

  const effNote = note + transposeOffset();
  const sfTriggered = SS.SoundFont ? SS.SoundFont.triggerZonesForVoice(ctx, sourceOut, effNote, vel, patch, bendCents, now) : null;

  let ksNode = null, gKS = null;
  if (useKS) {
    ksNode = new AudioWorkletNode(ctx, 'ks-string');
    const ksFreq = f1 * Math.pow(2, (patch.osc1Detune + bendCents) / 1200);
    ksNode.parameters.get('frequency').setValueAtTime(ksFreq, now);
    const damp = 0.985 + Math.min(1, patch.filterCutoff / 12000) * 0.0135;
    ksNode.parameters.get('damping').setValueAtTime(damp, now);
    const pluck = () => { try { ksNode.port.postMessage({ cmd: 'pluck', freq: ksFreq }); } catch (e) {} };
    if (now > ctx.currentTime + 0.01) setTimeout(pluck, (now - ctx.currentTime) * 1000); else pluck();
    gKS = ctx.createGain(); gKS.gain.value = patch.osc1Level * 0.55;
    ksNode.connect(gKS); gKS.connect(sourceOut);
  }

  const filter = ctx.createBiquadFilter();
  filter.type = patch.filterType;
  filter.Q.value = patch.filterRes;
  lfoFilterGain.connect(filter.frequency);
  const filter2 = ctx.createBiquadFilter();   // second stage, used only for the 24 dB slope
  filter2.type = patch.filterType;
  filter2.Q.value = patch.filterRes * 0.5;
  lfoFilterGain.connect(filter2.frequency);

  const amp = ctx.createGain();
  amp.gain.value = 0.0001;   // set the intrinsic value too: until the first render, .value would still read 1
  amp.gain.setValueAtTime(0.0001, now);

  sourceOut.connect(filter);
  const expG = ctx.createGain();   // per-note volume (bars' Y-axis volume), then the shared voice bus
  expG.gain.value = ne ? ne.vol : 1;
  const panner = ctx.createStereoPanner();   // per-note pan (bars' Y-axis pan)
  panner.pan.value = ne && ne.pan ? ne.pan : 0;
  amp.connect(expG); expG.connect(panner); panner.connect(voiceBus);

  const voice = {
    note, vel, level, fresh: true, started: now, releasing: false, dead: false, stopTimer: 0,
    osc1, osc2, x1, x2, fmGain, g1, g2, gNoise, ksNode, gKS, sfTriggered, sourceOut, filter, filter2, amp,
    expG, panner, exprHz: ne ? ne.hz : 0, bend: ne ? ne.bend : 0
  };
  routeFilter(voice);

  triggerEnvelopes(voice, vel, now);
  osc1.start(now);
  osc2.start(now);
  for (const x of x1) x.osc.start(now);
  for (const x of x2) x.osc.start(now);
  return voice;
}

function triggerEnvelopes(v, vel, now) {
  return asChord(v.level, () => triggerEnvelopesRaw(v, vel, now));
}
function triggerEnvelopesRaw(v, vel, now) {
  const effVel = patch.velEnabled ? vel : 1.0;
  const ampScale = patch.velEnabled ? ((1 - patch.dynVolume) + patch.dynVolume * effVel) : 1.0;
  const effAmpA = patch.velEnabled
    ? Math.max(0.005, Math.min(5, patch.ampA * (1 + patch.dynAttack * (1 - effVel * 1.5))))
    : Math.max(0.005, patch.ampA);
  const peakAmp = Math.max(0.0001, ampScale * (v.level || 1));
  const susAmp = Math.max(0.0001, peakAmp * patch.ampS);

  v.amp.gain.cancelScheduledValues(now);
  v.amp.gain.setValueAtTime(v.fresh ? 0.0001 : Math.max(0.0001, v.amp.gain.value), now);
  v.fresh = false;
  v.amp.gain.linearRampToValueAtTime(peakAmp, now + effAmpA);
  v.amp.gain.exponentialRampToValueAtTime(susAmp, now + effAmpA + Math.max(0.005, patch.ampD));

  const velFilterBoost = patch.velEnabled ? (patch.dynFilter * effVel * 4800) : 0;
  v.velBoost = velFilterBoost;
  const baseCut = Math.max(40, Math.min(18000, patch.filterCutoff + velFilterBoost + exprHzOf(v)));
  // The envelope moves the cutoff in octaves (up to 5 at full Env), so it scales with the Cutoff dial instead of swamping it
  const peakCut = Math.max(40, Math.min(19000, baseCut * Math.pow(2, patch.filterEnv * 5)));
  const susCut = Math.max(40, Math.min(19000, baseCut * Math.pow(2, patch.filterEnv * 5 * patch.fltS)));

  for (const f of fl(v)) f.frequency.cancelScheduledValues(now);
  for (const f of fl(v)) f.frequency.setValueAtTime(baseCut, now);
  for (const f of fl(v)) f.frequency.linearRampToValueAtTime(peakCut, now + Math.max(0.005, patch.fltA));
  for (const f of fl(v)) f.frequency.exponentialRampToValueAtTime(susCut, now + Math.max(0.005, patch.fltA) + Math.max(0.005, patch.fltD));
}

// Where a held voice's filter rests once its envelope reaches sustain
function heldCutoff(v) {
  return asChord(v.level, () => heldCutoffRaw(v));
}
function heldCutoffRaw(v) {
  const base = Math.max(40, Math.min(18000, patch.filterCutoff + (v.velBoost || 0) + exprHzOf(v)));
  return Math.max(40, Math.min(19000, base * Math.pow(2, patch.filterEnv * 5 * patch.fltS)));
}

function cleanupVoice(v) {
  if (v.dead) return;
  v.dead = true;
  clearTimeout(v.stopTimer);
  try { lfoPitchGain.disconnect(v.osc1.detune); } catch (e) {}
  try { lfoPitchGain.disconnect(v.osc2.detune); } catch (e) {}
  for (const x of v.x1.concat(v.x2)) { try { lfoPitchGain.disconnect(x.osc.detune); x.osc.stop(); x.gx.disconnect(); } catch (e) {} }
  try { lfoFilterGain.disconnect(v.filter.frequency); lfoFilterGain.disconnect(v.filter2.frequency); } catch (e) {}
  try { if (v.fmGain._lfo) { lfoFmGain.disconnect(v.fmGain._lfo); v.fmGain._lfo.disconnect(); } } catch (e) {}
  try { noiseSource.disconnect(v.gNoise); } catch (e) {}
  try { v.osc1.stop(); v.osc2.stop(); } catch (e) {}
  try { if (v.ksNode) { v.ksNode.port.postMessage({ cmd: 'stop' }); v.ksNode.disconnect(); } } catch (e) {}
  try { if (v.sfTriggered && SS.SoundFont) SS.SoundFont.stopTriggered(v.sfTriggered); } catch (e) {}
  try { if (v.expG) v.expG.disconnect(); if (v.panner) v.panner.disconnect(); } catch (e) {}
  try { v.fmGain.disconnect(); v.amp.disconnect(); v.filter.disconnect(); v.filter2.disconnect(); v.sourceOut.disconnect(); } catch (e) {}
  const ix = voices.indexOf(v);
  if (ix >= 0) voices.splice(ix, 1);
}

function releaseVoice(v, fast, when) {
  if (!v || v.dead) return;
  return asChord(v.level, () => releaseVoiceRaw(v, fast, when));
}
function releaseVoiceRaw(v, fast, when) {
  const cur = ctx.currentTime;
  const now = Math.max(cur, when || 0);
  const future = now > cur + 0.002 && !!v.amp.gain.cancelAndHoldAtTime;
  const rel = fast ? 0.008 : Math.max(0.008, patch.ampR);
  const fRel = fast ? 0.008 : Math.max(0.008, patch.fltR);
  v.releasing = true;
  if (v.sfTriggered && SS.SoundFont) SS.SoundFont.releaseTriggered(v.sfTriggered);

  // For a release scheduled in the future, hold the value the envelope will have at that moment
  if (future) {
    v.amp.gain.cancelAndHoldAtTime(now);
    for (const f of fl(v)) f.frequency.cancelAndHoldAtTime(now);
  } else {
    v.amp.gain.cancelScheduledValues(now);
    v.amp.gain.setValueAtTime(Math.max(0.0001, v.amp.gain.value), now);
    for (const f of fl(v)) f.frequency.cancelScheduledValues(now);
    { const cv = Math.max(40, v.filter.frequency.value); for (const f of fl(v)) f.frequency.setValueAtTime(cv, now); }
  }
  v.amp.gain.exponentialRampToValueAtTime(0.0001, now + rel);

  const baseCut = Math.max(40, Math.min(18000, patch.filterCutoff));
  for (const f of fl(v)) f.frequency.exponentialRampToValueAtTime(baseCut, now + fRel);

  clearTimeout(v.stopTimer);
  v.stopTimer = setTimeout(() => cleanupVoice(v), Math.ceil((now - cur + rel + 0.05) * 1000));
}

function stealVoiceIfNeeded() {
  while (voices.length >= maxVoices) {
    const rel = voices.find(v => v.releasing);
    // Chord-pad notes are the first to go, so melody notes (the side bar) are never cut short by a chord
    const victim = rel || voices.find(v => v.level !== 1) || voices[0];
    if (!victim) break;
    // Fade the victim out instead of cutting it off: a sustained sound stopped mid-tone clicks
    if (!victim.releasing) releaseVoice(victim, true);
    const ix = voices.indexOf(victim);
    if (ix >= 0) voices.splice(ix, 1);
  }
}

let lastMonoNote = null;

function retuneVoice(v, note, now) {
  const f1 = osc1Freq(note);
  const f2 = osc2Freq(note);
  v.note = note;
  v.fmGain.gain.setTargetAtTime(fmDepthHz(note), now, 0.015);
  const bendCents = vBend(v);
  if (v.sfTriggered && SS.SoundFont) {
    SS.SoundFont.retuneTriggered(v.sfTriggered, note + transposeOffset(), bendCents, now);
  }
  if (v.ksNode) {
    const ksFreq = f1 * Math.pow(2, (patch.osc1Detune + bendCents) / 1200);
    v.ksNode.parameters.get('frequency').setTargetAtTime(ksFreq, now, Math.max(0.005, patch.glide * 0.3));
    if (!patch.legato) v.ksNode.port.postMessage({ cmd: 'pluck', freq: ksFreq });
  }
  for (const [list, f] of [[allOscs(v.osc1, v.x1), f1], [allOscs(v.osc2, v.x2), f2]]) {
    for (const o of list) {
      if (patch.glide > 0.002) {
        o.frequency.cancelScheduledValues(now);
        o.frequency.setValueAtTime(Math.max(10, o.frequency.value), now);
        o.frequency.exponentialRampToValueAtTime(f, now + patch.glide);
      } else o.frequency.setValueAtTime(f, now);
    }
  }
}

// 'when' (optional) is an AudioContext time, so callers can schedule notes ahead for steady rhythm
// A chord-pad note and a melody note on the same pitch are separate voices, so one never cuts off the other
const srcOf = level => (level !== 1 ? 'c' : 'm');

// Notes played while the audio engine is still waking up are held here and played as soon as it runs
let pendingNotes = [];
function flushPending() {
  const list = pendingNotes; pendingNotes = [];
  for (const p of list) {
    noteOn(p.note, p.vel, undefined, p.level);
    if (p.off) noteOff(p.note, ctx.currentTime + 0.18, p.src);
  }
}
// Safari applies events scheduled for "now" a moment late, which can jump a ramp; start notes a hair ahead there
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const START_AHEAD = IOS ? 0.012 : 0;

function noteOn(note, velocity = 0.8, when, level = 1) {
  ensureContext();   // also wakes the effects
  if (ctx.state !== 'running' && !when) {
    pendingNotes.push({ note, vel: velocity, level, src: srcOf(level), off: false });
    ctx.resume().then(flushPending).catch(() => {});
    return;
  }
  const t = Math.max(ctx.currentTime + START_AHEAD, when || 0);
  const vel = Math.max(0.01, Math.min(1, velocity));
  if (SS.Recorder) SS.Recorder.logMidi(0x90, note, Math.max(1, Math.round(vel * 127)), t - ctx.currentTime);
  const src = srcOf(level);
  sustainedNotes.delete(src + note);
  restartLfoFade(t);

  if (patch.voiceMode === 'mono') {
    heldNotes = heldNotes.filter(h => h.note !== note);
    heldNotes.push({ note, vel, level });
    const existing = voices.find(v => !v.releasing && !v.dead);
    if (existing) {
      retuneVoice(existing, note, t);
      existing.level = level;
      if (!patch.legato) triggerEnvelopes(existing, vel, t);
      lastMonoNote = note;
      return;
    }
    const prev = lastMonoNote;
    lastMonoNote = note;
    voices.push(createVoice(note, vel, prev, t, level));
    return;
  }

  for (const v of voices.filter(v => v.note === note && !v.releasing && srcOf(v.level) === src)) {
    releaseVoice(v, true, t);
  }
  stealVoiceIfNeeded();
  const prev = patch.glide > 0.002 && voices.length ? voices[voices.length - 1].note : null;
  voices.push(createVoice(note, vel, prev, t, level));
}

function noteOff(note, when, src = 'm') {
  const pend = pendingNotes.find(p => p.note === note && p.src === src && !p.off);
  if (pend) { pend.off = true; return; }
  if (!ctx) { if (SS.Recorder) SS.Recorder.logMidi(0x80, note, 0); return; }
  const t = Math.max(ctx.currentTime, when || 0);
  if (SS.Recorder) SS.Recorder.logMidi(0x80, note, 0, t - ctx.currentTime);
  if (sustainOn) { sustainedNotes.add(src + note); return; }
  noteExpr.delete(src + note);
  if (patch.voiceMode === 'mono') {
    heldNotes = heldNotes.filter(h => h.note !== note);
    const active = voices.find(v => !v.releasing && !v.dead);
    if (!active) return;
    if (heldNotes.length > 0) {
      const top = heldNotes[heldNotes.length - 1];
      retuneVoice(active, top.note, t);
      if (!patch.legato) triggerEnvelopes(active, top.vel, t);
      lastMonoNote = top.note;
    } else {
      releaseVoice(active, false, t);
    }
    return;
  }
  for (const v of voices.filter(v => v.note === note && !v.releasing && srcOf(v.level) === src)) {
    releaseVoice(v, false, t);
  }
}

function setSustain(on, when) {
  sustainOn = !!on;
  if (SS.Recorder) SS.Recorder.logMidi(0xB0, 64, sustainOn ? 127 : 0, ctx ? Math.max(0, (when || 0) - ctx.currentTime) : 0);
  if (!sustainOn && sustainedNotes.size) {
    const toRelease = [...sustainedNotes];
    sustainedNotes.clear();
    for (const k of toRelease) noteOff(Number(k.slice(1)), when, k[0]);
  }
}

function setPitchBend(norm) {
  pitchBendNorm = Math.max(-1, Math.min(1, norm));
  if (SS.Recorder) { const v = Math.max(0, Math.min(16383, Math.round((pitchBendNorm + 1) * 8192))); SS.Recorder.logMidi(0xE0, v & 0x7f, (v >> 7) & 0x7f); }
  if (!ctx) return;
  const now = ctx.currentTime, bendCents = totalBendCents();
  for (const v of voices) {
    const bendCents = vBend(v);
    setDet(v, 1, bendCents, now, 0.01);
    setDet(v, 2, bendCents, now, 0.01);
    if (v.sfTriggered && SS.SoundFont) {
      SS.SoundFont.retuneTriggered(v.sfTriggered, v.note + transposeOffset(), bendCents, now);
    }
    if (v.ksNode) {
      const ksFreq = osc1Freq(v.note) * Math.pow(2, (patch.osc1Detune + bendCents) / 1200);
      v.ksNode.parameters.get('frequency').setTargetAtTime(ksFreq, now, 0.01);
    }
  }
}

function setModWheel(norm) { modWheelNorm = Math.max(0, Math.min(1, norm)); if (SS.Recorder) SS.Recorder.logMidi(0xB0, 1, Math.round(modWheelNorm * 127)); updateLFO(); }
function setMaxVoices(n) { maxVoices = Math.max(4, Math.min(32, parseInt(n, 10) || 16)); }
function setBendRange(semi) { bendRange = Math.max(1, Math.min(24, parseInt(semi, 10) || 2)); setPitchBend(pitchBendNorm); }

function retuneAllVoices() {
  if (!ctx) return;
  const now = ctx.currentTime, bendCents = totalBendCents();
  for (const v of voices) {
    const bendCents = vBend(v);
    setDet(v, 1, bendCents, now, 0.01);
    setDet(v, 2, bendCents, now, 0.01);
    setFreqTarget(v, 1, osc1Freq(v.note), now, 0.01);
    setFreqTarget(v, 2, osc2Freq(v.note), now, 0.01);
    v.fmGain.gain.setTargetAtTime(fmDepthHz(v.note), now, 0.015);
    if (v.sfTriggered && SS.SoundFont) {
      SS.SoundFont.retuneTriggered(v.sfTriggered, v.note + transposeOffset(), bendCents, now);
    }
    if (v.ksNode) {
      const ksFreq = osc1Freq(v.note) * Math.pow(2, (patch.osc1Detune + bendCents) / 1200);
      v.ksNode.parameters.get('frequency').setTargetAtTime(ksFreq, now, 0.01);
    }
  }
}

function setParam(key, val) {
  patch[key] = val;
  if (!ctx) return;
  const now = ctx.currentTime;

  if (key.startsWith('fx') || key === 'masterVol' || key === 'masterPan') { SS.FX.setParam(key, val); return; }
  if (key === 'osc1Custom' || key === 'osc2Custom') {
    rebuildWaveCache();
    const which = key === 'osc1Custom' ? 'osc1' : 'osc2';
    for (const v of voices) setOscWave(v[which], which);
    return;
  }
  if (key === 'osc1Wave' || key === 'osc2Wave') {
    const which = key === 'osc1Wave' ? 'osc1' : 'osc2';
    for (const v of voices) {
      setOscWave(v[which], which);
      const w = which === 'osc1' ? 1 : 2;
      for (const x of v['x' + w]) x.gx.gain.setTargetAtTime(patch[which + 'Wave'] === 'supersaw' ? 0.5 : 0, now, 0.01);
    }
    return;
  }
  if (key === 'osc1Octave' || key === 'osc2Octave' || key === 'osc2FM' || key === 'osc2FMRatio' || key === 'transposeOct' || key === 'transposeSemi') {
    retuneAllVoices();
    return;
  }
  if (key === 'osc1Detune' || key === 'osc2Detune') {
    const bendCents = totalBendCents();
    for (const v of voices) {
      const bendCents = vBend(v);
      setDet(v, 1, bendCents, now, 0.01);
      setDet(v, 2, bendCents, now, 0.01);
    }
    return;
  }
  if (key === 'osc1Level' || key === 'osc2Level') {
    for (const v of voices) {
      if (v.gKS) v.gKS.gain.setTargetAtTime(patch.osc1Level * 0.55, now, 0.015);
      else v.g1.gain.setTargetAtTime(patch.osc1Level * 0.35, now, 0.015);
      v.g2.gain.setTargetAtTime(patch.osc2Level * 0.35, now, 0.015);
    }
    return;
  }
  if (key === 'noiseLevel') {
    for (const v of voices) v.gNoise.gain.setTargetAtTime(patch.noiseLevel * 0.25, now, 0.015);
    return;
  }
  if (key === 'filterType') { for (const v of voices) { v.filter.type = val; v.filter2.type = val; } return; }
  if (key === 'filterSlope') { for (const v of voices) routeFilter(v); return; }
  if (key === 'filterCutoff') {
    const damp = 0.985 + Math.min(1, val / 12000) * 0.0135;
    for (const v of voices) {
      for (const f of fl(v)) f.frequency.setTargetAtTime(v.releasing ? Math.max(40, Math.min(18000, val)) : heldCutoff(v), now, 0.02);
      if (v.ksNode) v.ksNode.parameters.get('damping').setTargetAtTime(damp, now, 0.02);
    }
    return;
  }
  if (key === 'filterRes') { for (const v of voices) { v.filter.Q.setTargetAtTime(val, now, 0.02); v.filter2.Q.setTargetAtTime(val * 0.5, now, 0.02); } return; }
  if (key.startsWith('lfo')) { updateLFO(); return; }
  if (key === 'voiceMode' && val === 'mono' && voices.length > 1) {
    for (let i = 0; i < voices.length - 1; i++) releaseVoice(voices[i], true);
  }
}

function applyPatch(newPatch) {
  patch = SS.Presets.sanitizePatch(newPatch);
  if (!ctx) return;
  rebuildWaveCache();
  updateLFO();
  SS.FX.applyPatch(patch);
  const now = ctx.currentTime;
  for (const v of voices) {
    setOscWave(v.osc1, 'osc1');
    setOscWave(v.osc2, 'osc2');
    for (const x of v.x1) x.gx.gain.setTargetAtTime(patch.osc1Wave === 'supersaw' ? 0.5 : 0, now, 0.02);
    for (const x of v.x2) x.gx.gain.setTargetAtTime(patch.osc2Wave === 'supersaw' ? 0.5 : 0, now, 0.02);
    if (v.gKS) v.gKS.gain.setTargetAtTime(patch.osc1Level * 0.55, now, 0.02);
    else v.g1.gain.setTargetAtTime(patch.osc1Level * 0.35, now, 0.02);
    v.g2.gain.setTargetAtTime(patch.osc2Level * 0.35, now, 0.02);
    v.gNoise.gain.setTargetAtTime(patch.noiseLevel * 0.25, now, 0.02);
    v.filter.type = patch.filterType; v.filter2.type = patch.filterType;
    routeFilter(v);
    for (const f of fl(v)) f.frequency.setTargetAtTime(v.releasing ? patch.filterCutoff : heldCutoff(v), now, 0.02);
    v.filter.Q.setTargetAtTime(patch.filterRes, now, 0.02);
    v.filter2.Q.setTargetAtTime(patch.filterRes * 0.5, now, 0.02);
  }
  retuneAllVoices();
  if (patch.voiceMode === 'mono') {
    const live = voices.filter(v => !v.releasing);
    for (let i = 0; i < live.length - 1; i++) releaseVoice(live[i], true);
  }
}

function panic() {
  sustainOn = false;
  sustainedNotes.clear();
  heldNotes = [];
  lastMonoNote = null;
  if (!ctx) return;
  for (const v of [...voices]) releaseVoice(v, true);
}

function previewWave(real, imag) {
  ensureContext();
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const wave = ctx.createPeriodicWave(new Float32Array(real), new Float32Array(imag));
  osc.setPeriodicWave(wave);
  osc.frequency.setValueAtTime(261.63, now);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(0.32, now + 0.015);
  g.gain.setValueAtTime(0.32, now + 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
  osc.connect(g);
  g.connect(SS.FX.getMasterNode());
  osc.start(now);
  osc.stop(now + 0.68);
}


// With hold=true the bend goes back to zero only after the notes still fading out have finished,
// so releasing a slid or bent note doesn't make it jump back to its starting pitch for an instant
let bendResetTimer = 0;
// Per-note expression. o may hold hz (filter offset), vol (volume scale 0..) and bend (cents); missing fields keep their value.
function setNoteExpr(note, o, src = 'm') {
  const key = src + note;
  const e = noteExpr.get(key) || { hz: 0, vol: 1, bend: 0, pan: 0 };
  if (o.hz !== undefined) e.hz = o.hz;
  if (o.vol !== undefined) e.vol = o.vol;
  if (o.bend !== undefined) e.bend = o.bend;
  if (o.pan !== undefined) e.pan = o.pan;
  noteExpr.set(key, e);
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const v of voices) {
    if (v.note !== note || v.releasing || v.dead || srcOf(v.level) !== src) continue;
    if (o.pan !== undefined && v.panner) v.panner.pan.setTargetAtTime(e.pan, now, 0.015);
    if (o.hz !== undefined || o.vol !== undefined) {
      v.exprHz = e.hz;
      for (const f of fl(v)) f.frequency.setTargetAtTime(heldCutoff(v), now, 0.015);
      if (v.expG) v.expG.gain.setTargetAtTime(e.vol, now, 0.015);
    }
    if (o.bend !== undefined) {
      v.bend = e.bend;
      const bc = vBend(v);
      setDet(v, 1, bc, now, 0.008);
      setDet(v, 2, bc, now, 0.008);
      if (v.sfTriggered && SS.SoundFont) SS.SoundFont.retuneTriggered(v.sfTriggered, v.note + transposeOffset(), bc, now);
      if (v.ksNode) v.ksNode.parameters.get('frequency').setTargetAtTime(osc1Freq(v.note) * Math.pow(2, (patch.osc1Detune + bc) / 1200), now, 0.008);
    }
  }
}
function setNoteBend(note, cents, src = 'm') { setNoteExpr(note, { bend: cents }, src); }

function setContinuousBend(cents, hold) {
  clearTimeout(bendResetTimer); bendResetTimer = 0;
  if (hold && continuousCents !== 0 && voices.some(v => v.releasing && !v.dead)) {
    bendResetTimer = setTimeout(() => { bendResetTimer = 0; setContinuousBend(0); }, Math.max(60, patch.ampR * 1000 + 80));
    return;
  }
  continuousCents = Math.max(-4800, Math.min(4800, Number(cents) || 0));
  if (!ctx) return;
  const now = ctx.currentTime, bendCents = totalBendCents();
  for (const v of voices) {
    const bendCents = vBend(v);
    setDet(v, 1, bendCents, now, 0.008);
    setDet(v, 2, bendCents, now, 0.008);
    if (v.sfTriggered && SS.SoundFont) {
      SS.SoundFont.retuneTriggered(v.sfTriggered, v.note + transposeOffset(), bendCents, now);
    }
    if (v.ksNode) {
      const ksFreq = osc1Freq(v.note) * Math.pow(2, (patch.osc1Detune + bendCents) / 1200);
      v.ksNode.parameters.get('frequency').setTargetAtTime(ksFreq, now, 0.008);
    }
  }
}

function setExpression(norm, span = 4200) {
  const t = Math.max(0, Math.min(1, Number(norm) || 0));
  exprBoostHz = (t - 0.5) * span;
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const v of voices) {
    if (!v.releasing) for (const f of fl(v)) f.frequency.setTargetAtTime(heldCutoff(v), now, 0.015);
  }
}


function updateExprBus(percussive = false) {
  if (!ctx || !exprBus) return;
  const now = ctx.currentTime;
  const target = toucheActive ? (toucheLevel * 1.35) : exprVolScale;
  exprBus.gain.cancelScheduledValues(now);
  if (percussive && toucheActive && toucheLevel > 0.05) {
    // Crisp percussive strike: 2ms snap with subtle transient bite, then settle to held Touche level
    exprBus.gain.setValueAtTime(Math.max(0.0001, exprBus.gain.value), now);
    exprBus.gain.linearRampToValueAtTime(Math.min(1.8, target * 1.28), now + 0.002);
    exprBus.gain.exponentialRampToValueAtTime(Math.max(0.0001, target), now + 0.045);
    // Also bypass slow amp attack on currently held voices so percussive Touche strikes speak instantaneously
    for (const v of voices) {
      if (!v.releasing) {
        v.amp.gain.cancelScheduledValues(now);
        v.amp.gain.setValueAtTime(Math.max(0.0001, v.amp.gain.value), now);
        v.amp.gain.linearRampToValueAtTime(1.0, now + 0.002);
        v.amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, patch.ampS), now + Math.max(0.02, patch.ampD));
      }
    }
  } else {
    exprBus.gain.setTargetAtTime(target, now, toucheActive ? 0.004 : 0.012);
  }
}

function setExprVolume(norm) {
  if (norm === null || norm === undefined) {
    exprVolScale = 1.0;
  } else {
    const t = Math.max(0, Math.min(1, Number(norm) || 0));
    exprVolScale = 0.12 + t * 1.25;
  }
  updateExprBus(false);
}

function setToucheGate(on) {
  toucheActive = !!on;
  if (!toucheActive) toucheLevel = 0;
  updateExprBus(false);
}

function setTouche(level, percussive = false) {
  toucheLevel = Math.max(0, Math.min(1, Number(level) || 0));
  updateExprBus(percussive);
}

function setYVibrato(norm) {
  yVibratoNorm = Math.max(0, Math.min(1, Number(norm) || 0));
  updateLFO();
}

SS.Engine = {
  init: ensureContext,
  _idle: () => ({ voices: voices.length, pending: pendingNotes.length, since: performance.now() - lastSound, hidden: document.hidden }),
  setContinuousBend, setNoteExpr, setNoteBend, setExpression, setExprVolume, setToucheGate, setTouche, setYVibrato,
  getContext: () => ctx,
  noteOn, noteOff, setSustain, setPitchBend, setModWheel,
  setMaxVoices, setBendRange,
  applyPatch, setParam, panic, previewWave, setChordSound, setChordStep
};
})();
