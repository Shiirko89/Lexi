// ===== full-screen frame =====
function frame(opts) {
  const bar = h('div', { class: 'bar' }, h('i'));
  const wrap = h('div', { class: 'full' });
  const body = h('div', { class: 'fbody' }), foot = h('div', { class: 'ffoot' });
  wrap.append(
    h('div', { class: 'ftop' }, h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: () => opts.onClose && opts.onClose() }, '✕'), bar, h('div', { class: 'ftitle' }, opts.title || '')),
    body, foot);
  document.body.append(wrap);
  document.documentElement.classList.add('noscroll');
  return {
    wrap, body, foot,
    progress(p) { bar.firstChild.style.width = Math.round(Math.max(0, Math.min(1, p)) * 100) + '%'; },
    close() { wrap.remove(); document.documentElement.classList.remove('noscroll'); if (TTS) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
  };
}

// ===== building blocks =====
function speakBtn(text, slow) { return h('button', { class: 'spk', type: 'button', 'aria-label': 'Listen', onclick: e => { e.stopPropagation(); say(text, slow); } }, slow ? '🐢' : '🔊'); }

function wordCard(w, o = {}) {
  const kids = [h('div', { class: 't' }, w.word, TTS && speakBtn(w.word), w.ipa && h('span', { class: 'ipa' }, w.ipa), w.pos && h('span', { class: 'pos' }, w.pos))];
  kids.push(h('div', { class: 'def' }, w.def));
  if (w.sk && w.sk.length) kids.push(h('div', { class: 'meta' }, h('b', null, 'Slovak: '), w.sk.join(', ')));
  const ex = o.compact ? w.examples.slice(0, 1) : w.examples;
  if (ex.length) kids.push(h('ul', null, ex.map(s => h('li', null, highlight(s, w), o.play && TTS ? [' ', h('button', { class: 'spk mini', type: 'button', 'aria-label': 'Listen to the sentence', onclick: () => say(s) }, '🔊')] : null))));
  const meta = [];
  if (w.pattern) meta.push(['Pattern', w.pattern]);
  if (w.forms.length) meta.push(['Word family', w.forms.join(', ')]);
  if (w.colls.length) meta.push(['Goes with', w.colls.join(' · ')]);
  if (w.syns.length && !o.compact) meta.push(['Similar', w.syns.join(', ')]);
  if (w.note && (!o.compact || o.note)) meta.push(['My note', w.note]);
  meta.forEach(([k, v]) => kids.push(h('div', { class: 'meta' }, h('b', null, k + ': '), v)));
  return h('div', { class: 'wc' }, kids);
}

function sentenceNode(c, filled) {
  return h('div', { class: 'prompt' }, c.before, h('span', { class: 'blank' + (filled ? ' filled' : '') }, filled ? c.match : '      '), c.after);
}

function buildMcq(o) {
  let done = false;
  const btns = o.options.map((t, i) => h('button', {
    class: 'opt', type: 'button', onclick: () => {
      if (done) return; done = true;
      btns.forEach((b, j) => { b.disabled = true; if (j === o.correct) b.classList.add('right'); });
      if (i !== o.correct) btns[i].classList.add('wrong');
      o.onSubmit({ ok: i === o.correct, answer: t });
    }
  }, h('span', { class: 'k' }, String(i + 1)), h('span', null, t)));
  return h('div', { class: 'ex' }, o.kicker && h('div', { class: 'kicker' }, o.kicker), o.prompt, btns);
}

function buildTyped(o) {
  let hinted = false, done = false;
  const input = h('input', { type: 'text', class: 'inp big', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', placeholder: o.placeholder || 'Type your answer' });
  const hintEl = h('div', { class: 'hint' }, o.preHint || '');
  const hintBtn = o.hint && !o.preHint ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { hinted = true; hintEl.textContent = o.hint(); hintBtn.disabled = true; input.focus(); } }, 'Hint') : null;
  const submit = () => {
    if (done || !norm(input.value)) return;
    const r = o.check(input.value);
    if (r.retry) { hintEl.textContent = r.msg; hintEl.classList.add('note'); input.select(); return; }   // a fair try, not a miss
    done = true; input.disabled = true; if (hintBtn) hintBtn.disabled = true; if (skipBtn) skipBtn.disabled = true; checkBtn.disabled = true;
    o.onSubmit(Object.assign({ hinted, answer: input.value }, r));
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  const checkBtn = h('button', { class: 'btn primary', type: 'button', onclick: submit }, 'Check');
  const skipBtn = o.skip ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (!done) { done = true; o.skip[1](); } } }, o.skip[0]) : null;
  setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 60);
  return h('div', { class: 'ex' }, o.kicker && h('div', { class: 'kicker' }, o.kicker), o.prompt, input, hintEl, h('div', { class: 'row' }, hintBtn, checkBtn, skipBtn));
}

const lettersHint = (word, n = 1) => word.split(' ').map(p => p.slice(0, n) + ' ' + '_ '.repeat(Math.max(0, p.length - n)).trim()).join('   ') + '  (' + word.replace(/ /g, '').length + ' letters)';
function checkText(ans, expected, base, w) {
  const a = norm(ans), e = norm(expected);
  if (a === e) return { ok: true };
  if (w && a !== norm(w.word) && w.syns.some(x => norm(x) === a)) return { retry: true, msg: 'Good synonym. The word I’m after starts with “' + expected.charAt(0) + '”.' };
  if (w && WORDS().some(x => x.id !== w.id && norm(x.word) === a)) return { ok: false };   // a different word from your list, not a typo
  if (base && a === norm(base) && e !== norm(base)) return { ok: true, close: true, msg: 'Right word, but this sentence needs “' + expected + '”.' };
  if (e.length >= 5 && lev(a, e) <= 1) return { ok: true, close: true, msg: 'Almost — check the spelling: ' + expected };
  return { ok: false };
}

// ===== vocabulary exercises =====
// Many words fit most gaps, so a gap question always says which meaning it wants.
const gapCue = w => h('div', { class: 'cue' }, h('b', null, w.sk.length ? 'Slovak: ' : 'Meaning: '), w.sk.length ? w.sk.join(', ') : clip(maskWord(w.def, w), 110));
function clozeFor(w, baseOnly) {
  for (const s of shuffle(w.examples.filter(fullSentence))) {
    const c = findInSentence(s, w.word, w.forms);
    if (c && (!baseOnly || norm(c.match) === norm(w.word))) return c;
  }
  return null;
}
function collocFor(w) {
  for (const p of shuffle(w.colls)) {
    const c = findInSentence(p, w.word, w.forms);
    if (c && p.trim().split(/\s+/).length >= 2) return c;
  }
  return null;
}
function formsFor(w) {
  if (/\s/.test(w.word)) return null;
  const fam = [...new Set([w.word, ...w.forms].map(x => x.toLowerCase()))].filter(x => !/\s/.test(x));
  if (fam.length < 2) return null;
  for (const s of shuffle(w.examples.filter(fullSentence))) {
    const c = findInSentence(s, w.word, w.forms);
    if (c && fam.includes(c.match.toLowerCase())) {
      const opts = shuffle([c.match.toLowerCase(), ...shuffle(fam.filter(x => x !== c.match.toLowerCase())).slice(0, 3)]);
      return { c, opts, correct: opts.indexOf(c.match.toLowerCase()) };
    }
  }
  return null;
}
function others(w, n) {
  const o = WORDS().filter(x => x.id !== w.id);
  const same = o.filter(x => x.pos && x.pos === w.pos);
  return shuffle([...shuffle(same), ...shuffle(o.filter(x => !same.includes(x)))]).slice(0, n);
}
function mcqSet(correct, wrongs) { const opts = shuffle([correct, ...wrongs]); return { opts, correct: opts.indexOf(correct) }; }

// A place to tie a stubborn word to something already known. `folded` starts as a single button.
function trickBox(w, folded) {
  const box = h('div'), IDEAS = ['Which Slovak word does it sound like?', 'Picture one strange scene with it.', 'Who do you know that it describes?', 'When did you last need this word?'];
  const open = () => {
    const note = h('textarea', { class: 'inp', rows: 2, placeholder: rand(IDEAS), value: w.note });
    const sent = h('input', { class: 'inp', placeholder: 'Your own sentence with “' + w.word + '”', autocorrect: 'off' });
    const msg = h('div', { class: 'small muted', style: 'min-height:18px;margin-top:6px' });
    // Saved on leaving a field as well, so tapping Continue never loses it.
    const keep = () => {
      const n = note.value.trim(), x = sent.value.trim(); let any = false;
      if (n !== w.note) { w.note = n; any = true; }
      if (x && !w.examples.some(e => norm(e) === norm(x))) {
        if (!findInSentence(x, w.word, w.forms)) { msg.textContent = 'That sentence doesn’t contain “' + w.word + '” yet.'; return false; }
        w.examples.unshift(x); any = true;
      }
      if (any) { touch(w); save(); }
      msg.textContent = any || w.note || x ? 'Saved' : '';
      return true;
    };
    note.onchange = keep; sent.onchange = keep;
    note.oninput = sent.oninput = () => { msg.textContent = ''; };
    box.replaceChildren(h('div', { class: 'card' }, h('b', null, 'Give it a hook'), h('p', { class: 'small muted', style: 'margin:4px 0 10px' }, 'You’ve missed this one often. A link to something you already know works better than another repetition.'),
      note, h('div', { style: 'height:8px' }), sent, msg));
    if (folded) setTimeout(() => { note.focus(); box.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 60);
  };
  if (folded) box.append(h('button', { class: 'btn wide', type: 'button', onclick: open }, 'Missed often. Add a memory trick')); else open();
  return box;
}

// "Can't listen / speak now" holds until the next session, so it is asked once, not at every word.
const QUIET = { listen: false, speak: false };
const autoSay = w => { if (S.settings.autoSpeak && !QUIET.listen) say(w.word); };

function pickType(item, avoid) {
  const w = item.w, st = w.stage, deckOk = WORDS().length >= 3;
  const can = {
    meaning: deckOk, def2word: deckOk, clozeMc: deckOk && !!clozeFor(w, true), clozeTyped: !!clozeFor(w), forms: !!formsFor(w),
    colloc: !!collocFor(w), dictation: TTS && !QUIET.listen, speak: !!SR && !SPK.srBroken && !QUIET.speak, write: true, typed: true, fromSk: !!(w.sk && w.sk.length)
  };
  let pool;
  // A missed word only counts once it has been typed from memory: picking it from a list right after
  // seeing the answer proves little. A new word still gets one choice question on the way there.
  if (item.recall) pool = ['typed', 'clozeTyped', 'fromSk', 'dictation'];
  else if (item.missed) pool = item.progress >= item.need - 1 ? ['typed', 'clozeTyped', 'fromSk'] : ['def2word', 'meaning', 'clozeMc'];
  else if (item.kind === 'new') pool = item.progress === 0 ? ['meaning'] : ['clozeMc', 'def2word'];
  else if (st <= 1) pool = ['def2word', 'clozeMc', 'meaning'];
  else if (st === 2) pool = ['typed', 'clozeMc', 'dictation', 'fromSk'];
  else if (st === 3) pool = ['clozeTyped', 'dictation', 'typed', 'colloc', 'fromSk'];
  else if (st === 4) pool = ['forms', 'colloc', 'clozeTyped', 'typed', 'fromSk'];
  else pool = ['write', 'speak', 'clozeTyped', 'colloc', 'forms', 'dictation', 'typed', 'fromSk'];
  pool = pool.filter(t => can[t] && t !== avoid);
  if (!pool.length) pool = ['typed'];
  const alt = pool.filter(t => t !== w.lastType);
  return rand(alt.length ? alt : pool);
}

// returns {node, reveal, filled?}
function makeExercise(item, submit, avoid) {
  const w = item.w, type = pickType(item, avoid);
  w.lastType = type;
  // First letters are shown for a tiny deck, and one more after every further miss, so nobody gets stuck.
  const letters = Math.max((item.fails || 0) - 1, WORDS().length < 3 && item.kind === 'new' ? 1 : 0);
  const pre = word => (letters > 0 ? lettersHint(word, letters) : '');
  switch (type) {
    case 'meaning': {
      const m = mcqSet(clip(maskWord(w.def, w), 120), others(w, 3).map(x => clip(maskWord(x.def, x), 120)));
      return { type, reveal: clip(w.def, 120), node: buildMcq({ kicker: 'What does it mean?', prompt: h('div', { class: 'prompt word' }, w.word, TTS && speakBtn(w.word), w.ipa && h('span', { class: 'pos' }, w.ipa)), options: m.opts, correct: m.correct, onSubmit: submit }) };
    }
    case 'def2word': {
      const m = mcqSet(w.word, others(w, 3).map(x => x.word));
      return { type, reveal: w.word, node: buildMcq({ kicker: 'Which word fits?', prompt: h('div', { class: 'prompt' }, w.pos ? '(' + w.pos + ') ' : '', maskWord(w.def, w)), options: m.opts, correct: m.correct, onSubmit: submit }) };
    }
    case 'clozeMc': {
      const c = clozeFor(w, true), m = mcqSet(w.word, others(w, 3).map(x => x.word)), prompt = h('div', null, sentenceNode(c), gapCue(w));
      return { type, reveal: w.word, node: buildMcq({ kicker: 'Fill the gap', prompt, options: m.opts, correct: m.correct, onSubmit: r => { submit(r); const b = $('.blank', prompt); if (b) { b.textContent = w.word; b.classList.add('filled'); } } }) };
    }
    case 'clozeTyped': {
      const c = clozeFor(w), prompt = h('div', null, sentenceNode(c), gapCue(w), h('div', { class: 'small muted' }, w.pos ? w.pos + ' · ' : '', 'use the right form'));
      return { type, reveal: c.match, node: buildTyped({ kicker: 'Fill the gap', prompt, preHint: pre(c.match), hint: () => lettersHint(c.match), check: v => checkText(v, c.match, w.word, w), onSubmit: r => { submit(r); const b = $('.blank', prompt); if (b) { b.textContent = c.match; b.classList.add('filled'); } } }) };
    }
    case 'fromSk': {
      const prompt = h('div', null, h('div', { class: 'prompt word' }, w.sk.join(', ')), h('div', { class: 'small muted' }, 'Write the English word', w.pos ? ' (' + w.pos + ')' : ''));
      return { type, reveal: w.word, node: buildTyped({ kicker: 'From Slovak', prompt, preHint: pre(w.word), hint: () => lettersHint(w.word), check: v => checkText(v, w.word, null, w), onSubmit: submit }) };
    }
    case 'typed':
      return { type, reveal: w.word, node: buildTyped({ kicker: 'Recall the word', prompt: h('div', { class: 'prompt' }, w.pos ? '(' + w.pos + ') ' : '', maskWord(w.def, w)), preHint: pre(w.word), hint: () => lettersHint(w.word), check: v => checkText(v, w.word, null, w), onSubmit: submit }) };
    case 'dictation': {
      const prompt = h('div', { class: 'row', style: 'margin:10px 0' }, speakBtn(w.word), speakBtn(w.word, true), h('span', { class: 'muted' }, 'Listen, then type the word'));
      setTimeout(() => { if (!QUIET.listen) say(w.word); }, 80);
      return { type, reveal: w.word, node: buildTyped({ kicker: 'Dictation', prompt, skip: ['Can’t listen now', () => { QUIET.listen = true; try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } toast('No sound for the rest of this session'); submit({ swap: true }); }], hint: () => lettersHint(w.word), check: v => checkText(v, w.word), onSubmit: submit }) };
    }
    case 'forms': {
      const f = formsFor(w), prompt = sentenceNode(f.c);
      return { type, reveal: f.c.match, node: buildMcq({ kicker: 'Choose the right word form', prompt, options: f.opts, correct: f.correct, onSubmit: r => { submit(r); const b = $('.blank', prompt); if (b) { b.textContent = f.c.match; b.classList.add('filled'); } } }) };
    }
    case 'colloc': {
      const c = collocFor(w), prompt = h('div', null, h('div', { class: 'prompt' }, c.before, h('span', { class: 'blank' }, '      '), c.after), h('div', { class: 'small muted' }, 'Meaning: ', clip(maskWord(w.def, w), 110)));
      return { type, reveal: c.match, node: buildTyped({ kicker: 'Natural word partners', prompt, hint: () => lettersHint(c.match), check: v => checkText(v, c.match, w.word, w), onSubmit: r => { submit(r); const b = $('.blank', prompt); if (b) { b.textContent = c.match; b.classList.add('filled'); } } }) };
    }
    case 'write': return { type, reveal: '', node: buildWrite(w, submit) };
    case 'speak': return { type, reveal: w.word, node: buildSpeak(w, submit) };
  }
}

function buildWrite(w, submit) {
  const ta = h('textarea', { class: 'inp', rows: 3, placeholder: 'Write your own sentence…' });
  const area = h('div');
  const btn = h('button', { class: 'btn primary', type: 'button', onclick: () => {
    const v = ta.value.trim(); if (!v) return;
    ta.disabled = true; btn.remove();
    const used = !!findInSentence(v, w.word, w.forms);
    put(area, 
      h('div', { class: 'fb ' + (used ? 'good' : 'warn') }, used ? 'You used the word. Now judge honestly: is the sentence natural and grammatical?' : 'I can’t find “' + w.word + '” or a listed form in your sentence.'),
      w.examples.length ? h('div', { class: 'wc' }, h('div', { class: 'meta' }, h('b', null, 'Model: ')), h('ul', null, w.examples.slice(0, 2).map(s => h('li', null, highlight(s, w))))) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn good', type: 'button', onclick: () => submit({ ok: true, selfGraded: true }) }, 'Natural and correct'),
        h('button', { class: 'btn', type: 'button', onclick: () => submit({ ok: false, selfGraded: true, msg: 'Compare with the model and try again soon.' }) }, 'Needs work')));
  } }, 'Check');
  setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 60);
  return h('div', { class: 'ex' }, h('div', { class: 'kicker' }, 'Use it'), h('div', { class: 'prompt' }, 'Write a sentence with ', h('b', null, w.word), ' (', w.pos || 'word', ')'), h('div', { class: 'small muted', style: 'margin:-6px 0 10px' }, w.def), ta, h('div', { class: 'row', style: 'margin-top:8px' }, btn), area);
}

function buildSpeak(w, submit) {
  let done = false, busy = false;
  const status = h('div', { class: 'hint', style: 'text-align:center' }, 'Tap the mic and say the word');
  const mic = h('button', { class: 'mic', type: 'button', 'aria-label': 'Speak' }, '🎤');
  const finish = r => { if (done) return; done = true; mic.disabled = true; skip.disabled = true; spkStopAll(); submit(r); };
  mic.onclick = async () => {
    if (done) return;
    if (busy) { if (SPK.stop) SPK.stop(); return; }
    busy = true; mic.classList.add('live'); status.textContent = 'Listening…';
    try {
      const alts = await listenOnce();
      finish(heardWord(alts, w) ? { ok: true, msg: 'I heard: “' + alts[0] + '”' } : { ok: false, msg: 'I heard: “' + alts[0] + '”. Listen and compare.' });
    } catch (err) {
      if (SR_FATAL.includes(err)) { srBroke(err); finish({ swap: true }); }
      else status.textContent = 'I didn’t catch that — try again or skip.';
    } finally { busy = false; mic.classList.remove('live'); }
  };
  // Skipping swaps in another exercise, so a word is never marked down because you can't talk right now.
  const skip = h('button', { class: 'btn ghost', type: 'button', onclick: () => { QUIET.speak = true; finish({ swap: true }); } }, 'Can’t speak now');
  return h('div', { class: 'ex' }, h('div', { class: 'kicker' }, 'Say it aloud'), h('div', { class: 'prompt' }, 'Say the word that means: ', maskWord(w.def, w)), mic, status, h('div', { class: 'row', style: 'justify-content:center' }, skip));
}

// ===== session controller =====
// What the next session holds. The Today screen counts from this too, so the two always agree.
function planSession() {
  const cap = S.settings.sessionSize, live = WORDS();
  // Most overdue first; words due on the same day are picked at random, then the whole set is shuffled.
  const allDue = shuffle(live.filter(isDue)).sort((a, b) => a.due - b.due), due = shuffle(allDue.slice(0, cap));
  const lg = S.log[ymd()] || {}, left = Math.max(0, S.settings.newPerDay + (lg.extra || 0) - (lg.newSeen || 0));
  const fresh = live.filter(isNew).sort(newOrder).slice(0, Math.min(left, Math.max(0, cap - due.length) + 3));
  return { due, fresh, waiting: allDue.length - due.length };
}
// A one-day top-up: the daily limit in Settings stays as it is.
const moreCount = () => Math.min(5, WORDS().filter(isNew).length);
function learnMore() {
  const lg = logToday();
  lg.extra = Math.max(lg.extra || 0, (lg.newSeen || 0) + moreCount() - S.settings.newPerDay);
  save(); startSession('main');
}
// Weakest words first; equally weak ones in random order, so practice isn't the same ten every time.
function weakest() { return shuffle(WORDS().filter(w => w.reps > 0)).sort((a, b) => (a.stage - b.stage) || (b.lapses - a.lapses)); }

function buildQueue(mode, only) {
  let items = [];
  if (only) items = shuffle(only).slice(0, 15).map(w => ({ w, kind: 'practice', need: 1, recall: true }));
  else if (mode === 'practice') {
    let pool = weakest();
    if (!pool.length) pool = shuffle(WORDS());                       // nothing studied yet: test the new words
    items = shuffle(pool.slice(0, 10)).map(w => ({ w, kind: 'practice', need: 1, intro: w.reps === 0 }));
  } else {
    const p = planSession(), rv = p.due.map(w => ({ w, kind: 'review', need: 1 })), nw = p.fresh.map(w => ({ w, kind: 'new', need: 2 }));
    while (rv.length || nw.length) { for (let k = 0; k < 3 && rv.length; k++) items.push(rv.shift()); if (nw.length) items.push(nw.shift()); }   // a new word after every three reviews
  }
  return items.map(i => Object.assign(i, { progress: 0, missed: false, hard: false, met: i.kind !== 'new' && !i.intro }));
}

function startSession(mode, only) {
  const queue = buildQueue(mode, only);
  if (!queue.length) { toast('Nothing to study yet.'); return; }
  QUIET.listen = QUIET.speak = false;
  const total = queue.reduce((n, i) => n + i.need, 0);
  const T = { mode, queue, total, doneUnits: 0, answered: 0, correct: 0, results: [], current: null };
  const F = frame({ title: mode === 'practice' ? 'Practice' : 'Session', onClose: () => { spkStopAll(); F.close(); render(); } });

  function next() {
    F.foot.replaceChildren(); F.body.replaceChildren();
    F.progress(T.doneUnits / T.total);
    const item = T.queue.shift();
    if (!item) return summary();
    T.current = item;
    if (!item.met) { // introduce a new word before testing it
      item.met = true;
      put(F.body, h('div', { class: 'kicker' }, 'New word'), wordCard(item.w), h('p', { class: 'muted small' }, 'Read the meaning and example, say it out loud, then I’ll test you.'));
      autoSay(item.w);
      put(F.foot, h('button', { class: 'btn primary wide', type: 'button', onclick: () => { T.queue.unshift(item); next(); } }, 'Got it — test me'));
      return;
    }
    show(item);
  }
  function show(item, avoid) {
    F.body.replaceChildren();
    const ex = makeExercise(item, r => (r.swap ? show(item, ex.type) : answered(item, ex, r)), avoid);
    put(F.body, ex.node);
  }

  function accept(item, r) {
    T.correct++; logToday().correct++;
    item.progress++; T.doneUnits++;
    if (r.close || r.hinted) item.hard = true;
    if (item.progress >= item.need) { if (T.mode !== 'practice') item.result = applyGrade(item); else item.result = 'practice'; T.results.push(item); }
    else T.queue.splice(Math.min(T.queue.length, 4), 0, item);
  }

  function answered(item, ex, r) {
    const ok = !!r.ok, before = { missed: item.missed, hard: item.hard, fails: item.fails || 0 };
    T.answered++; logToday().reviews++;
    if (ok) accept(item, r);
    else { item.missed = true; item.hard = true; item.fails = (item.fails || 0) + 1; T.queue.splice(Math.min(T.queue.length, 3), 0, item); }
    save(); F.progress(T.doneUnits / T.total);
    const cls = !ok ? 'bad' : (r.close || r.hinted) ? 'warn' : 'good';
    const title = !ok ? 'Not quite' : r.close ? 'Almost' : r.hinted ? 'Correct (with a hint)' : 'Correct';
    const card = h('div', null, wordCard(item.w, { compact: true, note: !ok }));
    put(F.body, 
      h('div', { class: 'fb ' + cls }, h('b', null, title), r.msg && h('div', null, r.msg), !ok && ex.reveal && h('div', null, 'Answer: ', h('b', null, ex.reveal))),
      card,
      !ok ? h('button', { class: 'btn ghost wide', style: 'margin-bottom:10px', type: 'button', onclick: () => openWordSheet(item.w, () => card.replaceChildren(wordCard(item.w, { compact: true, note: true })), true) }, 'Wrong meaning? Change it') : null,
      !ok && item.w.lapses >= 3 && !item.w.note ? trickBox(item.w, true) : null);
    if (ok && ex.type !== 'dictation') autoSay(item.w);
    const btn = h('button', { class: 'btn primary wide', type: 'button', onclick: next }, 'Continue');
    // More than one word can fit a definition or a translation: let the learner overrule the checker.
    const fine = !ok && ['typed', 'fromSk', 'clozeTyped', 'colloc'].includes(ex.type) ? h('button', { class: 'btn ghost wide', style: 'margin-bottom:8px', type: 'button', onclick: () => {
      Object.assign(item, before);
      const at = T.queue.indexOf(item); if (at >= 0) T.queue.splice(at, 1);
      accept(item, { ok: true }); save(); next();
    } }, 'My answer was right too') : null;
    F.foot.replaceChildren(...[fine, btn].filter(Boolean));
    setTimeout(() => { try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } F.body.scrollTo({ top: F.body.scrollHeight, behavior: 'smooth' }); }, 80);
  }

  function summary() {
    F.progress(1);
    const acc = T.answered ? Math.round(100 * T.correct / T.answered) : 0;
    const tough = T.results.filter(i => i.missed).map(i => i.w);
    const nextDue = WORDS().filter(w => w.reps > 0 && w.due < inDays(2) && w.due > Date.now()).length, plan = planSession(), more = T.mode !== 'practice' ? plan.due.length + plan.fresh.length : 0, extra = T.mode !== 'practice' && !more ? moreCount() : 0;
    if (syncOn()) syncNow(true);                                     // upload now: many people close the app on this screen
    put(F.body, 
      h('h1', null, 'Session complete'),
      h('div', { class: 'stats' }, [[T.results.length, 'words'], [T.answered, 'answers'], [acc + '%', 'accuracy'], [streak(), 'day streak']].map(([a, b]) => h('div', { class: 'stat' }, h('b', null, a), h('span', null, b)))),
      tough.length ? h('div', { class: 'card' }, h('b', null, 'Needs another look'), h('ul', null, tough.map(w => h('li', null, h('b', null, w.word), ' — ', clip(w.def, 70))))) : h('div', { class: 'card' }, 'No misses this time.'),
      T.mode !== 'practice' && nextDue ? h('p', { class: 'muted' }, nextDue + ' word' + (nextDue > 1 ? 's are' : ' is') + ' coming up for review tomorrow.') : null);
    put(F.foot, h('div', { class: 'row' },
      more ? h('button', { class: 'btn', type: 'button', onclick: () => { F.close(); startSession(mode); } }, 'Next ' + more + ' word' + (more === 1 ? '' : 's')) : null,
      extra ? h('button', { class: 'btn', type: 'button', onclick: () => { F.close(); learnMore(); } }, 'Learn ' + extra + ' more') : null,
      h('button', { class: 'btn primary', type: 'button', onclick: () => { F.close(); render(); } }, 'Done')));
  }
  next();
}
