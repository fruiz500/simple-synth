/* Simple Synth — recorder.js (Stereo WAV & MIDI .mid Recorder + Standard MIDI File Playback)
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});

let recording = false;
let recStartTime = 0;
let midiEvents = [];
let audioChunksL = [];
let audioChunksR = [];
let tapNode = null;
let sampleRate = 44100;
let lastWavBlob = null;
let lastMidBlob = null;
let lastDuration = 0;
let onStateCb = null;

function ensureTap(ctx) {
  if (tapNode || !ctx) return;
  sampleRate = ctx.sampleRate || 44100;
  const proc = ctx.createScriptProcessor(4096, 2, 2);
  proc.onaudioprocess = e => {
    if (!recording) return;
    const inL = e.inputBuffer.getChannelData(0);
    const inR = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : inL;
    audioChunksL.push(new Float32Array(inL));
    audioChunksR.push(new Float32Array(inR));
  };
  const silent = ctx.createGain();
  silent.gain.value = 0;
  const master = SS.FX && SS.FX.getMasterNode ? SS.FX.getMasterNode() : null;
  if (master) {
    proc.connect(silent);
    silent.connect(ctx.destination);
    tapNode = proc;
    tapNode._src = master;
  }
}

function start() {
  const ctx = SS.Engine.init();
  ensureTap(ctx);
  // The tap runs on the main thread, so it is connected only while recording
  if (tapNode && !tapNode._on) { tapNode._src.connect(tapNode); tapNode._on = true; }
  recording = true;
  recStartTime = performance.now() / 1000;
  midiEvents = [];
  audioChunksL = [];
  audioChunksR = [];
  lastWavBlob = null;
  lastMidBlob = null;
  lastDuration = 0;
  if (onStateCb) onStateCb(true);
}

function stop() {
  if (!recording) return null;
  recording = false;
  if (tapNode && tapNode._on) { try { tapNode._src.disconnect(tapNode); } catch (e) {} tapNode._on = false; }
  lastDuration = Math.max(0.1, performance.now() / 1000 - recStartTime);
  lastWavBlob = encodeWav(audioChunksL, audioChunksR, sampleRate);
  lastMidBlob = encodeMidi(midiEvents);
  audioChunksL = [];
  audioChunksR = [];
  if (onStateCb) onStateCb(false);
  return { duration: lastDuration, wav: lastWavBlob, mid: lastMidBlob, midiCount: midiEvents.length };
}

function logMidi(status, d1, d2, delaySec) {
  if (!recording) return;
  const t = Math.max(0, performance.now() / 1000 - recStartTime + (delaySec || 0));
  const bytes = d2 === undefined ? [status & 0xff, d1 & 0x7f] : [status & 0xff, d1 & 0x7f, d2 & 0x7f];
  midiEvents.push({ timeSec: t, bytes });
}

// ---------- Pure-JS 16-bit Stereo WAV Encoder ----------
function encodeWav(chunksL, chunksR, sr) {
  let totalSamples = 0;
  for (const c of chunksL) totalSamples += c.length;
  const dataBytes = totalSamples * 4;
  const buf = new ArrayBuffer(44 + dataBytes);
  const dv = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };

  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 2, true);
  dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * 4, true);
  dv.setUint16(32, 4, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < chunksL.length; i++) {
    const L = chunksL[i], R = chunksR[i];
    for (let j = 0; j < L.length; j++) {
      const l = Math.max(-1, Math.min(1, L[j]));
      const r = Math.max(-1, Math.min(1, R[j]));
      dv.setInt16(pos, l < 0 ? l * 0x8000 : l * 0x7fff, true);
      dv.setInt16(pos + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      pos += 4;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

// ---------- Pure-JS Type-0 Standard MIDI (.mid) Encoder ----------
function writeVarLen(arr, val) {
  let v = Math.max(0, Math.round(val));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) bytes.unshift((v & 0x7f) | 0x80);
  for (const b of bytes) arr.push(b);
}

function encodeMidi(events) {
  const TPQ = 480;
  const TICKS_PER_SEC = 960;
  const track = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20];
  let prevTick = 0;
  const sorted = events.slice().sort((a, b) => a.timeSec - b.timeSec);
  for (const ev of sorted) {
    const tick = Math.round(ev.timeSec * TICKS_PER_SEC);
    const delta = Math.max(0, tick - prevTick);
    prevTick = tick;
    writeVarLen(track, delta);
    for (const b of ev.bytes) track.push(b);
  }
  track.push(0x00, 0xff, 0x2f, 0x00);

  const header = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
    0x00, 0x00, 0x00, 0x01, (TPQ >> 8) & 0xff, TPQ & 0xff
  ];
  const trkHead = [
    0x4d, 0x54, 0x72, 0x6b,
    (track.length >> 24) & 0xff, (track.length >> 16) & 0xff,
    (track.length >> 8) & 0xff, track.length & 0xff
  ];
  return new Blob([new Uint8Array([...header, ...trkHead, ...track])], { type: 'audio/midi' });
}

// ---------- Standard MIDI File (.mid Type 0 & Type 1) Parser & Player ----------
let origEvents = [];  // untouched copy, so the MIDI tools can be reset
let parsedMidi = null; // { name, tpq, tracks: [{ index, name, noteCount }], events: [{ timeSec, trackIdx, type, d1, d2 }], durationSec }
let playing = false;
let playTimer = 0;
let playIdx = 0;
let playEvents = [];
let playLoop = false;
let activePlayNotes = new Set();
let onPlayStateCb = null;

function parseMidiBuffer(arrayBuf, filename = 'MIDI') {
  const dv = new DataView(arrayBuf);
  const u8 = new Uint8Array(arrayBuf);
  if (arrayBuf.byteLength < 14 ||
      String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'MThd') {
    throw new Error('Not a valid Standard MIDI (.mid) file.');
  }
  const headerLen = dv.getUint32(4, false);
  const numTracks = dv.getUint16(10, false);
  const division = dv.getUint16(12, false);
  const tpq = (division & 0x8000) ? 480 : Math.max(1, division);

  let pos = 8 + headerLen;
  const rawEvents = [];
  const tempos = [{ tick: 0, usPerBeat: 500000 }];
  const tracksMeta = [];
  let totalDrumNotes = 0;

  for (let t = 0; t < numTracks && pos + 8 <= arrayBuf.byteLength; t++) {
    const id = String.fromCharCode(u8[pos], u8[pos + 1], u8[pos + 2], u8[pos + 3]);
    const len = dv.getUint32(pos + 4, false);
    pos += 8;
    const end = Math.min(arrayBuf.byteLength, pos + len);
    if (id !== 'MTrk') { pos = end; continue; }

    let p = pos;
    let tick = 0;
    let runningStatus = 0;
    let trackName = '';
    let noteCount = 0;
    let drumNotes = 0;

    const readVLQ = () => {
      let val = 0;
      while (p < end) {
        const b = u8[p++];
        val = (val << 7) | (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      return val;
    };

    while (p < end) {
      tick += readVLQ();
      if (p >= end) break;
      let status = u8[p];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        p++;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        if (p >= end) break;
        const metaType = u8[p++];
        const mLen = readVLQ();
        if (metaType === 0x51 && mLen === 3 && p + 3 <= end) {
          const us = (u8[p] << 16) | (u8[p + 1] << 8) | u8[p + 2];
          if (us > 0) tempos.push({ tick, usPerBeat: us });
        } else if (metaType === 0x03 && mLen > 0 && p + mLen <= end && !trackName) {
          let s = '';
          for (let i = 0; i < mLen; i++) s += String.fromCharCode(u8[p + i]);
          trackName = s.trim();
        }
        p += mLen;
      } else if (status === 0xf0 || status === 0xf7) {
        const sLen = readVLQ();
        p += sLen;
      } else {
        const cmd = status & 0xf0;
        const d1 = p < end ? u8[p++] : 0;
        const d2 = (cmd !== 0xc0 && cmd !== 0xd0 && p < end) ? u8[p++] : 0;
        // General MIDI channel 10 is drums: a synth patch would play them as random pitched notes
        if ((status & 0x0f) === 9 && (cmd === 0x80 || cmd === 0x90)) {
          if (cmd === 0x90 && d2 > 0) drumNotes++;
          continue;
        }
        if (cmd === 0x90 && d2 > 0) {
          rawEvents.push({ tick, trackIdx: t, type: 'on', d1, d2 });
          noteCount++;
        } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
          rawEvents.push({ tick, trackIdx: t, type: 'off', d1, d2: 0 });
        } else if (cmd === 0xb0 && (d1 === 64 || d1 === 1)) {
          rawEvents.push({ tick, trackIdx: t, type: 'cc', d1, d2 });
        } else if (cmd === 0xe0) {
          rawEvents.push({ tick, trackIdx: t, type: 'bend', d1, d2 });
        }
      }
    }
    totalDrumNotes += drumNotes;
    tracksMeta.push({
      index: t,
      name: trackName || ('Track ' + (t + 1)),
      noteCount
    });
    pos = end;
  }

  // Convert ticks to seconds using tempo map
  tempos.sort((a, b) => a.tick - b.tick);
  rawEvents.sort((a, b) => a.tick - b.tick);

  const tickToSec = targetTick => {
    let sec = 0;
    let lastTick = 0;
    let curUs = 500000;
    for (const tm of tempos) {
      if (tm.tick >= targetTick) break;
      sec += ((tm.tick - lastTick) / tpq) * (curUs / 1e6);
      lastTick = tm.tick;
      curUs = tm.usPerBeat;
    }
    sec += ((targetTick - lastTick) / tpq) * (curUs / 1e6);
    return sec;
  };

  const events = rawEvents.map(ev => ({
    timeSec: tickToSec(ev.tick),
    trackIdx: ev.trackIdx,
    type: ev.type,
    d1: ev.d1,
    d2: ev.d2
  }));

  const durationSec = events.length ? events[events.length - 1].timeSec : 0;
  parsedMidi = {
    name: filename.replace(/\.[^.]*$/, ''),
    drumNotes: totalDrumNotes,
    tpq,
    tracks: tracksMeta.filter(tr => tr.noteCount > 0),
    events,
    durationSec
  };
  origEvents = events.map(e => Object.assign({}, e));
  return parsedMidi;
}

async function loadMidiFile(file) {
  stopMidi();
  const buf = await file.arrayBuffer();
  return parseMidiBuffer(buf, file.name);
}

function stopMidi() {
  if (playTimer) { clearInterval(playTimer); playTimer = 0; }
  playing = false;
  for (const n of activePlayNotes) {
    SS.Engine.noteOff(n);
    if (SS.Play && SS.Play.setKeyVisual) SS.Play.setKeyVisual(n, false);
  }
  activePlayNotes.clear();
  // Clear any key highlights whose release was still scheduled
  if (SS.Play && SS.Play.setKeyVisual) for (let n = 0; n < 128; n++) SS.Play.setKeyVisual(n, false);
  SS.Engine.setSustain(false);
  SS.Engine.setPitchBend(0);
  if (onPlayStateCb) onPlayStateCb(false);
}

const PLAY_LOOKAHEAD = 0.15;
let playStartAudio = 0;   // AudioContext time at which the file's t=0 sounds
let playLoopLen = 0;

// Run a visual or controller change when its note sounds, not when it was scheduled
function atAudioTime(when, fn) {
  const ctx = SS.Engine.getContext();
  const d = ctx ? (when - ctx.currentTime) * 1000 : 0;
  if (d > 5) setTimeout(() => { if (playing) fn(); }, d); else fn();
}

function playMidi(trackFilter = -1, loop = false) {
  if (!parsedMidi || !parsedMidi.events.length) return;
  stopMidi();
  const ctx = SS.Engine.init();
  playLoop = !!loop;
  playEvents = trackFilter >= 0
    ? parsedMidi.events.filter(ev => ev.trackIdx === trackFilter)
    : parsedMidi.events;
  if (!playEvents.length) return;

  playing = true;
  playIdx = 0;
  playStartAudio = ctx.currentTime + 0.1;
  playLoopLen = playEvents[playEvents.length - 1].timeSec + 0.25;
  if (onPlayStateCb) onPlayStateCb(true);

  // Lookahead scheduler: wake every 25 ms, hand events due in the next 150 ms to the
  // audio clock. Timing no longer depends on how promptly the timer fires.
  playTimer = setInterval(() => {
    if (!playing) return;
    const horizon = ctx.currentTime + PLAY_LOOKAHEAD;
    while (playIdx < playEvents.length && playStartAudio + playEvents[playIdx].timeSec <= horizon) {
      const ev = playEvents[playIdx++];
      const when = playStartAudio + ev.timeSec;
      if (ev.type === 'on') {
        activePlayNotes.add(ev.d1);
        SS.Engine.noteOn(ev.d1, Math.max(0.05, ev.d2 / 127), when);
        atAudioTime(when, () => SS.Play && SS.Play.setKeyVisual && SS.Play.setKeyVisual(ev.d1, true));
      } else if (ev.type === 'off') {
        activePlayNotes.delete(ev.d1);
        SS.Engine.noteOff(ev.d1, when);
        atAudioTime(when, () => SS.Play && SS.Play.setKeyVisual && SS.Play.setKeyVisual(ev.d1, false));
      } else if (ev.type === 'cc') {
        if (ev.d1 === 64) SS.Engine.setSustain(ev.d2 >= 64, when);
        else if (ev.d1 === 1) atAudioTime(when, () => SS.Engine.setModWheel(ev.d2 / 127));
      } else if (ev.type === 'bend') {
        const val = ((ev.d2 << 7) | ev.d1) - 8192;
        atAudioTime(when, () => SS.Engine.setPitchBend(val / 8192));
      }
    }
    if (playIdx >= playEvents.length) {
      if (playLoop) {
        // Start the next pass right where this one ends, so the loop has no gap
        playStartAudio += playLoopLen;
        for (const n of activePlayNotes) SS.Engine.noteOff(n, playStartAudio);
        activePlayNotes.clear();
        playIdx = 0;
      } else if (ctx.currentTime >= playStartAudio + playLoopLen) {
        stopMidi();
      }
    }
  }, 25);
}


// ---------- MIDI tools: transpose, change mode, change speed, detect key, save ----------
// Seven-note modes, as semitone steps above the tonic
const MIDI_MODES = {
  major:      { name: 'Major',          steps: [0, 2, 4, 5, 7, 9, 11] },
  minor:      { name: 'Natural Minor',  steps: [0, 2, 3, 5, 7, 8, 10] },
  harmMinor:  { name: 'Harmonic Minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  dorian:     { name: 'Dorian',         steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian:   { name: 'Phrygian',       steps: [0, 1, 3, 5, 7, 8, 10] },
  lydian:     { name: 'Lydian',         steps: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { name: 'Mixolydian',     steps: [0, 2, 4, 5, 7, 9, 10] }
};

function refreshMidiInfo() {
  parsedMidi.durationSec = parsedMidi.events.length ? parsedMidi.events[parsedMidi.events.length - 1].timeSec : 0;
}

function mapNotes(fn) {
  for (const ev of parsedMidi.events) {
    if (ev.type === 'on' || ev.type === 'off') ev.d1 = Math.max(0, Math.min(127, fn(ev.d1)));
  }
}

// Move every note up or down by whole semitones
function midiTranspose(semitones) {
  if (!parsedMidi) return;
  stopMidi();
  mapNotes(n => n + semitones);
}

// Re-spell the music in another mode: the Nth note of one scale becomes the Nth note of the other.
// Notes outside the scale keep their distance above the scale note just below them.
function midiChangeMode(tonic, fromMode, toMode) {
  if (!parsedMidi) return;
  const from = MIDI_MODES[fromMode].steps, to = MIDI_MODES[toMode].steps;
  stopMidi();
  mapNotes(n => {
    const rel = (((n - tonic) % 12) + 12) % 12;
    const base = n - rel;
    let deg = 0;
    for (let i = 0; i < from.length; i++) if (from[i] <= rel) deg = i;
    return base + to[deg] + (rel - from[deg]);
  });
}

// Play faster (>1) or slower (<1)
function midiScaleSpeed(factor) {
  if (!parsedMidi || !(factor > 0)) return;
  stopMidi();
  for (const ev of parsedMidi.events) ev.timeSec /= factor;
  refreshMidiInfo();
}

function midiReset() {
  if (!parsedMidi) return;
  stopMidi();
  parsedMidi.events = origEvents.map(e => Object.assign({}, e));
  refreshMidiInfo();
}

// Estimate the key by comparing how long each pitch class sounds with the Krumhansl-Schmuckler profiles
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function midiDetectKey() {
  if (!parsedMidi) return null;
  const weight = new Array(12).fill(0);
  const open = new Map();
  for (const ev of parsedMidi.events) {
    const k = ev.trackIdx + ':' + ev.d1;
    if (ev.type === 'on') open.set(k, ev.timeSec);
    else if (ev.type === 'off' && open.has(k)) {
      weight[ev.d1 % 12] += Math.max(0.05, ev.timeSec - open.get(k));
      open.delete(k);
    }
  }
  if (weight.every(w => w === 0)) return null;
  const corr = (a, b) => {
    const ma = a.reduce((s, x) => s + x, 0) / 12, mb = b.reduce((s, x) => s + x, 0) / 12;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < 12; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
    return num / Math.sqrt(da * db || 1);
  };
  let best = { score: -2, tonic: 0, mode: 'major' };
  for (let t = 0; t < 12; t++) {
    const rot = weight.map((_, i) => weight[(i + t) % 12]);
    const sM = corr(rot, KS_MAJOR), sm = corr(rot, KS_MINOR);
    if (sM > best.score) best = { score: sM, tonic: t, mode: 'major' };
    if (sm > best.score) best = { score: sm, tonic: t, mode: 'minor' };
  }
  return best;
}

// Save the (possibly changed) notes as a new .mid. Everything goes into one track, and drums stay out.
function midiExport() {
  if (!parsedMidi) return null;
  const evs = parsedMidi.events.map(ev => {
    let bytes;
    if (ev.type === 'on') bytes = [0x90, ev.d1, ev.d2];
    else if (ev.type === 'off') bytes = [0x80, ev.d1, 0];
    else if (ev.type === 'cc') bytes = [0xb0, ev.d1, ev.d2];
    else bytes = [0xe0, ev.d1, ev.d2];
    return { timeSec: ev.timeSec, bytes };
  });
  return encodeMidi(evs);
}

SS.Recorder = {
  isRecording: () => recording,
  start,
  stop,
  logMidi,
  getLast: () => ({ duration: lastDuration, wav: lastWavBlob, mid: lastMidBlob, midiCount: midiEvents.length }),
  onState: cb => { onStateCb = cb; },
  loadMidiFile,
  getMidiInfo: () => parsedMidi,
  playMidi,
  stopMidi,
  isPlayingMidi: () => playing,
  onPlayState: cb => { onPlayStateCb = cb; },
  MIDI_MODES,
  midiTranspose, midiChangeMode, midiScaleSpeed, midiReset, midiDetectKey, midiExport
};
})();
