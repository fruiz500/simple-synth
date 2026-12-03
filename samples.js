// Simple Synth — Sample Editor: record or open samples, trim them, set the loop with a crossfade,
// set the root note (detected automatically), normalize, and keep them in the browser between visits.
(function () {
'use strict';
const SS = globalThis.SimpleSynth = globalThis.SimpleSynth || {};
const $ = id => document.getElementById(id);
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const noteName = n => NAMES[n % 12] + (Math.floor(n / 12) - 1);

let items = [];        // { id, name, rootKey, rate, src: [Float32Array per channel], edit: { start, end, loop, ls, le, xfade, norm } }
let cur = null;        // item being edited
let onChange = null;   // app callback after the sample set changes
let onWave = null;     // app callback: open the single-cycle extractor with this sample

// ---------- Storage (IndexedDB) ----------
let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res, rej) => {
    const r = indexedDB.open('simpleSynthSamples', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('samples', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbP;
}
async function dbDo(mode, fn) {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const tx = d.transaction('samples', mode);
      const out = fn(tx.objectStore('samples'));
      tx.oncomplete = () => res(out && out.result);
      tx.onerror = () => rej(tx.error);
    });
  } catch (e) { return null; }
}
const save = it => dbDo('readwrite', s => s.put({ id: it.id, name: it.name, rootKey: it.rootKey, rate: it.rate, src: it.src, edit: it.edit }));
const remove = id => dbDo('readwrite', s => s.delete(id));
const clearAll = () => dbDo('readwrite', s => s.clear());
const loadAll = () => dbDo('readonly', s => s.getAll());

// ---------- Analysis ----------
function mono(it, from = 0, to = it.src[0].length) {
  const out = new Float32Array(Math.max(0, to - from));
  for (const ch of it.src) for (let i = 0; i < out.length; i++) out[i] += ch[from + i] / it.src.length;
  return out;
}
function peakOf(it, a, b) {
  let p = 0;
  for (const ch of it.src) for (let i = a; i < b; i++) { const v = Math.abs(ch[i]); if (v > p) p = v; }
  return p;
}
// Find where the sound starts (where the loudness first rises well above the background) and where it dies away
function autoTrim(it) {
  const n = it.src[0].length, m = mono(it);
  const win = Math.max(32, Math.round(it.rate * 0.005)), nw = Math.floor(n / win);
  if (nw < 8) { it.edit.start = 0; it.edit.end = n; defaultLoop(it); return; }
  const rms = new Float32Array(nw);
  let peak = 0;
  for (let w = 0; w < nw; w++) {
    let sq = 0; for (let i = 0; i < win; i++) { const v = m[w * win + i]; sq += v * v; }
    rms[w] = Math.sqrt(sq / win); if (rms[w] > peak) peak = rms[w];
  }
  if (peak < 1e-5) { it.edit.start = 0; it.edit.end = n; defaultLoop(it); return; }
  const sortedR = Array.from(rms).sort((a, b) => a - b);
  const noise = sortedR[Math.floor(nw * 0.1)];          // the quiet background
  const th = Math.max(peak * 0.1, noise * 4);
  let w0 = 0; while (w0 < nw - 1 && rms[w0] < th) w0++;
  while (w0 > 0 && rms[w0 - 1] > th * 0.35) w0--;        // back up to the foot of the rise
  let w1 = nw - 1; while (w1 > w0 && rms[w1] < Math.max(peak * 0.02, noise * 2)) w1--;
  let a = Math.max(0, (w0 - 1) * win);
  // move to the nearest rising zero crossing just before the onset, so the sample starts without a click
  for (let k = a; k > Math.max(0, a - Math.round(it.rate * 0.004)); k--) if (m[k - 1] <= 0 && m[k] > 0) { a = k; break; }
  it.edit.start = a;
  it.edit.end = Math.min(n, (w1 + 1) * win + Math.round(it.rate * 0.06));
  if (it.edit.end - it.edit.start < it.rate * 0.05) { it.edit.start = 0; it.edit.end = n; }
  defaultLoop(it);
}
function defaultLoop(it) {
  const { start, end } = it.edit, len = end - start;
  it.edit.ls = start + Math.round(len * 0.35);
  it.edit.le = start + Math.round(len * 0.85);
}
// Pitch by autocorrelation on a steady stretch of the sound; returns a MIDI note or null
function detectRoot(it) {
  const { start, end } = it.edit;
  const len = end - start;
  const win = Math.min(8192, Math.floor(len * 0.6));
  if (win < 1024) return null;
  const from = start + Math.min(Math.round(it.rate * 0.12), Math.floor((len - win) / 2));
  const x = mono(it, from, from + win);
  const minLag = Math.floor(it.rate / 2000), maxLag = Math.min(Math.floor(it.rate / 30), Math.floor(win / 2));
  const half = win - maxLag;
  let e0 = 0; for (let i = 0; i < half; i++) e0 += x[i] * x[i];
  if (e0 < 1e-6) return null;
  const r = new Float32Array(maxLag + 2);
  let best = 0;
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let s = 0, e1 = 0;
    for (let i = 0; i < half; i++) { s += x[i] * x[i + lag]; e1 += x[i + lag] * x[i + lag]; }
    r[lag] = s / Math.sqrt(e0 * e1 + 1e-12);
    if (r[lag] > best) best = r[lag];
  }
  if (best < 0.5) return null;
  // The first strong peak, so an octave error toward low notes is avoided
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    if (r[lag] >= 0.9 * best && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) {
      const a = r[lag - 1], b = r[lag], c = r[lag + 1];
      const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
      const f = it.rate / (lag + (Math.abs(shift) < 1 ? shift : 0));
      const midi = Math.round(69 + 12 * Math.log2(f / 440));
      return midi >= 12 && midi <= 120 ? midi : null;
    }
  }
  return null;
}
function rootFromName(name) {
  const m = /(?:^|[^A-Za-z])([A-G])([#b]?)(-?\d)(?![\d])/.exec(name);
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  const n = (parseInt(m[3], 10) + 1) * 12 + base;
  return n >= 12 && n <= 120 ? n : null;
}

// ---------- Build the playable buffer: trim, loop crossfade, normalize ----------
// ---------- Noise reduction (spectral gate) ----------
// The background noise's spectrum is measured from the quietest stretches of the recording, then
// subtracted from every short slice of the sound; what is left of each frequency is kept only if it rises above it.
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
function denoiseChannel(x, amt) {
  const N = 2048, H = 512, bins = N / 2 + 1, n = x.length;
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  const frames = Math.max(1, Math.ceil((n + N) / H));
  const mags = [], energy = new Float32Array(frames);
  const re = new Float32Array(N), im = new Float32Array(N);
  const spec = f => {
    const o = f * H - N / 2;
    for (let i = 0; i < N; i++) { const k = o + i; re[i] = (k >= 0 && k < n ? x[k] : 0) * win[i]; im[i] = 0; }
    fft(re, im);
  };
  for (let f = 0; f < frames; f++) {
    spec(f);
    const m = new Float32Array(bins); let e = 0;
    for (let k = 0; k < bins; k++) { m[k] = Math.hypot(re[k], im[k]); e += m[k] * m[k]; }
    mags.push(m); energy[f] = e;
  }
  const order = Array.from(energy.keys()).sort((a, b) => energy[a] - energy[b]);
  const use = order.slice(0, Math.max(3, Math.floor(frames * 0.12)));
  const noise = new Float32Array(bins);
  for (const f of use) for (let k = 0; k < bins; k++) noise[k] += mags[f][k] / use.length;
  // If there is no real silence (a note held from the very start), the quiet frames contain the sound itself,
  // so take the noise estimate down to avoid eating the tone
  const med = energy[order[order.length >> 1]] || 1, lo = use.reduce((t, f) => t + energy[f], 0) / use.length;
  const trust = Math.min(1, Math.max(0.15, (1 - lo / med) * 1.5));
  for (let k = 0; k < bins; k++) noise[k] *= trust;
  const alpha = 1 + 2.5 * amt, floor = 0.06;
  const out = new Float32Array(n), norm = new Float32Array(n);
  let prev = new Float32Array(bins).fill(1);
  for (let f = 0; f < frames; f++) {
    spec(f);
    const m = mags[f], g = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      let v = m[k] > 1e-9 ? 1 - alpha * noise[k] / m[k] : 0;
      v = Math.max(floor, Math.min(1, v));
      g[k] = Math.max(v, prev[k] * 0.6);        // let gains fall gradually, which avoids watery artifacts
    }
    prev = g;
    for (let k = 0; k < bins; k++) { re[k] *= g[k]; im[k] *= g[k]; if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
    for (let k = 0; k < N; k++) im[k] = -im[k];
    fft(re, im);
    const o = f * H - N / 2;
    for (let i = 0; i < N; i++) { const k = o + i; if (k >= 0 && k < n) { out[k] += re[i] / N * win[i]; norm[k] += win[i] * win[i]; } }
  }
  for (let i = 0; i < n; i++) out[i] = norm[i] > 1e-6 ? out[i] / norm[i] : 0;
  return out;
}
// The sound with noise reduction applied (cached until the amount or the recording changes)
function clean(it) {
  const amt = (it.edit.dn || 0) / 100;
  if (amt <= 0) return it.src;
  if (!it._dn || it._dn.amt !== amt || it._dn.from !== it.src) it._dn = { amt, from: it.src, src: it.src.map(ch => denoiseChannel(ch, amt)) };
  return it._dn.src;
}

function build(ctx, it) {
  const e = it.edit, SRC = clean(it);
  const a = Math.max(0, Math.min(e.start, it.src[0].length - 2));
  const b = Math.max(a + 2, Math.min(e.end, it.src[0].length));
  const len = b - a;
  const buf = ctx.createBuffer(it.src.length, len, it.rate);
  let gain = 1;
  if (e.norm) { const p = peakOf({ src: SRC }, a, b); if (p > 1e-4) gain = 0.89 / p; }
  const loop = e.loop && e.le - e.ls > it.rate * 0.02;
  const ls = loop ? Math.max(a, e.ls) - a : 0, le = loop ? Math.min(b, e.le) - a : 0;
  const X = loop ? Math.max(0, Math.min(Math.round(e.xfade / 1000 * it.rate), ls, le - ls - 1)) : 0;
  SRC.forEach((src, c) => {
    const out = buf.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] = src[a + i] * gain;
    // Equal-power crossfade: the end of the loop fades into the sound just before the loop start,
    // so jumping from loop end back to loop start continues smoothly with no click
    for (let i = 0; i < X; i++) {
      const w = (i + 1) / (X + 1), go = Math.cos(w * Math.PI / 2), gi = Math.sin(w * Math.PI / 2);
      out[le - X + i] = (src[a + le - X + i] * go + src[a + ls - X + i] * gi) * gain;
    }
  });
  return { buffer: buf, loop, loopStart: ls / it.rate, loopEnd: le / it.rate };
}

function rebuildZones() {
  const ctx = SS.Engine.init();
  const zones = items.map(it => {
    const r = build(ctx, it);
    return { name: it.name, rootKey: it.rootKey, buffer: r.buffer, keyLo: 0, keyHi: 127, velLo: 0, velHi: 127,
      loopMode: r.loop ? 1 : 0, loopStart: r.loopStart, loopEnd: r.loopEnd };
  });
  zones.sort((x, y) => x.rootKey - y.rootKey);
  for (let i = 0; i < zones.length; i++) {   // each sample covers the keys nearest its root note
    zones[i].keyLo = i === 0 ? 0 : Math.floor((zones[i - 1].rootKey + zones[i].rootKey) / 2) + 1;
    zones[i].keyHi = i === zones.length - 1 ? 127 : Math.floor((zones[i].rootKey + zones[i + 1].rootKey) / 2);
  }
  SS.SoundFont.setSampleZones(zones);
  if (onChange) onChange(items.length);
}

function newItem(name, rate, chans) {
  // Keep one channel if the two are the same (a mono microphone reported as stereo)
  if (chans.length > 1) {
    let same = true;
    for (let i = 0; i < chans[0].length; i += 7) if (Math.abs(chans[0][i] - chans[1][i]) > 1e-5) { same = false; break; }
    if (same) chans = [chans[0]];
  }
  const it = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.slice(0, 40), rootKey: 60, rate,
    src: chans.slice(0, 2), edit: { start: 0, end: chans[0].length, loop: false, ls: 0, le: 0, xfade: 60, norm: true } };
  autoTrim(it);
  it.rootKey = rootFromName(name) || detectRoot(it) || 60;
  return it;
}

async function addFiles(files) {
  const ctx = SS.Engine.init();
  const errs = [];
  let last = null;
  for (const f of files) {
    try {
      const buf = await SS.SoundFont.decodeAudioFile(ctx, f);
      const chans = []; for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c).slice());
      const it = newItem(f.name.replace(/\.[^.]*$/, ''), buf.sampleRate, chans);
      items.push(it); save(it); last = it;
    } catch (e) { errs.push(e.message || f.name); }
  }
  rebuildZones();
  return { added: files.length - errs.length, errors: errs, last };
}

// ---------- Recording ----------
const REC_WORKLET = `class SSRec extends AudioWorkletProcessor {
  process(inputs) { const i = inputs[0]; if (i && i.length && i[0].length) this.port.postMessage(i.map(c => c.slice(0))); return true; }
}
registerProcessor('ss-rec', SSRec);`;
let rec = null;
async function startRec() {
  const ctx = SS.Engine.init();
  await ctx.resume().catch(() => {});
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: { ideal: 2 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) { setStatus('Microphone not available: ' + (e.message || e.name)); return false; }
  const srcNode = ctx.createMediaStreamSource(stream);
  const mute = ctx.createGain(); mute.gain.value = 0;   // keeps the recorder running without sending the mic to the speakers
  let node, usePort = false;
  try {
    // Preferred: an audio worklet. It needs a secure page (https or localhost), so a page opened as a local file falls through.
    if (!SS._recWorklet) {
      const url = URL.createObjectURL(new Blob([REC_WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url); SS._recWorklet = true;
    }
    node = new AudioWorkletNode(ctx, 'ss-rec', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
    usePort = true;
  } catch (e) {
    // Fallback: the older script processor, which works on any page
    if (!ctx.createScriptProcessor) { setStatus('Recording is not supported in this browser.'); stream.getTracks().forEach(t => t.stop()); return false; }
    node = ctx.createScriptProcessor(4096, 2, 2);
  }
  srcNode.connect(node); node.connect(mute); mute.connect(ctx.destination);
  rec = { stream, srcNode, node, mute, chunks: [[], []], frames: 0, peak: 0, rate: ctx.sampleRate, t0: performance.now() };
  const onData = d => {
    if (!rec) return;
    for (let c = 0; c < 2; c++) rec.chunks[c].push(d[Math.min(c, d.length - 1)]);
    rec.frames += d[0].length;
    for (const v of d[0]) { const a = Math.abs(v); if (a > rec.peak) rec.peak = a; }
    if (rec.frames > rec.rate * 60) stopRec();   // one minute at most
  };
  if (usePort) node.port.onmessage = ev => onData(ev.data);
  else node.onaudioprocess = ev => { const ib = ev.inputBuffer; onData([ib.getChannelData(0).slice(0), ib.getChannelData(Math.min(1, ib.numberOfChannels - 1)).slice(0)]); };
  rec.timer = setInterval(() => {
    if (!rec) return;
    const sec = ((performance.now() - rec.t0) / 1000).toFixed(1);
    const bars = Math.round(Math.min(1, rec.peak) * 20);
    setStatus('Recording ' + sec + ' s  ' + '█'.repeat(bars) + '░'.repeat(20 - bars));
    rec.peak *= 0.6;
  }, 120);
  return true;
}
function stopRec() {
  if (!rec) return null;
  const r = rec; rec = null;
  clearInterval(r.timer);
  try { r.srcNode.disconnect(); r.node.disconnect(); r.mute.disconnect(); if (r.node.port) r.node.port.onmessage = null; else r.node.onaudioprocess = null; } catch (e) {}
  r.stream.getTracks().forEach(t => t.stop());
  if (r.frames < r.rate * 0.05) { setStatus('Nothing was recorded.'); return null; }
  const chans = r.chunks.map(list => { const out = new Float32Array(r.frames); let o = 0; for (const c of list) { out.set(c, o); o += c.length; } return out; });
  const it = newItem('Recording ' + (items.length + 1), r.rate, chans);
  items.push(it); save(it);
  rebuildZones();
  return it;
}

// 16-bit WAV of an AudioBuffer (mono or stereo)
function wavBlob(buf) {
  const ch = buf.numberOfChannels, len = buf.length, bytes = len * ch * 2;
  const ab = new ArrayBuffer(44 + bytes), dv = new DataView(ab);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
  dv.setUint16(22, ch, true); dv.setUint32(24, buf.sampleRate, true); dv.setUint32(28, buf.sampleRate * ch * 2, true);
  dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, bytes, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([ab], { type: 'audio/wav' });
}

// ---------- Editor dialog ----------
const view = { cv: null, g: null, drag: null };
const fillOf = el => el.style.setProperty('--pct', ((el.value - el.min) / (el.max - el.min) * 100).toFixed(1) + '%');
function setStatus(t) { const el = $('seStatus'); if (el) el.textContent = t; }

function fillList() {
  const sel = $('seSel');
  sel.replaceChildren(...items.map(it => { const o = document.createElement('option'); o.value = it.id; o.textContent = it.name + ' (' + noteName(it.rootKey) + ')'; return o; }));
  if (cur) sel.value = cur.id;
  const none = !items.length;
  ['seDel', 'seDetect', 'sePreview', 'seName', 'seRoot', 'seLoop', 'seXfade', 'seNorm', 'seDn', 'seSel', 'seTrim', 'seSave', 'seWave1', 'seWave2'].forEach(id => { $(id).disabled = none; });
}
function select(it) {
  cur = it;
  fillList();
  if (!it) { draw(); return; }
  $('seName').value = it.name;
  $('seRoot').value = String(it.rootKey);
  $('seLoop').checked = !!it.edit.loop;
  $('seXfade').value = String(it.edit.xfade);
  $('seXfadeVal').textContent = it.edit.xfade + ' ms';
  $('seNorm').checked = !!it.edit.norm;
  $('seDn').value = String(it.edit.dn || 0);
  $('seDnVal').textContent = (it.edit.dn || 0) + '%'; fillOf($('seDn')); fillOf($('seXfade'));
  $('seXfadeRow').classList.toggle('dimmed', !it.edit.loop);
  const len = (it.src[0].length / it.rate).toFixed(2);
  setStatus((it.src.length > 1 ? 'Stereo' : 'Mono') + ', ' + len + ' s at ' + (it.rate / 1000).toFixed(1) + ' kHz');
  draw();
}
let saveTimer = 0;
function changed() {
  draw();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (cur) save(cur); rebuildZones(); }, 250);
}

function sizeCanvas() {
  const cv = view.cv, dpr = window.devicePixelRatio || 1;
  const w = Math.max(200, cv.clientWidth), h = Math.max(80, cv.clientHeight);
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  view.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [w, h];
}
const css = v => getComputedStyle(document.body).getPropertyValue(v).trim();
function draw() {
  if (!view.cv) return;
  const [W, H] = sizeCanvas(), g = view.g;
  g.clearRect(0, 0, W, H);
  if (!cur) {
    g.fillStyle = css('--dim'); g.font = '13px system-ui'; g.textAlign = 'center';
    g.fillText('Record a sound or open an audio file', W / 2, H / 2);
    return;
  }
  const n = cur.src[0].length, e = cur.edit, X = f => f / n * W;
  if (e.loop) { g.fillStyle = 'rgba(56,189,248,0.16)'; g.fillRect(X(e.ls), 0, X(e.le) - X(e.ls), H); }
  // waveform: min/max per pixel column
  g.fillStyle = css('--accent');
  const m = clean(cur);
  // fill the height: scale the display so the loudest peak reaches the top (the data is normalized when played anyway)
  if (cur._pkFor !== m) { let pk = 0; for (const ch of m) for (let i = 0; i < ch.length; i += 4) { const v = Math.abs(ch[i]); if (v > pk) pk = v; } cur._pk = pk || 1; cur._pkFor = m; }
  const AMP = H * 0.47 / cur._pk;
  for (let x = 0; x < W; x++) {
    const a = Math.floor(x / W * n), b = Math.max(a + 1, Math.floor((x + 1) / W * n));
    let lo = 0, hi = 0;
    const step = Math.max(1, Math.floor((b - a) / 64));
    for (const ch of m) for (let i = a; i < b; i += step) { const v = ch[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    g.fillRect(x, H / 2 - hi * AMP, 1, Math.max(1, (hi - lo) * AMP));
  }
  // trimmed-off parts are shaded
  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.fillRect(0, 0, X(e.start), H); g.fillRect(X(e.end), 0, W - X(e.end), H);
  const handle = (f, col, label, top) => {
    const x = X(f);
    g.fillStyle = col; g.fillRect(x - 1, 0, 2, H);
    g.fillRect(x - 9, top ? 0 : H - 16, 18, 16);
    g.fillStyle = '#08121f'; g.font = 'bold 11px system-ui'; g.textAlign = 'center';
    g.fillText(label, x, top ? 12 : H - 4);
  };
  handle(e.start, '#22c55e', 'S', true);
  handle(e.end, '#ef4444', 'E', true);
  if (e.loop) { handle(e.ls, '#38bdf8', 'L', false); handle(e.le, '#38bdf8', 'L', false); }
}
function pickHandle(px, py) {
  const [W, H] = [view.cv.clientWidth, view.cv.clientHeight];
  const n = cur.src[0].length, e = cur.edit, X = f => f / n * W;
  const bottom = py > H * 0.5;
  const cands = [['start', e.start], ['end', e.end]];
  if (e.loop) cands.push(['ls', e.ls], ['le', e.le]);
  let best = null, bd = 1e9;
  for (const [k, f] of cands) {
    let d = Math.abs(X(f) - px);
    if (e.loop && (k === 'ls' || k === 'le') !== bottom) d += 12;   // loop handles grab from the lower half, trim from the upper
    if (d < bd) { bd = d; best = k; }
  }
  return bd < 34 ? best : null;
}
function moveHandle(k, px) {
  const W = view.cv.clientWidth, n = cur.src[0].length, e = cur.edit, minGap = Math.round(cur.rate * 0.02);
  let f = Math.round(Math.max(0, Math.min(1, px / W)) * n);
  if (k === 'start') e.start = Math.max(0, Math.min(f, e.end - minGap));
  else if (k === 'end') e.end = Math.min(n, Math.max(f, e.start + minGap));
  else if (k === 'ls') e.ls = Math.max(e.start, Math.min(f, e.le - minGap));
  else if (k === 'le') e.le = Math.min(e.end, Math.max(f, e.ls + minGap));
  if (e.loop) { e.ls = Math.max(e.start, Math.min(e.ls, e.end - minGap)); e.le = Math.min(e.end, Math.max(e.le, e.ls + minGap)); }
}

let previewSrc = null;
function previewStart() {
  if (!cur) return;
  const ctx = SS.Engine.init();
  const r = build(ctx, cur);
  const s = ctx.createBufferSource();
  s.buffer = r.buffer;
  if (r.loop) { s.loop = true; s.loopStart = r.loopStart; s.loopEnd = r.loopEnd; }
  const g = ctx.createGain(); g.gain.value = 0.8;
  s.connect(g);
  // Dry by default: straight to the limiter, so the synth's filter, effects and compressor don't color the sample
  const fxOn = $('seFx') && $('seFx').checked;
  g.connect((!fxOn && SS.FX.getMasterNode && SS.FX.getMasterNode()) || SS.FX.getInputNode());
  s.start();
  previewSrc = { s, g };
}
function previewStop() {
  if (!previewSrc) return;
  const { s, g } = previewSrc; previewSrc = null;
  const ctx = SS.Engine.init();
  g.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  try { s.stop(ctx.currentTime + 0.2); } catch (e) {}
}

function initEditor() {
  view.cv = $('seWave'); view.g = view.cv.getContext('2d');
  const rs = $('seRoot');
  for (let n = 24; n <= 96; n++) { const o = document.createElement('option'); o.value = String(n); o.textContent = noteName(n); rs.append(o); }
  $('seSel').onchange = () => select(items.find(it => it.id === $('seSel').value) || null);
  $('seName').oninput = () => { if (!cur) return; cur.name = $('seName').value.slice(0, 40) || 'Sample'; changed(); const o = $('seSel').selectedOptions[0]; if (o) o.textContent = cur.name + ' (' + noteName(cur.rootKey) + ')'; };
  rs.onchange = () => { if (!cur) return; cur.rootKey = parseInt(rs.value, 10); fillList(); changed(); };
  $('seTrim').onclick = () => {
    if (!cur) return;
    autoTrim(cur);
    if (!cur.edit.loop) { cur.edit.ls = cur.edit.start + Math.round((cur.edit.end - cur.edit.start) * 0.35); cur.edit.le = cur.edit.start + Math.round((cur.edit.end - cur.edit.start) * 0.85); }
    changed();
    setStatus('Start moved to where the sound begins (' + (cur.edit.start / cur.rate).toFixed(3) + ' s)');
  };
  $('seSave').onclick = () => {
    if (!cur) return;
    const blob = wavBlob(build(SS.Engine.init(), cur).buffer);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (cur.name.replace(/[^\w .-]+/g, '').trim() || 'Sample') + (rootFromName(cur.name) ? '' : ' ' + noteName(cur.rootKey)) + '.wav';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  for (const which of ['osc1', 'osc2']) $('seWave' + which.slice(-1)).onclick = () => {
    if (!cur || !onWave) return;
    const e = cur.edit;
    onWave(which, mono(cur, e.start, e.end), cur.rate, cur.name);
  };
  $('seDetect').onclick = () => {
    if (!cur) return;
    const n = detectRoot(cur);
    if (n === null) { setStatus('No clear pitch found; set the root note by ear.'); return; }
    cur.rootKey = n; rs.value = String(n); fillList(); changed();
    setStatus('Detected ' + noteName(n));
  };
  $('seLoop').onchange = () => {
    if (!cur) return;
    cur.edit.loop = $('seLoop').checked;
    if (cur.edit.loop && !(cur.edit.le > cur.edit.ls && cur.edit.ls >= cur.edit.start && cur.edit.le <= cur.edit.end)) defaultLoop(cur);
    $('seXfadeRow').classList.toggle('dimmed', !cur.edit.loop);
    changed();
  };
  $('seXfade').oninput = () => { if (!cur) return; cur.edit.xfade = parseInt($('seXfade').value, 10) || 0; $('seXfadeVal').textContent = cur.edit.xfade + ' ms'; fillOf($('seXfade')); changed(); };
  let dnTimer = 0;
  $('seDn').addEventListener('input', () => { $('seDnVal').textContent = $('seDn').value + '%'; fillOf($('seDn')); clearTimeout(dnTimer); dnTimer = setTimeout(() => $('seDn').onchange(), 350); });
  $('seDn').onchange = () => {
    clearTimeout(dnTimer);
    if (!cur) return;
    setStatus('Reducing noise…');
    setTimeout(() => { cur.edit.dn = parseInt($('seDn').value, 10) || 0; changed(); setStatus(cur.edit.dn ? 'Noise reduction ' + cur.edit.dn + '%' : 'Noise reduction off'); }, 30);
  };
  $('seNorm').onchange = () => { if (!cur) return; cur.edit.norm = $('seNorm').checked; changed(); };
  $('seDel').onclick = () => {
    if (!cur) return;
    remove(cur.id);
    items = items.filter(it => it !== cur);
    select(items[items.length - 1] || null);
    rebuildZones();
  };
  $('seOpen').onclick = () => $('seFileIn').click();
  $('seFileIn').onchange = async ev => {
    const files = [...ev.target.files]; ev.target.value = '';
    if (!files.length) return;
    setStatus('Opening…');
    const r = await addFiles(files);
    if (r.last) select(r.last);
    if (r.errors.length) setStatus('Could not open: ' + r.errors.join('; '));
  };
  const recBtn = $('seRec');
  recBtn.onclick = async () => {
    if (rec) { recBtn.classList.remove('active'); recBtn.textContent = '● Record'; const it = stopRec(); if (it) select(it); return; }
    previewStop();
    if (await startRec()) { recBtn.classList.add('active'); recBtn.textContent = '■ Stop'; }
  };
  const pv = $('sePreview');
  pv.addEventListener('pointerdown', e => { e.preventDefault(); previewStart(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => pv.addEventListener(t, previewStop));
  const cv = view.cv;
  cv.addEventListener('pointerdown', e => {
    if (!cur) return;
    const r = cv.getBoundingClientRect();
    const k = pickHandle(e.clientX - r.left, e.clientY - r.top);
    if (!k) return;
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    view.drag = k;
  });
  cv.addEventListener('pointermove', e => {
    if (!view.drag) return;
    const r = cv.getBoundingClientRect();
    moveHandle(view.drag, e.clientX - r.left);
    draw();
  });
  const end = () => { if (view.drag) { view.drag = null; changed(); } };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  $('sampleDlg').addEventListener('close', () => {
    if (rec) { recBtn.classList.remove('active'); recBtn.textContent = '● Record'; stopRec(); }
    previewStop();
    if (cur) save(cur);
    rebuildZones();
  });
  window.addEventListener('resize', draw);
}

async function init(cb, waveCb) {
  onChange = cb; onWave = waveCb;
  initEditor();
  const saved = await loadAll();
  if (saved && saved.length) {
    items = saved.map(s => ({ id: s.id, name: s.name, rootKey: s.rootKey, rate: s.rate, src: s.src, edit: s.edit }));
    rebuildZones();
  }
  fillList();
}

SS.Samples = {
  init,
  open() { $('sampleDlg').showModal(); select(cur && items.includes(cur) ? cur : items[items.length - 1] || null); requestAnimationFrame(draw); },
  addFiles,
  async clear() { items = []; cur = null; await clearAll(); rebuildZones(); fillList(); },
  count: () => items.length,
  _detect: detectRoot, _build: build, _items: () => items, _autoTrim: autoTrim, _clean: clean
};
})();
