/* Simple Synth — soundfont.js (Phase 2: Direct-Read SF2/SF3 & Multi-Sample Engine)
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});

const HANDLE_DB = 'simpleSynth_sfHandle';
let currentFile = null;
let currentHandle = null;
let parsedBank = null;     // { name, presets: [{ bank, preset, name, zones }], insts, samples, sdtaOffset, sdtaSize, sm24Offset, sm24Size }
let activePreset = null;   // { bank, preset, name, zones: [...] }
let activeBuffers = new Map(); // sampleIndex -> AudioBuffer
let blendSamples = true;   // blend a sample with its neighbor in pitch
try { if (localStorage.getItem('simpleSynth_blend') === '0') blendSamples = false; } catch (e) {}
let sampleZones = [];      // Custom user multi-samples: [{ name, rootKey, keyLo, keyHi, velLo, velHi, buffer, loopStart, loopEnd, loopMode }]
let mode = 'synth';        // 'synth' | 'sf2' | 'samples' | 'layer'
let sfMix = 1.0;           // 0..1 when layering, or 1.0 in sf2/samples mode
let statusCallback = null;

function notify(msg) {
  if (statusCallback) statusCallback(msg);
}

// ---------- IndexedDB persistence for FileSystemFileHandle (bytes, not megabytes) ----------
function openHandleDB() {
  return new Promise(res => {
    try {
      const rq = indexedDB.open(HANDLE_DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('handles');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = rq.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
}

async function saveHandle(handle) {
  if (!handle) return;
  const db = await openHandleDB();
  if (!db) return;
  try {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'lastSF');
  } catch (e) {}
}

async function loadSavedHandle() {
  const db = await openHandleDB();
  if (!db) return null;
  return new Promise(res => {
    try {
      const rq = db.transaction('handles').objectStore('handles').get('lastSF');
      rq.onsuccess = () => res(rq.result || null);
      rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}

// ---------- RIFF / SF2 Direct Slice Reader ----------
const fourCC = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
const readStr = (u8, o, len) => {
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = u8[o + i];
    if (!c) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
};

async function scanRIFF(file) {
  if (file.size < 12) throw new Error('File is too small to be a SoundFont.');
  const headBuf = await file.slice(0, 12).arrayBuffer();
  const hdv = new DataView(headBuf);
  if (fourCC(hdv, 0) !== 'RIFF' || fourCC(hdv, 8) !== 'sfbk') {
    throw new Error('Not a valid SoundFont (.sf2 / .sf3) RIFF sfbk file.');
  }

  let pos = 12;
  let sdtaOffset = 0, sdtaSize = 0;
  let sm24Offset = 0, sm24Size = 0;
  let pdtaOffset = 0, pdtaSize = 0;
  let bankName = file.name.replace(/\.[^.]*$/, '');

  // Walk top-level LIST chunks (reads only 12 bytes per chunk — instant even on 500 MB files)
  while (pos + 8 <= file.size) {
    const chBuf = await file.slice(pos, Math.min(file.size, pos + 12)).arrayBuffer();
    const cdv = new DataView(chBuf);
    const id = fourCC(cdv, 0);
    const size = cdv.getUint32(4, true);
    const listType = chBuf.byteLength >= 12 ? fourCC(cdv, 8) : '';

    if (id === 'LIST') {
      if (listType === 'INFO' && size <= 65536) {
        const infoBuf = await file.slice(pos + 12, pos + 8 + size).arrayBuffer();
        const idv = new DataView(infoBuf), iu8 = new Uint8Array(infoBuf);
        let p = 0;
        while (p + 8 <= infoBuf.byteLength) {
          const subId = fourCC(idv, p), subSz = idv.getUint32(p + 4, true);
          if (subId === 'INAM' && p + 8 + subSz <= infoBuf.byteLength) {
            const nm = readStr(iu8, p + 8, subSz);
            if (nm) bankName = nm;
          }
          p += 8 + subSz + (subSz & 1);
        }
      } else if (listType === 'sdta') {
        // Scan subchunks inside sdta (smpl and optional sm24)
        let sp = pos + 12;
        const sdtaEnd = Math.min(file.size, pos + 8 + size);
        while (sp + 8 <= sdtaEnd) {
          const sBuf = await file.slice(sp, sp + 8).arrayBuffer();
          const sdv = new DataView(sBuf);
          const sid = fourCC(sdv, 0), ssz = sdv.getUint32(4, true);
          if (sid === 'smpl') { sdtaOffset = sp + 8; sdtaSize = ssz; }
          else if (sid === 'sm24') { sm24Offset = sp + 8; sm24Size = ssz; }
          sp += 8 + ssz + (ssz & 1);
        }
      } else if (listType === 'pdta') {
        pdtaOffset = pos + 12;
        pdtaSize = size - 4;
      }
    }
    pos += 8 + size + (size & 1);
  }

  if (!pdtaOffset || !sdtaOffset) {
    throw new Error('SoundFont is missing sample (sdta) or preset (pdta) tables.');
  }

  // Read ONLY the pdta chunk into memory (typically 50 KB – 2 MB even for a 500 MB SF2)
  const pdtaBuf = await file.slice(pdtaOffset, pdtaOffset + pdtaSize).arrayBuffer();
  const pdv = new DataView(pdtaBuf), pu8 = new Uint8Array(pdtaBuf);
  const subChunks = {};
  let p = 0;
  while (p + 8 <= pdtaBuf.byteLength) {
    const id = fourCC(pdv, p), sz = pdv.getUint32(p + 4, true);
    subChunks[id] = { off: p + 8, size: sz };
    p += 8 + sz + (sz & 1);
  }

  const reqChunk = id => {
    if (!subChunks[id]) throw new Error('Damaged SoundFont: missing ' + id + ' table.');
    return subChunks[id];
  };

  // 1) phdr (38 bytes per record, last is EOP)
  const phdrC = reqChunk('phdr');
  const nPhdr = Math.floor(phdrC.size / 38);
  const phdrs = [];
  for (let i = 0; i < nPhdr; i++) {
    const o = phdrC.off + i * 38;
    phdrs.push({
      name: readStr(pu8, o, 20),
      preset: pdv.getUint16(o + 20, true),
      bank: pdv.getUint16(o + 22, true),
      bagNdx: pdv.getUint16(o + 24, true)
    });
  }

  // 2) pbag (4 bytes per record)
  const pbagC = reqChunk('pbag');
  const nPbag = Math.floor(pbagC.size / 4);
  const pbags = [];
  for (let i = 0; i < nPbag; i++) {
    const o = pbagC.off + i * 4;
    pbags.push({ genNdx: pdv.getUint16(o, true), modNdx: pdv.getUint16(o + 2, true) });
  }

  // 3) pgen (4 bytes per record)
  const pgenC = reqChunk('pgen');
  const nPgen = Math.floor(pgenC.size / 4);
  const pgens = [];
  for (let i = 0; i < nPgen; i++) {
    const o = pgenC.off + i * 4;
    pgens.push({
      oper: pdv.getUint16(o, true),
      u16: pdv.getUint16(o + 2, true),
      i16: pdv.getInt16(o + 2, true),
      lo: pu8[o + 2],
      hi: pu8[o + 3]
    });
  }

  // 4) inst (22 bytes per record, last is EOI)
  const instC = reqChunk('inst');
  const nInst = Math.floor(instC.size / 22);
  const insts = [];
  for (let i = 0; i < nInst; i++) {
    const o = instC.off + i * 22;
    insts.push({ name: readStr(pu8, o, 20), bagNdx: pdv.getUint16(o + 20, true) });
  }

  // 5) ibag (4 bytes per record)
  const ibagC = reqChunk('ibag');
  const nIbag = Math.floor(ibagC.size / 4);
  const ibags = [];
  for (let i = 0; i < nIbag; i++) {
    const o = ibagC.off + i * 4;
    ibags.push({ genNdx: pdv.getUint16(o, true), modNdx: pdv.getUint16(o + 2, true) });
  }

  // 6) igen (4 bytes per record)
  const igenC = reqChunk('igen');
  const nIgen = Math.floor(igenC.size / 4);
  const igens = [];
  for (let i = 0; i < nIgen; i++) {
    const o = igenC.off + i * 4;
    igens.push({
      oper: pdv.getUint16(o, true),
      u16: pdv.getUint16(o + 2, true),
      i16: pdv.getInt16(o + 2, true),
      lo: pu8[o + 2],
      hi: pu8[o + 3]
    });
  }

  // 7) shdr (46 bytes per record, last is EOS)
  const shdrC = reqChunk('shdr');
  const nShdr = Math.floor(shdrC.size / 46);
  const samples = [];
  for (let i = 0; i < nShdr; i++) {
    const o = shdrC.off + i * 46;
    samples.push({
      name: readStr(pu8, o, 20),
      start: pdv.getUint32(o + 20, true),
      end: pdv.getUint32(o + 24, true),
      startLoop: pdv.getUint32(o + 28, true),
      endLoop: pdv.getUint32(o + 32, true),
      sampleRate: pdv.getUint32(o + 36, true),
      originalPitch: pu8[o + 40],
      pitchCorrection: pdv.getInt8(o + 41),
      sampleLink: pdv.getUint16(o + 42, true),
      sampleType: pdv.getUint16(o + 44, true)
    });
  }

  // Build sorted preset index (excluding terminal EOP record)
  const presets = [];
  for (let i = 0; i < phdrs.length - 1; i++) {
    presets.push({
      index: i,
      bank: phdrs[i].bank,
      preset: phdrs[i].preset,
      name: phdrs[i].name || ('Preset ' + phdrs[i].preset)
    });
  }
  presets.sort((a, b) => (a.bank - b.bank) || (a.preset - b.preset));

  return {
    name: bankName,
    presets,
    phdrs, pbags, pgens, insts, ibags, igens, samples,
    sdtaOffset, sdtaSize, sm24Offset, sm24Size
  };
}

// ---------- Resolve SF2 Preset -> Instrument -> Sample Zones ----------
const GEN_KEY_RANGE = 43;
const GEN_VEL_RANGE = 44;
const GEN_INSTRUMENT = 41;
const GEN_SAMPLE_ID = 53;
const GEN_SAMPLE_MODES = 54;
const GEN_OVERRIDING_ROOT = 58;
const GEN_COARSE_TUNE = 51;
const GEN_FINE_TUNE = 52;
const GEN_ATTENUATION = 48;
const GEN_PAN = 17;
const GEN_START_ADDR_OFS = 0;
const GEN_END_ADDR_OFS = 1;
const GEN_STARTLOOP_OFS = 2;
const GEN_ENDLOOP_OFS = 3;
const GEN_START_ADDR_COARSE = 4;
const GEN_END_ADDR_COARSE = 12;
const GEN_STARTLOOP_COARSE = 45;
const GEN_ENDLOOP_COARSE = 50;
const GEN_VOL_ATTACK = 34;
const GEN_VOL_HOLD = 35;
const GEN_VOL_DECAY = 36;
const GEN_VOL_SUSTAIN = 37;
const GEN_VOL_RELEASE = 38;

// 8 filter Fc, 9 filter Q, 11 mod env to Fc, 25-30 mod env, 31-32 key to mod env, 33-38 vol env, 39-40 key to vol env
const ENV_GENS = new Set([8, 9, 11, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
const timecentsToSec = tc => Math.max(0.004, Math.min(8, Math.pow(2, tc / 1200)));

function parseZoneGens(gens, start, end, isPreset) {
  const out = {
    keyLo: 0, keyHi: 127, velLo: 0, velHi: 127,
    targetId: -1,
    sampleModes: 0, rootKey: -1,
    coarseTune: 0, fineTune: 0,
    attenuation: 0, pan: 0,
    startOfs: 0, endOfs: 0, startLoopOfs: 0, endLoopOfs: 0,
    volA: null, volH: null, volD: null, volS: null, volR: null,
    has: new Set()   // which fields this zone actually sets (a local zone overrides the global zone only for these)
  };
  const FIELD = {
    [GEN_SAMPLE_MODES]: 'sampleModes', [GEN_COARSE_TUNE]: 'coarseTune', [GEN_FINE_TUNE]: 'fineTune',
    [GEN_ATTENUATION]: 'attenuation', [GEN_PAN]: 'pan',
    [GEN_START_ADDR_OFS]: 'startOfs', [GEN_START_ADDR_COARSE]: 'startOfs',
    [GEN_END_ADDR_OFS]: 'endOfs', [GEN_END_ADDR_COARSE]: 'endOfs',
    [GEN_STARTLOOP_OFS]: 'startLoopOfs', [GEN_STARTLOOP_COARSE]: 'startLoopOfs',
    [GEN_ENDLOOP_OFS]: 'endLoopOfs', [GEN_ENDLOOP_COARSE]: 'endLoopOfs'
  };
  out.gx = {};   // envelope / filter generators by number (resolved with the same local-over-global, preset-adds rule)
  for (let i = start; i < end; i++) {
    const g = gens[i];
    if (FIELD[g.oper]) out.has.add(FIELD[g.oper]);
    if (ENV_GENS.has(g.oper)) out.gx[g.oper] = g.i16;
    switch (g.oper) {
      case GEN_KEY_RANGE: out.keyLo = g.lo; out.keyHi = g.hi; break;
      case GEN_VEL_RANGE: out.velLo = g.lo; out.velHi = g.hi; break;
      case GEN_INSTRUMENT: if (isPreset) out.targetId = g.u16; break;
      case GEN_SAMPLE_ID: if (!isPreset) out.targetId = g.u16; break;
      case GEN_SAMPLE_MODES: out.sampleModes = g.u16 & 3; break;
      case GEN_OVERRIDING_ROOT: if (g.i16 >= 0 && g.i16 <= 127) out.rootKey = g.i16; break;
      case GEN_COARSE_TUNE: out.coarseTune += g.i16; break;
      case GEN_FINE_TUNE: out.fineTune += g.i16; break;
      case GEN_ATTENUATION: out.attenuation += g.i16; break;
      case GEN_PAN: out.pan += g.i16; break;
      case GEN_START_ADDR_OFS: out.startOfs += g.i16; break;
      case GEN_END_ADDR_OFS: out.endOfs += g.i16; break;
      case GEN_STARTLOOP_OFS: out.startLoopOfs += g.i16; break;
      case GEN_ENDLOOP_OFS: out.endLoopOfs += g.i16; break;
      case GEN_START_ADDR_COARSE: out.startOfs += g.i16 * 32768; break;
      case GEN_END_ADDR_COARSE: out.endOfs += g.i16 * 32768; break;
      case GEN_STARTLOOP_COARSE: out.startLoopOfs += g.i16 * 32768; break;
      case GEN_ENDLOOP_COARSE: out.endLoopOfs += g.i16 * 32768; break;
      case GEN_VOL_ATTACK: out.volA = g.i16; break;
      case GEN_VOL_HOLD: out.volH = g.i16; break;
      case GEN_VOL_DECAY: out.volD = g.i16; break;
      case GEN_VOL_SUSTAIN: out.volS = g.i16; break;
      case GEN_VOL_RELEASE: out.volR = g.i16; break;
    }
  }
  return out;
}

function resolvePresetZones(bank, phdrIndex) {
  const { phdrs, pbags, pgens, insts, ibags, igens, samples } = bank;
  const pStart = phdrs[phdrIndex].bagNdx;
  const pEnd = phdrs[phdrIndex + 1].bagNdx;
  let pGlobal = null;
  const pZones = [];

  for (let b = pStart; b < pEnd; b++) {
    const g0 = pbags[b].genNdx, g1 = pbags[b + 1].genNdx;
    const z = parseZoneGens(pgens, g0, g1, true);
    if (z.targetId < 0) {
      if (b === pStart) pGlobal = z;
    } else {
      pZones.push(z);
    }
  }

  const resolved = [];
  for (const pz of pZones) {
    const instIdx = pz.targetId;
    if (instIdx < 0 || instIdx >= insts.length - 1) continue;
    const iStart = insts[instIdx].bagNdx;
    const iEnd = insts[instIdx + 1].bagNdx;
    let iGlobal = null;
    const iZones = [];

    for (let b = iStart; b < iEnd; b++) {
      const g0 = ibags[b].genNdx, g1 = ibags[b + 1].genNdx;
      const z = parseZoneGens(igens, g0, g1, false);
      if (z.targetId < 0) {
        if (b === iStart) iGlobal = z;
      } else {
        iZones.push(z);
      }
    }

    for (const iz of iZones) {
      const shdrIdx = iz.targetId;
      if (shdrIdx < 0 || shdrIdx >= samples.length - 1) continue;
      const shdr = samples[shdrIdx];

      // Intersect key & velocity ranges
      const pKeyLo = pGlobal ? Math.max(pGlobal.keyLo, pz.keyLo) : pz.keyLo;
      const pKeyHi = pGlobal ? Math.min(pGlobal.keyHi, pz.keyHi) : pz.keyHi;
      const iKeyLo = iGlobal ? Math.max(iGlobal.keyLo, iz.keyLo) : iz.keyLo;
      const iKeyHi = iGlobal ? Math.min(iGlobal.keyHi, iz.keyHi) : iz.keyHi;
      const keyLo = Math.max(pKeyLo, iKeyLo), keyHi = Math.min(pKeyHi, iKeyHi);

      const pVelLo = pGlobal ? Math.max(pGlobal.velLo, pz.velLo) : pz.velLo;
      const pVelHi = pGlobal ? Math.min(pGlobal.velHi, pz.velHi) : pz.velHi;
      const iVelLo = iGlobal ? Math.max(iGlobal.velLo, iz.velLo) : iz.velLo;
      const iVelHi = iGlobal ? Math.min(iGlobal.velHi, iz.velHi) : iz.velHi;
      const velLo = Math.max(pVelLo, iVelLo), velHi = Math.min(pVelHi, iVelHi);

      if (keyLo > keyHi || velLo > velHi) continue;

      // SF2 rule: a local zone's generator replaces the global zone's; preset-level values then add to instrument-level ones
      const instGen = (field, def = 0) =>
        iz.has.has(field) ? iz[field] : (iGlobal && iGlobal.has.has(field) ? iGlobal[field] : def);
      const presetGen = field =>
        pz.has.has(field) ? pz[field] : (pGlobal && pGlobal.has.has(field) ? pGlobal[field] : 0);
      const addGen = (field, def = 0) => instGen(field, def) + presetGen(field);

      const rootKey = iz.rootKey >= 0 ? iz.rootKey : (iGlobal && iGlobal.rootKey >= 0 ? iGlobal.rootKey : (shdr.originalPitch <= 127 ? shdr.originalPitch : 60));
      const coarseTune = addGen('coarseTune', 0);
      const fineTune = addGen('fineTune', 0) + (shdr.pitchCorrection || 0);
      const attenuationCb = Math.max(0, addGen('attenuation', 0));
      const panTenths = Math.max(-500, Math.min(500, addGen('pan', 0)));
      const sampleModes = instGen('sampleModes', 0);
      const isOgg = (shdr.sampleType & 0x10) !== 0;

      // SF3 (Ogg): start/end are byte offsets of the compressed block, while loop points
      // are sample positions counted from the start of the decoded sample.
      const start = Math.max(0, shdr.start + (isOgg ? 0 : instGen('startOfs')));
      const end = Math.max(start + 2, shdr.end + (isOgg ? 0 : instGen('endOfs')));
      const loopBase = isOgg ? 0 : start;
      const startLoop = Math.max(loopBase, shdr.startLoop + instGen('startLoopOfs'));
      const endLoop = Math.max(startLoop + 2, shdr.endLoop + instGen('endLoopOfs'));

      const volA = iz.volA !== null ? iz.volA : (iGlobal ? iGlobal.volA : null);
      const volR = iz.volR !== null ? iz.volR : (iGlobal ? iGlobal.volR : null);
      // The font's own envelopes and filter: an electric piano, for instance, fades and darkens as it rings.
      // Without them a short looped sample holds at full brightness and sounds buzzy after a second or so.
      const gxI = (n, def) => (n in iz.gx) ? iz.gx[n] : (iGlobal && n in iGlobal.gx ? iGlobal.gx[n] : def);
      const gxP = n => (n in pz.gx) ? pz.gx[n] : (pGlobal && n in pGlobal.gx ? pGlobal.gx[n] : 0);
      const gx = (n, def) => gxI(n, def) + gxP(n);
      const env = {
        volHold: gx(35, -12000), volDecay: gx(36, -12000), volSus: gx(37, 0), keyVolHold: gx(39, 0), keyVolDecay: gx(40, 0),
        modAtk: gx(26, -12000), modHold: gx(27, -12000), modDecay: gx(28, -12000), modSus: gx(29, 0), keyModHold: gx(31, 0), keyModDecay: gx(32, 0),
        fc: gx(8, 13500), q: gx(9, 0), modToFc: gx(11, 0)
      };
      resolved.push({
        shdrIdx, shdr,
        keyLo, keyHi, velLo, velHi,
        rootKey, coarseTune, fineTune,
        gain: Math.pow(10, -attenuationCb / 200),
        pan: panTenths / 500,
        sampleModes,
        start, end, startLoop, endLoop,
        volA: volA !== null ? timecentsToSec(volA) : null,
        volR: volR !== null ? timecentsToSec(volR) : null,
        env
      });
    }
  }
  return resolved;
}

// ---------- Slice & Decode ONLY the Samples Used by the Selected Preset ----------
async function loadPresetSamples(audioCtx, presetObj) {
  if (!parsedBank || !currentFile) return;
  const zones = resolvePresetZones(parsedBank, presetObj.index);
  const needed = new Set(zones.map(z => z.shdrIdx));

  // Drop old AudioBuffers immediately so RAM stays minimal
  activeBuffers.clear();
  activePreset = { bank: presetObj.bank, preset: presetObj.preset, name: presetObj.name, zones };

  let loaded = 0;
  for (const idx of needed) {
    const shdr = parsedBank.samples[idx];
    const isOgg = (shdr.sampleType & 0x10) !== 0; // SF3 Ogg Vorbis flag
    const sr = Math.max(4000, Math.min(192000, shdr.sampleRate || 44100));

    if (isOgg) {
      // In SF3, shdr.start and shdr.end are byte offsets inside sdta/smpl
      const byteStart = parsedBank.sdtaOffset + shdr.start;
      const byteEnd = parsedBank.sdtaOffset + shdr.end;
      if (byteEnd > byteStart && byteEnd <= currentFile.size) {
        try {
          const sliceBuf = await currentFile.slice(byteStart, byteEnd).arrayBuffer();
          const audioBuf = await audioCtx.decodeAudioData(sliceBuf);
          activeBuffers.set(idx, audioBuf);
          loaded++;
        } catch (e) {}
      }
    } else {
      // Standard SF2: 16-bit signed little-endian PCM sample indices inside sdta/smpl
      const byteStart = parsedBank.sdtaOffset + shdr.start * 2;
      const byteEnd = parsedBank.sdtaOffset + shdr.end * 2;
      const count = Math.floor((byteEnd - byteStart) / 2);
      if (count > 0 && byteEnd <= currentFile.size) {
        const rawBuf = await currentFile.slice(byteStart, byteEnd).arrayBuffer();
        const i16 = new Int16Array(rawBuf);
        const audioBuf = audioCtx.createBuffer(1, i16.length, sr);
        const ch0 = audioBuf.getChannelData(0);
        for (let i = 0; i < i16.length; i++) ch0[i] = i16[i] / 32768;
        activeBuffers.set(idx, audioBuf);
        loaded++;
      }
    }
  }
  notify('Loaded “' + presetObj.name + '” (' + loaded + ' sample' + (loaded === 1 ? '' : 's') + ' from disk)');
}

// ---------- Direct File Opening (FileSystemFileHandle or <input type="file">) ----------
async function openFileObject(file, handle = null) {
  currentFile = file;
  currentHandle = handle;
  if (handle) await saveHandle(handle);
  notify('Scanning SoundFont tables…');
  parsedBank = await scanRIFF(file);
  activeBuffers.clear();
  activePreset = null;
  notify('Opened ' + parsedBank.name + ' (' + parsedBank.presets.length + ' presets)');
  return parsedBank;
}

async function pickSoundFontFile() {
  if (window.showOpenFilePicker) {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [{ description: 'SoundFont (.sf2, .sf3)', accept: { 'application/octet-stream': ['.sf2', '.sf3'] } }]
    });
    const file = await handle.getFile();
    return openFileObject(file, handle);
  }
  return null; // Caller falls back to <input type="file">
}

async function reconnectSavedHandle() {
  const handle = await loadSavedHandle();
  if (!handle) return null;
  if (handle.queryPermission && (await handle.queryPermission({ mode: 'read' })) !== 'granted') {
    if (handle.requestPermission && (await handle.requestPermission({ mode: 'read' })) !== 'granted') {
      return null;
    }
  }
  const file = await handle.getFile();
  return openFileObject(file, handle);
}

// ---------- Direct Multi-Sample Audio Loader (WAV/MP3/OGG/M4A) ----------
const NOTE_MAP = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };
function detectRootNote(filename) {
  const base = filename.replace(/\.[^.]*$/, '');
  const mNote = /(?:^|[^a-zA-Z])([A-Ga-g][#b]?)(-?\d)(?:[^0-9]|$)/.exec(base);
  if (mNote) {
    const semi = NOTE_MAP[mNote[1].toLowerCase()];
    const oct = parseInt(mNote[2], 10);
    if (semi !== undefined && oct >= -1 && oct <= 9) return (oct + 1) * 12 + semi;
  }
  const mNum = /(?:^|[_-])(\d{2,3})(?:[_-]|$)/.exec(base);
  if (mNum) {
    const n = parseInt(mNum[1], 10);
    if (n >= 21 && n <= 108) return n;
  }
  return 60; // Default C4
}

// Some browsers refuse WAV files that are perfectly valid (24-bit, 32-bit float, "extensible" headers).
// If the browser's decoder fails, read plain PCM WAV directly.
function parseWav(ctx, ab) {
  const dv = new DataView(ab);
  const tag = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  if (ab.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let o = 12, fmt = null, data = null;
  while (o + 8 <= ab.byteLength) {
    const id = tag(o), size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { code: dv.getUint16(o + 8, true), ch: dv.getUint16(o + 10, true), rate: dv.getUint32(o + 12, true), bits: dv.getUint16(o + 22, true) };
    else if (id === 'data') data = { off: o + 8, len: Math.min(size, ab.byteLength - o - 8) };
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV file without audio data');
  let code = fmt.code === 0xFFFE ? (fmt.bits === 32 ? 3 : 1) : fmt.code;
  const bps = fmt.bits / 8, frames = Math.floor(data.len / (bps * fmt.ch));
  if (!frames || (code !== 1 && code !== 3)) throw new Error('unsupported WAV encoding');
  const buf = ctx.createBuffer(fmt.ch, frames, fmt.rate);
  for (let c = 0; c < fmt.ch; c++) {
    const out = buf.getChannelData(c);
    for (let i = 0; i < frames; i++) {
      const p = data.off + (i * fmt.ch + c) * bps;
      let v;
      if (code === 3) v = bps === 8 ? dv.getFloat64(p, true) : dv.getFloat32(p, true);
      else if (bps === 1) v = (dv.getUint8(p) - 128) / 128;
      else if (bps === 2) v = dv.getInt16(p, true) / 32768;
      else if (bps === 3) { const x = dv.getUint8(p) | (dv.getUint8(p + 1) << 8) | (dv.getInt8(p + 2) << 16); v = x / 8388608; }
      else v = dv.getInt32(p, true) / 2147483648;
      out[i] = v;
    }
  }
  return buf;
}
async function decodeAudioFile(ctx, f) {
  const ab = await f.arrayBuffer();
  try { return await ctx.decodeAudioData(ab.slice(0)); }
  catch (e) { try { return parseWav(ctx, ab); } catch (e2) { throw new Error(f.name + ': ' + (e2.message || 'cannot decode')); } }
}

async function loadCustomSamples(audioCtx, files) {
  const decoded = [], errors = [];
  for (const f of files) {
    try {
      const buf = await decodeAudioFile(audioCtx, f);
      decoded.push({
        name: f.name.replace(/\.[^.]*$/, '').slice(0, 40),
        rootKey: detectRootNote(f.name),
        buffer: buf,
        keyLo: 0, keyHi: 127,
        velLo: 0, velHi: 127,
        loopMode: 0, loopStart: 0, loopEnd: 0
      });
    } catch (e) { errors.push(e.message || f.name); }
  }
  if (!decoded.length) throw new Error('Could not decode any of the selected audio files' + (errors.length ? ' (' + errors.join('; ') + ')' : '') + '.');

  // Sort by rootKey and auto-split keyboard zones cleanly across adjacent samples
  decoded.sort((a, b) => a.rootKey - b.rootKey);
  for (let i = 0; i < decoded.length; i++) {
    decoded[i].keyLo = i === 0 ? 0 : Math.floor((decoded[i - 1].rootKey + decoded[i].rootKey) / 2) + 1;
    decoded[i].keyHi = i === decoded.length - 1 ? 127 : Math.floor((decoded[i].rootKey + decoded[i + 1].rootKey) / 2);
  }
  sampleZones = decoded;
  return sampleZones;
}

function clearCustomSamples() {
  sampleZones = [];
}

// ---------- Trigger Sample / SoundFont Zones for a Voice ----------
function triggerZonesForVoice(audioCtx, destNode, note, vel, patch, bendCents, startAt) {
  if (mode === 'synth') return null;

  const vel127 = Math.max(1, Math.min(127, Math.round(vel * 127)));
  const triggered = [];
  const now = Math.max(audioCtx.currentTime, startAt || 0);

  if ((mode === 'sf2' || mode === 'layer') && activePreset) {
    for (const z of activePreset.zones) {
      if (note < z.keyLo || note > z.keyHi || vel127 < z.velLo || vel127 > z.velHi) continue;
      const buf = activeBuffers.get(z.shdrIdx);
      if (!buf) continue;

      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      const isOgg = (z.shdr.sampleType & 0x10) !== 0;
      // Loop points are in the sample's own rate (decodeAudioData may have resampled Ogg data)
      const sr = isOgg ? Math.max(4000, z.shdr.sampleRate || buf.sampleRate) : buf.sampleRate;
      const origin = isOgg ? 0 : z.shdr.start;

      // Sample offsets & looping
      let offsetSec = 0;
      if (!isOgg && z.start > z.shdr.start) {
        offsetSec = Math.max(0, (z.start - z.shdr.start) / sr);
      }
      if (z.sampleModes === 1 || z.sampleModes === 3) {
        src.loop = true;
        const ls = Math.max(0, (z.startLoop - origin) / sr);
        const le = Math.max(ls + 0.005, (z.endLoop - origin) / sr);
        if (le <= buf.duration) {
          src.loopStart = ls;
          src.loopEnd = le;
        }
      }

      const semiDiff = (note - z.rootKey) + z.coarseTune;
      const totalCents = semiDiff * 100 + z.fineTune + bendCents;
      src.playbackRate.setValueAtTime(Math.pow(2, totalCents / 1200), now);

      const zoneGain = audioCtx.createGain();
      zoneGain.gain.value = z.gain * sfMix * 0.7;
      const e = z.env, tc = t => Math.min(100, Math.pow(2, t / 1200));
      const kd = 60 - note;   // the key-number generators make higher notes hold and decay faster
      // Volume: hold, then an exponential fall to the sustain level (decay time = time to fall 100 dB)
      const volSusG = Math.pow(10, -Math.max(0, Math.min(1440, e.volSus)) / 200);
      if (volSusG < 0.98) {
        const g0 = zoneGain.gain.value;
        zoneGain.gain.setValueAtTime(g0, now);
        zoneGain.gain.setTargetAtTime(g0 * volSusG, now + tc(e.volHold + e.keyVolHold * kd), tc(e.volDecay + e.keyVolDecay * kd) / 11.5);
      }
      // Filter: the font's low-pass, opened by its modulation envelope and by velocity
      let lp = null;
      const velCents = -2400 * (1 - vel127 / 127);
      if (e.fc < 13500 || e.modToFc) {
        lp = audioCtx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = Math.max(0.0001, Math.pow(10, Math.max(0, e.q) / 200) * 0.707);
        const hz = c => Math.max(20, Math.min(20000, 8.176 * Math.pow(2, c / 1200)));
        const base = e.fc + velCents;
        const susFrac = 1 - Math.max(0, Math.min(1000, e.modSus)) / 1000;
        const tA = tc(e.modAtk), tH = tc(e.modHold + e.keyModHold * kd), tD = tc(e.modDecay + e.keyModDecay * kd);
        lp.frequency.setValueAtTime(hz(base), now);
        lp.frequency.linearRampToValueAtTime(hz(base + e.modToFc), now + tA);
        lp.frequency.setValueAtTime(hz(base + e.modToFc), now + tA + tH);
        lp.frequency.setTargetAtTime(hz(base + e.modToFc * susFrac), now + tA + tH, tD / 5);
      }
      const into = lp || zoneGain;
      if (lp) lp.connect(zoneGain);

      const panner = audioCtx.createStereoPanner ? audioCtx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = Math.max(-1, Math.min(1, z.pan));
        src.connect(into);
        zoneGain.connect(panner);
        panner.connect(destNode);
      } else {
        src.connect(into);
        zoneGain.connect(destNode);
      }

      src.start(now, offsetSec);
      triggered.push({ src, zoneGain, lp, panner, rootKey: z.rootKey, coarseTune: z.coarseTune, fineTune: z.fineTune, sampleModes: z.sampleModes });
    }
  }

  if ((mode === 'samples' || mode === 'layer') && sampleZones.length) {
    // Each sample plays at its own root note. Between two neighboring roots, both sound, and the balance
    // slides from the lower sample to the upper one as the pitch rises (equal-power), so the timbre changes gradually.
    let picks;
    const zs = sampleZones;
    if (blendSamples && zs.length > 1) {
      let i = -1;
      for (let k = 0; k < zs.length; k++) if (zs[k].rootKey <= note) i = k;
      if (i < 0) picks = [[zs[0], 1]];
      else if (i === zs.length - 1) picks = [[zs[i], 1]];
      else {
        const lo = zs[i], hi = zs[i + 1];
        const t = (note - lo.rootKey) / Math.max(1, hi.rootKey - lo.rootKey);
        picks = [[lo, Math.cos(t * Math.PI / 2)], [hi, Math.sin(t * Math.PI / 2)]].filter(p => p[1] > 0.02);
      }
    } else picks = zs.filter(z => note >= z.keyLo && note <= z.keyHi).map(z => [z, 1]);
    for (const [z, w] of picks) {
      const src = audioCtx.createBufferSource();
      src.buffer = z.buffer;
      if (z.loopMode === 1 && z.loopEnd > z.loopStart) {
        src.loop = true;
        src.loopStart = z.loopStart;
        src.loopEnd = z.loopEnd;
      }
      const totalCents = (note - z.rootKey) * 100 + bendCents;
      src.playbackRate.setValueAtTime(Math.pow(2, totalCents / 1200), now);

      const zoneGain = audioCtx.createGain();
      zoneGain.gain.value = sfMix * 0.75 * w;
      src.connect(zoneGain);
      zoneGain.connect(destNode);
      src.start(now);
      triggered.push({ src, zoneGain, panner: null, rootKey: z.rootKey, coarseTune: 0, fineTune: 0, sampleModes: z.loopMode });
    }
  }

  return triggered.length ? triggered : null;
}

function retuneTriggered(triggered, note, bendCents, now) {
  if (!triggered) return;
  for (const item of triggered) {
    const semiDiff = (note - item.rootKey) + item.coarseTune;
    const totalCents = semiDiff * 100 + item.fineTune + bendCents;
    item.src.playbackRate.setTargetAtTime(Math.pow(2, totalCents / 1200), now, 0.01);
  }
}

function releaseTriggered(triggered) {
  if (!triggered) return;
  for (const item of triggered) {
    // Mode 3 = loop continuously during key depress, then play remainder after release
    if (item.sampleModes === 3) {
      try { item.src.loop = false; } catch (e) {}
    }
  }
}

function stopTriggered(triggered) {
  if (!triggered) return;
  for (const item of triggered) {
    try { item.src.stop(); } catch (e) {}
    try { item.zoneGain.disconnect(); if (item.lp) item.lp.disconnect(); if (item.panner) item.panner.disconnect(); } catch (e) {}
  }
}

SS.SoundFont = {
  decodeAudioFile,
  onStatus: fn => { statusCallback = fn; },
  pickSoundFontFile,
  openFileObject,
  reconnectSavedHandle,
  hasSavedHandle: async () => !!(await loadSavedHandle()),
  getBank: () => parsedBank,
  getActivePreset: () => activePreset,
  selectPreset: (audioCtx, presetObj) => loadPresetSamples(audioCtx, presetObj),
  loadCustomSamples,
  clearCustomSamples,
  setBlend: v => { blendSamples = !!v; try { localStorage.setItem('simpleSynth_blend', v ? '1' : '0'); } catch (e) {} },
  getBlend: () => blendSamples,
  setSampleZones: z => { sampleZones = Array.isArray(z) ? z : []; },
  getSampleZones: () => sampleZones,
  setMode: m => { if (['synth', 'sf2', 'samples', 'layer'].includes(m)) mode = m; },
  getMode: () => mode,
  // true when the current mode actually has something loaded to play
  hasSound: () => ((mode === 'sf2' || mode === 'layer') && !!activePreset) || ((mode === 'samples' || mode === 'layer') && sampleZones.length > 0),
  setMix: v => { sfMix = Math.max(0, Math.min(1, Number(v) || 0)); },
  getMix: () => sfMix,
  triggerZonesForVoice,
  retuneTriggered,
  releaseTriggered,
  stopTriggered
};
})();
