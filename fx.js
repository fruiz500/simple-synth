/* Simple Synth — fx.js (with Mono-Compatible Stereo Widener)
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});

let ctx = null;
let nodes = null;
let curModType = 'off';
let curModRate = 0.8;
let curModAmt = 0.5;
let curMod2Type = 'off';
let curMod2Rate = 0.8;
let curMod2Amt = 0.5;
let curRevType = 'hall';
let curRevTime = 2.2;
let revTimer = 0;

// Set an audio parameter only when its value really changes, so moving a slider doesn't pile up
// dozens of automation events on parameters that are not changing
function st(param, v, now, tc) {
  if (param._v === v) return;
  param._v = v;
  param.setTargetAtTime(v, now, tc);
}
// Connect a branch only while it is in use. A branch that leads nowhere is not processed at all,
// so effects that are off cost nothing. Turning off waits a moment, until the branch has faded out.
function link(from, to, on) {
  const L = from._links || (from._links = new Map());
  let e = L.get(to); if (!e) { e = { on: false, t: 0 }; L.set(to, e); }
  if (on) {
    clearTimeout(e.t); e.t = 0;
    if (!e.on) { from.connect(to); e.on = true; }
  } else if (e.on && !e.t) {
    e.t = setTimeout(() => { e.t = 0; if (e.on) { try { from.disconnect(to); } catch (err) {} e.on = false; } }, 300);
  }
}

// Effect tails (reverb, delay, width, amp) are also disconnected while the synth has been silent for a while:
// a reverb busily processing silence is the biggest idle cost. They reconnect at once when a note starts.
let asleep = false;
const wants = new Map();
function wlink(from, to, on) { wants.set(from, { to, on }); link(from, to, on && !asleep); }
function setAsleep(v) {
  v = !!v; if (v === asleep) return;
  asleep = v;
  for (const [from, w] of wants) link(from, w.to, w.on && !v);
}

function makeDriveCurve(amount) {
  const n = 1024, curve = new Float32Array(n);
  const k = 1 + amount * 18;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

function makeReverbIR(audioCtx, type, duration) {
  const sr = audioCtx.sampleRate;
  const dur = Math.max(0.25, Math.min(10.5, Number(duration) || 2.2));
  const len = Math.floor(sr * dur);
  const buf = audioCtx.createBuffer(2, len, sr);

  const cfg = {
    room:      { pre: 0.006, decayPow: 3.4, alphaStart: 0.45, alphaEnd: 0.05, gain: 0.65, swell: 0.005 },
    hall:      { pre: 0.022, decayPow: 2.7, alphaStart: 0.36, alphaEnd: 0.05, gain: 0.62, swell: 0.025 },
    plate:     { pre: 0.003, decayPow: 2.2, alphaStart: 0.85, alphaEnd: 0.30, gain: 0.55, swell: 0.004 },
    cathedral: { pre: 0.048, decayPow: 2.0, alphaStart: 0.28, alphaEnd: 0.03, gain: 0.68, swell: 0.080 }
  }[type] || { pre: 0.022, decayPow: 2.7, alphaStart: 0.36, alphaEnd: 0.05, gain: 0.62, swell: 0.025 };

  const preSamples = Math.min(Math.floor(len * 0.2), Math.floor(sr * cfg.pre));
  const swellSamples = Math.max(1, Math.floor(sr * cfg.swell));

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    const chOffset = ch === 1 ? Math.floor(sr * 0.003) : 0;
    for (let i = 0; i < len; i++) {
      if (i < preSamples + chOffset) { data[i] = 0; continue; }
      const j = i - (preSamples + chOffset);
      const t = j / Math.max(1, len - preSamples);
      const env = Math.pow(1 - t, cfg.decayPow) * Math.min(1, j / swellSamples);
      const white = Math.random() * 2 - 1;
      const alpha = cfg.alphaStart * (1 - t) + cfg.alphaEnd * t;
      lp += alpha * (white - lp);
      data[i] = lp * env * cfg.gain;
    }
  }
  return buf;
}

function scheduleReverbRebuild(immediate) {
  if (!nodes || !ctx) return;
  clearTimeout(revTimer);
  const run = () => {
    if (!nodes || !ctx) return;
    try { nodes.revConv.buffer = makeReverbIR(ctx, curRevType, curRevTime); } catch (e) {}
  };
  if (immediate) run();
  else revTimer = setTimeout(run, 120);
}

// One modulation-effects unit (chorus, phaser, flanger, rotary, ring modulator). Two of them are chained.
function makeModUnit(input) {
  const modOut = ctx.createGain();
  const modBypass = ctx.createGain();
  input.connect(modBypass);

  // 1) Chorus
  const chDry = ctx.createGain();
  const chWetL = ctx.createGain(), chWetR = ctx.createGain();
  const chDelL = ctx.createDelay(0.06), chDelR = ctx.createDelay(0.06);
  chDelL.delayTime.value = 0.017; chDelR.delayTime.value = 0.023;
  const chLfo = ctx.createOscillator(); chLfo.type = 'sine'; chLfo.frequency.value = 0.8;
  const chDepthL = ctx.createGain(), chDepthR = ctx.createGain();
  chDepthL.gain.value = 0.004; chDepthR.gain.value = -0.004;
  chLfo.connect(chDepthL); chDepthL.connect(chDelL.delayTime);
  chLfo.connect(chDepthR); chDepthR.connect(chDelR.delayTime);
  chLfo.start();
  const chMerger = ctx.createChannelMerger(2);
  const chBus = ctx.createGain(); chBus.gain.value = 0;
  input.connect(chDry); chDry.connect(chBus);
  input.connect(chDelL); chDelL.connect(chWetL); chWetL.connect(chMerger, 0, 0);
  input.connect(chDelR); chDelR.connect(chWetR); chWetR.connect(chMerger, 0, 1);
  chMerger.connect(chBus);

  // 2) Phaser
  const phDry = ctx.createGain(), phWet = ctx.createGain(), phFb = ctx.createGain();
  phFb.gain.value = 0.45;
  const phStages = [];
  for (let i = 0; i < 4; i++) {
    const f = ctx.createBiquadFilter();
    f.type = 'allpass'; f.frequency.value = 800; f.Q.value = 0.7;
    phStages.push(f);
  }
  const phLfo = ctx.createOscillator(); phLfo.type = 'sine'; phLfo.frequency.value = 0.8;
  const phDepth = ctx.createGain(); phDepth.gain.value = 600;
  phLfo.connect(phDepth);
  for (const st of phStages) phDepth.connect(st.frequency);
  phLfo.start();
  const phBus = ctx.createGain(); phBus.gain.value = 0;
  input.connect(phDry); phDry.connect(phBus);
  input.connect(phStages[0]);
  phStages[0].connect(phStages[1]); phStages[1].connect(phStages[2]); phStages[2].connect(phStages[3]);
  phStages[3].connect(phFb); phFb.connect(phStages[0]);
  phStages[3].connect(phWet); phWet.connect(phBus);

  // 3) Flanger
  const flDry = ctx.createGain(), flWet = ctx.createGain(), flFb = ctx.createGain();
  flFb.gain.value = 0.55;
  const flDel = ctx.createDelay(0.02); flDel.delayTime.value = 0.0035;
  const flLfo = ctx.createOscillator(); flLfo.type = 'sine'; flLfo.frequency.value = 0.5;
  const flDepth = ctx.createGain(); flDepth.gain.value = 0.0022;
  flLfo.connect(flDepth); flDepth.connect(flDel.delayTime);
  flLfo.start();
  const flBus = ctx.createGain(); flBus.gain.value = 0;
  input.connect(flDry); flDry.connect(flBus);
  input.connect(flDel); flDel.connect(flFb); flFb.connect(flDel);
  flDel.connect(flWet); flWet.connect(flBus);

  // 4) Rotary (Leslie)
  const rotDel = ctx.createDelay(0.02); rotDel.delayTime.value = 0.0025;
  const rotLfo = ctx.createOscillator(); rotLfo.type = 'sine'; rotLfo.frequency.value = 0.8;
  const rotDoppler = ctx.createGain(); rotDoppler.gain.value = 0.0008;
  rotLfo.connect(rotDoppler); rotDoppler.connect(rotDel.delayTime);

  const rotL = ctx.createGain(), rotR = ctx.createGain();
  rotL.gain.value = 0.7; rotR.gain.value = 0.7;
  const rotAmL = ctx.createGain(), rotAmR = ctx.createGain();
  rotAmL.gain.value = 0.3; rotAmR.gain.value = -0.3;
  rotLfo.connect(rotAmL); rotAmL.connect(rotL.gain);
  rotLfo.connect(rotAmR); rotAmR.connect(rotR.gain);
  rotLfo.start();

  const rotMerger = ctx.createChannelMerger(2);
  const rotBus = ctx.createGain(); rotBus.gain.value = 0;
  input.connect(rotDel);
  rotDel.connect(rotL); rotL.connect(rotMerger, 0, 0);
  rotDel.connect(rotR); rotR.connect(rotMerger, 0, 1);
  rotMerger.connect(rotBus);

  // 5) Ring modulator: the input multiplied by a sine carrier (the carrier drives the gain of a silent gain node)
  const ringOsc = ctx.createOscillator(); ringOsc.type = 'sine'; ringOsc.frequency.value = 200;
  const ringMul = ctx.createGain(); ringMul.gain.value = 0;
  ringOsc.connect(ringMul.gain);
  ringOsc.start();
  const ringDry = ctx.createGain(), ringWet = ctx.createGain();
  const ringBus = ctx.createGain(); ringBus.gain.value = 0;
  input.connect(ringDry); ringDry.connect(ringBus);
  input.connect(ringMul); ringMul.connect(ringWet); ringWet.connect(ringBus);

  // 6) Tremolo (the level rises and falls) and 7) Stereo tremolo (left and right swing in opposite phase)
  const trLfo = ctx.createOscillator(); trLfo.type = 'sine'; trLfo.frequency.value = 0.8;
  const trDepthA = ctx.createGain(), trDepthB = ctx.createGain(), trDepthC = ctx.createGain();
  trLfo.connect(trDepthA); trLfo.connect(trDepthB); trLfo.connect(trDepthC);
  trLfo.start();
  const trGain = ctx.createGain(); trGain.gain.value = 1; trDepthA.connect(trGain.gain);
  const trBus = ctx.createGain(); trBus.gain.value = 0;
  input.connect(trGain); trGain.connect(trBus); 
  const stL = ctx.createGain(), stR = ctx.createGain(); stL.gain.value = 1; stR.gain.value = 1;
  trDepthB.connect(stL.gain); trDepthC.connect(stR.gain);
  const stMerger = ctx.createChannelMerger(2);
  const stBus = ctx.createGain(); stBus.gain.value = 0;
  input.connect(stL); stL.connect(stMerger, 0, 0);
  input.connect(stR); stR.connect(stMerger, 0, 1);
  stMerger.connect(stBus); 

  return {
    out: modOut, modBypass, modOut,
    chBus, chDry, chWetL, chWetR, chLfo, chDepthL, chDepthR,
    phBus, phDry, phWet, phLfo, phDepth,
    flBus, flDry, flWet, flLfo, flDepth,
    rotBus, rotLfo, rotDoppler, rotAmL, rotAmR,
    ringBus, ringDry, ringWet, ringOsc,
    trLfo, trDepthA, trDepthB, trDepthC, trGain, trBus, stL, stR, stBus
  };
}

function init(audioCtx) {
  if (nodes) return nodes;
  ctx = audioCtx;

  const input = ctx.createGain();
  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf'; lowShelf.frequency.value = 180;

  const highShelf = ctx.createBiquadFilter();
  highShelf.type = 'highshelf'; highShelf.frequency.value = 3500;

  // Vintage Amp
  const ampDry = ctx.createGain();
  const ampWet = ctx.createGain();
  const ampShaper = ctx.createWaveShaper();
  ampShaper.oversample = '2x';
  ampShaper.curve = makeDriveCurve(0);
  const ampCab = ctx.createBiquadFilter();
  ampCab.type = 'lowpass'; ampCab.frequency.value = 6000;
  const ampOut = ctx.createGain();

  input.connect(lowShelf);
  lowShelf.connect(highShelf);
  highShelf.connect(ampDry);
  highShelf.connect(ampShaper);
  ampShaper.connect(ampCab);
  ampCab.connect(ampWet);
  ampDry.connect(ampOut);

  const mod1 = makeModUnit(ampOut);
  const mod2 = makeModUnit(mod1.out);
  const modOut = mod2.out;

  // Mono-compatible Stereo Widener (Wider-style: comb + allpass side signal added +L / -R)
  // Collapses to mono cleanly because (+Side) + (-Side) = 0!
  const widHP = ctx.createBiquadFilter();
  widHP.type = 'highpass'; widHP.frequency.value = 160; // keep bass centered
  const widDel = ctx.createDelay(0.03);
  widDel.delayTime.value = 0.011;
  const widAP1 = ctx.createBiquadFilter(); widAP1.type = 'allpass'; widAP1.frequency.value = 480; widAP1.Q.value = 0.7;
  const widAP2 = ctx.createBiquadFilter(); widAP2.type = 'allpass'; widAP2.frequency.value = 1850; widAP2.Q.value = 0.7;
  const widSideL = ctx.createGain(); widSideL.gain.value = 0;
  const widSideR = ctx.createGain(); widSideR.gain.value = 0;
  const widMerger = ctx.createChannelMerger(2);
  const widOut = ctx.createGain();

  modOut.connect(widOut); // dry stereo/mono pass-through
  modOut.connect(widHP);
  widHP.connect(widDel);
  widDel.connect(widAP1);
  widAP1.connect(widAP2);
  widAP2.connect(widSideL); widSideL.connect(widMerger, 0, 0);
  widAP2.connect(widSideR); widSideR.connect(widMerger, 0, 1);

  // Delay
  const dlyDry = ctx.createGain(), dlyWet = ctx.createGain(), dlyFb = ctx.createGain();
  dlyFb.gain.value = 0.38;
  const dlyNode = ctx.createDelay(1.2); dlyNode.delayTime.value = 0.32;
  const dlyLpf = ctx.createBiquadFilter(); dlyLpf.type = 'lowpass'; dlyLpf.frequency.value = 4000;
  const dlyOut = ctx.createGain();
  widOut.connect(dlyDry); dlyDry.connect(dlyOut);
  widOut.connect(dlyNode); dlyNode.connect(dlyLpf); dlyLpf.connect(dlyFb); dlyFb.connect(dlyNode);
  dlyLpf.connect(dlyWet);

  // Procedural Reverb
  const revDry = ctx.createGain(), revWet = ctx.createGain();
  const revConv = ctx.createConvolver();
  revConv.buffer = makeReverbIR(ctx, curRevType, curRevTime);
  const revOut = ctx.createGain();
  dlyOut.connect(revDry); revDry.connect(revOut);
  dlyOut.connect(revConv); revConv.connect(revWet);

  // 1-knob Compressor
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = 0; comp.ratio.value = 1; comp.knee.value = 18;
  comp.attack.value = 0.01; comp.release.value = 0.18;

  // Master Volume (up to 200% / +6 dB) + Safety Limiter + Analyser
  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.85;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.0;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.75;

  const pan = ctx.createStereoPanner();
  revOut.connect(comp);
  comp.connect(pan);
  pan.connect(masterGain);
  masterGain.connect(limiter);
  limiter.connect(analyser);
  analyser.connect(ctx.destination);

  nodes = {
    input, lowShelf, highShelf,
    ampDry, ampWet, ampShaper, ampOut, widMerger, widOut, dlyOut, revOut,
    mod1, mod2,
    widSideL, widSideR,
    dlyDry, dlyWet, dlyNode,
    revDry, revWet, revConv,
    comp, pan, masterGain, limiter, analyser
  };
  return nodes;
}

// Carrier frequency of the ring modulator from the Rate control (0.1 to 8 maps to 40 Hz to 2 kHz, logarithmically)
function ringFreq(r) { return 40 * Math.pow(50, Math.log(Math.max(0.1, r) / 0.1) / Math.log(80)); }

function updateModUnit(u, t, r, a, now) {
  link(u.modBypass, u.modOut, t === 'off');
  link(u.chBus, u.modOut, t === 'chorus');
  link(u.phBus, u.modOut, t === 'phaser');
  link(u.flBus, u.modOut, t === 'flanger');
  link(u.rotBus, u.modOut, t === 'rotary');
  link(u.ringBus, u.modOut, t === 'ringmod');
  link(u.trBus, u.modOut, t === 'tremolo');
  link(u.stBus, u.modOut, t === 'stremolo');
  st(u.modBypass.gain, t === 'off' ? 1 : 0, now, 0.02);
  st(u.chBus.gain, t === 'chorus' ? 1 : 0, now, 0.02);
  st(u.phBus.gain, t === 'phaser' ? 1 : 0, now, 0.02);
  st(u.flBus.gain, t === 'flanger' ? 1 : 0, now, 0.02);
  st(u.rotBus.gain, t === 'rotary' ? 1 : 0, now, 0.02);
  st(u.ringBus.gain, t === 'ringmod' ? 1 : 0, now, 0.02);

  st(u.chLfo.frequency, r, now, 0.03);
  st(u.chDry.gain, 1 - a * 0.35, now, 0.02);
  st(u.chWetL.gain, a * 0.7, now, 0.02);
  st(u.chWetR.gain, a * 0.7, now, 0.02);
  st(u.chDepthL.gain, 0.001 + a * 0.005, now, 0.02);
  st(u.chDepthR.gain, -(0.001 + a * 0.005), now, 0.02);

  st(u.phLfo.frequency, r, now, 0.03);
  st(u.phDry.gain, 1 - a * 0.4, now, 0.02);
  st(u.phWet.gain, a * 0.85, now, 0.02);
  st(u.phDepth.gain, 150 + a * 1100, now, 0.02);

  st(u.flLfo.frequency, r, now, 0.03);
  st(u.flDry.gain, 1 - a * 0.35, now, 0.02);
  st(u.flWet.gain, a * 0.75, now, 0.02);
  st(u.flDepth.gain, 0.0005 + a * 0.0025, now, 0.02);

  st(u.rotLfo.frequency, r, now, 0.55);
  st(u.rotDoppler.gain, a * 0.0012, now, 0.03);
  st(u.rotAmL.gain, a * 0.42, now, 0.03);
  st(u.rotAmR.gain, -a * 0.42, now, 0.03);

  // Tremolo: the level swings between 1 - a and 1. Stereo tremolo does the same, with the right side in opposite phase.
  st(u.trLfo.frequency, r, now, 0.03);
  st(u.trBus.gain, t === 'tremolo' ? 1 : 0, now, 0.02);
  st(u.stBus.gain, t === 'stremolo' ? 1 : 0, now, 0.02);
  st(u.trGain.gain, 1 - a * 0.5, now, 0.02);
  st(u.stL.gain, 1 - a * 0.5, now, 0.02);
  st(u.stR.gain, 1 - a * 0.5, now, 0.02);
  st(u.trDepthA.gain, a * 0.5, now, 0.02);
  st(u.trDepthB.gain, a * 0.5, now, 0.02);
  st(u.trDepthC.gain, -a * 0.5, now, 0.02);

  st(u.ringOsc.frequency, ringFreq(r), now, 0.03);
  st(u.ringDry.gain, 1 - a, now, 0.02);
  st(u.ringWet.gain, a * 1.2, now, 0.02);
}

function updateModFX(now) {
  if (!nodes) return;
  updateModUnit(nodes.mod1, curModType, curModRate, curModAmt, now);
  updateModUnit(nodes.mod2, curMod2Type, curMod2Rate, curMod2Amt, now);
}

function setParam(key, val) {
  if (!nodes || !ctx) return;
  const now = ctx.currentTime;
  switch (key) {
    case 'fxBass': st(nodes.lowShelf.gain, val, now, 0.02); break;
    case 'fxTreble': st(nodes.highShelf.gain, val, now, 0.02); break;
    case 'fxAmp':
      wlink(nodes.ampWet, nodes.ampOut, val > 0.001);
      if (nodes.ampShaper._k === undefined || Math.abs(nodes.ampShaper._k - val) > 0.015 || (val === 0) !== (nodes.ampShaper._k === 0)) {
        nodes.ampShaper._k = val; nodes.ampShaper.curve = makeDriveCurve(val);
      }
      st(nodes.ampDry.gain, 1 - val * 0.85, now, 0.02);
      st(nodes.ampWet.gain, val * 0.95, now, 0.02);
      break;
    case 'fxModType': curModType = val; updateModFX(now); break;
    case 'fxModRate': curModRate = val; updateModFX(now); break;
    case 'fxModAmount': curModAmt = val; updateModFX(now); break;
    case 'fxMod2Type': curMod2Type = val; updateModFX(now); break;
    case 'fxMod2Rate': curMod2Rate = val; updateModFX(now); break;
    case 'fxMod2Amount': curMod2Amt = val; updateModFX(now); break;
    case 'fxWidth':
      wlink(nodes.widMerger, nodes.widOut, val > 0.001);
      st(nodes.widSideL.gain, val * 0.65, now, 0.02);
      st(nodes.widSideR.gain, -val * 0.65, now, 0.02);
      break;
    case 'fxDelayMix':
      wlink(nodes.dlyWet, nodes.dlyOut, val > 0.001);
      st(nodes.dlyDry.gain, 1 - val * 0.35, now, 0.02);
      st(nodes.dlyWet.gain, val * 0.8, now, 0.02);
      break;
    case 'fxDelayTime': st(nodes.dlyNode.delayTime, val, now, 0.04); break;
    case 'fxReverbType':
      if (curRevType !== val) { curRevType = val; scheduleReverbRebuild(true); }
      break;
    case 'fxReverbTime':
      if (Math.abs(curRevTime - val) > 0.02) { curRevTime = val; scheduleReverbRebuild(false); }
      break;
    case 'fxReverb':
      wlink(nodes.revWet, nodes.revOut, val > 0.001);
      st(nodes.revDry.gain, 1 - val * 0.45, now, 0.02);
      st(nodes.revWet.gain, val * 0.95, now, 0.02);
      break;
    case 'fxComp':
      st(nodes.comp.threshold, -val * 28, now, 0.02);
      st(nodes.comp.ratio, 1 + val * 9, now, 0.02);
      break;
    case 'masterPan': st(nodes.pan.pan, val, now, 0.02); break;
    case 'masterVol':
      st(nodes.masterGain.gain, val * 0.95, now, 0.02);
      break;
  }
}

function applyPatch(patch) {
  if (!nodes) return;
  const revChanged = (curRevType !== patch.fxReverbType) || (Math.abs(curRevTime - patch.fxReverbTime) > 0.05);
  curRevType = patch.fxReverbType;
  curRevTime = patch.fxReverbTime;
  if (revChanged) scheduleReverbRebuild(true);
  const keys = [
    'fxBass', 'fxTreble', 'fxAmp', 'fxModType', 'fxModRate', 'fxModAmount', 'fxMod2Type', 'fxMod2Rate', 'fxMod2Amount',
    'fxWidth', 'fxDelayMix', 'fxDelayTime', 'fxReverb', 'fxComp', 'masterPan', 'masterVol'
  ];
  for (const k of keys) setParam(k, patch[k]);
}

SS.FX = {
  init,
  getInputNode: () => nodes && nodes.input,
  getAnalyser: () => nodes && nodes.analyser,
  getPanParam: () => nodes && nodes.pan && nodes.pan.pan,
  getMasterNode: () => nodes && nodes.limiter,
  getLimiterReduction: () => (nodes && nodes.limiter) ? nodes.limiter.reduction : 0,
  applyPatch,
  setParam,
  setAsleep,
  isAsleep: () => asleep
};
})();
