/* Simple Synth — ai.js
 * Copyright (C) 2026 Francisco Ruiz. GNU GPL v3 or later; see LICENSE.
 */
"use strict";
(() => {
const SS = (globalThis.SimpleSynth = globalThis.SimpleSynth || {});
const $ = id => document.getElementById(id);

const LS_KEY = 'simpleSynthAI';
const DEFAULT_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_MODEL = 'anthropic/claude-sonnet-4.5';

const AI = { url: DEFAULT_URL, key: '', model: DEFAULT_MODEL };
try { Object.assign(AI, JSON.parse(localStorage.getItem(LS_KEY) || '{}')); } catch (e) {}

let aiEditing = false;
let aiCtl = null;
let getPatchCb = null;
let applyPatchCb = null;

function saveAI() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(AI)); } catch (e) {}
}

function fillModels(ids) {
  const dl = $('aiModels'); dl.replaceChildren();
  for (const id of ids) { const o = document.createElement('option'); o.value = id; dl.append(o); }
}

function aiLayout() {
  const keyed = !!AI.key && !aiEditing;
  $('aiKeyed').classList.toggle('hidden', !keyed);
  $('aiKeyRow').classList.toggle('hidden', keyed);
  $('aiUrlRow').classList.toggle('hidden', keyed);
  $('aiModelRow').classList.toggle('hidden', !AI.key);
  $('aiModel').value = AI.model;
}

async function fetchModels(url, key) {
  const base = url.replace(/\/+$/, ''), h = { Authorization: 'Bearer ' + key };
  if (/openrouter\.ai/.test(base)) {
    const r = await fetch(base + '/key', { headers: h });
    if (r.status === 401 || r.status === 403) return null;
  }
  const r = await fetch(base + '/models', { headers: h });
  if (r.status === 401 || r.status === 403) return null;
  const j = r.ok ? await r.json().catch(() => ({})) : {};
  return (j.data || []).map(m => m.id).filter(Boolean).sort();
}

function showAISet() {
  $('aiSet').classList.remove('hidden');
  aiEditing = !AI.key;
  $('aiUrl').value = AI.url;
  $('aiKey').value = '';
  $('aiStat').textContent = '';
  aiLayout();
  if (AI.key) fetchModels(AI.url, AI.key).then(ids => { if (ids) fillModels(ids); }).catch(() => {});
}

async function checkKey() {
  const key = $('aiKey').value.trim(), url = $('aiUrl').value.trim() || DEFAULT_URL, st = $('aiStat');
  if (!key) return;
  st.textContent = 'Checking the key…';
  try {
    const ids = await fetchModels(url, key);
    if (!ids) { st.textContent = 'The server did not accept that key.'; return; }
    AI.url = url; AI.key = key; saveAI(); aiEditing = false; fillModels(ids); aiLayout();
    st.textContent = ids.length
      ? 'Key saved. ' + ids.length + ' models available: pick one or type its name.'
      : 'Key saved. This server does not list its models, so type the model name.';
  } catch (e) {
    st.textContent = 'Could not reach the server (' + (e.message || e) + '). The key was not saved.';
  }
}

function buildSchemaPrompt() {
  const lines = ['name: string (short descriptive preset name)'];
  for (const k in SS.Presets.SCHEMA) {
    const s = SS.Presets.SCHEMA[k];
    if (s.type === 'enum') lines.push(k + ': one of [' + s.options.filter(o => o !== 'custom').join(', ') + ']');
    else if (s.type === 'bool') lines.push(k + ': boolean');
    else lines.push(k + ': number (' + s.min + ' to ' + s.max + ')');
  }
  return lines.join('\n');
}

async function askAI() {
  if (!AI.key) { showAISet(); return; }
  const prompt = $('aiInput').value.trim();
  if (!prompt) return;
  const out = $('aiOut');
  if (aiCtl) aiCtl.abort();
  const ctl = aiCtl = new AbortController();

  const sys = 'You are a sound designer for Simple Synth, a 2-oscillator subtractive browser synthesizer. '
    + 'Return ONLY a valid JSON object (no markdown fences, no commentary) setting the synthesizer parameters to match the user request.\n\n'
    + 'Valid keys and ranges:\n' + buildSchemaPrompt();

  const cur = getPatchCb ? getPatchCb() : SS.Presets.defaultPatch();
  const cleanCur = Object.assign({}, cur, { osc1Custom: undefined, osc2Custom: undefined });
  const msg = 'Current preset (for reference if modifying):\n' + JSON.stringify(cleanCur) + '\n\nRequest: ' + prompt;

  out.classList.remove('hidden');
  out.textContent = 'Dialing in preset…';
  $('aiGo').disabled = true;

  try {
    const r = await fetch(AI.url.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + AI.key, 'X-Title': 'Simple Synth' },
      body: JSON.stringify({ model: AI.model, messages: [{ role: 'system', content: sys }, { role: 'user', content: msg }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = j.error; throw new Error((e && (e.message || JSON.stringify(e))) || 'HTTP ' + r.status); }
    let txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!txt) throw new Error('The AI sent no answer.');
    txt = String(txt).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('The AI did not return valid JSON.');
    const parsed = JSON.parse(m[0]);
    const sanitized = SS.Presets.sanitizePatch(parsed);
    applyPatchCb && applyPatchCb(sanitized);
    out.textContent = 'Loaded AI preset: “' + sanitized.name + '”. Use Undo (↶) to revert.';
  } catch (e) {
    if (!ctl.signal.aborted) out.textContent = 'Could not create preset: ' + (e.message || e);
  } finally {
    if (aiCtl === ctl) { aiCtl = null; $('aiGo').disabled = false; }
  }
}

function closeAI() {
  if (aiCtl) aiCtl.abort();
  aiCtl = null;
  $('aiBar').classList.add('hidden');
  $('aiOut').classList.add('hidden');
  $('aiSet').classList.add('hidden');
  $('aiGo').disabled = false;
}

function init(getPatch, applyPatch) {
  getPatchCb = getPatch;
  applyPatchCb = applyPatch;

  $('aiBtn').onclick = () => {
    const b = $('aiBar');
    if (!b.classList.toggle('hidden')) {
      if (!AI.key) showAISet();
      $('aiInput').focus();
    } else closeAI();
  };
  $('aiClose').onclick = closeAI;
  $('aiGo').onclick = askAI;
  $('aiInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); askAI(); } });
  $('aiCfg').onclick = () => { if ($('aiSet').classList.contains('hidden')) showAISet(); else $('aiSet').classList.add('hidden'); };
  $('aiCheck').onclick = checkKey;
  $('aiKey').addEventListener('change', checkKey);
  $('aiKey').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); checkKey(); } });
  $('aiChange').onclick = () => { aiEditing = true; aiLayout(); $('aiKey').focus(); };
  $('aiModel').addEventListener('change', () => { AI.model = $('aiModel').value.trim() || DEFAULT_MODEL; saveAI(); });
}

SS.AI = { init, close: closeAI };
})();
