// ===== sync through a private GitHub gist =====
// The gist holds one JSON file. Every device merges before it writes, so no device
// overwrites another: each word carries an `updated` stamp and the newer one wins.
const SKEY = 'lexi.sync';
const GIST_FILE = 'lexi.json';
const GIST_DESC = 'Lexi vocabulary sync';
const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Lexi%20sync';

let SY = (() => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })();
const syncState = { busy: false, again: false, err: '' };
let syncTimer = 0;

function saveSync() { try { localStorage.setItem(SKEY, JSON.stringify(SY)); } catch (e) { /* ignore */ } }
function syncOn() { return !!SY.token; }
function syncSoon() {
  if (!syncOn()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(true), document.querySelector('.full') ? 20000 : 2500);   // fewer uploads during a session
}

async function gh(path, opts) {
  opts = opts || {};
  // no-store: GitHub lets browsers reuse an answer for 60 s, which would merge against an old copy
  const r = await fetch('https://api.github.com' + path, Object.assign({ cache: 'no-store' }, opts, {
    headers: Object.assign({
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + SY.token,
      'X-GitHub-Api-Version': '2022-11-28'
    }, opts.headers || {})
  }));
  if (r.status === 401) throw new Error('GitHub rejected the token');
  if (r.status === 403) throw new Error('Token lacks gist access, or rate limited');
  if (r.status === 404) throw Object.assign(new Error('Sync file not found'), { gone: true });
  if (!r.ok) throw new Error('GitHub error ' + r.status);
  return r.json();
}

function snapshot() {
  const st = Object.assign({}, S.settings);
  delete st.voice; delete st.speakRecord;            // voices and microphones differ per device
  return { v: 1, words: S.words, log: S.log, grammar: S.grammar, settings: st, settingsAt: S.settingsAt || 0 };
}

function mergeState(local, remote) {
  const words = new Map();
  const put = w => {
    if (!w || !w.id) return;
    const prev = words.get(w.id);
    if (!prev || (w.updated || 0) > (prev.updated || 0)) words.set(w.id, w);
  };
  (remote.words || []).forEach(put);
  (local.words || []).forEach(put);
  const log = {};
  [remote.log || {}, local.log || {}].forEach(src => Object.keys(src).forEach(d => {
    const cur = log[d] || { reviews: 0, correct: 0, newSeen: 0, speak: 0 }, v = src[d] || {};
    log[d] = { reviews: Math.max(cur.reviews, v.reviews || 0), correct: Math.max(cur.correct, v.correct || 0), newSeen: Math.max(cur.newSeen, v.newSeen || 0), speak: Math.max(cur.speak || 0, v.speak || 0), extra: Math.max(cur.extra || 0, v.extra || 0), gram: Math.max(cur.gram || 0, v.gram || 0) };
  }));
  const grammar = {};
  [remote.grammar || {}, local.grammar || {}].forEach(src => Object.keys(src).forEach(k => {
    const cur = grammar[k] || { best: 0, attempts: 0, last: 0 }, v = src[k] || {};
    grammar[k] = { best: Math.max(cur.best, v.best || 0), attempts: Math.max(cur.attempts, v.attempts || 0), last: Math.max(cur.last || 0, v.last || 0) };
  }));
  const newer = (local.settingsAt || 0) > (remote.settingsAt || 0) || !remote.settings ? local : remote;
  return { v: 1, words: [...words.values()], log, grammar, settings: newer.settings || {}, settingsAt: Math.max(local.settingsAt || 0, remote.settingsAt || 0) };
}

// Words are updated in place. A running session or an open edit sheet holds on to these objects,
// so swapping them for new ones would silently drop whatever is saved there next.
function applyMerged(m) {
  const mine = new Map(S.words.map(w => [w.id, w]));
  let changed = false;
  S.words = m.words.map(w => {
    const cur = mine.get(w.id);
    if (!cur) { changed = true; return fixWord(w); }
    if (cur !== w && (w.updated || 0) > (cur.updated || 0)) { changed = true; Object.assign(cur, fixWord(w)); }
    return cur;
  });
  if (!document.querySelector('.full') && joinTwins()) changed = true;
  if (JSON.stringify([S.log, S.grammar]) !== JSON.stringify([m.log, m.grammar])) changed = true;
  S.log = m.log;
  S.grammar = m.grammar;
  if (m.settingsAt > (S.settingsAt || 0)) {
    const { voice, speakRecord } = S.settings;
    S.settings = Object.assign(S.settings, m.settings, { voice, speakRecord });
    S.settingsAt = m.settingsAt; changed = true;
  }
  save(true);
  return changed;
}
// The same word added on two devices before they synced: keep the one studied most.
function joinTwins() {
  const seen = new Map(); let any = false;
  WORDS().sort((a, b) => (b.reps - a.reps) || (b.last - a.last) || (a.added - b.added) || (a.id < b.id ? -1 : 1)).forEach(w => {
    const k = norm(w.word), keep = seen.get(k);
    if (!k) return;
    if (!keep) { seen.set(k, w); return; }
    ['sk', 'examples', 'forms', 'colls', 'syns'].forEach(f => { if (!keep[f].length) keep[f] = w[f]; });
    ['note', 'pattern', 'ipa'].forEach(f => { if (!keep[f]) keep[f] = w[f]; });
    touch(keep); w.deleted = Date.now(); touch(w); any = true;
  });
  return any;
}

async function findGist() {
  const list = await gh('/gists?per_page=100');
  const hit = (list || []).find(g => g.files && g.files[GIST_FILE]);
  return hit ? hit.id : '';
}
async function readGist(id) {
  const g = await gh('/gists/' + id);
  const f = g.files && g.files[GIST_FILE];
  if (!f) return null;
  const text = f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
  // Never treat a damaged file as empty: that would overwrite it with this device's copy.
  try { return JSON.parse(text); } catch (e) { throw new Error('The sync file can’t be read, so nothing was changed. Try again later.'); }
}
async function writeGist(id, state) {
  const files = {};
  files[GIST_FILE] = { content: JSON.stringify(state) };
  if (id) return gh('/gists/' + id, { method: 'PATCH', body: JSON.stringify({ files }) });
  return gh('/gists', { method: 'POST', body: JSON.stringify({ description: GIST_DESC, public: false, files }) });
}

async function syncNow(quiet) {
  if (!syncOn()) return;
  if (syncState.busy) { syncState.again = true; return; }          // something changed during an upload: go once more after it
  clearTimeout(syncTimer); syncTimer = 0;
  syncState.busy = true; syncState.again = false; syncState.err = '';
  if (!quiet && UI.tab === 'more') render();
  let changed = false;
  try {
    let remote = null;
    if (SY.gistId) try { remote = await readGist(SY.gistId); } catch (e) { if (!e.gone) throw e; SY.gistId = ''; }
    if (!SY.gistId) { SY.gistId = await findGist(); if (SY.gistId) remote = await readGist(SY.gistId); }
    const before = remote ? JSON.stringify(remote) : '';
    const merged = remote ? mergeState(snapshot(), remote) : snapshot();
    changed = applyMerged(merged);
    // Settings nobody has touched since sync was set up stay as each device has them.
    const upload = Object.assign(snapshot(), { settings: merged.settings, settingsAt: merged.settingsAt }), text = JSON.stringify(upload);
    if (before !== text) {
      const g = await writeGist(SY.gistId, upload);
      if (g && g.id) SY.gistId = g.id;
    }
    SY.at = Date.now();
    saveSync();
    if (!quiet) toast('Synced');
  } catch (e) {
    syncState.err = navigator.onLine === false ? 'No internet. Your changes are kept here and sync later.' : (e && e.message) || 'Sync failed';
    if (!quiet) toast(syncState.err);
  } finally {
    syncState.busy = false;
    if ((changed || !quiet || UI.tab === 'more') && !busyUI()) render();
    if (syncState.again) syncSoon();
  }
}

async function connectSync(token) {
  token = (token || '').trim();
  if (!token) { toast('Paste the token first'); return; }
  SY = { token: token, gistId: '', at: 0 };
  saveSync();
  await syncNow(false);
  if (syncState.err) { SY = {}; saveSync(); render(); }
}
function disconnectSync() { SY = {}; saveSync(); toast('Sync turned off on this device'); render(); }

function syncCard() {
  if (!syncOn()) {
    const inp = h('input', { class: 'inp', type: 'password', placeholder: 'ghp_…', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
    return h('div', { class: 'card' },
      h('p', { class: 'small muted', style: 'margin-top:0' }, 'Your words are kept on this device only. Connect a GitHub token and every device that uses the same token shares one list.'),
      h('ol', { class: 'small', style: 'padding-left:18px' },
        h('li', null, 'Open ', h('a', { href: TOKEN_URL, target: '_blank', rel: 'noopener', style: 'color:var(--accent)' }, 'this GitHub page'), ' — the gist scope is already ticked.'),
        h('li', null, 'Set Expiration to “No expiration”, then press Generate token.'),
        h('li', null, 'Copy it and paste it here. Use the same token on your other devices.')),
      inp,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn primary', type: 'button', onclick: () => connectSync(inp.value) }, 'Connect')),
      syncState.err ? h('div', { class: 'fb bad', style: 'margin-top:10px' }, syncState.err) : null,
      h('p', { class: 'small muted' }, 'The data lives in a secret gist on your own account. Anyone holding the token or the gist link can read it, so keep it to your own devices.'));
  }
  const when = SY.at ? new Date(SY.at).toLocaleString() : 'not yet';
  return h('div', { class: 'card' },
    h('div', { class: 'sw' }, h('span', null, 'Status'), h('b', null, syncState.busy ? 'syncing…' : syncState.err ? 'problem' : 'connected')),
    h('div', { class: 'sw' }, h('span', null, 'Last sync'), h('span', { class: 'muted small' }, when)),
    syncState.err ? h('div', { class: 'fb bad', style: 'margin:10px 0' }, syncState.err) : null,
    h('div', { class: 'row', style: 'margin-top:10px' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => syncNow(false) }, 'Sync now'),
      h('button', { class: 'btn danger', type: 'button', onclick: disconnectSync }, 'Disconnect')),
    h('p', { class: 'small muted' }, 'Words, review schedule and grammar scores are merged across devices; the newest change to a word wins.'));
}
