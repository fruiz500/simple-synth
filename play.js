/* Simple Synth — play.js (Piano, Sideways/Stacked Scale Bars, Harmonic Split-Pad Chordion & Chord Arpeggiator)
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});
const $ = id => document.getElementById(id);

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const SCALES = {
  major:      { name: 'Major',          steps: [0, 2, 4, 5, 7, 9, 11] },
  minor:      { name: 'Natural Minor',  steps: [0, 2, 3, 5, 7, 8, 10] },
  pentatonic: { name: 'Major Pent.',    steps: [0, 2, 4, 7, 9] },
  minPent:    { name: 'Minor Pent.',    steps: [0, 3, 5, 7, 10] },
  blues:      { name: 'Blues',          steps: [0, 3, 5, 6, 7, 10] },
  dorian:     { name: 'Dorian',         steps: [0, 2, 3, 5, 7, 9, 10] },
  mixolydian: { name: 'Mixolydian',     steps: [0, 2, 4, 5, 7, 9, 10] },
  harmMinor:  { name: 'Harmonic Minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  chromatic:  { name: 'Chromatic',      steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  custom:     { name: 'Custom\u2026',    get steps() { return parseCustomScale(state.customScale) || [0, 2, 4, 5, 7, 9, 11]; } }
};

// Arpeggio patterns. Numbers are scale degrees counted from the chord root, so 1-3-5 is root, third, fifth and 7 is the
// seventh; 2, 4 and 6 are the scale notes in between, and 8 is the octave. 0 is a rest.
const ARP_PATTERNS = {
  off:     { name: 'Off' },
  strum:   { name: 'Strum (spread)' },
  up:      { name: 'Up',            gen: u => u },
  down:    { name: 'Down',          gen: u => u.slice().reverse() },
  updown:  { name: 'Up & down',     gen: u => u.concat(u.slice(1, -1).reverse()) },
  alberti: { name: 'Alberti (1-5-3-5)', seq: [1, 5, 3, 5] },
  fifth:   { name: 'Root & fifth',  seq: [1, 5] },
  octave:  { name: 'Root & octave', seq: [1, 8] },
  random:  { name: 'Random' },
  custom:  { name: 'Custom\u2026' }
};
// Turn "1-3-5-3", "1 1 3", "135" or "1-3-5-7b" into a list of steps; null if it has no usable step.
// A step is a degree number, or { d, alt, oct } when it carries a flat (b) or sharp (#) and/or an octave mark:
// 7b is the flat seventh, 6# a raised sixth, 5. the fifth an octave lower, 1' the root an octave higher. 0 or r is a rest.
function parseArpPattern(text) {
  let t = String(text || '').toLowerCase().replace(/\u266d/g, 'b').replace(/\u266f/g, '#').trim();
  const toks = /[\s,\-]/.test(t) ? t.split(/[\s,\-]+/) : (t.match(/\d[b#]?(?:\.+|'+)?|r/g) || []);   // no separators: one digit per step
  const out = [];
  for (const tok of toks) {
    if (!tok) continue;
    const m = /^(\d{1,2}|r)([b#]?)(\.*|'*)$/.exec(tok);
    if (!m) return null;
    const d = m[1] === 'r' ? 0 : parseInt(m[1], 10);
    if (d > 15) return null;
    const alt = m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0;
    const oct = m[3] ? (m[3][0] === "'" ? m[3].length : -m[3].length) : 0;
    out.push(d > 0 && (alt || oct) ? { d, alt, oct } : d);
  }
  return out.length && out.some(x => (x.d || x) > 0) && out.length <= 32 ? out : null;
}

// A custom scale is typed as semitones above the key note, 0 to 11: "0 2 3 5 7 8 11" is harmonic minor.
// Dashes, commas or spaces separate them; 0 is added if missing. Null if fewer than two notes or a number is out of range.
function parseCustomScale(text) {
  const toks = String(text || '').trim().split(/[\s,\-]+/).filter(Boolean);
  const set = new Set([0]);
  for (const t of toks) {
    if (!/^\d{1,2}$/.test(t)) return null;
    const n = parseInt(t, 10);
    if (n > 11) return null;
    set.add(n);
  }
  return set.size >= 2 ? [...set].sort((a, b) => a - b) : null;
}

let state = {
  lefty: false,           // left-handed layout (mirrors the modules)
  surface: 'piano',       // 'piano' | 'bars' | 'chordion'
  root: 0,                // 0..11 (C..B)
  scale: 'major',
  customScale: '0 1 4 5 7 8 10',   // the Custom scale, as typed (this example is Phrygian dominant)
  slide: false,           // false = distinct key borders (no center lines); true = Theremin ribbon (center lines, seamless edges)
  yAxis: 'filter',        // 'filter' | 'volume' | 'bend' | 'pan' | 'off'
  chordSound: 'same',     // Chords + Lead: the sound of the chord pads ('same' as the lead, or a ready-made chord voice)
  leadAuto: false,        // Chords + Lead: the lead strip shows only the notes of the chord being played
  barsDir: 'sideways',    // 'sideways' | 'stacked' (applies to BOTH Scale Bars and Chords + Lead!)
  tall: false,
  baseOctave: 2,
  spanOctaves: 3,
  leadOctaves: 2,         // lead strip length in Chords + Lead (1-5)
  arpMode: 'off',
  arpCustom: '1-3-5-3',     // the Custom arpeggio pattern, as typed
  arpFrom: 'chord',        // 'chord' (major chord, no key needed) | 'held' | 'triad' / 'seventh' (chord of the Key)
  arpBpm: 120,
  chordVol: 0.35,
  pianoManuals: 2,        // 2 or 3 stacked manuals when Piano is in Tall mode
  chordLayout: 'chordion', // 'chordion' | 'hex' (Navichord-style)
  padPct: { strum: 38, bow: 18, smart: 48 },   // % of the height given to the pads (the Neck − / + buttons)
  fretCount: 12,          // frets shown on the neck (the − / + buttons on the Fretboard)
  fretTuning: 'guitar',   // 'guitar' | 'ukulele' | 'violin' | 'fourths' | 'custom'
  fretMode: 'fingered',   // 'fingered' | 'strum' | 'bow'
  fretStrum: false,
  fretBow: false,
  customStrings: [64, 59, 55, 50, 45, 40]
};

let saveCb = null;
const KEY_PATTERN = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];

// Active pointers & visual maps
const pianoPointers = new Map();
const pianoEls = new Map();
const barEls = new Map();
const barPointers = new Map();
let leadAutoPCs = new Set();   // pitch classes of the chord the Auto lead strip shows (Chords + Lead)
let leadAutoPrev = null;       // the notes the Auto lead strip showed last, bar by bar
let currentScaleNotes = [];

const chordPointers = new Map();
const activeChordPitchClasses = new Set();

// ---------- Chordion-Only Phase-Locked Arpeggiator ----------
const arpHeld = new Map(); // note -> velocity
let arpTimer = 0;
let arpStep = 0;
let arpNextTime = 0;      // audio-clock time of the next step
let arpLastNote = null;
let arpLastSrc = 'm';

const arpSrc = new Map();   // note -> { vel, count, fn }: the notes physically held (fingers, MIDI keys, chord pads); fn is the chord role (0 root, 1 third, 2 fifth, 3 seventh) for chord pads
const arpFn = new Map();    // the same roles for the notes the arpeggiator cycles
const arpIsPlain = () => state.arpMode === 'off' || state.arpMode === 'strum';

// "Strum" spreads a chord's notes from low to high, a few milliseconds apart, like a guitar downstroke
function strumChord(notes, vel, lvl = 1) {
  const t0 = SS.Engine.init().currentTime + 0.005;
  [...notes].sort((a, b) => a - b).forEach((n, i) => SS.Engine.noteOn(n, vel * (1 - i * 0.03), t0 + i * 0.03, lvl));
}

// Seven-note scale used for degree arithmetic (five- and six-note scales borrow their closest seven-note relative)
const HEPTATONIC = { pentatonic: 'major', minPent: 'minor', blues: 'minor', chromatic: 'major' };
function heptSteps() {
  const id = HEPTATONIC[state.scale] || state.scale;
  return (SCALES[id] && SCALES[id].steps.length === 7 ? SCALES[id] : SCALES.major).steps;
}
// The note k scale steps above `root` in the current Key and Scale (a root outside the scale snaps to the scale note just below)
function stepNote(root, k) {
  const sc = heptSteps();
  const rel = (((root - state.root) % 12) + 12) % 12;
  const base = root - rel;
  let d = 0;
  for (let i = 0; i < 7; i++) if (sc[i] <= rel) d = i;
  const idx = d + k;
  return Math.min(127, base + sc[idx % 7] + 12 * Math.floor(idx / 7));
}
// The diatonic chord built on a note: root, third, fifth (and seventh), always inside the Key and Scale
function scaleChord(note, size) {
  return [0, 2, 4, 6].slice(0, size).map(k => stepNote(note, k));
}
// A pattern degree to a note: odd degrees 1, 3, 5, 7 are the held notes from the bottom; anything else is a scale step above the lowest
function degreeNote(deg, notes) {
  if (deg % 2 === 1 && (deg - 1) / 2 < notes.length) return notes[(deg - 1) / 2];
  return stepNote(notes[0], deg - 1);
}

// ---- Key-free chords: the held keys say what the chord is, no Key needed ----
const arpKeyFree = () => state.arpFrom !== 'triad' && state.arpFrom !== 'seventh';
// One note is its major chord; two notes are read by their interval, the lower note as the root
function chordFromFew(held) {
  const lo = held[0];
  if (held.length === 1) return [lo, lo + 4, lo + 7];
  const iv = (held[1] - lo) % 12;
  const shape = { 3: [0, 3, 7], 4: [0, 4, 7], 5: [0, 5, 7], 6: [0, 3, 6], 7: [0, 7, 12], 8: [0, 3, 8], 9: [0, 4, 7, 9], 10: [0, 4, 7, 10], 11: [0, 4, 7, 11] }[iv] || [0, 4, 7];
  return shape.map(s => Math.min(127, lo + s));
}
// Chords recognized in any inversion: intervals of the root, third, fifth and seventh roles, and the scale for the notes between
const SC_MAJ = [0, 2, 4, 5, 7, 9, 11], SC_MIX = [0, 2, 4, 5, 7, 9, 10], SC_DOR = [0, 2, 3, 5, 7, 9, 10], SC_LOC = [0, 2, 3, 5, 6, 8, 10], SC_DIM = [0, 2, 3, 5, 6, 8, 9];
const CHORD_SHAPES = [
  [[0, 4, 7, 10], SC_MIX], [[0, 4, 7, 11], SC_MAJ], [[0, 3, 7, 10], SC_DOR], [[0, 3, 6, 10], SC_LOC], [[0, 3, 6, 9], SC_DIM],
  [[0, 4, 7, 9], SC_MAJ], [[0, 4, 7], SC_MAJ], [[0, 3, 7], SC_DOR], [[0, 3, 6], SC_LOC], [[0, 4, 8], SC_MAJ],
  [[0, 5, 7], SC_MIX], [[0, 2, 7], SC_MAJ]
];
// -> { tones: [root, third, fifth, (seventh)] as held notes, scale } or null. The lowest note is tried as the root first,
// so C-E-G-A is C6 and A-C-E-G is Am7.
function recognizeChord(sorted) {
  const pcs = new Set(sorted.map(n => n % 12));
  for (const r of sorted) {
    for (const [iv, scale] of CHORD_SHAPES) {
      if (iv.length !== pcs.size || !iv.every(i => pcs.has((r + i) % 12))) continue;
      const tones = iv.map(i => sorted.find(n => n % 12 === (r + i) % 12));
      return { tones, scale };
    }
  }
  return null;
}
// A pattern degree on a key-free chord. Plain degrees: 1 3 5 are the chord's notes, 7 its seventh (the octave if it has none),
// 2 4 6 the scale that suits the chord. With b or #, the degree counts from the major scale on the root, so 7b is always the dominant 7th.
function freeDegreeNote(step, ch) {
  const d = typeof step === 'number' ? step : step.d;
  const alt = (step && step.alt) || 0, oct = (step && step.oct) || 0;
  const k = Math.floor((d - 1) / 7), i = (d - 1) % 7, root = ch.tones[0];
  let n;
  if (ch.tones.length === 1) n = root;   // Just itself: every degree is the note, in its octave
  else if (alt) n = root + SC_MAJ[i] + alt;
  else if (i === 0) n = root;
  else if (i === 2) n = ch.tones[1] !== undefined ? ch.tones[1] : root + 4;
  else if (i === 4) n = ch.tones[2] !== undefined ? ch.tones[2] : root + 7;
  else if (i === 6) n = ch.tones[3] !== undefined ? ch.tones[3] : root + 12;
  else n = root + ch.scale[i];
  return n + 12 * (k + oct);
}
// Up / Down shapes: the chord's notes in rising pitch, and the octave on top of a three-note chord,
// so a triad and its seventh chord both make four steps.
function upShape(tones) {
  const s = tones.slice().sort((a, b) => a - b);
  if (s.length !== 3) return s;
  return s.concat(s.includes(s[0] + 12) ? s[1] + 12 : s[0] + 12);   // a power chord (C G C) goes on to the next fifth
}

// Rebuild what the arpeggiator cycles. One held note becomes its diatonic chord (if so chosen);
// two or more held notes are arpeggiated as they are.
function arpRebuild() {
  const next = new Map();
  arpFn.clear();
  if (!arpIsPlain() && arpSrc.size) {
    const free = arpKeyFree();
    const hasRoles = [...arpSrc.values()].some(s => s.fn !== undefined);
    if (arpSrc.size === 1 && !free) {
      const [n, src] = arpSrc.entries().next().value;
      for (const m of scaleChord(n, state.arpFrom === 'seventh' ? 4 : 3)) next.set(m, src.vel);
    } else if (free && !hasRoles && (arpSrc.size === 2 || (arpSrc.size === 1 && state.arpFrom === 'chord'))) {
      const held = [...arpSrc.keys()].sort((a, b) => a - b);
      const vel = arpSrc.get(held[0]).vel;
      for (const m of chordFromFew(held)) next.set(m, vel);
    } else {
      for (const [n, src] of arpSrc) { next.set(n, src.vel); if (src.fn !== undefined) arpFn.set(n, src.fn); }
    }
  }
  arpHeld.clear();
  for (const [n, v] of next) arpHeld.set(n, v);
  showChordSoon();
  if (arpHeld.size === 0) {
    stopArpTimer();
    if (arpLastNote !== null) { SS.Engine.noteOff(arpLastNote, undefined, arpLastSrc); arpLastNote = null; }
  } else if (!arpTimer) {
    // Only start when idle; while already running (sliding between chords) the phase stays locked
    arpStep = 0;
    arpNextTime = SS.Engine.init().currentTime + 0.005;
    startArpTimer();
    arpSchedule();
  }
}
let arpLevel = 1;   // loudness trim of the most recent source (chord pads use it; other surfaces play at 1)
const srcAdd = (n, v, lvl = 1, fn) => { arpLevel = lvl; const s = arpSrc.get(n); if (s) { s.count++; s.vel = v; if (fn !== undefined) s.fn = fn; } else arpSrc.set(n, { vel: v, count: 1, fn }); };
const srcRemove = n => { const s = arpSrc.get(n); if (s && --s.count <= 0) arpSrc.delete(n); return !!s; };

// Every playable surface and the MIDI input go through these two. With the arpeggiator off they are plain note on/off.
function noteIn(n, vel, lvl = 1, fn) {
  heldShown.set(n, (heldShown.get(n) || 0) + 1); showChordSoon();
  if (arpIsPlain()) { SS.Engine.noteOn(n, vel, undefined, lvl); return; }
  srcAdd(n, vel, lvl, fn); arpRebuild();
}
function noteOut(n, src = 'm') {
  const c = heldShown.get(n); if (c > 1) heldShown.set(n, c - 1); else heldShown.delete(n); showChordSoon();
  if (arpSrc.has(n)) { srcRemove(n); arpRebuild(); }
  else SS.Engine.noteOff(n, undefined, src);
}

// ---- Chord display: names what the keys (on screen, computer keyboard or MIDI) are sending ----
const heldShown = new Map();   // note -> count, every note that came in through noteIn
const CHORD_NAMES = [
  [[0, 4, 7, 10], '7'], [[0, 4, 7, 11], 'maj7'], [[0, 3, 7, 10], 'm7'], [[0, 3, 6, 10], 'm7\u266d5'], [[0, 3, 6, 9], 'dim7'],
  [[0, 3, 7, 11], 'm(maj7)'], [[0, 4, 7, 9], '6'], [[0, 2, 4, 7], 'add9'], [[0, 4, 7, 10, 2], '9'], [[0, 4, 7, 11, 2], 'maj9'], [[0, 3, 7, 10, 2], 'm9'],
  [[0, 4, 7], ''], [[0, 3, 7], 'm'], [[0, 3, 6], 'dim'], [[0, 4, 8], 'aug'], [[0, 5, 7], 'sus4'], [[0, 2, 7], 'sus2'],
  [[0, 5, 7, 10], '7sus4'], [[0, 4, 10], '7'], [[0, 7], '5']
];
function chordName(notes) {
  if (!notes.length) return '';
  const sorted = notes.slice().sort((a, b) => a - b);
  if (sorted.length === 1) return noteLabel(sorted[0]);
  const pcs = new Set(sorted.map(n => n % 12));
  if (pcs.size === 1) return NOTE_NAMES[sorted[0] % 12];
  for (const r of sorted) {   // the lowest note is tried as the root first
    for (const [iv, suf] of CHORD_NAMES) {
      if (iv.length !== pcs.size || !iv.every(i => pcs.has((r + i) % 12))) continue;
      const bass = sorted[0] % 12;
      return NOTE_NAMES[r % 12] + suf + (bass !== r % 12 ? '/' + NOTE_NAMES[bass] : '');
    }
  }
  return [...new Set(sorted.map(n => NOTE_NAMES[n % 12]))].join(' ');   // not a chord we know: just the notes
}
let chordShowQueued = false;
function showChordSoon() {
  if (chordShowQueued) return;
  chordShowQueued = true;
  requestAnimationFrame(() => {
    chordShowQueued = false;
    const el = $('chordShow');
    if (!el) return;
    // With the arpeggiator running, show the chord it is actually playing (one key can mean a whole chord)
    const notes = !arpIsPlain() && arpHeld.size ? [...arpHeld.keys()] : [...heldShown.keys()];
    const name = chordName(notes);
    el.textContent = name || '\u2013';
    el.classList.toggle('idle', !name);
  });
}

// The chord display counts what the pads hold (noteOut, used to let go, takes them off again)
function shownAdd(notes) { for (const n of notes) heldShown.set(n, (heldShown.get(n) || 0) + 1); showChordSoon(); }
function shownRemove(notes) { for (const n of notes) { const c = heldShown.get(n); if (c > 1) heldShown.set(n, c - 1); else heldShown.delete(n); } showChordSoon(); }
function chordArpOn(notes, vel) {
  const lvl = chordLevel();
  SS.Engine.setChordStep(arpIsPlain() ? 0 : arpStepSec());   // an arpeggiated chord keeps its notes distinct
  if (state.arpMode === 'strum') { shownAdd(notes); strumChord(notes, vel, lvl); return; }
  if (arpIsPlain()) { notes.forEach((n, i) => noteIn(n, vel, lvl, i)); return; }
  shownAdd(notes);
  notes.forEach((n, i) => srcAdd(n, vel, lvl, i));   // the whole chord at once, so the first step already knows it
  arpRebuild();
}
function chordArpSwap(oldNotes, newNotes, vel) {
  const lvl = chordLevel();
  SS.Engine.setChordStep(arpIsPlain() ? 0 : arpStepSec());
  shownRemove(oldNotes); shownAdd(newNotes);
  if (state.arpMode === 'strum') {
    for (const n of oldNotes) SS.Engine.noteOff(n, undefined, 'c');
    strumChord(newNotes, vel, lvl);
    return;
  }
  if (arpIsPlain()) {
    for (const n of oldNotes) SS.Engine.noteOff(n, undefined, 'c');
    for (const n of newNotes) SS.Engine.noteOn(n, vel, undefined, lvl);
    return;
  }
  // Replace the notes in one step so the running pattern keeps its rhythm
  for (const n of oldNotes) srcRemove(n);
  newNotes.forEach((n, i) => srcAdd(n, vel, lvl, i));
  arpRebuild();
}
function chordArpOff(notes) {
  for (const n of notes) noteOut(n, 'c');
}

// Lookahead scheduler: a plain timer wakes every 25 ms and places each step on the
// audio clock a little ahead of time, so the rhythm doesn't wobble with the timer.
const ARP_LOOKAHEAD = 0.12;
function arpStepSec() {
  const bpm = Math.max(40, Math.min(240, parseInt(state.arpBpm, 10) || 120));
  return 60 / (bpm * 2); // eighth notes
}
function arpSchedule() {
  const ctx = SS.Engine.getContext();
  if (!ctx) return;
  if (arpIsPlain() || arpHeld.size === 0) {
    stopArpTimer();
    return;
  }
  if (arpNextTime < ctx.currentTime) arpNextTime = ctx.currentTime; // woke up late (background tab): don't burst
  while (arpNextTime < ctx.currentTime + ARP_LOOKAHEAD && arpHeld.size > 0) {
    playArpStep(arpNextTime);
    arpNextTime += arpStepSec();
  }
}

// A seventh chord was chosen (four notes held), but a pattern such as 1-3-5-3 never reaches its 7th.
// Swap one root step for the 7th, so the pattern keeps its length and rhythm. A root after the first step is
// preferred, so the downbeat stays on the root. `byRole` is true for chord pads, whose 7th is already voiced
// next to the other notes; for held keys the 7th is taken from the octave below the root instead.
function withSeventh(seq, nHeld, byRole) {
  if (!seq || nHeld < 4) return seq;
  const degs = seq.map(s => (typeof s === 'number' ? s : s.d));
  if (degs.some(d => d === 7 || d === 14)) return seq;
  let ix = -1;
  for (let k = degs.length - 1; k >= 1; k--) if (degs[k] === 1 || degs[k] === 8) { ix = k; break; }
  if (ix < 0) ix = degs.findIndex(d => d === 1 || d === 8);
  if (ix < 0) return seq;
  const st = seq[ix];
  const oct = byRole ? 0 : (typeof st === 'number' ? 0 : (st.oct || 0)) + (degs[ix] === 8 ? 0 : -1);
  const out = seq.slice();
  out[ix] = oct ? { d: 7, alt: 0, oct } : 7;
  return out;
}
function playArpStep(when) {
  const sorted = [...arpHeld.keys()].sort((a, b) => a - b);
  // Chord pads know each note's role; then degree 1 is the chord's root even when it is not the lowest note
  const byRole = arpFn.size === arpHeld.size && arpHeld.size >= 3;
  const notes = byRole ? sorted.slice().sort((a, b) => arpFn.get(a) - arpFn.get(b)) : sorted;
  // Without a Key, the held notes are recognized as a chord; anything unrecognized counts from its lowest note
  const free = !byRole && arpKeyFree();
  const ch = free ? (recognizeChord(sorted) || { tones: sorted.slice(0, 4), scale: SC_MAJ }) : null;
  const tones = free ? ch.tones : notes;
  const n = tones.length;
  const baseVel = arpHeld.get(sorted[0]) || 0.35;
  const pat = ARP_PATTERNS[state.arpMode] || {};
  let seq = null, shape = null;
  if (state.arpMode === 'custom') seq = parseArpPattern(state.arpCustom) || [1, 3, 5, 3];
  else if (pat.gen) shape = pat.gen(upShape(byRole || free ? tones : sorted));
  else if (pat.seq) seq = pat.seq;
  // A seventh replaces a step and never adds one, so the pattern keeps its length
  if (seq) seq = withSeventh(seq, n, byRole);

  let nextNote = null;
  let cycleLen = 1;
  if (shape) {
    cycleLen = shape.length;
    nextNote = Math.max(0, Math.min(127, shape[arpStep % cycleLen]));
  } else if (seq) {
    cycleLen = seq.length;
    const step = seq[arpStep % cycleLen];
    const deg = typeof step === 'number' ? step : step.d;
    const raw = free ? freeDegreeNote(step, ch) : degreeNote(deg, notes) + (step.alt || 0) + 12 * (step.oct || 0);
    nextNote = deg > 0 ? Math.max(0, Math.min(127, raw)) : null;   // 0 is a rest
  } else {
    nextNote = tones[Math.floor(Math.random() * n)];
  }

  const isDownbeat = (arpStep % Math.max(1, cycleLen)) === 0;
  arpStep++;

  const vel = isDownbeat ? Math.min(1, baseVel * 1.15) : baseVel * 0.88;
  if (arpLastNote !== null) { SS.Engine.noteOff(arpLastNote, when, arpLastSrc); arpLastNote = null; }
  if (nextNote !== null) {
    if (arpLevel !== 1) SS.Engine.setChordStep(arpStepSec());
    SS.Engine.noteOn(nextNote, vel, when, arpLevel);
    arpLastNote = nextNote; arpLastSrc = arpLevel !== 1 ? 'c' : 'm';
  }
}

function startArpTimer() {
  stopArpTimer();
  arpTimer = setInterval(arpSchedule, 25);
}

function stopArpTimer() {
  if (arpTimer) {
    clearInterval(arpTimer);
    arpTimer = 0;
  }
}

function resetArp() {
  stopArpTimer();
  heldShown.clear(); showChordSoon();
  arpSrc.clear();
  arpHeld.clear();
  if (arpLastNote !== null) {
    SS.Engine.noteOff(arpLastNote, undefined, arpLastSrc);
    arpLastNote = null;
  }
}

// ---------- Helpers ----------
function noteLabel(midi) {
  return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

function clampRange() {
  state.leadOctaves = Math.max(1, Math.min(5, parseInt(state.leadOctaves, 10) || 2));
  state.spanOctaves = Math.max(1, Math.min(6, parseInt(state.spanOctaves, 10) || 3));
  const maxBase = Math.max(1, 8 - state.spanOctaves);
  state.baseOctave = Math.max(1, Math.min(maxBase, parseInt(state.baseOctave, 10) || 2));
}

function getScaleNotes(lowOct, numOctaves) {
  const steps = (SCALES[state.scale] || SCALES.major).steps;
  const notes = [];
  const startMidi = (lowOct + 1) * 12 + state.root;
  const endMidi = startMidi + numOctaves * 12;
  for (let oct = lowOct - 1; oct <= lowOct + numOctaves + 1; oct++) {
    for (const st of steps) {
      const n = (oct + 1) * 12 + state.root + st;
      if (n >= startMidi && n <= endMidi) notes.push(n);
    }
  }
  return notes;
}

const BAR_FILTER_SPAN = 16800;   // Hz swept by the bars' vertical filter control (twice the previous range)
// The Y-axis values belong to the bar that is held: each note keeps its own filter, volume and bend
function applyCrossAxis(note, crossNorm, deltaPx, slideCents) {
  const mode = state.yAxis;
  let o;
  if (mode === 'filter') o = { hz: (crossNorm - 0.5) * BAR_FILTER_SPAN, vol: 1, bend: slideCents };
  else if (mode === 'volume') o = { hz: 0, vol: 0.12 + crossNorm * 1.25, bend: slideCents };
  else if (mode === 'pan') o = { hz: 0, vol: 1, bend: slideCents, pan: crossNorm * 2 - 1 };   // low = full left, high = full right
  else if (mode === 'bend') o = { hz: 0, vol: 1, bend: slideCents + Math.max(-200, Math.min(200, (deltaPx / 85) * 100)) };
  else o = { hz: 0, vol: 1, bend: slideCents };
  SS.Engine.setNoteExpr(note, o);
}

function setKeyVisual(note, down) {
  const list = pianoEls.get(note);
  if (list) for (const el of list) el.classList.toggle('down', down);
  const bel = barEls.get(note);
  if (bel) bel.classList.toggle('down', down);
}

function clearAllVisuals() {
  resetArp();
  pianoPointers.clear();
  barPointers.clear();
  chordPointers.clear();
  fretPointers.clear();
  strumPointers.clear();
  handReset();
  pianoEls.forEach(list => list.forEach(el => el.classList.remove('down')));
  barEls.forEach(el => el.classList.remove('down'));
  pedalReset();
  heldShown.clear(); showChordSoon();
  document.querySelectorAll('.slide-cursor').forEach(el => el.remove());
  if (ondesActiveNote !== null) { SS.Engine.noteOff(ondesActiveNote); ondesActiveNote = null; }
  ondesKeysReset();
  ondesRibbonPointer = null; ondesTouchePointer = null;
  if ($('ondesToucheFill')) $('ondesToucheFill').style.height = '0%';
  if ($('ondesToucheVal')) $('ondesToucheVal').textContent = '0%';
  if (SS.Engine && SS.Engine.setTouche) SS.Engine.setTouche(0);
  document.querySelectorAll('.hex-half.down, .hex-node.down, .hex-tri.down, .hex-tri-lab.down, .fret-cell.down, .strum-string.down, .bow-string.down').forEach(el => el.classList.remove('down'));
  activeChordPitchClasses.clear();
  highlightChordTonesOnBars();
}

// ---------- 1. Standard Piano Surface (Never Arpeggiated) ----------
// Lefty swaps the left and right modules of every surface and keeps the usual low-to-high direction.
// Only the Piano and the (sideways) Scale Bars are also reversed, just for fun.
function isLefty() { return !!state.lefty; }

// A MIDI keyboard played into the Lefty piano is mirrored so its keys match the reversed screen.
// The pivot is a D or G-sharp near the middle of the visible range, which keeps white and black keys in place.
function mirrorNote(n) {
  if (!(state.lefty && state.surface === 'piano')) return n;
  const lo = (state.baseOctave + 1) * 12, hi = lo + state.spanOctaves * 12;
  const pivot = 6 * Math.round(((lo + hi) / 2 - 2) / 6) + 2;
  return Math.max(0, Math.min(127, 2 * pivot - n));
}

function buildPianoRow(parent, startNote, octs) {
  const row = document.createElement('div');
  row.className = 'piano-row';
  const lefty = isLefty();
  const totalNotes = octs * 12 + 1;
  const whiteNotes = [];
  for (let i = 0; i < totalNotes; i++) {
    if (!KEY_PATTERN[i % 12]) whiteNotes.push(startNote + i);
  }
  whiteNotes.forEach((n, idx) => {
    const k = document.createElement('div');
    k.className = 'k-white';
    k.dataset.note = n;
    if (n % 12 === 0) k.textContent = 'C' + (Math.floor(n / 12) - 1);
    row.append(k);
    if (!pianoEls.has(n)) pianoEls.set(n, []);
    pianoEls.get(n).push(k);

    const next = n + 1;
    if (next < startNote + totalNotes && KEY_PATTERN[next % 12]) {
      const bk = document.createElement('div');
      bk.className = 'k-black';
      bk.dataset.note = next;
      bk.style[lefty ? 'right' : 'left'] = 'calc(' + (((idx + 1) / whiteNotes.length) * 100) + '% - ' + (50 / whiteNotes.length * 0.65) + '%)';
      bk.style.width = (100 / whiteNotes.length * 0.65) + '%';
      row.append(bk);
      if (!pianoEls.has(next)) pianoEls.set(next, []);
    pianoEls.get(next).push(bk);
    }
  });
  parent.append(row);
}

function buildPiano() {
  clampRange();
  const wrap = $('kbdKeys');
  wrap.replaceChildren();
  pianoEls.clear();

  const kbdVisible = !$('kbdWrap').classList.contains('hidden');
  const isMulti = kbdVisible && !!state.tall;
  wrap.classList.toggle('multi-manual', isMulti);

  if (!isMulti) {
    const startNote = (state.baseOctave + 1) * 12;
    buildPianoRow(wrap, startNote, state.spanOctaves);
  } else {
    const manuals = state.pianoManuals === 3 ? 3 : 2;
    // Upper manuals start higher (organ-style: top manual highest, bottom manual lowest)
    for (let m = manuals - 1; m >= 0; m--) {
      const oct = Math.min(6, state.baseOctave + m);
      buildPianoRow(wrap, (oct + 1) * 12, state.spanOctaves);
    }
  }
}

// ---------- 2. ThumbJam Scale Bars (Sideways or Stacked; Never Arpeggiated) ----------
function buildScaleBars(container, octavesSpan, orientation) {
  container.replaceChildren();
  barEls.clear();
  const isStacked = (orientation === 'stacked');
  container.classList.toggle('tj-bars-h', !isStacked);
  container.classList.toggle('tj-bars-v', isStacked);
  container.classList.toggle('slide-mode', !!state.slide);
  container.dataset.orient = orientation;
  container.classList.toggle('rev', isLefty() && !isStacked && container.id === 'tjBars');

  let rawNotes = getScaleNotes(state.baseOctave, octavesSpan);
  const auto = container.id === 'chordionLead' && state.leadAuto && leadAutoPCs.size;
  if (auto) {   // Auto: only the notes of the last chord, side by side with no gaps
    const lo = rawNotes[0], hi = rawNotes[rawNotes.length - 1];
    // A fixed number of bars: 3 notes per octave for a triad, 4 for a seventh chord, plus the top note, so changing
    // between triads never changes the bar count. Of the possible windows of chord notes, the one that keeps the notes two
    // chords share in the same bars wins (a held finger goes on playing them); next best is the one that best fills the range.
    const k = leadAutoPCs.size;
    const octs = Math.max(1, Math.round((hi - lo) / 12));
    const N = k * octs + 1;
    const T = [];
    for (let n = Math.max(0, lo - 24); n <= Math.min(127, hi + 24); n++) if (leadAutoPCs.has(n % 12)) T.push(n);
    if (T.length >= N) {
      let best = -1, bestScore = -Infinity;
      for (let s = 0; s + N <= T.length; s++) {
        let same = 0;
        if (leadAutoPrev && leadAutoPrev.length === N) for (let i = 0; i < N; i++) if (leadAutoPrev[i] === T[s + i]) same++;
        const score = same * 1000 - (Math.abs(T[s] - lo) + Math.abs(T[s + N - 1] - hi));
        if (score > bestScore) { bestScore = score; best = s; }
      }
      rawNotes = T.slice(best, best + N);
    }
    leadAutoPrev = rawNotes.slice();
  }
  container.classList.toggle('auto-lead', !!auto);
  currentScaleNotes = rawNotes;
  const ordered = isStacked ? [...rawNotes].reverse() : rawNotes;

  for (const n of ordered) {
    const isRoot = (((n - state.root) % 12 + 12) % 12) === 0;
    const bar = document.createElement('div');
    bar.className = (isStacked ? 'scale-bar-h' : 'scale-bar-v') + (isRoot ? ' root' : '');
    bar.dataset.note = n;
    bar.innerHTML = '<span class="sb-line"></span><span class="sb-name">' + noteLabel(n) + '</span>';
    container.append(bar);
    barEls.set(n, bar);
  }
  highlightChordTonesOnBars();
}

function wireScaleBars(container) {
  const viaArp = container.id === 'tjBars';   // the lead strip of Chords + Lead is a melody line: never arpeggiated
  const bnOn = (n, v) => (viaArp ? noteIn(n, v) : SS.Engine.noteOn(n, v));
  const bnOff = n => (viaArp ? noteOut(n) : SS.Engine.noteOff(n));
  const getBarMetrics = (clientX, clientY) => {
    const r = container.getBoundingClientRect();
    const isStacked = container.dataset.orient === 'stacked';
    const xNorm = Math.max(0, Math.min(0.9999, (clientX - r.left) / Math.max(1, r.width)));
    const yNorm = Math.max(0, Math.min(0.9999, (clientY - r.top) / Math.max(1, r.height)));

    const rev = container.classList.contains('rev');
    const pitchNorm = isStacked ? yNorm : (rev ? 0.9999 - xNorm : xNorm);
    const crossNorm = isStacked ? xNorm : (1 - yNorm);

    const sel = isStacked ? '.scale-bar-h' : '.scale-bar-v';
    const bars = [...container.querySelectorAll(sel)];
    if (!bars.length) return null;
    const fIdx = pitchNorm * bars.length;
    const idx = Math.min(bars.length - 1, Math.max(0, Math.floor(fIdx)));
    return { bar: bars[idx], bars, idx, fIdx, pitchNorm, crossNorm, isStacked };
  };

  // Continuous Theremin pitch at the finger, centered on each bar's pitch line
  const slideMidiAt = m => {
    const pos = Math.max(0, Math.min(m.bars.length - 1, m.fIdx - 0.5));
    const i0 = Math.floor(pos);
    const i1 = Math.min(m.bars.length - 1, i0 + 1);
    const n0 = Number(m.bars[i0].dataset.note);
    const n1 = Number(m.bars[i1].dataset.note);
    return n0 + (pos - i0) * (n1 - n0);
  };

  const updateCursorLine = (cur, m) => {
    if (!cur.cursorEl) {
      const line = document.createElement('div');
      line.className = 'slide-cursor';
      container.append(line);
      cur.cursorEl = line;
    }
    const rev = container.classList.contains('rev');
    const pct = ((rev && !m.isStacked ? 1 - m.pitchNorm : m.pitchNorm) * 100).toFixed(3) + '%';
    if (m.isStacked) {
      cur.cursorEl.style.top = pct;
      cur.cursorEl.style.left = '0';
    } else {
      cur.cursorEl.style.left = pct;
      cur.cursorEl.style.top = '0';
    }
  };

  container.addEventListener('pointerdown', e => {
    const m = getBarMetrics(e.clientX, e.clientY);
    if (!m) return;
    e.preventDefault();
    try { container.setPointerCapture(e.pointerId); } catch (err) {}

    const note = Number(m.bar.dataset.note);
    const vel = (state.yAxis === 'filter' || state.yAxis === 'volume') ? (0.45 + m.crossNorm * 0.55) : 0.88;
    const startCrossPx = m.isStacked ? e.clientX : e.clientY;
    const startCents = state.slide ? (slideMidiAt(m) - note) * 100 : 0;
    applyCrossAxis(note, m.crossNorm, 0, startCents);

    const entry = {
      anchorNote: note,
      currentNote: note,
      startCrossPx,
      el: m.bar,
      cursorEl: null,
      box: container, x: e.clientX, y: e.clientY
    };

    if (state.slide) {
      updateCursorLine(entry, m);
    } else {
      m.bar.classList.add('down');
    }

    barPointers.set(e.pointerId, entry);
    bnOn(note, vel);
  });

  container.addEventListener('pointermove', e => {
    const cur = barPointers.get(e.pointerId);
    if (!cur) return;
    cur.x = e.clientX; cur.y = e.clientY;
    const m = getBarMetrics(e.clientX, e.clientY);
    if (!m) return;

    let slideCents = 0;
    if (state.slide) {
      if (cur.el) cur.el.classList.remove('down');
      updateCursorLine(cur, m);

      slideCents = (slideMidiAt(m) - cur.anchorNote) * 100;
    } else {
      if (cur.cursorEl) { cur.cursorEl.remove(); cur.cursorEl = null; }
      const centerIdx = Math.min(m.bars.length - 1, Math.max(0, Math.round(m.fIdx - 0.5)));
      const visualBar = m.bars[centerIdx];
      if (visualBar && visualBar !== cur.el) {
        cur.el.classList.remove('down');
        visualBar.classList.add('down');
        cur.el = visualBar;
      }

      const hoveredNote = Number(m.bar.dataset.note);
      if (hoveredNote !== cur.currentNote) {
        const vel = (state.yAxis === 'filter' || state.yAxis === 'volume') ? (0.45 + m.crossNorm * 0.55) : 0.88;
        bnOff(cur.anchorNote);   // the sounding voice (it may have been retuned by a chord change)
        bnOn(hoveredNote, vel);
        cur.currentNote = hoveredNote;
        cur.anchorNote = hoveredNote;
      }
      slideCents = (cur.currentNote - cur.anchorNote) * 100;
    }

    const deltaPx = m.isStacked ? (e.clientX - cur.startCrossPx) : (cur.startCrossPx - e.clientY);
    applyCrossAxis(state.slide ? cur.anchorNote : cur.currentNote, m.crossNorm, deltaPx, slideCents);
  });

  const up = e => {
    const cur = barPointers.get(e.pointerId);
    if (!cur) return;
    barPointers.delete(e.pointerId);
    if (cur.el) cur.el.classList.remove('down');
    if (cur.cursorEl) { cur.cursorEl.remove(); cur.cursorEl = null; }
    bnOff(cur.anchorNote);
  };
  container.addEventListener('pointerup', up);
  container.addEventListener('pointercancel', up);

  // After the bars were rebuilt (Auto lead on a chord change): a finger still down glides to the note now under it,
  // retuning the same voice, so there is no new attack
  container._retune = () => {
    for (const cur of barPointers.values()) {
      if (cur.box !== container) continue;
      const m = getBarMetrics(cur.x, cur.y);
      if (!m) continue;
      // With Slide, snap to the nearest bar's note (the pitch between two chord notes would sound out of tune)
      const near = m.bars[Math.max(0, Math.min(m.bars.length - 1, Math.round(m.fIdx - 0.5)))];
      const target = state.slide ? Number(near.dataset.note) : Number(m.bar.dataset.note);
      if (!state.slide) {
        cur.currentNote = target;
        cur.el = m.bar;
        m.bar.classList.add('down');
      } else if (cur.cursorEl) { cur.cursorEl = null; updateCursorLine(cur, m); }
      const deltaPx = m.isStacked ? (cur.x - cur.startCrossPx) : (cur.startCrossPx - cur.y);
      applyCrossAxis(cur.anchorNote, m.crossNorm, deltaPx, (target - cur.anchorNote) * 100);
    }
  };
}

// ---------- 3. Chordion Harmonic Proximity Split-Pad Grid (with Dominant 7th on Secondary Chords!) ----------
function buildHarmonicChords() {
  let chordSteps = (SCALES[state.scale] || SCALES.major).steps;
  if (chordSteps.length !== 7) {
    chordSteps = (state.scale === 'minPent' || state.scale === 'blues') ? SCALES.minor.steps : SCALES.major.steps;
  }
  const ROMANS = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  const baseMidi = (state.baseOctave + 1) * 12 + state.root;

  const makeDeg = deg => {
    const n1 = baseMidi + chordSteps[deg];
    const n3 = baseMidi + chordSteps[(deg + 2) % 7] + (deg + 2 >= 7 ? 12 : 0);
    const n5 = baseMidi + chordSteps[(deg + 4) % 7] + (deg + 4 >= 7 ? 12 : 0);
    const n7 = baseMidi + chordSteps[(deg + 6) % 7] + (deg + 6 >= 7 ? 12 : 0);

    const thirdInt = n3 - n1;
    const fifthInt = n5 - n1;
    let qual = '';
    if (thirdInt === 3 && fifthInt === 6) qual = 'dim';
    else if (thirdInt === 3) qual = 'm';
    else if (thirdInt === 4 && fifthInt === 8) qual = 'aug';

    const rootName = NOTE_NAMES[n1 % 12];
    const triadNotes = [n1, n3, n5];
    const triadLabel = rootName + qual;

    // For minor degrees (ii, iii, vi), offer the Secondary Dominant 7th (major 3rd + minor 7th, e.g. D7, E7, A7 in C major)
    // in the bottom half so you can play V7/V, V7/vi, V7/ii right from the pad!
    let seventhNotes, seventhLabel;
    if (qual === 'm') {
      seventhNotes = [n1, n1 + 4, n1 + 7, n1 + 10];
      seventhLabel = rootName + '7';
    } else if (qual === 'dim') {
      seventhNotes = [n1, n3, n5, n7];
      seventhLabel = rootName + 'm7♭5';
    } else {
      seventhNotes = [n1, n3, n5, n7];
      seventhLabel = deg === 4 ? (rootName + '7') : (rootName + 'maj7');
    }

    return { roman: ROMANS[deg], triadLabel, triadNotes, seventhLabel, seventhNotes };
  };

  // Harmonic proximity layout:
  // Row 1: IV | I | V | vi
  // Row 2: ii (with II7) | iii (with III7) | vii° | I7 (dominant 7th of I -> V7/IV, e.g. C7 in C major!)
  const order = [3, 0, 4, 5, 1, 2, 6];
  const grid = order.map(makeDeg);

  // 8th pad: I7 (Dominant 7th on the tonic, e.g. C7 in C major -> resolves to F) + Isus4 on top
  const iRoot = baseMidi + chordSteps[0];
  grid.push({
    roman: 'Isus / I7',
    triadLabel: NOTE_NAMES[iRoot % 12] + 'sus4',
    triadNotes: [iRoot, iRoot + 5, iRoot + 7],
    seventhLabel: NOTE_NAMES[iRoot % 12] + '7',
    seventhNotes: [iRoot, iRoot + 4, iRoot + 7, iRoot + 10]
  });

  // Smooth voice leading: every chord takes the inversion that sits closest to the tonic chord,
  // so moving between neighboring pads changes as few notes, by as little, as possible
  const tonic = grid.find(g => g.roman === 'I') || grid[0];
  const ctr = tonic.triadNotes.reduce((s, n) => s + n, 0) / tonic.triadNotes.length;
  const near = n => { let m = n; while (m >= ctr + 6) m -= 12; while (m < ctr - 6) m += 12; return m; };
  const voice = ns => ns.map(near);   // stays in chord order (root, third, fifth, seventh): the arpeggiator relies on it
  for (const g of grid) { g.triadNotes = voice(g.triadNotes); g.seventhNotes = voice(g.seventhNotes); }
  return grid;
}

function highlightChordTonesOnBars() {
  barEls.forEach((el, note) => {
    const pc = ((note % 12) + 12) % 12;
    el.classList.toggle('chord-tone', activeChordPitchClasses.has(pc));
  });
  const on = activeChordPitchClasses.size > 0;
  for (const id of ['tjBars', 'chordionLead']) { const c = $(id); if (c) c.classList.toggle('chord-active', on); }
}

function recomputeActiveChordPCs() {
  activeChordPitchClasses.clear();
  for (const entry of chordPointers.values()) {
    for (const n of entry.notes) activeChordPitchClasses.add(((n % 12) + 12) % 12);
  }
  // Auto lead: a new chord (three notes or more) redraws the lead strip with its notes; it stays after the pad is let go
  if (state.leadAuto && state.surface === 'chordion' && activeChordPitchClasses.size >= 3 &&
      [...activeChordPitchClasses].sort().join() !== [...leadAutoPCs].sort().join()) {
    leadAutoPCs = new Set(activeChordPitchClasses);
    const lead = $('chordionLead');
    lead.querySelectorAll('.slide-cursor').forEach(el => el.remove());
    buildScaleBars(lead, state.leadOctaves, state.barsDir);
    if (lead._retune) lead._retune();
  }
  highlightChordTonesOnBars();
}

// Chord volume is a plain loudness trim, so it never changes the tone (velocity would also open the filter)
function chordVelocity() { return 0.7; }
function chordLevel() { const l = Math.max(0, Math.min(1.8, state.chordVol * 1.8)); return l === 1 ? 1.0001 : l; }   // never exactly 1: the engine treats 1 as a melody note

function buildChordion() {
  leadAutoPCs = new Set(); leadAutoPrev = null;   // a rebuilt surface starts from the whole scale
  const padGrid = $('chordionPads');
  padGrid.replaceChildren();

  if (state.chordLayout === 'hex') {
    buildNavichordHex(padGrid);
  } else {
    padGrid.className = 'chordion-pads';
    const chords = buildHarmonicChords();
    chords.forEach((ch, idx) => {
      const cell = document.createElement('div');
      cell.className = 'hex-cell' + (idx === 1 ? ' tonic' : '');

      const topBtn = document.createElement('button');
      topBtn.type = 'button';
      topBtn.className = 'hex-half top';
      topBtn.innerHTML = '<span class="cp-roman">' + ch.roman + '</span><span class="cp-name">' + ch.triadLabel + '</span>';
      topBtn._chordNotes = ch.triadNotes;

      const botBtn = document.createElement('button');
      botBtn.type = 'button';
      botBtn.className = 'hex-half bot';
      botBtn.innerHTML = '<span class="cp-name7">' + ch.seventhLabel + '</span>';
      botBtn._chordNotes = ch.seventhNotes;

      cell.append(topBtn, botBtn);
      padGrid.append(cell);
    });
  }

  buildScaleBars($('chordionLead'), state.leadOctaves, state.barsDir);
  buildPedal();
}

// Pedal (Tall only): one octave of the scale as plain bass buttons below the lead strip, two octaves under its lowest note
// (never below C1). No Y-axis, no arpeggiator: a bar just sounds a steady low note while it is held.
const PEDAL_VEL = 0.85;
let pedalReset = () => {};
// The pedal strip is created here when the page doesn't already have it, so an older index.html can't break the surface
function pedalEl() {
  let ped = $('chordionPedal');
  if (!ped) {
    ped = document.createElement('div');
    ped.id = 'chordionPedal';
    ped.className = 'tj-bars-h chordion-pedal hidden';
    ped.title = 'Pedal: bass notes two octaves below the lead strip. Hold one under a chord';
    $('chordionWrap').append(ped);
  }
  return ped;
}
function buildPedal() {
  const ped = pedalEl();
  const on = $('kbdWrap').classList.contains('tall');
  const stacked = state.barsDir === 'stacked';   // rotated bars: the pedal is a column beside the lead strip, same pitch direction
  ped.classList.toggle('hidden', !on);
  ped.classList.toggle('tj-bars-h', !stacked);
  ped.classList.toggle('tj-bars-v', stacked);
  ped.dataset.orient = stacked ? 'stacked' : 'sideways';
  $('chordionWrap').classList.toggle('has-pedal', on);
  $('chordionWrap').classList.toggle('pedal-side', on && stacked);
  ped.replaceChildren();
  pedalReset();
  if (!on) return;
  let notes = getScaleNotes(Math.max(1, state.baseOctave - 2), 1);
  if (stacked) notes = notes.slice().reverse();
  for (const n of notes) {
    const bar = document.createElement('div');
    bar.className = (stacked ? 'scale-bar-h' : 'scale-bar-v') + ((((n - state.root) % 12 + 12) % 12) === 0 ? ' root' : '');
    bar.dataset.note = n;
    bar.innerHTML = '<span class="sb-line"></span><span class="sb-name">' + noteLabel(n) + '</span>';
    ped.append(bar);
  }
}
function wirePedal() {
  const ped = pedalEl();
  const held = new Map();   // pointerId -> { n, el }
  const barAt = (x, y) => {
    const bars = ped.children;
    if (!bars.length) return null;
    const r = ped.getBoundingClientRect();
    const t = ped.dataset.orient === 'stacked' ? (y - r.top) / Math.max(1, r.height) : (x - r.left) / Math.max(1, r.width);
    return bars[Math.max(0, Math.min(bars.length - 1, Math.floor(t * bars.length)))];
  };
  const sound = (id, el) => {
    const n = Number(el.dataset.note);
    el.classList.add('down');
    SS.Engine.noteOn(n, PEDAL_VEL);
    held.set(id, { n, el });
  };
  const stop = id => {
    const h = held.get(id);
    if (!h) return false;
    held.delete(id);
    h.el.classList.remove('down');
    SS.Engine.noteOff(h.n);
    return true;
  };
  pedalReset = () => { for (const id of [...held.keys()]) stop(id); };
  ped.addEventListener('pointerdown', e => {
    const el = barAt(e.clientX, e.clientY);
    if (!el) return;
    e.preventDefault();
    try { ped.setPointerCapture(e.pointerId); } catch (err) {}
    sound(e.pointerId, el);
  });
  ped.addEventListener('pointermove', e => {
    const h = held.get(e.pointerId);
    if (!h) return;
    const el = barAt(e.clientX, e.clientY);
    if (el && el !== h.el) { stop(e.pointerId); sound(e.pointerId, el); }   // sliding along the pedals changes the note
  });
  const up = e => { stop(e.pointerId); };
  ped.addEventListener('pointerup', up);
  ped.addEventListener('pointercancel', up);
}

function wireChordionPads() {
  const padGrid = $('chordionPads');

  const resolvePadTarget = (clientX, clientY, rawTarget) => {
    if (state.chordLayout === 'hex') {
      return getHexTouchTarget(padGrid, clientX, clientY, rawTarget);
    }
    const btn = rawTarget && rawTarget.closest ? rawTarget.closest('.hex-half') : null;
    if (!btn || !btn._chordNotes) return null;
    return { notes: btn._chordNotes, els: [btn], key: 'pad:' + btn._chordNotes.join(',') };
  };

  const refreshDownHighlights = () => {
    padGrid.querySelectorAll('.hex-half.down, .hex-node.down, .hex-tri.down, .hex-tri-lab.down').forEach(el => el.classList.remove('down'));
    for (const entry of chordPointers.values()) {
      for (const el of entry.els) el.classList.add('down');
    }
  };

  padGrid.addEventListener('pointerdown', e => {
    const hit = resolvePadTarget(e.clientX, e.clientY, e.target);
    if (!hit) return;
    e.preventDefault();
    try { padGrid.setPointerCapture(e.pointerId); } catch (err) {}
    chordPointers.set(e.pointerId, hit);
    refreshDownHighlights();
    recomputeActiveChordPCs();
    chordArpOn(hit.notes, chordVelocity());
  });

  padGrid.addEventListener('pointermove', e => {
    const cur = chordPointers.get(e.pointerId);
    if (!cur) return;
    const raw = document.elementFromPoint(e.clientX, e.clientY);
    const hit = resolvePadTarget(e.clientX, e.clientY, raw);
    if (hit && hit.key !== cur.key) {
      const oldNotes = cur.notes;
      chordPointers.set(e.pointerId, hit);
      refreshDownHighlights();
      recomputeActiveChordPCs();
      chordArpSwap(oldNotes, hit.notes, chordVelocity());
    }
  });

  const up = e => {
    const cur = chordPointers.get(e.pointerId);
    if (!cur) return;
    chordPointers.delete(e.pointerId);
    refreshDownHighlights();
    recomputeActiveChordPCs();
    chordArpOff(cur.notes);
  };
  padGrid.addEventListener('pointerup', up);
  padGrid.addEventListener('pointercancel', up);
}

// ---------- 4. Ondes Martenot Surface (Left: Touche d'Intensité, Right: Chromatic Ribbon + Piano Landmarks) ----------
let ondesActiveNote = null;
let ondesRibbonPointer = null;
let ondesTouchePointer = null;
const ondesKeyStack = [];        // keys held on the Ondes keyboard, newest last (only the newest sounds)
let ondesKeysUseTouche = false;
let ondesKeysReset = () => {};

function buildOndes() {
  clampRange();
  const span = Math.min(6, state.spanOctaves);
  const startMidi = (state.baseOctave + 1) * 12; // C of baseOctave
  const totalSemi = span * 12 + 1;

  // Top piano-key landmark strip aligned 1-to-1 with chromatic cells
  const ref = $('ondesKeysRef');
  ref.replaceChildren();
  for (let i = 0; i < totalSemi; i++) {
    const n = startMidi + i;
    const isBlack = KEY_PATTERN[n % 12] === 1;
    const cell = document.createElement('div');
    cell.className = isBlack ? 'ok-cell ok-black' : 'ok-cell ok-white';
    cell.dataset.note = n;
    if (n % 12 === 0) cell.textContent = 'C' + (Math.floor(n / 12) - 1);
    ref.append(cell);
  }

  // Chromatic continuous ribbon
  const rib = $('ondesRibbon');
  rib.replaceChildren();
  rib.className = 'tj-bars-h slide-mode ondes-ribbon';
  rib.dataset.orient = 'sideways';
  for (let i = 0; i < totalSemi; i++) {
    const n = startMidi + i;
    const isC = (n % 12 === 0);
    const bar = document.createElement('div');
    bar.className = 'scale-bar-v' + (isC ? ' root' : '');
    bar.dataset.note = n;
    bar.innerHTML = '<span class="sb-line"></span>' + (isC ? '<span class="sb-name">C' + (Math.floor(n / 12) - 1) + '</span>' : '');
    rib.append(bar);
  }
}

function wireOndes() {
  // Left-hand Touche d'Intensité pad
  const pad = $('ondesTouche');
  const fill = $('ondesToucheFill');
  const lbl = $('ondesToucheVal');

  const updateToucheFromEvent = (e, isDown = false) => {
    const r = pad.getBoundingClientRect();
    const yNorm = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / Math.max(1, r.height)));
    fill.style.height = (yNorm * 100).toFixed(1) + '%';
    lbl.textContent = Math.round(yNorm * 100) + '%';
    // Tapping directly into the upper part of the Touche triggers a crisp percussive strike; starting low and sliding up swells smoothly
    SS.Engine.setTouche(yNorm, isDown && yNorm >= 0.3);
  };

  pad.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch (err) {}
    ondesTouchePointer = e.pointerId;
    if (ondesKeyStack.length) ondesKeysUseTouche = true;
    ondesSyncGate();
    pad.classList.add('down');
    updateToucheFromEvent(e, true);
  });
  pad.addEventListener('pointermove', e => {
    if (ondesTouchePointer !== e.pointerId) return;
    updateToucheFromEvent(e, false);
  });
  const toucheUp = e => {
    if (ondesTouchePointer !== e.pointerId) return;
    ondesTouchePointer = null;
    pad.classList.remove('down');
    fill.style.height = '0%';
    lbl.textContent = '0%';
    SS.Engine.setTouche(0);
  };
  pad.addEventListener('pointerup', toucheUp);
  pad.addEventListener('pointercancel', toucheUp);

  // Right-hand Chromatic Ribbon (always continuous Slide + amber cursor)
  const rib = $('ondesRibbon');
  let cursorEl = null;

  const ribbonMetrics = (clientX, clientY) => {
    const r = rib.getBoundingClientRect();
    const xNorm = Math.max(0, Math.min(0.9999, (clientX - r.left) / Math.max(1, r.width)));
    const bars = [...rib.querySelectorAll('.scale-bar-v')];
    if (!bars.length) return null;
    const fIdx = xNorm * bars.length;
    const idx = Math.min(bars.length - 1, Math.max(0, Math.floor(fIdx)));
    return { bar: bars[idx], bars, fIdx, xNorm };
  };

  const setCursor = xNorm => {
    if (!cursorEl) {
      cursorEl = document.createElement('div');
      cursorEl.className = 'slide-cursor';
      rib.append(cursorEl);
    }
    cursorEl.style.left = (xNorm * 100).toFixed(3) + '%';
    cursorEl.style.top = '0';
  };

  rib.addEventListener('pointerdown', e => {
    const m = ribbonMetrics(e.clientX, e.clientY);
    if (!m) return;
    e.preventDefault();
    try { rib.setPointerCapture(e.pointerId); } catch (err) {}
    ondesRibbonPointer = e.pointerId;
    ondesKeysReset();
    const note = Number(m.bar.dataset.note);
    if (ondesActiveNote !== null && ondesActiveNote !== note) {
      SS.Engine.noteOff(ondesActiveNote);
    }
    ondesActiveNote = note;
    setCursor(m.xNorm);
    SS.Engine.noteOn(note, 0.9);
  });

  rib.addEventListener('pointermove', e => {
    if (ondesRibbonPointer !== e.pointerId || ondesActiveNote === null) return;
    const m = ribbonMetrics(e.clientX, e.clientY);
    if (!m) return;
    setCursor(m.xNorm);
    const pos = Math.max(0, Math.min(m.bars.length - 1, m.fIdx - 0.5));
    const i0 = Math.floor(pos);
    const i1 = Math.min(m.bars.length - 1, i0 + 1);
    const frac = pos - i0;
    const n0 = Number(m.bars[i0].dataset.note);
    const n1 = Number(m.bars[i1].dataset.note);
    const targetMidi = n0 + frac * (n1 - n0);
    SS.Engine.setNoteBend(ondesActiveNote, (targetMidi - ondesActiveNote) * 100);
  });

  const ribUp = e => {
    if (ondesRibbonPointer !== e.pointerId) return;
    ondesRibbonPointer = null;
    if (cursorEl) { cursorEl.remove(); cursorEl = null; }
    if (ondesActiveNote !== null) {
      SS.Engine.noteOff(ondesActiveNote);
      ondesActiveNote = null;
    }
  };
  rib.addEventListener('pointerup', ribUp);
  rib.addEventListener('pointercancel', ribUp);

  // Keyboard (Tall mode): the strip above the ribbon becomes playable, one note at a time like the real instrument.
  // Holding a key and moving the finger sideways shifts the whole keyboard and bends the note up to a semitone
  // (the lateral vibrato of the real keys). As with the ribbon, the Touche sets the loudness.
  const keys = $('ondesKeysRef');
  const cellW = () => { const c = keys.firstElementChild; return c ? Math.max(4, c.getBoundingClientRect().width) : 20; };
  const top = () => ondesKeyStack[ondesKeyStack.length - 1];
  const shift = (dx, animate) => {
    keys.style.transition = animate ? 'transform 0.14s ease-out' : 'none';
    keys.style.transform = dx ? 'translateX(' + dx.toFixed(1) + 'px)' : '';
  };
  const sound = k => {
    k.x0 = k.x;
    SS.Engine.setNoteBend(k.note, 0);
    SS.Engine.noteOn(k.note, 0.9);
    shift(0, true);
  };
  ondesKeysReset = () => {
    const t = top();
    if (t) SS.Engine.noteOff(t.note);
    for (const k of ondesKeyStack) k.el.classList.remove('down');
    ondesKeyStack.length = 0;
    ondesKeysUseTouche = false;
    shift(0, true);
    ondesSyncGate();
  };
  keys.addEventListener('pointerdown', e => {
    if (!$('kbdWrap').classList.contains('tall')) return;
    const el = e.target.closest('.ok-cell');
    if (!el) return;
    e.preventDefault();
    try { keys.setPointerCapture(e.pointerId); } catch (err) {}
    if (ondesActiveNote !== null) {   // the keyboard takes over from the ribbon
      SS.Engine.noteOff(ondesActiveNote); ondesActiveNote = null; ondesRibbonPointer = null;
      if (cursorEl) { cursorEl.remove(); cursorEl = null; }
    }
    const prev = top();
    if (prev) SS.Engine.noteOff(prev.note);
    if (ondesTouchePointer !== null) ondesKeysUseTouche = true;
    const k = { id: e.pointerId, note: Number(el.dataset.note), el, x: e.clientX, x0: e.clientX };
    ondesKeyStack.push(k);
    el.classList.add('down');
    ondesSyncGate();
    sound(k);
  });
  keys.addEventListener('pointermove', e => {
    const k = ondesKeyStack.find(q => q.id === e.pointerId);
    if (!k) return;
    k.x = e.clientX;
    if (k !== top()) return;
    const w = cellW();
    const dx = Math.max(-w, Math.min(w, e.clientX - k.x0));
    shift(dx, false);
    SS.Engine.setNoteBend(k.note, dx / w * 100);
  });
  const keyUp = e => {
    const i = ondesKeyStack.findIndex(q => q.id === e.pointerId);
    if (i < 0) return;
    const k = ondesKeyStack[i], wasTop = k === top();
    ondesKeyStack.splice(i, 1);
    k.el.classList.remove('down');
    if (wasTop) {
      SS.Engine.noteOff(k.note);
      const t = top();
      if (t) sound(t);    // back to the key still held
      else shift(0, true);
    }
    if (!ondesKeyStack.length) ondesKeysUseTouche = false;
    ondesSyncGate();
  };
  keys.addEventListener('pointerup', keyUp);
  keys.addEventListener('pointercancel', keyUp);
}

// As on the real instrument, the Touche controls the loudness of both the keys and the ribbon
function ondesSyncGate() {
  if (state.surface !== 'ondes') return;
  SS.Engine.setToucheGate(true);
}

// ---------- 5. Tunable Fretboard (with Strum Mode & Custom Open-String Tuning) ----------
const FRET_TUNINGS = {
  guitar:   { name: 'Guitar (E-A-D-G-B-E)',     strings: [64, 59, 55, 50, 45, 40] }, // high -> low
  ukulele:  { name: 'Ukulele (Re-entrant G4-C4-E4-A4)', strings: [69, 64, 60, 67] },
  ukuleleL: { name: 'Ukulele Low-G (G3-C4-E4-A4)',      strings: [69, 64, 60, 55] },
  violin:   { name: 'Violin / Mando (G-D-A-E)', strings: [76, 69, 62, 55] },
  fourths:  { name: 'GeoShred (All 4ths)',      strings: [65, 60, 55, 50, 45, 40] }
};
const fretPointers = new Map();       // Fingered mode: pointerId -> { anchorNote, currentNote, sIdx, strEl, el, cursorEl }
const strumActiveNotes = new Map();   // Strum mode: string index -> note ringing now
const strumPointers = new Map();      // Strum mode: pointerId -> { x, y, el, plucked }

// ---------- Strum and Bow modes: the left hand frets, the right hand plays the pads under the neck ----------
// Each string sounds the highest fret held on it (so hammer-ons and pull-offs work); a string with no finger
// is open; a finger on the nut mutes it. The bar row above the first string frets every string at once.
// In the short (not Tall) layout, the neck is replaced by chord strips that fret all strings for you.
const handTouches = new Map();        // pointerId -> { sIdx (-1 = bar), fret, el, strEl, y0, pos0, bend }
let chordFrets = null;                // frets per string from a held chord strip (null entry = muted)
let chordPointer = null;

function getActiveStrings() {
  if (state.fretTuning === 'custom' && Array.isArray(state.customStrings) && state.customStrings.length >= 3) {
    return state.customStrings;
  }
  return (FRET_TUNINGS[state.fretTuning] || FRET_TUNINGS.guitar).strings;
}

// What a string plays now: { note, bend } or null when muted
function stringState(s) {
  const open = getActiveStrings()[s];
  if (open === undefined) return null;
  let best = 0, win = null, mute = false;
  for (const t of handTouches.values()) {
    if (t.sIdx !== s && t.sIdx !== -1) continue;
    if (t.fret === 0) { mute = true; continue; }
    if (t.fret > best || (t.fret === best && t.sIdx === s)) { best = t.fret; win = t; }
  }
  if (mute) return null;
  if (chordFrets) {
    const cf = chordFrets[s];
    if (cf === null && !win) return null;
    if (cf !== null && cf > best) { best = cf; win = null; }
  }
  return { note: open + best, bend: win && win.sIdx === s ? (win.bend || 0) : 0 };
}

// Chord strip voicing: on each string, the lowest fret (0-4) that gives a chord tone. Low strings below the
// first one that plays the chord's root are muted, as long as at least three strings still sound.
function chordVoicing(notes) {
  const strings = getActiveStrings();
  const pcs = new Set(notes.map(n => ((n % 12) + 12) % 12)), rootPc = ((notes[0] % 12) + 12) % 12;
  const frets = strings.map(open => { for (let f = 0; f <= 4; f++) if (pcs.has((open + f) % 12)) return f; return null; });
  const order = strings.map((o, i) => i).sort((a, b) => strings[a] - strings[b]);   // lowest pitch first
  const sounding = () => frets.filter(f => f !== null).length;
  for (const i of order) {
    if (frets[i] !== null && (strings[i] + frets[i]) % 12 === rootPc) break;
    if (sounding() <= 3) break;
    frets[i] = null;
  }
  return frets;
}

function padPctNow() {
  const k = !$('kbdWrap').classList.contains('tall') ? 'smart' : (state.fretBow ? 'bow' : 'strum');
  const d = { strum: 38, bow: 18, smart: 48 }[k];
  const v = state.padPct && Number(state.padPct[k]);
  return Math.max(10, Math.min(70, Number.isFinite(v) && v ? v : d));
}
function padPctSet(delta) {
  const k = !$('kbdWrap').classList.contains('tall') ? 'smart' : (state.fretBow ? 'bow' : 'strum');
  state.padPct = Object.assign({ strum: 38, bow: 18, smart: 48 }, state.padPct);
  state.padPct[k] = Math.max(10, Math.min(70, padPctNow() + delta));
}

function buildFretboard() {
  const wrap = $('fretWrap');
  wrap.replaceChildren();
  handReset(true);
  const strings = getActiveStrings();
  const frets = Math.max(4, Math.min(15, state.fretCount || 12)) + 1; // 0 (nut / open) .. fretCount
  const dots = new Set([3, 5, 7, 9, 12]);
  const hand = !!(state.fretStrum || state.fretBow);
  const smart = hand && !$('kbdWrap').classList.contains('tall');   // short layout: chord strips instead of the neck
  wrap.classList.toggle('slide-mode', (!!state.slide && !hand) || state.fretBow);
  wrap.classList.toggle('strum-on', hand);
  wrap.classList.toggle('bow-on', !!state.fretBow);
  wrap.classList.toggle('smart', smart);
  wrap.classList.toggle('lefty', isLefty());

  if (smart) {
    const strip = document.createElement('div');
    strip.className = 'chord-strips';
    for (const ch of buildHarmonicChords()) {
      const col = document.createElement('div');
      col.className = 'chord-strip';
      for (const [notes, label, half] of [[ch.triadNotes, ch.triadLabel, 'top'], [ch.seventhNotes, ch.seventhLabel, 'bot']]) {
        const b = document.createElement('div');
        b.className = 'cs-half ' + half;
        b._notes = notes;
        b.innerHTML = (half === 'top' ? '<span class="cp-roman">' + ch.roman + '</span>' : '') + '<span class="cp-name">' + label + '</span>';
        col.append(b);
      }
      strip.append(col);
    }
    wrap.append(strip);
  } else {
    const neck = document.createElement('div');
    neck.className = 'fret-neck';
    const rows = hand ? [-1, ...strings.map((o, i) => i)] : strings.map((o, i) => i);
    for (const sIdx of rows) {
      const row = document.createElement('div');
      const openMidi = strings[sIdx];
      row.className = 'fret-string' + (sIdx === -1 ? ' barre' : '');
      if (sIdx >= 0) row.dataset.open = openMidi;
      row.dataset.sidx = sIdx;
      for (let f = 0; f < frets; f++) {
        const cell = document.createElement('div');
        cell.dataset.fret = f;
        cell.dataset.sidx = sIdx;
        if (sIdx === -1) {
          cell.className = 'fret-cell' + (f === 0 ? ' open' : '');
          cell.innerHTML = '<span class="fn">' + (f === 0 ? '✕' : (f === 1 ? 'Bar 1' : f)) + '</span>';
          cell.title = f === 0 ? 'Mute all strings' : 'Bar at fret ' + f;
        } else {
          const n = openMidi + f;
          const isRoot = (((n - state.root) % 12 + 12) % 12) === 0;
          cell.className = 'fret-cell' + (f === 0 ? ' open' : '') + (isRoot ? ' root' : '') + (dots.has(f) && sIdx === Math.floor(strings.length / 2) ? ' dot-fret' : '');
          cell.dataset.note = n;
          const nm = (f === 0 || isRoot ? noteLabel(n) : NOTE_NAMES[n % 12]);
          cell.innerHTML = '<span class="fn">' + (hand && f === 0 ? '✕ ' + nm : nm) + '</span>';
          if (hand && f === 0) cell.title = 'Touch to mute this string';
        }
        row.append(cell);
      }
      neck.append(row);
    }
    wrap.append(neck);
  }

  if (hand) {
    // Pads under the neck, one per string: bass on the left (on the right for Lefty)
    const padRow = document.createElement('div');
    padRow.className = 'fret-pad-row';
    const order = strings.map((o, i) => i).reverse();   // strings are listed high to low
    if (isLefty()) order.reverse();
    for (const sIdx of order) {
      const pad = document.createElement('div');
      pad.className = state.fretBow ? 'bow-string' : 'strum-string';
      pad.dataset.sidx = sIdx;
      pad.dataset.open = strings[sIdx];
      padRow.append(pad);
    }
    padRow.style.flexBasis = padPctNow() + '%';
    wrap.append(padRow);
    handLabels();
  }
}

// Pads show the note each string will play (or ✕ when muted); the neck shows where the fingers are
function handLabels() {
  const wrap = $('fretWrap');
  wrap.querySelectorAll('.strum-string, .bow-string').forEach(pad => {
    const st = stringState(Number(pad.dataset.sidx));
    pad.textContent = st ? noteLabel(st.note) : '✕';
    pad.classList.toggle('muted', !st);
  });
  wrap.querySelectorAll('.fret-cell.down').forEach(el => el.classList.remove('down'));
  for (const t of handTouches.values()) if (t.el) t.el.classList.add('down');
}

// Bowed mode: bow speed sets the loudness through the same expression gate the Ondes Touche uses,
// so the sound swells and fades as you move the bow and is silent while the bow is still.
const bowPointers = new Map();   // pointerId -> { sIdx, el, note, x, t, speed, full }
let bowTimer = 0;

// Bring every sounding string up to date after the fingers or the chord changed
function handSync() {
  for (const [s, ringing] of [...strumActiveNotes]) {
    const st = stringState(s);
    if (!st) { SS.Engine.noteOff(ringing); strumActiveNotes.delete(s); continue; }   // muted
    if (st.note !== ringing) {   // hammer-on or pull-off: the ringing string changes note, a little softer
      SS.Engine.noteOff(ringing);
      SS.Engine.setNoteBend(st.note, st.bend);
      SS.Engine.noteOn(st.note, 0.6);
      strumActiveNotes.set(s, st.note);
    } else SS.Engine.setNoteBend(st.note, st.bend);
  }
  for (const rec of bowPointers.values()) {
    const st = stringState(rec.sIdx);
    const want = st ? st.note : null;
    if (rec.note !== want) {
      if (rec.note !== null) SS.Engine.noteOff(rec.note);
      if (want !== null) { SS.Engine.setNoteBend(want, st.bend); SS.Engine.noteOn(want, 0.85); }
      rec.note = want;
    } else if (want !== null) SS.Engine.setNoteBend(want, st.bend);
  }
  handLabels();
}
function bowTick() {
  const now = performance.now();
  let level = 0;
  for (const rec of bowPointers.values()) {
    if (now - rec.t > 30) rec.speed *= 0.8;   // a bow that stops moving stops sounding
    level = Math.max(level, Math.min(1, Math.pow(rec.speed / rec.full, 0.85)));   // slow bow = soft, fast bow = loud
  }
  SS.Engine.setTouche(level);
}
function bowStartTimer() { if (!bowTimer) bowTimer = setInterval(bowTick, 25); }
function bowReset() {
  for (const rec of bowPointers.values()) if (rec.note !== null) SS.Engine.noteOff(rec.note);
  bowPointers.clear();
  if (bowTimer) { clearInterval(bowTimer); bowTimer = 0; }
  if (SS.Engine && SS.Engine.setTouche) SS.Engine.setTouche(0);
}
function handReset(keepSound) {
  handTouches.clear();
  chordFrets = null; chordPointer = null;
  if (!keepSound) {
    for (const n of strumActiveNotes.values()) SS.Engine.noteOff(n);
    strumActiveNotes.clear();
    bowReset();
  }
}

function wireFretboard() {
  const wrap = $('fretWrap');

  const getFretMetrics = (clientX, clientY) => {
    const el = document.elementFromPoint(clientX, clientY);
    const strEl = el && el.closest ? el.closest('.fret-string') : null;
    if (!strEl || !wrap.contains(strEl)) return null;
    return metricsForString(strEl, clientX);
  };
  const metricsForString = (strEl, clientX) => {
    const r = strEl.getBoundingClientRect();
    const xNorm = Math.max(0, Math.min(0.9999, (clientX - r.left) / Math.max(1, r.width)));
    const cells = [...strEl.querySelectorAll('.fret-cell')];
    const fNorm = isLefty() ? 0.9999 - xNorm : xNorm;   // Lefty: the nut is on the right, so frets count from the right
    const fIdx = fNorm * cells.length;
    const idx = Math.min(cells.length - 1, Math.max(0, Math.floor(fIdx)));
    return { strEl, sIdx: Number(strEl.dataset.sidx), cell: cells[idx], cells, fIdx, xNorm };
  };
  const padAt = (x, y, cls) => {
    const el = document.elementFromPoint(x, y);
    const pad = el && el.closest ? el.closest(cls) : null;
    return pad && wrap.contains(pad) ? pad : null;
  };

  // Strings keep ringing after the finger leaves their pad, as on a real guitar. They are released when
  // the finger lifts, but never sooner than STRUM_MIN_HOLD after the pluck, so a fast strum is heard in full.
  const STRUM_MIN_HOLD = 260; // ms
  const strumSeq = new Map(); // string index -> number of the latest pluck
  const pluckString = (pad, clientY) => {
    const sIdx = Number(pad.dataset.sidx);
    pad.classList.add('down');
    const st = stringState(sIdx);
    if (!st) return null;              // muted string: a dead thump, no note
    const r = pad.getBoundingClientRect();
    const yNorm = Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height)));
    const vel = 0.32 + yNorm * 0.68;   // near the neck = softer, further down = louder
    const prev = strumActiveNotes.get(sIdx);
    if (prev !== undefined) SS.Engine.noteOff(prev);
    strumActiveNotes.set(sIdx, st.note);
    const seq = (strumSeq.get(sIdx) || 0) + 1;
    strumSeq.set(sIdx, seq);
    SS.Engine.setNoteBend(st.note, st.bend);
    SS.Engine.noteOn(st.note, vel);
    return { sIdx, seq, t: performance.now() };
  };
  const releaseString = pl => {
    const wait = Math.max(0, STRUM_MIN_HOLD - (performance.now() - pl.t));
    setTimeout(() => {
      if (strumSeq.get(pl.sIdx) !== pl.seq) return; // plucked again since: that note is not ours to stop
      const n = strumActiveNotes.get(pl.sIdx);      // the note may have changed since (hammer-on, pull-off)
      if (n !== undefined) { SS.Engine.noteOff(n); strumActiveNotes.delete(pl.sIdx); }
    }, wait);
  };
  // Brush from the last finger position to this one, plucking every string the finger crossed on the way
  const strumTo = (rec, x, y) => {
    const dist = Math.hypot(x - rec.x, y - rec.y);
    const steps = Math.max(1, Math.ceil(dist / 5));
    for (let i = 1; i <= steps; i++) {
      const sx = rec.x + (x - rec.x) * i / steps, sy = rec.y + (y - rec.y) * i / steps;
      const pad = padAt(sx, sy, '.strum-string');
      if (pad !== rec.el) {
        if (rec.el) rec.el.classList.remove('down');
        rec.el = pad;
        if (pad) {
          const pl = pluckString(pad, sy);
          if (pl) rec.plucked.push(pl);
        }
      }
    }
    rec.x = x; rec.y = y;
  };

  const setCursor = (cur, strEl, xNorm) => {
    if (!cur.cursorEl || cur.cursorEl.parentElement !== strEl) {
      if (cur.cursorEl) cur.cursorEl.remove();
      const c = document.createElement('div');
      c.className = 'slide-cursor';
      strEl.append(c);
      cur.cursorEl = c;
    }
    cur.cursorEl.style.left = (xNorm * 100).toFixed(3) + '%';
    cur.cursorEl.style.top = '0';
  };

  // Left hand on the neck (Strum and Bow modes)
  const handFingerDown = (e, m) => {
    const fret = Number(m.cell.dataset.fret);
    const pos = Math.max(0, Math.min(m.cells.length - 1, m.fIdx - 0.5));
    handTouches.set(e.pointerId, { sIdx: m.sIdx, fret, el: m.cell, strEl: m.strEl, y0: e.clientY, pos0: pos, bend: 0 });
    handSync();
  };
  const handFingerMove = (e, t) => {
    // Bend: Strum mode pushes the string across (up to about 1.5 tones); Bow mode slides along it (vibrato)
    let m = getFretMetrics(e.clientX, e.clientY);
    let push = 0;
    if (t.sIdx >= 0 && t.strEl) {
      const rowH = Math.max(8, t.strEl.getBoundingClientRect().height);
      const dy = Math.abs(e.clientY - t.y0);
      if (dy < 1.6 * rowH) {   // the finger stays on its own string until it has moved well past the next one
        m = metricsForString(t.strEl, e.clientX);
        if (!state.fretBow && dy > 0.15 * rowH) push = Math.min(300, (dy - 0.15 * rowH) / rowH * 450);
      }
    }
    if (!m) return;
    if (m.sIdx !== t.sIdx) {   // moved to another string: it becomes a touch there
      handTouches.delete(e.pointerId);
      handFingerDown(e, m);
      return;
    }
    const pos = Math.max(0, Math.min(m.cells.length - 1, m.fIdx - 0.5));
    if (state.fretBow && t.sIdx >= 0 && t.fret > 0) {
      t.bend = (pos - t.pos0) * 100;          // sliding the finger bends smoothly, for vibrato and glides
      setCursor(t, m.strEl, m.xNorm);
    } else {
      const fret = Number(m.cell.dataset.fret);
      if (fret !== t.fret) { t.fret = fret; t.el = m.cell; t.pos0 = pos; }
      t.bend = push;
    }
    handSync();
  };
  const handFingerUp = id => {
    const t = handTouches.get(id);
    if (!t) return false;
    if (t.cursorEl) t.cursorEl.remove();
    handTouches.delete(id);
    handSync();
    return true;
  };

  // Chord strips (short layout)
  const chordDown = (e, half) => {
    chordPointer = e.pointerId;
    wrap.querySelectorAll('.cs-half.down').forEach(el => el.classList.remove('down'));
    half.classList.add('down');
    chordFrets = chordVoicing(half._notes);
    handSync();
  };
  const chordUp = id => {
    if (chordPointer !== id) return false;
    chordPointer = null; chordFrets = null;
    wrap.querySelectorAll('.cs-half.down').forEach(el => el.classList.remove('down'));
    handSync();
    return true;
  };

  // Right hand: bow pads (bowed sideways)
  const bowDown = (e, pad) => {
    const sIdx = Number(pad.dataset.sidx);
    for (const r of bowPointers.values()) if (r.sIdx === sIdx) return; // one bow per string
    const w = pad.getBoundingClientRect().width;
    pad.classList.add('down');
    bowPointers.set(e.pointerId, { sIdx, el: pad, note: null, x: e.clientX, t: performance.now(), speed: 0, full: Math.max(700, w * 4) });
    handSync();
    bowStartTimer();
  };
  const bowMove = (e, rec) => {
    // The bow stays on its string wherever the stroke goes; only its speed matters
    const now = performance.now();
    const inst = Math.abs(e.clientX - rec.x) / Math.max(4, now - rec.t) * 1000;
    rec.speed = rec.speed * 0.45 + inst * 0.55;
    rec.x = e.clientX; rec.t = now;
  };
  const bowUp = id => {
    const rec = bowPointers.get(id);
    if (!rec) return false;
    bowPointers.delete(id);
    rec.el.classList.remove('down');
    if (rec.note !== null) SS.Engine.noteOff(rec.note);
    if (!bowPointers.size) { clearInterval(bowTimer); bowTimer = 0; SS.Engine.setTouche(0); }
    return true;
  };

  wrap.addEventListener('pointerdown', e => {
    const hand = state.fretStrum || state.fretBow;
    if (hand) {
      const capture = () => { e.preventDefault(); try { wrap.setPointerCapture(e.pointerId); } catch (err) {} };
      if (state.fretBow) {
        const pad = padAt(e.clientX, e.clientY, '.bow-string');
        if (pad) { capture(); bowDown(e, pad); return; }
      } else {
        const pad = padAt(e.clientX, e.clientY, '.strum-string');
        if (pad) {
          capture();
          const pl = pluckString(pad, e.clientY);
          strumPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, el: pad, plucked: pl ? [pl] : [] });
          return;
        }
        // A strum usually starts beside the pads: anywhere on the pad row begins the sweep
        const row = document.elementFromPoint(e.clientX, e.clientY);
        if (row && row.closest && row.closest('.fret-pad-row') && wrap.contains(row)) {
          capture();
          strumPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, el: null, plucked: [] });
          return;
        }
      }
      const half = padAt(e.clientX, e.clientY, '.cs-half');
      if (half) { capture(); chordDown(e, half); return; }
      const m = getFretMetrics(e.clientX, e.clientY);
      if (m) { capture(); handFingerDown(e, m); }
      return;
    }

    // Fingered mode: touching the neck plays the note
    const m = getFretMetrics(e.clientX, e.clientY);
    if (!m) return;
    e.preventDefault();
    try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
    const note = Number(m.cell.dataset.note);
    const entry = { anchorNote: note, currentNote: note, sIdx: m.sIdx, strEl: m.strEl, el: m.cell, cursorEl: null, y0: e.clientY, pushCents: 0 };
    if (state.slide) setCursor(entry, m.strEl, m.xNorm);
    else m.cell.classList.add('down');
    fretPointers.set(e.pointerId, entry);
    SS.Engine.noteOn(note, 0.86);
  });

  wrap.addEventListener('pointermove', e => {
    const bow = bowPointers.get(e.pointerId);
    if (bow) { bowMove(e, bow); return; }
    const sCur = strumPointers.get(e.pointerId);
    if (sCur) {
      // A fast swipe arrives as a few big jumps, so use every intermediate sample the browser kept
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      if (evs.length) for (const ce of evs) strumTo(sCur, ce.clientX, ce.clientY);
      else strumTo(sCur, e.clientX, e.clientY);
      return;
    }
    if (chordPointer === e.pointerId) {   // sliding to another chord strip changes the chord
      const half = padAt(e.clientX, e.clientY, '.cs-half');
      if (half && !half.classList.contains('down')) chordDown(e, half);
      return;
    }
    const t = handTouches.get(e.pointerId);
    if (t) { handFingerMove(e, t); return; }

    const cur = fretPointers.get(e.pointerId);
    if (!cur) return;
    // Guitar-style bend: pushing the finger across the string (up or down) raises the pitch, up to about 1.5 tones.
    // The finger stays on its own string until it has moved well past the neighboring one.
    let m = getFretMetrics(e.clientX, e.clientY);
    let push = 0;
    if (cur.strEl && cur.y0 !== undefined) {
      const rowH = Math.max(8, cur.strEl.getBoundingClientRect().height);
      const dy = Math.abs(e.clientY - cur.y0);
      if (dy > 0.15 * rowH && dy < 1.6 * rowH) {
        m = metricsForString(cur.strEl, e.clientX);
        push = Math.min(300, (dy - 0.15 * rowH) / rowH * 450);
      }
    }
    if (!m) return;

    if (state.slide) {
      if (cur.el) cur.el.classList.remove('down');
      if (m.strEl !== cur.strEl) {
        SS.Engine.noteOff(cur.anchorNote);
        const nextNote = Number(m.cell.dataset.note);
        cur.anchorNote = nextNote;
        cur.currentNote = nextNote;
        cur.strEl = m.strEl;
        SS.Engine.noteOn(nextNote, 0.86);
      } else {
        const pos = Math.max(0, Math.min(m.cells.length - 1, m.fIdx - 0.5));
        const openMidi = Number(m.strEl.dataset.open);
        const targetMidi = openMidi + pos;
        SS.Engine.setNoteBend(cur.anchorNote, (targetMidi - cur.anchorNote) * 100 + push);
      }
      setCursor(cur, m.strEl, m.xNorm);
    } else {
      SS.Engine.setNoteBend(cur.currentNote, push);
      if (cur.cursorEl) { cur.cursorEl.remove(); cur.cursorEl = null; }
      const hoveredNote = Number(m.cell.dataset.note);
      if (hoveredNote !== cur.currentNote) {
        if (cur.el) cur.el.classList.remove('down');
        m.cell.classList.add('down');
        cur.el = m.cell;
        SS.Engine.noteOff(cur.currentNote);
        SS.Engine.noteOn(hoveredNote, 0.86);
        SS.Engine.setNoteBend(hoveredNote, push);
        cur.currentNote = hoveredNote;
        cur.anchorNote = hoveredNote;
      }
    }
  });

  const up = e => {
    if (bowUp(e.pointerId)) return;
    const sCur = strumPointers.get(e.pointerId);
    if (sCur) {
      strumTo(sCur, e.clientX, e.clientY); // the last bit of the swipe
      strumPointers.delete(e.pointerId);
      if (sCur.el) sCur.el.classList.remove('down');
      for (const pl of sCur.plucked) releaseString(pl);
      return;
    }
    if (chordUp(e.pointerId)) return;
    if (handFingerUp(e.pointerId)) return;
    const cur = fretPointers.get(e.pointerId);
    if (!cur) return;
    fretPointers.delete(e.pointerId);
    if (cur.el) cur.el.classList.remove('down');
    if (cur.cursorEl) cur.cursorEl.remove();
    SS.Engine.noteOff(state.slide ? cur.anchorNote : cur.currentNote);
  };
  wrap.addEventListener('pointerup', up);
  wrap.addEventListener('pointercancel', up);

  // A strum often begins far to the left or right of the pads, even outside the surface box:
  // any touch at the height of the pad row (not on a control) starts the sweep.
  document.addEventListener('pointerdown', e => {
    if (state.surface !== 'fretboard' || !state.fretStrum || state.fretBow || wrap.contains(e.target)) return;
    if (e.target.closest && e.target.closest('button,input,select,textarea,a,label,dialog,.modal')) return;
    const row = wrap.querySelector('.fret-pad-row');
    if (!row || !row.offsetParent) return;
    const r = row.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom) return;
    e.preventDefault();
    try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
    strumPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, el: null, plucked: [] });
  });
}

// ---------- 6. Navichord-Style Hexagonal Lattice (Tonnetz: fifths across, major thirds up-right, minor thirds up-left) ----------
// Five rows. Moving right is a perfect fifth (+7), up and to the right a major third (+4),
// up and to the left a minor third (+3, which is +4 minus a fifth). Every small triangle is a major or minor triad.
let hexRows = 5;         // r = +2 (top) ... -2 (bottom); the short layout has only three rows (+1 ... -1) so each triangle is big enough for a finger
let hexM = 0.1;          // top and bottom margin, as a fraction of the height
let hexTriMap = new Map(); // 'tri:notes' -> { poly, lab }
const HEX_XMAX = 5.5;    // widest x position, in node spacings
const HEX_PAD = 0.5;     // margin around the lattice, in node spacings
let hexNodeMap = new Map(); // 'c:r' -> { n, el }

function hexNote(base, c, r) {
  const rel = 7 * (c - 1) + 4 * r;            // semitones above the tonic (column 1 is the tonic)
  return base + (((rel % 12) + 12) % 12) + (rel >= 12 ? 12 : 0);
}
const hexXPct = x => ((x + HEX_PAD) / (HEX_XMAX + 2 * HEX_PAD)) * 100;
const hexYPct = ri => (hexM + (1 - 2 * hexM) * ri / (hexRows - 1)) * 100;

function buildNavichordHex(padGrid) {
  padGrid.replaceChildren();
  padGrid.className = 'navichord-hex';
  padGrid.classList.toggle('tall-hex', $('kbdWrap').classList.contains('tall'));
  hexNodeMap = new Map();
  hexTriMap = new Map();
  const tall = $('kbdWrap').classList.contains('tall');
  hexRows = tall ? 5 : 3;
  hexM = tall ? 0.1 : 0.125;
  const base = (state.baseOctave + 1) * 12 + state.root;

  // Triangle outlines first, so the circles sit on top of them
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'hex-tris');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  padGrid.append(svg);
  const pos = (c, r) => [hexXPct(c + 0.5 * r), hexYPct(Math.floor(hexRows / 2) - r)];
  const noteAt = (c, r) => { const rel = 7 * (c - 1) + 4 * r; return base + (((rel % 12) + 12) % 12) + (rel >= 12 ? 12 : 0); };
  const inLattice = (c, r) => {
    if (Math.abs(r) > Math.floor(hexRows / 2)) return false;
    return c >= Math.ceil(-0.5 * r - 1e-9) && c <= Math.floor(HEX_XMAX - 0.5 * r + 1e-9);
  };
  const addTri = (corners, rootCorner, minor) => {
    if (!corners.every(([c, r]) => inLattice(c, r))) return;
    const pts = corners.map(([c, r]) => pos(c, r));
    const notes = corners.map(([c, r]) => noteAt(c, r)).sort((a, b) => a - b);
    const poly = document.createElementNS(NS, 'polygon');
    poly.setAttribute('points', pts.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' '));
    poly.setAttribute('class', 'hex-tri ' + (minor ? 'minor' : 'major'));
    svg.append(poly);
    const lab = document.createElement('div');
    lab.className = 'hex-tri-lab';
    lab.style.left = ((pts[0][0] + pts[1][0] + pts[2][0]) / 3).toFixed(2) + '%';
    lab.style.top = ((pts[0][1] + pts[1][1] + pts[2][1]) / 3).toFixed(2) + '%';
    lab.textContent = NOTE_NAMES[noteAt(rootCorner[0], rootCorner[1]) % 12] + (minor ? 'm' : '');
    padGrid.append(lab);
    hexTriMap.set(corners.map(([c, r]) => c + ':' + r).sort().join('|'), { poly, lab });   // by position: the same three notes can sit in two places on the lattice
  };
  for (let r = -Math.floor(hexRows / 2); r < Math.floor(hexRows / 2); r++) {
    for (let c = -4; c <= 8; c++) {
      addTri([[c, r], [c + 1, r], [c, r + 1]], [c, r], false);              // points up: major triad on its lower-left circle
      addTri([[c, r + 1], [c + 1, r + 1], [c + 1, r]], [c, r + 1], true);   // points down: minor triad on its upper-left circle
    }
  }

  for (let ri = 0; ri < hexRows; ri++) {
    const r = Math.floor(hexRows / 2) - ri;
    for (let c = Math.ceil(-0.5 * r - 1e-9); c <= Math.floor(HEX_XMAX - 0.5 * r + 1e-9); c++) {
      const x = c + 0.5 * r;
      const n = hexNote(base, c, r);
      const isRoot = (((n - state.root) % 12 + 12) % 12) === 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hex-node' + (isRoot ? ' root' : '');
      btn.style.left = hexXPct(x).toFixed(2) + '%';
      btn.style.top = hexYPct(ri).toFixed(2) + '%';
      btn.textContent = NOTE_NAMES[n % 12];
      btn._chordNotes = [n];
      padGrid.append(btn);
      hexNodeMap.set(c + ':' + r, { n, el: btn });
    }
  }
}

// Touching a node plays its note. Touching the space between nodes plays the triad whose triangle holds the finger.
function getHexTouchTarget(padGrid, clientX, clientY, rawTarget) {
  const direct = rawTarget && rawTarget.closest ? rawTarget.closest('.hex-node') : null;
  if (direct && padGrid.contains(direct)) {
    return { notes: direct._chordNotes, els: [direct], key: 'node:' + direct._chordNotes[0] };
  }
  const rect = padGrid.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  // Finger position in lattice units: u across, v upward in rows
  const u = ((clientX - rect.left) / rect.width) * (HEX_XMAX + 2 * HEX_PAD) - HEX_PAD;
  const v = Math.floor(hexRows / 2) - ((((clientY - rect.top) / rect.height) - hexM) / (1 - 2 * hexM) * (hexRows - 1));
  const r0 = Math.floor(v);
  const t = v - r0;                         // 0 at the lower row, 1 at the upper row
  const phi = ((0.5 * r0) % 1 + 1) % 1;     // x offset of the lower row's nodes
  const s = u - phi;
  const k = Math.floor(s), f = s - k;
  // Lower row nodes sit at x = k + phi (+ integers); upper row nodes are half a step to the right
  const cLow = x => Math.round(x - 0.5 * r0);        // column index of a lower-row node at x
  const cUp = x => Math.round(x - 0.5 * (r0 + 1));   // column index of an upper-row node at x
  const xk = k + phi;
  let corners;
  if (t <= 2 * Math.min(f, 1 - f)) {        // upward-pointing triangle: two lower nodes, one upper
    corners = [[cLow(xk), r0], [cLow(xk + 1), r0], [cUp(xk + 0.5), r0 + 1]];
  } else if (f < 0.5) {                     // downward-pointing: two upper nodes, one lower
    corners = [[cUp(xk - 0.5), r0 + 1], [cUp(xk + 0.5), r0 + 1], [cLow(xk), r0]];
  } else {
    corners = [[cUp(xk + 0.5), r0 + 1], [cUp(xk + 1.5), r0 + 1], [cLow(xk + 1), r0]];
  }
  const found = corners.map(([c, r]) => hexNodeMap.get(c + ':' + r));
  if (found.some(x => !x)) return null;     // at the edge of the lattice
  const notes = found.map(x => x.n).sort((a, b) => a - b);
  const key = 'tri:' + notes.join(',');
  const tri = hexTriMap.get(corners.map(([c, r]) => c + ':' + r).sort().join('|'));
  return { notes, els: found.map(x => x.el).concat(tri ? [tri.poly, tri.lab] : []), key };
}

// ---------- Render & Sync Surface ----------
function updateArpVisibility() {
  const on = !arpIsPlain();
  $('arpMore').classList.toggle('hidden', !on);
  $('arpBpmWrap').classList.toggle('hidden', !on);
  $('barBpmWrap').classList.toggle('hidden', !on);
  $('arpKeyRow').classList.toggle('hidden', !on || arpKeyFree());
  $('arpCustomRow').classList.toggle('hidden', state.arpMode !== 'custom');
}

function renderSurface() {
  clampRange();
  if (state.surface === 'harmonic') { state.surface = 'chordion'; state.chordLayout = 'hex'; }
  const s = state.surface;
  state.fretStrum = state.fretMode === 'strum';
  state.fretBow = state.fretMode === 'bow';
  if (!ARP_PATTERNS[state.arpMode]) state.arpMode = 'off';       // an old saved pattern name falls back to Off
  if (typeof state.arpCustom !== 'string' || !parseArpPattern(state.arpCustom)) state.arpCustom = '1-3-5-3';
  if (!state.arpV) { if (state.arpFrom === 'triad') state.arpFrom = 'chord'; state.arpV = 2; }   // the old default becomes the key-free chord
  if (!['chord', 'held', 'triad', 'seventh'].includes(state.arpFrom)) state.arpFrom = 'chord';
  if (state.yAxis === 'vibrato') state.yAxis = 'bend';

  $('surfaceSel').value = s;

  $('kbdKeys').classList.toggle('hidden', s !== 'piano');
  $('tjBars').classList.toggle('hidden', s !== 'bars');
  $('chordionWrap').classList.toggle('hidden', s !== 'chordion');
  $('ondesWrap').classList.toggle('hidden', s !== 'ondes');
  $('fretWrap').classList.toggle('hidden', s !== 'fretboard');

  const musical = (s === 'bars' || s === 'chordion');
  const kbdVisible = !$('kbdWrap').classList.contains('hidden');
  const isTall = kbdVisible && !!state.tall;

  $('scaleCtrls').classList.toggle('hidden', !musical && s !== 'fretboard');
  $('playScaleSel').parentElement.classList.toggle('hidden', !musical);
  $('barsOrientBtn').classList.toggle('hidden', !musical);
  $('yAxisSel').parentElement.classList.toggle('hidden', !musical);
  $('slideToggleWrap').classList.toggle('hidden', !musical && !(s === 'fretboard' && state.fretMode === 'fingered'));
  $('fretTuningWrap').classList.toggle('hidden', s !== 'fretboard');
  $('chordCtrlsWrap').classList.toggle('hidden', s !== 'chordion');
  if (!['same', 'pad', 'strings', 'pluck', 'organ', 'bright'].includes(state.chordSound)) state.chordSound = 'same';
  $('chordSoundSel').value = state.chordSound;
  SS.Engine.setChordSound(state.chordSound);
  $('leadAutoBtn').textContent = state.leadAuto ? 'Lead: Auto' : 'Lead: Scale';
  $('leadAutoBtn').classList.toggle('active', !!state.leadAuto);
  $('pianoManualsBtn').classList.toggle('hidden', !(s === 'piano' && isTall));
  $('pianoManualsBtn').textContent = (state.pianoManuals === 3 ? '3 Manuals' : '2 Manuals');
  $('chordLayoutBtn').textContent = (state.chordLayout === 'hex' ? 'Pads: Hex' : 'Pads: Chords');
  $('fretModeSel').value = state.fretMode;
  $('pcHint').classList.toggle('hidden', s !== 'piano');
  $('chordShow').classList.toggle('hidden', s === 'ondes' || s === 'fretboard');
  $('leftyBtn').classList.toggle('active', isLefty());
  $('kbdWrap').classList.toggle('lefty', isLefty());

  if (SS.Engine && SS.Engine.setToucheGate) {
    SS.Engine.setToucheGate(kbdVisible && (s === 'ondes' || (s === 'fretboard' && state.fretBow)));
  }

  $('kbdTallBtn').classList.remove('hidden');
  $('kbdWrap').classList.toggle('tall', isTall);
  document.body.classList.toggle('play-full', isTall);
  $('kbdTallBtn').classList.toggle('active', isTall);

  $('playKeySel').value = String(state.root);
  $('playScaleSel').value = state.scale;
  $('customScaleWrap').classList.toggle('hidden', !(musical || s === 'fretboard') || state.scale !== 'custom');
  if (document.activeElement !== $('customScaleIn')) $('customScaleIn').value = state.customScale;
  $('playSlideChk').checked = !!state.slide;
  $('yAxisSel').value = state.yAxis;
  $('fretTuningSel').value = state.fretTuning;
  $('barsOrientBtn').textContent = state.barsDir === 'stacked' ? 'Bars: Stacked' : 'Bars: Sideways';

  $('arpModeSel').value = state.arpMode;
  $('arpFromSel').value = state.arpFrom;
  $('arpCustomIn').value = state.arpCustom;
  $('arpKeySel').value = String(state.root);
  $('arpScaleSel').value = state.scale;
  updateArpVisibility();
  $('arpBpmRange').value = String(state.arpBpm);
  $('arpBpmVal').textContent = state.arpBpm + ' BPM';
  $('barBpmRange').value = String(state.arpBpm);
  $('barBpmVal').textContent = String(state.arpBpm);
  $('chordVolRange').value = String(Math.round(state.chordVol * 100));
  $('chordVolVal').textContent = Math.round(state.chordVol * 100) + '%';

  const topOct = state.baseOctave + state.spanOctaves;
  octButtonsFor(s === 'fretboard');
  if (s === 'piano') {
    buildPiano();
    $('kbdOctVal').textContent = 'C' + state.baseOctave + '–C' + topOct;
    $('kbdSpanVal').textContent = state.spanOctaves + ' oct';
  } else if (s === 'bars') {
    buildScaleBars($('tjBars'), state.spanOctaves, state.barsDir);
    $('kbdOctVal').textContent = NOTE_NAMES[state.root] + state.baseOctave + '–' + NOTE_NAMES[state.root] + topOct;
    $('kbdSpanVal').textContent = currentScaleNotes.length + ' bars';
  } else if (s === 'chordion') {
    buildChordion();
    $('kbdOctVal').textContent = NOTE_NAMES[state.root] + state.baseOctave;
    $('kbdSpanVal').textContent = state.leadOctaves + ' oct';
  } else if (s === 'ondes') {
    buildOndes();
    $('kbdOctVal').textContent = 'C' + state.baseOctave + '–C' + topOct;
    $('kbdSpanVal').textContent = state.spanOctaves + ' oct';
  } else {
    buildFretboard();
    const handOn = !!(state.fretStrum || state.fretBow);
    $('kbdOctVal').textContent = handOn ? 'Neck ' + (100 - padPctNow()) + '%' : NOTE_NAMES[state.root];
    $('kbdSpanVal').textContent = Math.max(4, Math.min(15, state.fretCount || 12)) + ' frets';
  }
}

function octButtonsFor(fret) {
  $('kbdOctDown').textContent = fret ? '− Neck' : '− Oct';
  $('kbdOctUp').textContent = fret ? '+ Neck' : '+ Oct';
  $('kbdOctDown').title = fret ? 'Shorter neck, taller pads' : 'Octave down';
  $('kbdOctUp').title = fret ? 'Taller neck, shorter pads' : 'Octave up';
  const off = fret && !(state.fretStrum || state.fretBow);
  $('kbdOctDown').disabled = off; $('kbdOctUp').disabled = off;
}

function wirePianoEvents() {
  const kbd = $('kbdKeys');
  const keyElFromPoint = (x, y) => {
    const el = document.elementFromPoint(x, y);
    return el && el.dataset && el.dataset.note && kbd.contains(el) ? el : null;
  };
  kbd.addEventListener('pointerdown', e => {
    const el = keyElFromPoint(e.clientX, e.clientY);
    if (!el) return;
    const n = Number(el.dataset.note);
    e.preventDefault();
    try { kbd.setPointerCapture(e.pointerId); } catch (err) {}
    pianoPointers.set(e.pointerId, { note: n, el });
    el.classList.add('down');
    noteIn(n, 0.85);
  });
  kbd.addEventListener('pointermove', e => {
    const cur = pianoPointers.get(e.pointerId);
    if (!cur) return;
    const el = keyElFromPoint(e.clientX, e.clientY);
    if (el && el !== cur.el) {
      const n = Number(el.dataset.note);
      noteOut(cur.note);
      cur.el.classList.remove('down');
      pianoPointers.set(e.pointerId, { note: n, el });
      el.classList.add('down');
      noteIn(n, 0.85);
    }
  });
  const up = e => {
    const cur = pianoPointers.get(e.pointerId);
    if (!cur) return;
    pianoPointers.delete(e.pointerId);
    cur.el.classList.remove('down');
    noteOut(cur.note);
  };
  kbd.addEventListener('pointerup', up);
  kbd.addEventListener('pointercancel', up);

  const PC_KEYS = {
    KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
    KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24
  };
  const downPC = new Map();
  document.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable ||
        (ae.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(ae.type)))) return;
    if (document.querySelector('dialog[open]') && !$('drawbarDlg').open) return;
    if (e.code === 'Escape') { if (SS.Recorder) SS.Recorder.stopMidi(); SS.Engine.panic(); clearAllVisuals(); return; }
    if (!(e.code in PC_KEYS)) return;
    const note = (state.baseOctave + 1) * 12 + PC_KEYS[e.code];
    downPC.set(e.code, note);
    setKeyVisual(note, true);
    noteIn(note, 0.85);
  });
  document.addEventListener('keyup', e => {
    if (!downPC.has(e.code)) return;
    const note = downPC.get(e.code);
    downPC.delete(e.code);
    setKeyVisual(note, false);
    noteOut(note);
  });
  // Switching windows while a key is down would leave the note stuck
  window.addEventListener('blur', () => {
    for (const note of downPC.values()) { setKeyVisual(note, false); noteOut(note); }
    downPC.clear();
  });
  // After picking from a drop-down, give focus back so Z–M / Q–I play notes again
  document.addEventListener('change', e => {
    if (e.target.tagName === 'SELECT' && !e.target.closest('dialog')) e.target.blur();
  });
}

function init(savedState, onSave) {
  if (savedState && typeof savedState === 'object') Object.assign(state, savedState);
  if (savedState && savedState.fretStrum && !savedState.fretMode) state.fretMode = 'strum';
  if (savedState && savedState.chordBarsDir && !savedState.barsDir) state.barsDir = savedState.chordBarsDir;
  if (!savedState || !savedState.spanOctaves) {
    state.spanOctaves = window.innerWidth >= 1060 ? 5 : (window.innerWidth >= 760 ? 3 : 2);
  }
  saveCb = onSave;
  const persist = () => { if (saveCb) saveCb(Object.assign({}, state)); };

  const kSel = $('playKeySel'); kSel.replaceChildren();
  NOTE_NAMES.forEach((nm, i) => {
    const o = document.createElement('option'); o.value = String(i); o.textContent = nm; kSel.append(o);
  });
  const sSel = $('playScaleSel'); sSel.replaceChildren();
  for (const id in SCALES) {
    const o = document.createElement('option'); o.value = id; o.textContent = SCALES[id].name; sSel.append(o);
  }

  const aSel = $('arpModeSel'); aSel.replaceChildren();
  for (const id in ARP_PATTERNS) {
    const o = document.createElement('option'); o.value = id; o.textContent = ARP_PATTERNS[id].name; aSel.append(o);
  }

  $('surfaceSel').onchange = () => { clearAllVisuals(); state.surface = $('surfaceSel').value; persist(); renderSurface(); };
  $('leftyBtn').onclick = () => {
    clearAllVisuals();
    state.lefty = !state.lefty;
    persist();
    renderSurface();
  };
  $('pianoManualsBtn').onclick = () => {
    clearAllVisuals();
    state.pianoManuals = state.pianoManuals === 3 ? 2 : 3;
    persist();
    renderSurface();
  };
  $('chordSoundSel').onchange = () => { state.chordSound = $('chordSoundSel').value; SS.Engine.setChordSound(state.chordSound); persist(); };
  $('leadAutoBtn').onclick = () => {
    clearAllVisuals();
    state.leadAuto = !state.leadAuto;
    leadAutoPCs = new Set(); leadAutoPrev = null;
    persist();
    renderSurface();
  };
  $('chordLayoutBtn').onclick = () => {
    clearAllVisuals();
    state.chordLayout = state.chordLayout === 'hex' ? 'chordion' : 'hex';
    persist();
    renderSurface();
  };
  $('fretTuningSel').onchange = () => {
    clearAllVisuals();
    state.fretTuning = $('fretTuningSel').value;
    if (state.fretTuning !== 'custom' && FRET_TUNINGS[state.fretTuning]) {
      state.customStrings = [...FRET_TUNINGS[state.fretTuning].strings];
    }
    persist();
    renderSurface();
  };
  $('fretModeSel').onchange = () => {
    clearAllVisuals();
    state.fretMode = $('fretModeSel').value;
    persist();
    renderSurface();
  };

  // Custom Open-String Tuning Dialog (supports re-entrant tunings)
  const renderTuneDlg = () => {
    const list = $('fretTuneRows');
    list.replaceChildren();
    const arr = getActiveStrings();
    $('fretStrCountSel').value = String(arr.length);
    arr.forEach((midi, idx) => {
      const row = document.createElement('div');
      row.className = 'row';
      const lbl = document.createElement('span');
      lbl.textContent = 'String ' + (idx + 1) + (idx === 0 ? ' (top)' : (idx === arr.length - 1 ? ' (bottom)' : ''));
      const sel = document.createElement('select');
      for (let n = 36; n <= 84; n++) {
        const o = document.createElement('option');
        o.value = String(n);
        o.textContent = noteLabel(n);
        if (n === midi) o.selected = true;
        sel.append(o);
      }
      sel.onchange = () => {
        const next = [...getActiveStrings()];
        next[idx] = parseInt(sel.value, 10);
        state.customStrings = next;
        state.fretTuning = 'custom';
        persist();
        renderSurface();
      };
      row.append(lbl, sel);
      list.append(row);
    });
  };
  $('fretTuneBtn').onclick = () => { renderTuneDlg(); $('fretTuneDlg').showModal(); };
  $('fretStrCountSel').onchange = () => {
    const cnt = parseInt($('fretStrCountSel').value, 10) || 6;
    const cur = [...getActiveStrings()];
    while (cur.length < cnt) cur.push(Math.max(36, cur[cur.length - 1] - 5));
    state.customStrings = cur.slice(0, cnt);
    state.fretTuning = 'custom';
    persist();
    renderTuneDlg();
    renderSurface();
  };

  const akSel = $('arpKeySel'), asSel = $('arpScaleSel');
  akSel.replaceChildren(...[...kSel.options].map(o => o.cloneNode(true)));
  asSel.replaceChildren(...[...sSel.options].map(o => o.cloneNode(true)));
  const setKey = v => { clearAllVisuals(); state.root = parseInt(v, 10) || 0; persist(); renderSurface(); };
  const setScale = v => { clearAllVisuals(); state.scale = v; persist(); renderSurface(); };
  kSel.onchange = () => setKey(kSel.value);
  sSel.onchange = () => setScale(sSel.value);
  akSel.onchange = () => setKey(akSel.value);
  asSel.onchange = () => setScale(asSel.value);
  const csIn = $('customScaleIn');
  csIn.oninput = () => {
    const ok = !!parseCustomScale(csIn.value);
    csIn.classList.toggle('invalid', !ok);
    if (!ok) return;
    clearAllVisuals();
    state.customScale = csIn.value.trim();
    persist();
    renderSurface();
  };
  $('playSlideChk').onchange = () => {
    state.slide = $('playSlideChk').checked;
    persist();
    renderSurface();
  };
  $('yAxisSel').onchange = () => { state.yAxis = $('yAxisSel').value; persist(); };

  $('barsOrientBtn').onclick = () => {
    clearAllVisuals();
    state.barsDir = state.barsDir === 'stacked' ? 'sideways' : 'stacked';
    persist();
    renderSurface();
  };

  $('arpModeSel').onchange = () => {
    resetArp();
    state.arpMode = $('arpModeSel').value;
    updateArpVisibility();
    persist();
  };
  $('arpCustomIn').oninput = () => {
    const ok = parseArpPattern($('arpCustomIn').value);
    $('arpCustomIn').classList.toggle('invalid', !ok);
    if (ok) { state.arpCustom = $('arpCustomIn').value.trim(); persist(); }
  };
  $('arpFromSel').onchange = () => { resetArp(); state.arpFrom = $('arpFromSel').value; updateArpVisibility(); persist(); };

  const bpmSlider = $('arpBpmRange');
  bpmSlider.addEventListener('input', () => {
    state.arpBpm = parseInt(bpmSlider.value, 10) || 120;
    $('arpBpmVal').textContent = state.arpBpm + ' BPM';
    if (arpTimer) startArpTimer();
  });
  bpmSlider.addEventListener('change', () => persist());
  bpmSlider.addEventListener('dblclick', e => {
    e.preventDefault();
    state.arpBpm = 120;
    bpmSlider.value = '120';
    $('arpBpmVal').textContent = '120 BPM';
    if (arpTimer) startArpTimer();
    persist();
  });

  // A copy of the Tempo slider in the surface bar, so tempo can change while the surface is Tall
  const barBpm = $('barBpmRange');
  barBpm.addEventListener('input', () => {
    state.arpBpm = parseInt(barBpm.value, 10) || 120;
    $('barBpmVal').textContent = String(state.arpBpm);
    bpmSlider.value = String(state.arpBpm);
    $('arpBpmVal').textContent = state.arpBpm + ' BPM';
    if (arpTimer) startArpTimer();
  });
  barBpm.addEventListener('change', () => persist());
  bpmSlider.addEventListener('input', () => { barBpm.value = bpmSlider.value; $('barBpmVal').textContent = bpmSlider.value; });

  // Tap tempo: a few taps in rhythm set the tempo (the average of the last four gaps); a pause of 2 s starts over
  let taps = [];
  const tap = e => {
    e.preventDefault();
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    if (taps.length > 5) taps.shift();
    e.currentTarget.classList.add('active');
    setTimeout(b => b.classList.remove('active'), 90, e.currentTarget);
    if (taps.length < 2) return;
    const gap = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    const bpm = Math.max(40, Math.min(240, Math.round(60000 / gap)));
    state.arpBpm = bpm;
    bpmSlider.value = barBpm.value = String(bpm);
    $('arpBpmVal').textContent = bpm + ' BPM';
    $('barBpmVal').textContent = String(bpm);
    bpmSlider.dispatchEvent(new Event('input'));
    if (arpTimer) startArpTimer();
    persist();
  };
  for (const id of ['arpTapBtn', 'barTapBtn']) $(id).addEventListener('pointerdown', tap);

  const cvSlider = $('chordVolRange');
  cvSlider.addEventListener('input', () => {
    const pct = Math.max(0, Math.min(100, parseInt(cvSlider.value, 10) || 0));
    state.chordVol = pct / 100;
    $('chordVolVal').textContent = pct + '%';
  });
  cvSlider.addEventListener('change', () => persist());
  cvSlider.addEventListener('dblclick', e => {
    e.preventDefault();
    state.chordVol = 0.35;
    cvSlider.value = '35';
    $('chordVolVal').textContent = '35%';
    persist();
  });

  $('kbdTallBtn').onclick = () => { state.tall = !state.tall; persist(); renderSurface(); };

  $('kbdOctDown').onclick = () => {
    clearAllVisuals();
    if (state.surface === 'fretboard') { padPctSet(+5); persist(); renderSurface(); return; }
    state.baseOctave = Math.max(1, state.baseOctave - 1);
    persist();
    renderSurface();
  };
  $('kbdOctUp').onclick = () => {
    clearAllVisuals();
    if (state.surface === 'fretboard') { padPctSet(-5); persist(); renderSurface(); return; }
    const maxBase = Math.max(1, 8 - state.spanOctaves);
    state.baseOctave = Math.min(maxBase, state.baseOctave + 1);
    persist();
    renderSurface();
  };

  $('kbdSpanDown').onclick = () => {
    clearAllVisuals();
    if (state.surface === 'chordion') state.leadOctaves = Math.max(1, state.leadOctaves - 1);
    else if (state.surface === 'fretboard') state.fretCount = Math.max(4, (state.fretCount || 12) - 1);   // fewer, wider frets
    else state.spanOctaves = Math.max(1, state.spanOctaves - 1);
    persist();
    renderSurface();
  };
  $('kbdSpanUp').onclick = () => {
    clearAllVisuals();
    if (state.surface === 'chordion') state.leadOctaves = Math.min(5, state.leadOctaves + 1);
    else if (state.surface === 'fretboard') state.fretCount = Math.min(15, (state.fretCount || 12) + 1);
    else state.spanOctaves = Math.min(6, state.spanOctaves + 1);
    persist();
    renderSurface();
  };

  // Prevent Android/iOS multi-touch system gestures (pinch-zoom, long-press context menu, selection) inside the play surface
  const kbdWrap = $('kbdWrap');
  kbdWrap.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('contextmenu', e => { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault(); });
  document.addEventListener('selectstart', e => { if (!/^(INPUT|TEXTAREA)$/.test((e.target.nodeType === 1 ? e.target : e.target.parentElement || {}).tagName || '')) e.preventDefault(); });
  // Swipe the ribbon sideways from anywhere on it (even on a slider, as long as the finger lands off the slider's thumb)
  (() => {
    const bar = $('kbdBar'); let sx = 0, sl = 0, on = false;
    bar.addEventListener('touchstart', e => {
      if (e.touches.length !== 1 || bar.scrollWidth <= bar.clientWidth) { on = false; return; }
      const t = e.target;
      if (t.matches && t.matches('input[type="range"]')) {
        const r = t.getBoundingClientRect(), mn = +t.min || 0, mx = +t.max || 1;
        const thumbX = r.left + (t.value - mn) / (mx - mn) * r.width;
        if (Math.abs(e.touches[0].clientX - thumbX) < Math.max(18, r.height)) { on = false; return; }   // on the thumb: it is a slider drag
        e.preventDefault();
      }
      on = true; sx = e.touches[0].clientX; sl = bar.scrollLeft;
    }, { passive: false });
    bar.addEventListener('touchmove', e => {
      if (!on) return;
      const dx = e.touches[0].clientX - sx;
      if (Math.abs(dx) > 4) { bar.scrollLeft = sl - dx; e.preventDefault(); }
    }, { passive: false });
    bar.addEventListener('touchend', () => { on = false; });
  })();
  kbdWrap.addEventListener('touchstart', e => {
    if (e.target.closest('#kbdKeys, .tj-bars-h, .tj-bars-v, #chordionPads, #ondesTouche, #ondesRibbon, #ondesKeysRef, #fretWrap')) {
      e.preventDefault();
    }
  }, { passive: false });
  kbdWrap.addEventListener('touchmove', e => {
    if (e.target.closest('#kbdKeys, .tj-bars-h, .tj-bars-v, #chordionPads, #ondesTouche, #ondesRibbon, #ondesKeysRef, #fretWrap')) {
      e.preventDefault();
    }
  }, { passive: false });
  document.addEventListener('touchmove', e => {
    if (document.body.classList.contains('play-full') && !e.target.closest('dialog, input, select, .knob-dial')) {
      e.preventDefault();
    }
  }, { passive: false });

  wirePianoEvents();
  wireScaleBars($('tjBars'));
  wireScaleBars($('chordionLead'));
  wirePedal();
  wireChordionPads();
  wireOndes();
  wireFretboard();
  renderSurface();
}

// Set several play-surface choices at once (used by the manual's "Try it" buttons)
function setState(obj) {
  clearAllVisuals();
  Object.assign(state, obj);
  if (saveCb) saveCb(Object.assign({}, state));
  renderSurface();
}

function setTall(on) {
  state.tall = !!on;
  if (saveCb) saveCb(Object.assign({}, state));
  renderSurface();
}

SS.Play = {
  init,
  render: renderSurface,
  setTall,
  setState,
  setKeyVisual,
  noteIn, noteOut,
  mirrorNote,
  clearAllVisuals,
  getState: () => Object.assign({}, state)
};
})();
