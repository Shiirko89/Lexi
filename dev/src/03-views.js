// ===== overlays =====
function toast(msg) {
  document.querySelectorAll('.toast:not(#updbar)').forEach(x => x.remove());   // one message at a time
  const t = h('div', { class: 'toast' }, msg); document.body.append(t); setTimeout(() => t.remove(), 2400);
}
function openSheet(title, content, onClose, keepOpen) {
  const wrap = h('div', { class: 'sheet-wrap' });
  const close = () => { wrap.remove(); document.documentElement.classList.toggle('noscroll', !!document.querySelector('.full,.sheet-wrap')); onClose && onClose(); };
  wrap.addEventListener('click', e => { if (e.target === wrap && !(keepOpen && keepOpen())) close(); });
  wrap.append(h('div', { class: 'sheet' }, h('div', { class: 'top' }, h('h3', null, title), h('button', { class: 'btn ghost', type: 'button', onclick: close }, 'Close')), content));
  document.body.append(wrap); document.documentElement.classList.add('noscroll');
  return { close, wrap };
}
function confirmBox(msg, okLabel = 'Delete') {
  return new Promise(res => {
    const wrap = h('div', { class: 'sheet-wrap mid' });
    const end = v => { wrap.remove(); res(v); };
    wrap.append(h('div', { class: 'dlg' }, h('p', { style: 'margin-top:0' }, msg), h('div', { class: 'row' }, h('button', { class: 'btn grow', type: 'button', onclick: () => end(false) }, 'Cancel'), h('button', { class: 'btn grow danger', type: 'button', onclick: () => end(true) }, okLabel))));
    document.body.append(wrap);
  });
}

// ===== add / edit word =====
function chipField(label, arr, suggestions, placeholder, long) {
  const box = h('div'), list = h('div', { class: 'chips' }), sug = h('div');
  const input = h('input', { class: 'inp', placeholder, autocapitalize: 'none', autocorrect: 'off', style: 'margin-top:8px' });
  const add = v => { v = v.trim(); if (v && !arr.some(x => x.toLowerCase() === v.toLowerCase())) { arr.push(v); draw(); } };
  const draw = () => {
    list.replaceChildren(...arr.map((v, i) => h('span', { class: 'chip on' + (long ? ' long' : ''), onclick: () => { arr.splice(i, 1); draw(); } }, v, h('span', { class: 'x' }, '×'))));
    const pool = (suggestions() || []).filter(s => !arr.some(x => x.toLowerCase() === s.toLowerCase()));
    sug.replaceChildren(pool.length ? h('div', { class: 'sugg-title' }, 'Suggestions — tap to add'): '', h('div', { class: 'chips' }, pool.map(s => h('span', { class: 'chip sugg' + (long ? ' long' : ''), onclick: () => add(s) }, '+ ' + s))));
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(input.value); input.value = ''; } });
  input.addEventListener('blur', () => { add(input.value); input.value = ''; });
  box.append(h('label', { class: 'lbl' }, label), list, input, sug);
  box.redraw = draw; draw();
  return box;
}

function openWordPage(w) {
  const day = t => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const days = Math.round((new Date(w.due).setHours(0, 0, 0, 0) - startOfToday()) / DAY);
  let when, ahead = 0;
  if (isNew(w)) {
    const at = WORDS().filter(isNew).sort(newOrder).indexOf(w);
    ahead = at;
    when = ['Not studied yet', at > 0 ? at + ' word' + (at === 1 ? '' : 's') + ' before it' : 'Next in line'];
  } else when = ['Next review', isDue(w) ? 'Due now' : day(w.due) + (days === 1 ? ' (tomorrow)' : days > 1 ? ' (in ' + days + ' days)' : '')];
  const line = (k, v) => h('div', { class: 'sw' }, h('span', { class: 'muted' }, k), v);
  const ref = openSheet('Word', h('div', null, wordCard(w, { play: true }),
    isHard(w) ? trickBox(w) : null,
    h('div', { class: 'card', style: 'padding:4px 16px' },
      line(when[0], h('b', null, when[1])),
      line('Level', h('div', { class: 'dots', title: 'Level ' + w.stage + ' of 7' }, [1, 2, 3, 4, 5, 6, 7].map(i => h('i', { class: i <= w.stage ? 'f' : '' })))),
      w.reps ? line('Reviewed', h('b', null, w.reps + '×' + (w.lapses ? ', missed ' + w.lapses + '×' : ''))) : null,
      line('Added', h('span', null, day(w.added)))),
    ahead > 0 ? h('button', { class: 'btn primary wide', type: 'button', onclick: () => {
      w.prio = Date.now(); touch(w); save(); ref.close(); render(); openWordPage(w);
      toast(planSession().fresh.includes(w) ? '“' + w.word + '” is in your next session' : 'First in line tomorrow, or use “Learn more today”');
    } }, 'Learn this next') : null,
    h('div', { class: 'savebar' }, ['Change meaning', 'Edit'].map((t, i) => h('button', { class: 'btn grow', type: 'button', onclick: () => { ref.close(); openWordSheet(w, () => { if (!w.deleted) openWordPage(w); }, i === 0); } }, t)))));
}

function openWordSheet(existing, back, lookNow) {
  const d = existing ? JSON.parse(JSON.stringify(existing)) : newWord({});
  let lu = null, luWord = '', seq = 0, closed = false;
  const sheetRef = {};
  const wordIn = h('input', { class: 'inp big', placeholder: 'Word or phrase', value: d.word, autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', style: 'margin-top:4px' });
  const status = h('div', { class: 'small muted', style: 'min-height:20px;margin:4px 2px' });
  const lemmaNote = h('div');
  const meanings = h('div');
  const defIn = h('textarea', { class: 'inp', rows: 2, placeholder: 'Definition in simple English', value: d.def });
  const posIn = h('input', { class: 'inp', placeholder: 'noun / verb / adjective…', value: d.pos });
  const ipaIn = h('input', { class: 'inp', placeholder: 'Pronunciation', value: d.ipa });
  const patIn = h('input', { class: 'inp', placeholder: 'e.g. depend ON sth · suggest + -ing', value: d.pattern });
  const patSug = h('div');
  const drawPat = () => {
    const pool = (lu ? lu.patterns : []).filter(x => norm(x) !== norm(patIn.value));
    patSug.replaceChildren(pool.length ? h('div', { class: 'sugg-title' }, 'Suggestions — tap to use') : '',
      h('div', { class: 'chips' }, pool.map(x => h('span', { class: 'chip sugg', onclick: () => { d.pattern = x; patIn.value = x; drawPat(); } }, '+ ' + x))));
  };
  const noteIn = h('textarea', { class: 'inp', rows: 2, placeholder: 'Where you met it, a memory trick…', value: d.note });
  defIn.oninput = () => { d.def = defIn.value; clearErr(); }; posIn.oninput = () => d.pos = posIn.value; ipaIn.oninput = () => d.ipa = ipaIn.value;
  patIn.oninput = () => { d.pattern = patIn.value; drawPat(); }; noteIn.oninput = () => d.note = noteIn.value;
  d.sk = d.sk || [];
  const skChips = chipField('Slovak translation', d.sk, () => (lu ? lu.sk : []), 'e.g. obozretný');
  const exNote = h('div', { class: 'small muted' });
  const exChips = chipField('Example sentences', d.examples, () => (lu ? lu.examples : []), 'Add a sentence you met or wrote', true);
  const forms = chipField('Word family (other forms)', d.forms, () => (lu ? lu.forms : []), 'e.g. decision, decisive');
  const colls = chipField('Common phrases / collocations', d.colls, () => (lu ? lu.colls : []), 'e.g. make a decision');
  const syns = chipField('Similar words', d.syns, () => (lu ? lu.syns : []), 'synonyms');

  // Dictionary sentences follow the chosen meaning; sentences you wrote yourself always stay.
  function fillExamples(m) {
    const fromBook = new Set(lu.all.flatMap(x => x.raw).concat(lu.examples).map(norm));
    const mine = d.examples.filter(x => !fromBook.has(norm(x)));
    d.examples.splice(0, d.examples.length, ...mine, ...examplesFor(m, lu));
    exChips.redraw();
    exNote.textContent = d.examples.some(fullSentence) ? (lu.wikiEx && !m.exs.length ? 'Taken from Wikipedia — check it sounds natural, or replace it with your own.' : '')
      : lu.examples.length ? 'No full sentence for this meaning. The suggestions may use another meaning, so check before adding one, or write your own.'
      : 'No example found online. Write one yourself — gap-fill exercises need it.';
  }
  function pick(m) {
    d.def = m.def; d.pos = m.pos || d.pos; defIn.value = d.def; posIn.value = d.pos;
    clearErr();
    fillExamples(m);
    drawMeanings();
  }
  function drawMeanings() {
    meanings.replaceChildren();
    if (!lu || !lu.meanings.length) return;
    put(meanings, h('div', { class: 'sugg-title' }, lu.meanings.length > 1 ? 'Dictionary meanings — tap another one to use it instead' : 'Dictionary meaning'),
      lu.meanings.map(m => h('div', { class: 'card pickable' + (norm(m.def) === norm(d.def) ? ' sel' : ''), onclick: () => pick(m) },
        h('span', { class: 'pill' }, m.pos || '—'), ' ', m.def, m.ex ? h('div', { class: 'small muted', style: 'margin-top:4px' }, '“' + m.ex + '”') : null)));
  }

  async function doLookup() {
    const v = wordIn.value.trim(); if (!v) return;
    d.word = v; status.replaceChildren(h('span', { class: 'spin' }), ' Looking up…');
    const mine = ++seq, res = await lookupWord(v);
    if (closed || mine !== seq) return;                               // saved, closed or superseded meanwhile
    lu = res; luWord = norm(v);
    if (!lu.net) status.textContent = 'Can’t reach the online dictionary — fill the fields in by hand.';
    else if (!lu.found) status.textContent = 'No dictionary entry found — you can still add it yourself.';
    else status.textContent = 'Found it. Pick a meaning and tick what you want to keep.';
    if (lu.ipa && !d.ipa) { d.ipa = lu.ipa; ipaIn.value = d.ipa; }
    if (lu.meanings.length && !d.def) pick(lu.meanings[0]);
    else if (d.def && !d.examples.length) { const m = lu.meanings.find(x => norm(x.def) === norm(d.def)); if (m) fillExamples(m); }
    if (!lu.meanings.length) exNote.textContent = d.examples.length ? '' : 'No example found online. Write one yourself — gap-fill exercises need it.';
    if (!d.pattern && lu.patterns.length) { d.pattern = lu.patterns[0]; patIn.value = d.pattern; }
    lemmaNote.replaceChildren();
    if (lu.lemma) put(lemmaNote, h('div', { class: 'fb warn', style: 'margin:6px 0' },
      h('b', null, '“' + d.word + '” is a form of “' + lu.lemma + '”'),
      h('div', null, 'Learning the base form covers every form of the word.'),
      h('button', { class: 'btn', style: 'margin-top:8px', type: 'button', onclick: () => {
        wordIn.value = lu.lemma;
        Object.assign(d, { word: lu.lemma, def: '', pos: '', ipa: '', pattern: '' });
        d.examples.length = 0; d.sk.length = 0; d.forms.length = 0; d.colls.length = 0; d.syns.length = 0;
        defIn.value = ''; posIn.value = ''; ipaIn.value = ''; patIn.value = '';
        exChips.redraw(); skChips.redraw(); forms.redraw(); colls.redraw(); syns.redraw();
        doLookup();
      } }, 'Use “' + lu.lemma + '” instead')));
    lu.sk.slice(0, 1).forEach(t => { if (!d.sk.some(x => norm(x) === norm(t))) d.sk.push(t); });
    skChips.redraw();
    drawPat();
    drawMeanings(); exChips.redraw(); forms.redraw(); colls.redraw(); syns.redraw();
  }
  wordIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doLookup(); } });
  wordIn.oninput = () => d.word = wordIn.value;

  const clearErr = () => { status.classList.remove('err'); defIn.classList.remove('bad'); wordIn.classList.remove('bad'); };
  const fail = (msg, el) => {
    status.textContent = msg; status.classList.add('err'); el.classList.add('bad'); toast(msg);
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => { try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 250);
  };
  const saveBtn = h('button', { class: 'btn primary grow', type: 'button', onclick: async () => {
    d.word = wordIn.value.trim(); d.def = defIn.value.trim(); clearErr();
    if (!d.word) { fail('Enter the word first.', wordIn); return; }
    if (!d.def && luWord !== norm(d.word)) {                          // not looked up yet: do it instead of refusing
      saveBtn.disabled = true;
      try { await doLookup(); } finally { saveBtn.disabled = false; }
      if (closed) return;
      if (d.def) { toast('Check the meaning, then tap ' + saveBtn.textContent); wordIn.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    }
    if (!d.def) { fail('Add a short definition — tap a dictionary meaning or write your own.', defIn); return; }
    const dup = WORDS().find(x => x.id !== d.id && norm(x.word) === norm(d.word));
    if (dup) { fail('“' + dup.word + '” is already in your list.', wordIn); return; }
    // Only the fields on this form: the review schedule may have moved on while the sheet was open.
    if (existing) { ['word', 'pos', 'ipa', 'def', 'sk', 'examples', 'forms', 'colls', 'syns', 'pattern', 'note'].forEach(k => { existing[k] = d[k]; }); touch(existing); }
    else S.words.push(newWord(d));
    save(); sheetRef.close(); toast(existing ? 'Saved' : 'Word added'); render();
  } }, existing ? 'Save changes' : 'Add word');

  const form = h('div', null,
    h('div', { class: 'row' }, h('div', { class: 'grow' }, wordIn), h('button', { class: 'btn', type: 'button', onclick: doLookup }, 'Look up')),
    status, lemmaNote, meanings,
    h('label', { class: 'lbl' }, 'Definition'), defIn, skChips,
    h('div', { class: 'row', style: 'align-items:flex-start' }, h('div', { class: 'grow' }, h('label', { class: 'lbl' }, 'Part of speech'), posIn), h('div', { class: 'grow' }, h('label', { class: 'lbl' }, 'Pronunciation'), ipaIn)),
    exChips, exNote, h('label', { class: 'lbl' }, 'Grammar pattern'), patIn, patSug, forms, colls, syns,
    h('label', { class: 'lbl' }, 'My note'), noteIn,
    existing ? h('div', { class: 'row', style: 'margin-top:18px' },
      h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmBox('Delete “' + existing.word + '”?')) { existing.deleted = Date.now(); touch(existing); save(); sheetRef.close(); render(); } } }, 'Delete'),
      existing.reps > 0 && h('button', { class: 'btn', type: 'button', onclick: async () => { if (await confirmBox('Reset progress for “' + existing.word + '”?', 'Reset')) { touch(Object.assign(existing, { stage: 0, reps: 0, lapses: 0, due: 0 })); save(); sheetRef.close(); render(); } } }, 'Reset progress')) : null,
    h('div', { class: 'savebar' },
      saveBtn));
  Object.assign(sheetRef, openSheet(existing ? 'Edit word' : 'Add a word', form, () => { closed = true; if (back) back(); }, () => !!wordIn.value.trim()));
  if (!existing) setTimeout(() => wordIn.focus(), 80);
  if (lookNow) doLookup();
}

// ===== add a whole list =====
function parseList(text) {
  const seen = new Set(), out = [];
  text.split(/[\n;]+/).flatMap(l => (/\t|\s[-–—=]\s|=|:/.test(l) ? [l] : l.split(','))).forEach(line => {
    const [a, b] = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').split(/\t|\s[-–—=]\s|\s*[=:]\s*/);
    const word = (a || '').trim().replace(/\s+/g, ' '), k = norm(word);
    if (!k || word.length > 40 || seen.has(k)) return;
    seen.add(k); out.push({ word, sk: (b || '').split(/[,/]/).map(x => x.trim()).filter(Boolean) });
  });
  return out;
}
async function autoWord(item) {
  let word = item.word, lu = await lookupWord(word);
  if (!lu.net) return { offline: true };
  // "loitered" is stored as "loiter"; "interested" is a word of its own and stays
  const own = lu.meanings.some(m => /noun|adjective|adverb/.test(m.pos) && !FORM_OF.test(m.def));
  if (lu.lemma && !own) { const l2 = await lookupWord(lu.lemma); if (l2.meanings.length) { word = lu.lemma; lu = l2; } }
  const m = lu.meanings[0];
  if (!m) return { missing: true };
  return { w: newWord({ word, pos: m.pos, ipa: lu.ipa, def: m.def, sk: item.sk.length ? item.sk : lu.sk.slice(0, 1), examples: examplesFor(m, lu), pattern: lu.patterns[0] || '', syns: lu.syns.slice(0, 4) }) };
}
function openListSheet() {
  let closed = false, running = false;
  const ta = h('textarea', { class: 'inp', rows: 7, placeholder: 'reluctant\nscrutiny\nmitigate - zmierniť', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const status = h('div', { class: 'small muted', style: 'min-height:20px;margin:8px 2px' }), done = h('div', { class: 'card', style: 'padding:4px 12px;display:none' });
  const go = h('button', { class: 'btn primary grow', type: 'button', onclick: async () => {
    if (running) { running = false; return; }
    const list = parseList(ta.value);
    if (!list.length) { status.textContent = 'Write or paste some words first, one per line.'; return; }
    running = true; go.textContent = 'Stop'; ta.disabled = true;
    const left = []; let added = 0, dup = 0, missing = 0, offline = false, i = 0;
    const has = x => WORDS().some(w => norm(w.word) === norm(x));
    for (; i < list.length && running && !closed; i++) {
      status.replaceChildren(h('span', { class: 'spin' }), ' ' + (i + 1) + ' of ' + list.length + ': ' + list[i].word);
      if (has(list[i].word)) { dup++; continue; }
      const r = await autoWord(list[i]);
      if (r.offline) { offline = true; break; }
      if (r.missing) { missing++; left.push(list[i].word); continue; }
      if (has(r.w.word)) { dup++; continue; }
      S.words.push(r.w); save(); added++;
      done.style.display = '';
      done.prepend(h('div', { class: 'wrow', onclick: () => openWordSheet(S.words.find(x => x.id === r.w.id)) }, h('div', { class: 'grow' }, h('div', null, h('span', { class: 'w' }, r.w.word), h('span', { class: 'pos' }, r.w.sk.join(', '))), h('div', { class: 'd' }, r.w.def)), h('span', { class: 'muted' }, '›')));
    }
    for (; i < list.length; i++) left.push(list[i].word + (list[i].sk.length ? ' - ' + list[i].sk.join(', ') : ''));
    running = false; ta.disabled = false; ta.value = left.join('\n'); go.textContent = 'Look up and add';
    status.textContent = added + ' added' + (dup ? ', ' + dup + ' already in your list' : '') + (missing ? ', ' + missing + ' not found (left above; check the spelling)' : '') + (offline ? '. No connection to the dictionary, so the rest is still above.' : '.') + (added ? ' Tap a word to change its meaning.' : '');
    render();
  } }, 'Look up and add');
  openSheet('Add a list', h('div', null, h('p', { class: 'small muted', style: 'margin-top:0' }, 'One word per line. The most likely meaning, an example and a Slovak translation are filled in for each. You can add your own translation after a dash.'), ta, status, done, h('div', { class: 'savebar' }, go)), () => { closed = true; render(); }, () => running || !!ta.value.trim());
  setTimeout(() => ta.focus(), 80);
}

// ===== check examples of words added before examples followed their meaning =====
async function checkExamples(w) {
  const lu = await lookupWord(w.word, true);
  if (!lu.net) return 'offline';
  const key = x => norm(x).slice(0, 40), m = (lu.all || []).find(x => key(x.def) === key(w.def));
  if (!m) return 'ok';                                                // your own definition: nothing to compare with
  const own = new Set(m.raw.map(norm)), other = new Set(lu.all.filter(x => x !== m).flatMap(x => x.raw).map(norm));
  const keep = w.examples.filter(e => own.has(norm(e)) || !other.has(norm(e)));
  if (keep.length === w.examples.length) return 'ok';
  examplesFor(m, lu).forEach(e => { if (keep.length < 2 && !keep.some(x => norm(x) === norm(e))) keep.push(e); });
  w.examples = keep; touch(w); save();
  return 'fixed';
}
function openCheckSheet() {
  let stop = false, running = false;
  const status = h('div', { class: 'small muted', style: 'min-height:20px;margin:8px 2px' }), list = h('div', { class: 'card', style: 'padding:4px 12px;display:none' });
  const go = h('button', { class: 'btn primary grow', type: 'button', onclick: async () => {
    if (running) { stop = true; return; }
    running = true; stop = false; go.textContent = 'Stop';
    const all = WORDS().filter(w => w.examples.length); let fixed = 0, i = 0, offline = false;
    for (; i < all.length && !stop; i++) {
      status.replaceChildren(h('span', { class: 'spin' }), ' ' + (i + 1) + ' of ' + all.length + ': ' + all[i].word);
      const r = await checkExamples(all[i]);
      if (r === 'offline') { offline = true; break; }
      if (r === 'fixed') { fixed++; list.style.display = ''; const w = all[i]; list.append(h('div', { class: 'wrow', onclick: () => openWordSheet(w, null, true) }, h('div', { class: 'grow' }, h('div', null, h('span', { class: 'w' }, w.word), h('span', { class: 'pos' }, w.sk.join(', '))), h('div', { class: 'd' }, w.def)), h('span', { class: 'muted' }, '›'))); }
    }
    running = false; go.textContent = 'Check again';
    status.textContent = i + ' checked, ' + fixed + ' corrected.' + (offline ? ' The dictionary stopped answering. Try the rest later.' : '') + (fixed ? ' These words have several meanings, so check that you have the one you want.' : '');
  } }, 'Check my words');
  openSheet('Check examples', h('div', null, h('p', { class: 'small muted', style: 'margin-top:0' }, 'Removes dictionary sentences that belong to a different meaning than the one you’re learning. Your own sentences and your progress stay as they are. It takes a few minutes for a long list.'), status, list, h('div', { class: 'savebar' }, go)), () => { stop = true; render(); }, () => running);
}

// ===== views =====
const UI = { tab: 'today', filter: 'all', q: '' };

const ICON = {
  today: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  words: '<svg viewBox="0 0 24 24"><path d="M5 4.5h10.5a3 3 0 0 1 3 3V19.5H8a3 3 0 0 1-3-3z"/><path d="M5 16.5a3 3 0 0 1 3-3h10.5"/></svg>',
  grammar: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19z"/><path d="M14.5 6.5l3 3"/></svg>',
  speak: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg>'
};

// Always on Today: one grammar lesson and one speaking drill, ticked once done but never hidden.
function suggestLesson() {
  const g = l => S.grammar[l.id], tried = GRAMMAR.filter(g).sort((a, b) => g(b).last - g(a).last);
  const weak = tried.filter(l => (g(l).best < 80 || stale(g(l))) && g(l).last < startOfToday()).sort((a, b) => g(a).last - g(b).last)[0];
  const from = GRAMMAR.indexOf(tried[0] || GRAMMAR.find(l => l.level === 'B1')), fresh = GRAMMAR.filter(l => !g(l));
  return weak || fresh.find(l => GRAMMAR.indexOf(l) >= from) || fresh[0] || null;
}
function nextSteps(lg) {
  const l = suggestLesson();
  const row = (title, sub, done, fn) => h('div', { class: 'wrow', onclick: fn }, h('div', { class: 'grow' }, h('b', null, title), h('div', { class: 'small muted' }, sub), done ? h('div', { class: 'small okay' }, '✓ ' + done) : null), h('span', { class: 'muted' }, '›'));
  return h('div', null, h('h2', null, 'Grammar and speaking'), h('div', { class: 'card', style: 'padding:4px 12px' },
    l ? row(l.title, 'Grammar · ' + l.level + ' · ' + l.ex.length + ' questions', lg.gram && 'Grammar done today. This is one more if you like.', () => openLesson(l)) : row('Mixed practice', 'Grammar · 10 questions from different lessons', lg.gram && 'Grammar done today', mixedGrammar),
    row('Shadow sentences', 'Speaking · listen and repeat', lg.speak && 'Speaking done today', drillShadow)));
}

function hardCard(live) {
  const n = live.filter(isHard).length;
  return n ? h('div', { class: 'card', style: 'cursor:pointer', onclick: () => { UI.tab = 'words'; UI.filter = 'hard'; render(); window.scrollTo(0, 0); } }, h('div', { class: 'row sp' }, h('div', { class: 'grow' }, h('b', null, n + ' hard word' + (n === 1 ? '' : 's')), h('div', { class: 'small muted' }, 'You keep missing ' + (n === 1 ? 'it' : 'these') + '. Add a memory trick or practise.')), h('span', { class: 'muted' }, '›'))) : null;
}
// The last 30 days: one bar per day, then accuracy week by week.
function monthCard() {
  const days = Array.from({ length: 30 }, (_, i) => { const t = inDays(i - 29), l = S.log[ymd(new Date(t))] || {}; return { t, n: (l.reviews || 0) + (l.speak || 0), r: l.reviews || 0, c: l.correct || 0, w: l.newSeen || 0, s: l.speak || 0 }; });
  const on = days.filter(d => d.n).length;
  if (on < 2) return null;                                            // nothing to compare yet
  const max = Math.max(...days.map(d => d.n)), short = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const sum = k => days.reduce((a, d) => a + d[k], 0);
  const info = h('div', { class: 'small muted', 'aria-live': 'polite', style: 'min-height:20px;margin-top:8px' }, 'Busiest day: ' + max + '. Tap a day for details.');
  const bars = days.map(d => h('i', null, h('b', { style: 'height:' + (d.n ? Math.max(6, 100 * d.n / max) : 0) + '%' })));
  const show = i => {
    const d = days[i]; bars.forEach((b, j) => b.classList.toggle('on', j === i));
    info.textContent = new Date(d.t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ': ' + (d.n ? [d.r && d.r + ' answers, ' + Math.round(100 * d.c / d.r) + '% right', d.w && d.w + ' new', d.s && d.s + ' spoken'].filter(Boolean).join(' · ') : 'no practice');
  };
  const at = e => { const r = chart.getBoundingClientRect(); show(Math.max(0, Math.min(29, Math.floor(30 * (e.clientX - r.left) / r.width)))); };
  const chart = h('div', { class: 'month', role: 'img', 'aria-label': on + ' of the last 30 days practised, up to ' + max + ' exercises a day', onpointerdown: at, onpointermove: e => { if (e.pointerType === 'mouse' || e.buttons) at(e); } }, bars);
  const weeks = [['Last 7 days', 23], ['1 week earlier', 16], ['2 weeks earlier', 9], ['3 weeks earlier', 2]].map(([name, from]) => {
    const d = days.slice(from, from + 7), r = d.reduce((a, x) => a + x.r, 0); return { name, r, p: r ? Math.round(100 * d.reduce((a, x) => a + x.c, 0) / r) : null };
  }).filter(x => x.r);
  return h('div', { class: 'card' }, h('b', null, 'Last 30 days'),
    h('div', { class: 'small muted' }, 'Practised on ' + on + ' of 30 days · ' + sum('w') + ' new words · ' + sum('n') + ' exercises'),
    chart, h('div', { class: 'row sp small muted' }, h('span', null, short(days[0].t)), h('span', null, 'Today')), info,
    weeks.length > 1 ? h('div', { style: 'margin-top:12px' }, h('b', null, 'Right answers'), weeks.map(x => h('div', { class: 'wk' }, h('span', { class: 'small muted' }, x.name), h('div', { class: 'trk' }, h('i', { style: 'width:' + x.p + '%' })), h('b', null, x.p + '%')))) : null);
}

function viewToday() {
  const now = Date.now(), lg = S.log[ymd()] || { reviews: 0, correct: 0, newSeen: 0 };
  const live = WORDS(), plan = planSession(), due = plan.due.length, newToday = plan.fresh.length, fresh = live.filter(isNew).length;
  const todo = due + newToday;
  const hero = h('div', { class: 'card hero' });
  if (!live.length) {
    put(hero, h('div', { style: 'font-size:20px;font-weight:700' }, 'Start with the words you don’t know'),
      h('p', null, 'Add words as you meet them. I’ll look up the meaning, examples and word family, then teach each one with different exercises, not just flashcards.'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => openWordSheet() }, 'Add your first word'), h('button', { class: 'btn ghost', type: 'button', onclick: loadSamples }, 'Try 6 sample words')));
  } else if (todo > 0) {
    put(hero, h('div', { class: 'row sp' }, h('div', null, h('div', { class: 'big' }, todo), h('div', null, 'in this session · ' + due + ' review' + (due === 1 ? '' : 's') + ', ' + newToday + ' new'), plan.waiting ? h('div', { class: 'small', style: 'margin-top:4px' }, plan.waiting + ' more review' + (plan.waiting === 1 ? '' : 's') + ' waiting after it') : null),
      h('button', { class: 'btn primary', type: 'button', onclick: () => startSession('main') }, 'Start')));
  } else {
    put(hero, h('div', { style: 'font-size:20px;font-weight:700' }, 'You’re caught up'),
      h('p', null, fresh ? fresh + ' new word' + (fresh === 1 ? ' is' : 's are') + ' waiting. Learn a few more now, or leave them for tomorrow.' : 'Nothing is due. Add words you meet today, or practise your weakest ones.'),
      h('div', { class: 'row' }, fresh ? h('button', { class: 'btn primary', type: 'button', onclick: learnMore }, 'Learn ' + moreCount() + ' more today') : null,
        h('button', { class: 'btn ghost', type: 'button', onclick: () => startSession('practice') }, 'Test me now')));
  }
  const acc = lg.reviews ? Math.round(100 * lg.correct / lg.reviews) + '%' : '–';
  const g = [['New', w => isNew(w), '#9aa0b4'], ['Learning', w => !isNew(w) && w.stage <= 2, '#f0a43a'], ['Familiar', w => w.stage >= 3 && w.stage <= 4, '#6366f1'], ['Mastered', w => isMastered(w), '#2fae6f']]
    .map(([n, f, c]) => ({ n, c, k: live.filter(w => (n === 'New' ? isNew(w) : !isNew(w) && f(w))).length }));
  const tomorrow = live.filter(w => w.reps > 0 && w.due > now && w.due < inDays(2)).length;
  return h('div', null, h('h1', null, 'Today'), h('p', { class: 'sub' }, new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })),
    hero,
    live.length ? nextSteps(lg) : null, hardCard(live),
    live.length && todo > 0 ? h('div', { class: 'row', style: 'margin-bottom:12px' },
      h('button', { class: 'btn wide', type: 'button', onclick: () => startSession('practice') }, 'Test me now (extra practice)')) : null,
    h('div', { class: 'stats' }, [[streak(), 'day streak'], [lg.reviews, 'answers today'], [acc, 'accuracy'], [live.length, 'words']].map(([a, b]) => h('div', { class: 'stat' }, h('b', null, a), h('span', null, b)))),
    live.length ? h('div', { class: 'card' }, h('b', null, 'Your learning ladder'),
      h('div', { class: 'ladder' }, g.map(x => h('i', { style: 'width:' + (100 * x.k / live.length) + '%;background:' + x.c }))),
      h('div', { class: 'legend' }, g.map(x => h('span', { style: '--c:' + x.c }, x.n + ' ' + x.k))),
      tomorrow ? h('p', { class: 'small muted', style: 'margin-bottom:0' }, tomorrow + ' review' + (tomorrow > 1 ? 's' : '') + ' scheduled for tomorrow.') : null) : null,
    monthCard());
}

function viewWords() {
  const hard = WORDS().filter(isHard);
  if (UI.filter === 'hard' && !hard.length) UI.filter = 'all';
  const filters = [['all', 'All'], ...(hard.length ? [['hard', 'Hard ' + hard.length]] : []), ['due', 'Due'], ['new', 'New'], ['learning', 'Learning'], ['mastered', 'Mastered']];
  const match = w => UI.filter === 'all' || (UI.filter === 'hard' && isHard(w)) || (UI.filter === 'due' && isDue(w)) || (UI.filter === 'new' && isNew(w)) || (UI.filter === 'learning' && !isNew(w) && !isMastered(w)) || (UI.filter === 'mastered' && isMastered(w));
  const box = h('div');
  const draw = () => {
    const q = norm(UI.q);
    const list = WORDS().filter(w => match(w) && (!q || norm(w.word + ' ' + w.sk.join(' ') + ' ' + w.def).includes(q))).sort((a, b) => b.added - a.added);
    if (q) list.sort((a, b) => norm(b.word).startsWith(q) - norm(a.word).startsWith(q));
    box.replaceChildren(list.length ? h('div', { class: 'card', style: 'padding:4px 12px' }, list.map(w => h('div', { class: 'wrow', onclick: () => openWordPage(w) },
      h('div', { class: 'grow' }, h('div', null, h('span', { class: 'w' }, w.word), (w.sk.length || w.pos) && h('span', { class: 'pos' }, w.sk.length ? w.sk.join(', ') : w.pos)), h('div', { class: 'd' }, w.def)),
      isDue(w) ? h('span', { class: 'tag due' }, 'due') : isNew(w) ? h('span', { class: 'tag' }, 'new') : null,
      h('div', { class: 'dots', title: 'Level ' + w.stage }, [1, 2, 3, 4, 5, 6, 7].map(i => h('i', { class: i <= w.stage ? 'f' : '' })))))) :
      h('div', { class: 'empty' }, WORDS().length ? 'No words match.' : 'No words yet. Tap + to add the first one.'));
  };
  const search = h('input', { class: 'inp', type: 'search', placeholder: 'Search in English or Slovak', autocapitalize: 'none', autocorrect: 'off', value: UI.q, oninput: e => { UI.q = e.target.value; draw(); }, id: 'wsearch' });
  draw();
  return h('div', null, h('div', { class: 'row sp' }, h('h1', null, 'Words'), h('button', { class: 'btn', type: 'button', onclick: openListSheet }, 'Add a list')), h('p', { class: 'sub' }, WORDS().length + ' words'),
    search, h('div', { class: 'chips', style: 'margin:10px 0' }, filters.map(([k, l]) => h('button', { type: 'button', class: 'chip' + (UI.filter === k ? ' on' : ''), onclick: () => { UI.filter = k; render(); } }, l))),
    UI.filter === 'hard' ? h('div', { class: 'card' }, h('p', { class: 'small muted', style: 'margin:0 0 10px' }, 'Missed at least 4 times. Open a word to give it a memory trick. It leaves this list at level 4.'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => startSession('practice', WORDS().filter(isHard)) }, 'Practise ' + (hard.length > 15 ? '15 of them' : hard.length === 1 ? 'it' : 'all ' + hard.length))) : null, box);
}

function viewMore() {
  const st = S.settings;
  const stepper = (key, min, max) => { const v = h('b', null, st[key]), set = n => { setSetting(key, n); v.textContent = n; }; return h('div', { class: 'step' }, h('button', { type: 'button', 'aria-label': 'Less', onclick: () => set(Math.max(min, S.settings[key] - 1)) }, '−'), v, h('button', { type: 'button', 'aria-label': 'More', onclick: () => set(Math.min(max, S.settings[key] + 1)) }, '+')); };
  const voiceSel = h('select', { class: 'inp', style: 'width:auto;max-width:210px', onchange: e => { st.voice = e.target.value; save(true); say('Pronunciation test'); } }, h('option', { value: '' }, 'Automatic'), VOICES.map(v => h('option', { value: v.name, selected: v.name === st.voice }, v.name + ' (' + v.lang + ')')));
  const rate = h('input', { type: 'range', min: 0.6, max: 1.2, step: 0.05, value: st.rate, onchange: e => { setSetting('rate', +e.target.value); say('This is the speed'); } });
  const auto = h('input', { type: 'checkbox', checked: st.autoSpeak ? true : null, onchange: e => { setSetting('autoSpeak', e.target.checked); } });
  const exportTxt = h('textarea', { class: 'inp', rows: 4, placeholder: 'Paste a backup here to import it' });
  return h('div', null, h('h1', null, 'Settings'), h('p', { class: 'sub' }, 'Tune how you study'),
    h('div', { class: 'card' },
      h('div', { class: 'sw' }, h('span', null, 'New words per day'), stepper('newPerDay', 0, 30)),
      h('div', { class: 'sw' }, h('span', null, 'Max reviews per session'), stepper('sessionSize', 5, 60)),
      h('div', { class: 'sw' }, h('span', null, 'Play word after each answer'), auto),
      TTS && h('div', { class: 'sw' }, h('span', null, 'Voice'), voiceSel),
      TTS && h('div', { class: 'sw' }, h('span', null, 'Speech speed'), rate)),
    h('h2', null, 'Your words'),
    h('div', { class: 'card' }, h('p', { class: 'small muted', style: 'margin-top:0' }, 'Finds example sentences that don’t match the meaning you’re learning.'), h('button', { class: 'btn', type: 'button', onclick: openCheckSheet }, 'Check examples')),
    h('h2', null, 'Sync across devices'),
    syncCard(),
    h('h2', null, 'Backup'),
    h('div', { class: 'card' }, h('p', { class: 'small muted', style: 'margin-top:0' }, 'A file copy you keep yourself. Importing adds to your list and never overwrites it.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: exportData }, 'Export backup'),
        h('button', { class: 'btn', type: 'button', onclick: () => { const t = JSON.stringify(S); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Backup copied'), () => { exportTxt.value = t; toast('Copy it from the box below'); }); } }, 'Copy backup')),
      h('label', { class: 'lbl' }, 'Import'), exportTxt,
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn', type: 'button', onclick: () => importData(exportTxt.value) }, 'Import from text'),
        h('label', { class: 'btn' }, 'Choose file', h('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: async e => { const f = e.target.files[0]; if (f) importData(await f.text()); } })))),
    h('h2', null, 'Install on iPhone / iPad'),
    h('div', { class: 'card small' }, 'Open this page in Safari, tap the Share button, choose “Add to Home Screen”. It then opens full-screen like an app and works offline (only dictionary lookup needs internet).'),
    h('p', { class: 'small muted', style: 'margin:10px 4px' }, 'Version ' + BUILD, ' · ',
      h('a', { href: '#', style: 'color:var(--accent)', onclick: e => { e.preventDefault(); forceUpdate(); } }, 'check for update')),
    h('h2', null, 'Danger zone'),
    h('div', { class: 'card' }, h('button', { class: 'btn danger', type: 'button', onclick: async () => {
      const synced = syncOn();
      if (!await confirmBox(synced ? 'Erase all words and progress on this device? Sync is turned off here first, so your other devices and the copy on GitHub keep everything.' : 'Erase all words and progress on this device?', 'Erase')) return;
      if (synced) { SY = {}; saveSync(); }
      S = defaults(); save(true); render();
    } }, 'Erase everything')));
}
function exportData() {
  const text = JSON.stringify(S, null, 1);
  try { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: 'lexi-backup-' + ymd() + '.json' }); document.body.append(a); a.click(); a.remove(); toast('Backup saved'); } catch (e) { toast('Use “Copy backup” instead'); }
}
function importData(text) {
  try {
    const j = JSON.parse(text); if (!j || !Array.isArray(j.words)) throw 0;
    // Add to what is here, never replace it. A word in the backup that was deleted since comes back.
    const now = Date.now(); let n = 0;
    j.words.map(fixWord).filter(w => !w.deleted && w.word).forEach(w => {
      const live = WORDS().find(x => x.id === w.id || norm(x.word) === norm(w.word));
      if (live) { if (w.reps > live.reps) { ['stage', 'due', 'reps', 'lapses', 'last'].forEach(k => { live[k] = w[k]; }); touch(live); n++; } return; }
      const gone = S.words.find(x => x.id === w.id);
      if (gone) Object.assign(gone, w, { deleted: 0, updated: now }); else S.words.push(Object.assign(w, { updated: now }));
      n++;
    });
    const m = mergeState(snapshot(), { log: j.log, grammar: j.grammar }); S.log = m.log; S.grammar = m.grammar;
    save(); render(); toast(n ? n + ' words restored' : 'Everything in that backup is already here');
  } catch (e) { toast('That doesn’t look like a Lexi backup'); }
}

function loadSamples() {
  SAMPLES.forEach(s => { if (!WORDS().some(w => norm(w.word) === norm(s.word))) S.words.push(newWord(s)); });
  save(); toast('Sample words added'); render();
}

// ===== grammar =====
const stale = g => g.last && Date.now() - g.last > 21 * DAY;           // three weeks: worth another look
function mixedGrammar() {
  const tried = GRAMMAR.filter(l => S.grammar[l.id]), pool = tried.length >= 3 ? tried : GRAMMAR;
  const need = l => { const g = S.grammar[l.id]; return (g ? (100 - g.best) / 25 + (stale(g) ? 1.5 : 0) : 1) + Math.random() * 2; };
  const lessons = pool.map(l => [need(l), l]).sort((a, b) => b[0] - a[0]).slice(0, 10).map(x => x[1]);
  const items = [], qs = lessons.map(l => shuffle(l.ex).map(q => Object.assign({ from: l.title }, q)));
  for (let r = 0; items.length < 10; r++) qs.forEach(q => { if (q[r] && items.length < 10) items.push(q[r]); });
  const F = frame({ title: 'Mixed', onClose: () => { F.close(); render(); } });
  runQuiz(F, { title: 'Mixed practice' }, items, false);
}
function viewGrammar() {
  const levels = ['A2', 'B1', 'B1–B2', 'C1'];
  const card = l => {
    const g = S.grammar[l.id];
    return h('div', { class: 'card', style: 'cursor:pointer', onclick: () => openLesson(l) },
      h('div', { class: 'row sp' }, h('div', null, h('b', null, l.title), h('div', { class: 'small muted' }, l.ex.length + ' questions')),
        g ? h('span', { class: 'tag' + (stale(g) ? ' due' : '') }, stale(g) ? 'refresh' : 'best ' + g.best + '%') : h('span', { class: 'muted' }, '›')));
  };
  return h('div', null, h('h1', null, 'Grammar'), h('p', { class: 'sub' }, 'Short lessons with quick practice'),
    h('div', { class: 'card', style: 'cursor:pointer', onclick: mixedGrammar }, h('div', { class: 'row sp' }, h('div', { class: 'grow' }, h('b', null, 'Mixed practice'), h('div', { class: 'small muted' }, '10 questions from different lessons, more from your weaker ones')), h('span', { class: 'muted' }, '›'))),
    levels.map(lv => {
      const ls = GRAMMAR.filter(l => l.level === lv);
      if (!ls.length) return null;
      const done = ls.filter(l => S.grammar[l.id] && S.grammar[l.id].best >= 80).length;
      return [h('h2', null, lv + ' · ' + done + ' / ' + ls.length + ' done'), ls.map(card)];
    }));
}
function openLesson(l) {
  const F = frame({ title: l.title, onClose: () => { F.close(); render(); } });
  put(F.body, h('div', { class: 'lesson' }, h('div', { class: 'kicker' }, 'Rules'), h('ul', null, l.rules.map(r => h('li', null, r))),
    h('div', { class: 'kicker' }, 'Examples'), h('ul', null, l.examples.map(r => h('li', null, r)))));
  put(F.foot, h('button', { class: 'btn primary wide', type: 'button', onclick: () => runQuiz(F, l, l.ex) }, 'Practice (' + l.ex.length + ' questions)'));
}
function runQuiz(F, l, items, record = true) {
  const queue = shuffle(items).map(q => {                              // a fixed order teaches positions, not grammar
    if (q.type === 'type') return q;
    const m = mcqSet(q.opts[q.a], q.opts.filter((_, i) => i !== q.a));
    return Object.assign({}, q, { opts: m.opts, a: m.correct });
  }), total = items.length; let correct = 0, idx = 0; const wrong = [];
  const sentence = q => { const [a, b] = q.split('___'); return h('div', { class: 'prompt' }, a, h('span', { class: 'blank' }, '     '), b || ''); };
  function next() {
    F.foot.replaceChildren(); F.body.replaceChildren(); F.progress(idx / total);
    const it = queue.shift(); if (!it) return done();
    const sub = r => {
      idx++; if (r.ok) correct++; else wrong.push(it);
      F.progress(idx / total);
      const b = $('.blank', F.body); if (b) { b.textContent = it.type === 'type' ? it.a[0] : it.opts[it.a]; b.classList.add('filled'); }
      put(F.body, h('div', { class: 'fb ' + (r.ok ? 'good' : 'bad') }, h('b', null, r.ok ? 'Correct' : 'Not quite'), !r.ok && h('div', null, 'Answer: ', h('b', null, it.type === 'type' ? it.a[0] : it.opts[it.a])), h('div', null, it.why)));
      const btn = h('button', { class: 'btn primary wide', type: 'button', onclick: next }, queue.length ? 'Continue' : 'See result');
      F.foot.replaceChildren(btn); setTimeout(() => { try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 60);
    };
    if (it.type === 'type') put(F.body, buildTyped({ kicker: it.from || l.title, prompt: sentence(it.q), placeholder: 'Type the missing word', check: v => ({ ok: it.a.some(x => norm(x) === norm(v)) }), onSubmit: sub }));
    else put(F.body, buildMcq({ kicker: it.from || l.title, prompt: sentence(it.q), options: it.opts, correct: it.a, onSubmit: sub }));
  }
  function done() {
    const pct = Math.round(100 * correct / total), g = S.grammar[l.id] || { best: 0, attempts: 0 };
    logToday().gram = (logToday().gram || 0) + 1; save();
    if (record) { S.grammar[l.id] = { best: Math.max(g.best, pct), attempts: g.attempts + 1, last: Date.now() }; save(); }
    F.progress(1);
    put(F.body, h('h1', null, correct + ' / ' + total), h('p', { class: 'sub' }, pct >= 80 ? 'Solid. Come back in a few days to keep it fresh.' : 'Worth another pass — read the rules, then retry the ones you missed.'),
      wrong.length && h('div', { class: 'card' }, h('b', null, 'Review'), h('ul', null, wrong.map(w => h('li', null, w.q.replace('___', '“' + (w.type === 'type' ? w.a[0] : w.opts[w.a]) + '”'))))));
    put(F.foot, h('div', { class: 'row' }, wrong.length ? h('button', { class: 'btn', type: 'button', onclick: () => runQuiz(F, l, wrong, false) }, 'Retry mistakes') : null, h('button', { class: 'btn primary', type: 'button', onclick: () => { F.close(); render(); } }, 'Done')));
  }
  next();
}

// ===== shell =====
function render() {
  const app = $('#app');
  const tabs = [['today', 'Today'], ['words', 'Words'], ['grammar', 'Grammar'], ['speak', 'Speak'], ['more', 'Settings']];
  const view = { today: viewToday, words: viewWords, grammar: viewGrammar, speak: viewSpeak, more: viewMore }[UI.tab]();
  app.replaceChildren(view);
  document.querySelectorAll('.tabbar,.fab').forEach(n => n.remove());
  const bar = h('nav', { class: 'tabbar' }, tabs.map(([k, l]) => { const b = h('button', { type: 'button', class: UI.tab === k ? 'on' : '', onclick: () => { UI.tab = k; render(); window.scrollTo(0, 0); } }, l); b.insertAdjacentHTML('afterbegin', ICON[k]); return b; }));
  document.body.append(bar);
  if (UI.tab !== 'more' && UI.tab !== 'speak') document.body.append(h('button', { class: 'fab', type: 'button', 'aria-label': 'Add word', onclick: () => openWordSheet() }, '+'));
}
