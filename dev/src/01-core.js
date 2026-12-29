'use strict';
/* Lexi — vocabulary + grammar trainer. Single page, no dependencies. */

// ===== utils =====
const DAY = 864e5;
const $ = (s, r = document) => r.querySelector(s);
const rand = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const deacc = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = s => deacc(String(s || '')).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim();
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const ymd = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// append that ignores null/false and flattens arrays (Element.append would print "null"/"false")
function put(el, ...kids) {
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}

function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// ===== store =====
const KEY = 'lexi.v1';
const defaults = () => ({ v: 1, words: [], log: {}, grammar: {}, settings: { newPerDay: 5, sessionSize: 15, voice: '', rate: 0.9, autoSpeak: true, speakRecord: false, talkSecs: 60 } });
let S = (() => {
  try {
    const j = JSON.parse(localStorage.getItem(KEY));
    if (j && Array.isArray(j.words)) { const d = defaults(); return Object.assign(d, j, { settings: Object.assign(d.settings, j.settings) }); }
  } catch (e) { /* first run or storage blocked */ }
  return defaults();
})();
// Older versions, backups and other devices may lack newer fields.
function fixWord(w) {
  ['sk', 'examples', 'forms', 'colls', 'syns'].forEach(k => { if (!Array.isArray(w[k])) w[k] = []; });
  ['word', 'pos', 'ipa', 'def', 'pattern', 'note', 'lastType'].forEach(k => { if (typeof w[k] !== 'string') w[k] = ''; });
  ['stage', 'due', 'reps', 'lapses', 'last', 'deleted'].forEach(k => { if (typeof w[k] !== 'number') w[k] = 0; });
  if (!w.id) w.id = uid();
  if (!w.added) w.added = w.last || Date.now();
  if (!w.updated) w.updated = w.last || w.added;
  return w;
}
S.words.forEach(fixWord);
// Deleted words stay in the list as tombstones so a delete also reaches the other devices.
const WORDS = () => S.words.filter(w => !w.deleted);
function touch(w) { w.updated = Date.now(); return w; }

function save(skipSync) {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage blocked */ }
  if (!skipSync && typeof syncSoon === 'function') syncSoon();
}
// Settings carry one stamp, so the most recent change wins on every device.
function setSetting(key, value) { S.settings[key] = value; S.settingsAt = Date.now(); save(); }
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ }

function newWord(o) {
  return Object.assign({
    id: uid(), word: '', pos: '', ipa: '', def: '', sk: [], updated: Date.now(), deleted: 0, examples: [], forms: [], colls: [], syns: [], pattern: '', note: '',
    added: Date.now(), stage: 0, due: 0, reps: 0, lapses: 0, last: 0, lastType: ''
  }, o);
}
const logToday = () => (S.log[ymd()] = S.log[ymd()] || { reviews: 0, correct: 0, newSeen: 0, speak: 0 });

// ===== spaced repetition =====
const STAGE_DAYS = [0, 1, 3, 7, 14, 30, 60, 120];
const isNew = w => w.reps === 0;
const isDue = w => w.reps > 0 && w.due <= Date.now();
const isMastered = w => w.stage >= 5;
// Missed again and again and not yet settled: these need a memory trick, not more repetition.
const isHard = w => w.lapses >= 4 && w.stage < 4 && w.reps > 0;
// New words come in the order they were added, except those moved to the front by hand.
const newOrder = (a, b) => ((b.prio || 0) - (a.prio || 0)) || (a.added - b.added);
const inDays = n => { const d = new Date(startOfToday()); d.setDate(d.getDate() + n); return d.getTime(); };   // calendar days, safe across clock changes

function applyGrade(item) {
  const w = item.w, res = item.missed ? 'again' : item.hard ? 'hard' : 'good';
  const wasNew = w.reps === 0;
  w.reps++; w.last = Date.now();
  if (res === 'again') { w.lapses++; w.stage = wasNew ? 1 : Math.max(1, w.stage - 2); }
  else if (res === 'good') w.stage = wasNew ? 1 : Math.min(7, w.stage + 1);
  else w.stage = Math.max(1, w.stage);
  const days = res === 'hard' ? Math.max(1, Math.ceil(STAGE_DAYS[w.stage] * 0.6)) : STAGE_DAYS[w.stage];
  w.due = inDays(Math.max(1, days));
  if (wasNew) logToday().newSeen++;
  touch(w);
  return res;
}

function streak() {
  const active = d => { const l = S.log[ymd(d)]; return !!l && ((l.reviews || 0) + (l.speak || 0)) > 0; };   // speaking counts as practice
  let n = 0; const d = new Date();
  if (!active(d)) d.setDate(d.getDate() - 1);
  while (active(d)) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// ===== speech =====
const TTS = 'speechSynthesis' in window;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
let VOICES = [];
function loadVoices() { if (TTS) VOICES = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); }
if (TTS) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
// Only a voice the user picked in Settings is forced. Otherwise the system's default English voice
// speaks: iOS lists voices that are not downloaded, and choosing one of those plays nothing.
function pickVoice() {
  if (S.settings.voice) { const v = VOICES.find(v => v.name === S.settings.voice); if (v) return v; }
  return null;
}
let ttsUtter = null;        // keep a reference: Safari and Chrome can garbage-collect an utterance mid-speech
let ttsWarned = false;
// iOS: 'playback' lets words sound on silent, but Safari cuts the microphone in that mode,
// so the session switches while you speak and back again afterwards.
function micMode(on) { try { if (navigator.audioSession) navigator.audioSession.type = on ? 'play-and-record' : 'playback'; } catch (e) { /* newer Safari only */ } }
micMode(false);
function say(text, slow) {
  if (!TTS || !text) return false;
  const synth = speechSynthesis;
  const u = new SpeechSynthesisUtterance(text), v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
  u.rate = (S.settings.rate || 0.9) * (slow ? 0.65 : 1);
  let started = false;
  u.onstart = () => { started = true; };
  ttsUtter = u;
  const go = () => { try { if (synth.paused) synth.resume(); synth.speak(u); } catch (e) { /* ignore */ } };
  try {
    // Safari drops a speak() issued straight after cancel(), so only cancel when something is
    // actually playing, and give the cancel a moment to finish before speaking again.
    if (synth.speaking || synth.pending) { synth.cancel(); setTimeout(go, 80); }
    else go();
  } catch (e) { return false; }
  setTimeout(() => {
    if (!started && ttsUtter === u && !ttsWarned) { ttsWarned = true; toast('No sound? Check the volume and that the phone isn’t on silent.'); }
  }, 3000);
  return true;
}
// iOS only lets a page speak after the user has touched it once. Unlock speech on the first tap,
// so words played automatically a moment later (dictation, after an answer) are heard too.
if (TTS) {
  const unlock = () => {
    try { if (!speechSynthesis.speaking) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch (e) { /* ignore */ }
    ['touchend', 'click', 'keydown'].forEach(t => document.removeEventListener(t, unlock, true));
  };
  ['touchend', 'click', 'keydown'].forEach(t => document.addEventListener(t, unlock, true));
}

// ===== text matching =====
const IRREG = {};
('be:was,were,been,is,are,am become:became begin:began,begun bend:bent bet:bet bind:bound bite:bit,bitten bleed:bled blow:blew,blown break:broke,broken breed:bred bring:brought build:built burn:burnt ' +
 'buy:bought catch:caught choose:chose,chosen cling:clung come:came cost:cost creep:crept cut:cut deal:dealt dig:dug do:did,done,does draw:drew,drawn dream:dreamt drink:drank,drunk drive:drove,driven ' +
 'eat:ate,eaten fall:fell,fallen feed:fed feel:felt fight:fought find:found flee:fled fling:flung fly:flew,flown forbid:forbade,forbidden forget:forgot,forgotten forgive:forgave,forgiven freeze:froze,frozen ' +
 'get:got,gotten give:gave,given go:went,gone grind:ground grow:grew,grown hang:hung have:had,has hear:heard hide:hid,hidden hit:hit hold:held hurt:hurt keep:kept kneel:knelt know:knew,known lay:laid lead:led ' +
 'leap:leapt learn:learnt leave:left lend:lent let:let lie:lay,lain,lying light:lit lose:lost make:made mean:meant meet:met mislead:misled overcome:overcame pay:paid put:put quit:quit read:read ride:rode,ridden ' +
 'ring:rang,rung rise:rose,risen run:ran say:said see:saw,seen seek:sought sell:sold send:sent set:set shake:shook,shaken shed:shed shine:shone shoot:shot show:shown shrink:shrank,shrunk shut:shut sing:sang,sung ' +
 'sink:sank,sunk sit:sat sleep:slept slide:slid speak:spoke,spoken speed:sped spend:spent spill:spilt spin:spun split:split spread:spread spring:sprang,sprung stand:stood steal:stole,stolen stick:stuck sting:stung ' +
 'strike:struck strive:strove,striven swear:swore,sworn sweep:swept swell:swollen swim:swam,swum swing:swung take:took,taken teach:taught tear:tore,torn tell:told think:thought thrive:throve throw:threw,thrown ' +
 'understand:understood undertake:undertook,undertaken undergo:underwent,undergone upset:upset wake:woke,woken wear:wore,worn weave:wove,woven weep:wept win:won wind:wound withdraw:withdrew,withdrawn withhold:withheld withstand:withstood wring:wrung write:wrote,written')
  .split(' ').forEach(x => { const [k, v] = x.split(':'); IRREG[k] = v.split(','); });
function variants(word) {
  const parts = word.trim().split(/\s+/), first = parts[0], rest = parts.slice(1).join(' ');
  const set = new Set([first, first + 's', first + 'es', first + 'ed', first + 'd', first + 'ing', first + 'er', ...(IRREG[first.toLowerCase()] || [])]);
  if (first.endsWith('e')) set.add(first.slice(0, -1) + 'ing');
  if (first.endsWith('y')) { set.add(first.slice(0, -1) + 'ies'); set.add(first.slice(0, -1) + 'ied'); }
  if (/[^aeiou][aeiou][^aeiouwxy]$/.test(first)) { const l = first.slice(-1); set.add(first + l + 'ed'); set.add(first + l + 'ing'); }
  return [...set].map(v => (rest ? v + ' ' + rest : v));
}
function findInSentence(sentence, word, forms) {
  const cands = [...variants(word), ...(forms || [])].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const c of cands) {
    const re = new RegExp('(^|[^\\p{L}])(' + escRe(c) + ')(?=$|[^\\p{L}])', 'iu'), m = re.exec(sentence);
    if (m) { const st = m.index + m[1].length; return { before: sentence.slice(0, st), match: m[2], after: sentence.slice(st + m[2].length), sentence }; }
  }
  return null;
}
// A definition must not contain its own answer.
function maskWord(text, w) {
  for (let i = 0; i < 6; i++) {
    const f = findInSentence(text, w.word, w.forms);
    if (!f) break;
    text = f.before + '____' + f.after;
  }
  return text;
}
function highlight(sentence, w) {
  const f = findInSentence(sentence, w.word, w.forms);
  return f ? [f.before, h('mark', null, f.match), f.after] : [sentence];
}

// ===== online lookup (dictionaryapi.dev + Wiktionary + Datamuse; all optional) =====
async function getJSON(url, ms = 7000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); return r.ok ? await r.json() : null; } catch (e) { return null; } finally { clearTimeout(t); }
}
const STOP = new Set('a an the of to in on at for and or but with by from as is are was were be it its this that these those not no so than then very more most'.split(' '));

// Strip HTML safely (inert document: no scripts run, no resources load) and tidy whitespace.
function plain(s) {
  try { return (new DOMParser().parseFromString(String(s), 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim(); }
  catch (e) { return String(s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }
}
// "to fret a guitar" is a phrase, not a sentence: too little context to guess a missing word from.
function fullSentence(s) {
  const n = s.trim().split(/\s+/).length, ended = /[.!?…]["”’']?$/.test(s.trim());
  return ended ? n >= 4 : n >= 5 && !/^to\s/i.test(s);
}
function usableExample(sentence, word, forms) {
  const t = plain(sentence);
  if (t.length < 15 || t.length > 170) return '';
  if (/^\d|\[\d|http/i.test(t)) return '';
  return findInSentence(t, word, forms || []) ? t : '';   // "loitering" counts as an example of "loitered"
}
// Lower score = better default. Source order is kept; only clearly poor entries are pushed down.
function scoreMeaning(m, i, modalPos, word) {
  let n = i * 0.5 + (m.src === 'wik' ? 0.3 : 0);
  const d = m.def, nd = norm(d);
  const stem = norm(word).slice(0, 5);
  if (stem && d.length < 45 && nd.split(' ').some(x => x.startsWith(stem))) n += 8;  // circular: "scrutiny — to scrutinize"
  if (d.length < 25) n += 5;
  if (/addition of quotations|mw-parser|^\W*$/i.test(d)) n += 12;
  if (/\b(obsolete|archaic|dated|historical)\b/i.test(d)) n += 6;
  if (/—|, as (the|a|an) /.test(d)) n += 3;                                          // 19th-century phrasing
  if (d.length > 150) n += 2;
  if (modalPos && m.pos && m.pos !== modalPos) n += 4;
  if (m.both) n -= 1.5;   // both sources list this sense
  if (m.ex) n -= fullSentence(m.ex) ? 1.5 : 0.3;
  return n;
}

// --- grammar patterns from bigram data -------------------------------------
const PREPS = ['on', 'in', 'at', 'for', 'with', 'to', 'from', 'about', 'of', 'into', 'against', 'between', 'over', 'by', 'as', 'upon', 'through', 'among', 'towards', 'under', 'without'];
// Datamuse returns bigram partners by score; only a clearly dominant preposition is worth suggesting.
function topPrep(list, min) {
  const preps = (list || []).filter(x => PREPS.includes(x.word) && x.score);
  if (!preps.length || preps[0].score < (min || 80000)) return null;
  if (preps[1] && preps[0].score < preps[1].score * 2) return null;
  return preps[0].word;
}
function buildPatterns(word, pos, fol, pre) {
  const out = [], p = (pos || '').toLowerCase(), after = topPrep(fol);
  // "to" before a verb is the infinitive marker, not a pattern, so only nouns take a leading preposition
  const before = p === 'noun' ? topPrep((pre || []).filter(x => x.word !== 'to')) : null;
  if (after) {
    if (after === 'to' && p !== 'noun') out.push(word + ' TO do sth');
    else out.push(word + ' ' + after.toUpperCase() + ' sth');
  }
  if (before && before !== after) out.push(before.toUpperCase() + ' ' + word);
  if (!after && p === 'verb' && (fol || []).some(x => ['the', 'a', 'his', 'their', 'its'].includes(x.word))) out.push(word + ' + object');
  return out.slice(0, 3);
}

// --- base form of an inflected word ----------------------------------------
const FORM_OF = /\b(?:simple past|past tense|past participle|present participle|gerund|plural|comparative|superlative|third-person singular[^.]*?|inflection[^.]*?)\s+of\s+([a-zA-Z][a-zA-Z-]*)/i;
function formOf(def, word) {
  const hit = FORM_OF.exec(def || '');
  return hit && hit[1].toLowerCase() !== word ? hit[1].toLowerCase() : '';
}
// Fallback for entries that never spell the relation out. Only real inflections count:
// "loitered" is a form of "loiter", but "prudent" is not a form of "prude".
function baseForm(word, forms) {
  const cands = (forms || []).filter(f => f !== word && f.length >= 3 && variants(f).some(v => v === word));
  cands.sort((a, b) => a.length - b.length);
  if (cands[0]) return cands[0];
  return Object.keys(IRREG).find(k => k !== word && k !== 'be' && IRREG[k].includes(word) && !IRREG[word]) || '';
}

// --- Slovak translations ----------------------------------------------------
function cleanTranslation(t, maxWords) {
  t = plain(t).replace(/^[\s"'(\[]+/, '').replace(/[\s"')\].;,:]+$/g, '');
  if (!t || t.length > 28 || t.split(/\s+/).length > (maxWords || 3)) return '';
  if (/\d|[()\/;=]|MYMEMORY|QUOTA|WARNING/i.test(t)) return '';
  if (t.length > 3 && t === t.toUpperCase()) return '';        // shouty machine-translation matches
  if (!/[a-zá-žľščťžýáíéúôňď]/i.test(t)) return '';
  return t.charAt(0).toLowerCase() + t.slice(1);
}
function collectSlovak(wikitext, mm) {
  const out = [], seen = new Set();
  const add = (t, maxWords) => { t = cleanTranslation(t, maxWords); const k = t.toLowerCase(); if (t && !seen.has(k)) { seen.add(k); out.push(t); } };
  // curated translations in the English Wiktionary page: {{t+|sk|odolný}}
  if (typeof wikitext === 'string') (wikitext.match(/\{\{tt?\+?\|sk\|[^|}]+/g) || []).forEach(m => add(m.split('|')[2].replace(/[[\]]/g, '')));
  if (mm && mm.responseData) add(mm.responseData.translatedText);
  if (mm && Array.isArray(mm.matches)) mm.matches.slice(0, 6).forEach(x => add(x.translation, 2));   // alternatives: single words or short pairs only
  return out.slice(0, 6);
}

// --- example sentences from Wikipedia, used only when the dictionaries have none ---
function sentencesWith(text, word, forms) {
  const out = [];
  (String(text || '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+/g) || []).forEach(raw => {
    const t = raw.trim();
    if (t.length < 25 || t.length > 160) return;
    if (/[[\]|=<>{}"]|\d{4}|http|\bmay refer to\b|\b[A-Z]{2,}\b/.test(t)) return;
    const f = findInSentence(t, word, forms || []);
    if (!f) return;
    if (/^[A-Z]/.test(f.match) && f.before.trim()) return;        // proper noun: "USS Prudent"
    const caps = (t.match(/(?!^)\b[A-Z][a-z]+/g) || []).length;  // encyclopedic name soup
    if (caps > 1) return;
    out.push(t);
  });
  return out;
}
async function wikipediaExamples(word, forms) {
  const api = 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*';
  const s = await getJSON(api + '&list=search&srwhat=text&srlimit=3&srsearch=' + encodeURIComponent('"' + word + '"'), 6000);
  const titles = ((s && s.query && s.query.search) || []).map(x => x.title);
  if (!titles.length) return [];
  const e = await getJSON(api + '&prop=extracts&explaintext=1&titles=' + encodeURIComponent(titles.join('|')), 8000);
  let found = [];
  Object.values((e && e.query && e.query.pages) || {}).forEach(pg => { found = found.concat(sentencesWith(pg.extract, word, forms)); });
  return [...new Set(found)].sort((a, b) => a.length - b.length).slice(0, 3);
}

// Examples that belong to one meaning. Sentences for other meanings are only ever offered, never filled in.
function examplesFor(m, lu) {
  const own = (m.exs || []).slice().sort((a, b) => fullSentence(b) - fullSentence(a));
  if (own.length) return own.slice(0, 2);
  return lu.senses === 1 ? lu.examples.slice(0, 2) : [];
}

// `light` asks the two dictionaries only: enough to check examples, and kind to the free services.
async function lookupWord(word, light) {
  const w = word.trim().toLowerCase(), enc = encodeURIComponent(w);
  const stem = encodeURIComponent(w.length <= 4 ? w : w.slice(0, Math.max(4, w.length - 2)));
  const single = !light && !/\s/.test(w);
  const [dict, wik, wtext, mm, fam, adj, fol, pre] = await Promise.all([
    getJSON('https://api.dictionaryapi.dev/api/v2/entries/en/' + enc),
    getJSON('https://en.wiktionary.org/api/rest_v1/page/definition/' + enc),
    light ? null : getJSON('https://en.wiktionary.org/w/api.php?action=parse&format=json&formatversion=2&origin=*&prop=wikitext&page=' + enc, 8000),
    light ? null : getJSON('https://api.mymemory.translated.net/get?langpair=en%7Csk&q=' + enc, 8000),
    single ? getJSON('https://api.datamuse.com/words?max=25&sp=' + stem + '*') : null,
    single ? getJSON('https://api.datamuse.com/words?max=5&rel_jjb=' + enc) : null,
    single ? getJSON('https://api.datamuse.com/words?max=8&rel_bga=' + enc) : null,
    single ? getJSON('https://api.datamuse.com/words?max=8&rel_bgb=' + enc) : null
  ]);
  const out = { ipa: '', meanings: [], examples: [], patterns: [], sk: [], lemma: '', wikiEx: false, syns: [], forms: [], colls: [], found: false, net: !!(dict || wik || fam || adj || fol || pre) };
  if (Array.isArray(fam)) out.forms = fam.map(x => x.word).filter(x => x !== w && !/\s/.test(x) && x.length <= w.length + 7).slice(0, 10);
  const byDef = new Map(), posCount = {}, seenEx = new Set(), rawEx = [];
  let lemma = '';
  const addMeaning = (src, pos, def, exs, raw) => {
    def = plain(def).replace(/^[\s;,—-]+/, '').replace(/[\s:;,]+$/, '');
    if (!def || def.length > 220) return;
    if (!lemma) lemma = formOf(def, w);     // checked before the cap: "run" has more senses than we keep
    pos = (pos || '').toLowerCase();
    if (pos) posCount[pos] = (posCount[pos] || 0) + 1;     // counted before dedupe: agreement across sources matters
    const k = norm(def).slice(0, 40), prev = byDef.get(k);
    if (prev) { if (prev.src !== src) prev.both = true; prev.raw.push(...raw); exs.forEach(e => { if (!prev.exs.some(x => norm(x) === norm(e))) prev.exs.push(e); }); prev.ex = prev.exs.find(fullSentence) || prev.exs[0] || ''; return; }
    const m = { src, pos, def, exs: exs.slice(), raw: raw.slice(), ex: exs.find(fullSentence) || exs[0] || '' };
    byDef.set(k, m);
    if (out.meanings.length < 12) out.meanings.push(m);
  };
  const addEx = t => {
    if (t) rawEx.push(t);
    const e = usableExample(t, w, out.forms), k = norm(e);
    if (e && !seenEx.has(k)) { seenEx.add(k); out.examples.push(e); }
  };

  if (Array.isArray(dict)) {
    out.found = true;
    const syn = new Set();
    for (const e of dict) {
      if (!out.ipa) out.ipa = e.phonetic || (e.phonetics || []).map(p => p.text).find(Boolean) || '';
      for (const m of e.meanings || []) {
        (m.synonyms || []).forEach(x => syn.add(x));
        for (const d of m.definitions || []) {
          (d.synonyms || []).forEach(x => syn.add(x));
          const ex = usableExample(d.example || '', w, out.forms);
          addMeaning('dict', m.partOfSpeech, d.definition, ex ? [ex] : [], d.example ? [plain(d.example)] : []);
          if (d.example) addEx(d.example);
        }
      }
    }
    out.syns = [...syn].filter(x => !/\s/.test(x)).slice(0, 8);
  }
  if (wik && wik.en) {
    out.found = true;
    for (const sec of wik.en) for (const d of sec.definitions || []) {
      const exs = (d.examples || []).map(x => usableExample(x, w, out.forms)).filter(Boolean);
      addMeaning('wik', sec.partOfSpeech, d.definition, exs, (d.examples || []).map(plain));
      (d.examples || []).forEach(addEx);
    }
  }
  const modalPos = Object.keys(posCount).sort((a, b) => posCount[b] - posCount[a])[0] || '';
  out.meanings.forEach((m, i) => { m._s = scoreMeaning(m, i, modalPos, w); });
  out.meanings.sort((a, b) => a._s - b._s);
  out.all = [...byDef.values()];
  out.senses = out.all.filter(m => !FORM_OF.test(m.def)).length;
  if (light) return out;
  out.examples = out.examples.sort((a, b) => a.length - b.length).slice(0, 6);
  out.lemma = lemma || baseForm(w, out.forms);
  const colls = [];
  (pre || []).forEach(x => { if (x.word.length > 2 && !STOP.has(x.word)) colls.push(x.word + ' ' + w); });
  (fol || []).forEach(x => { if (x.word.length > 2 && !STOP.has(x.word)) colls.push(w + ' ' + x.word); });
  (adj || []).forEach(x => colls.push(x.word + ' ' + w));
  out.colls = [...new Set(colls)].slice(0, 12);
  out.sk = collectSlovak(wtext && wtext.parse && wtext.parse.wikitext, mm);
  let pFol = fol, pPre = pre, pWord = w;
  if (out.lemma) {
    const l = encodeURIComponent(out.lemma);
    const [lf, lp, lfam] = await Promise.all([
      getJSON('https://api.datamuse.com/words?max=12&rel_bga=' + l, 6000),
      getJSON('https://api.datamuse.com/words?max=12&rel_bgb=' + l, 6000),
      getJSON('https://api.datamuse.com/words?max=20&sp=' + l + '*', 6000)
    ]);
    if (lf) { pFol = lf; pPre = lp; pWord = out.lemma; }
    if (Array.isArray(lfam)) {                              // "brought" belongs to bring, not brougham
      const fam2 = lfam.map(x => x.word).filter(x => x !== w && !/\s/.test(x) && x.length <= out.lemma.length + 7);
      out.forms = [...new Set([out.lemma, ...fam2])].slice(0, 10);
    }
    seenEx.clear(); out.examples = [];
    rawEx.forEach(t => { const e = usableExample(t, w, out.forms), k = norm(e); if (e && !seenEx.has(k)) { seenEx.add(k); out.examples.push(e); } });
    out.examples.sort((a, b) => a.length - b.length);
  }
  out.patterns = buildPatterns(pWord, (out.meanings[0] || {}).pos, pFol, pPre);
  if (!out.examples.length) {
    try { out.examples = await wikipediaExamples(out.lemma || w, out.forms); out.wikiEx = out.examples.length > 0; } catch (e) { /* optional */ }
  }
  return out;
}
