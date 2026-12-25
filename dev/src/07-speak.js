// ===== speaking practice =====
// Three ways to check, chosen per device: a speech recogniser (automatic), a recording you
// play back (self-check), or plain self-rating. iOS support for recognition varies, so a
// recogniser that fails at runtime drops the session to recording instead of breaking it.
const CAN_REC = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
const SPK = { stop: null, urls: [], srBroken: false };
const SR_FATAL = ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported'];

function speakMode() {
  if (SR && !SPK.srBroken && !(CAN_REC && S.settings.speakRecord)) return 'auto';
  if (CAN_REC) return 'record';
  return 'self';
}
function spkStopAll() {
  try { if (SPK.stop) SPK.stop(); } catch (e) { /* ignore */ }
  SPK.stop = null;
  SPK.urls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } });
  SPK.urls = [];
  micMode(false);
  if (TTS) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
}
function recLang() { const v = pickVoice(); return v && /en-GB/i.test(v.lang) ? 'en-GB' : 'en-US'; }
function srBroke(code) {
  if (SPK.srBroken) return;
  SPK.srBroken = true;
  toast(CAN_REC ? 'Automatic checking isn’t available here — switched to recording.' : 'Automatic checking isn’t available here.');
  void code;
}

// ----- text comparison ------------------------------------------------------
const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
function toks(s) {
  return norm(String(s || '').replace(/-/g, ' ')).replace(/'/g, '').split(' ').filter(Boolean)
    .map(t => (/^\d+$/.test(t) && +t <= 20 ? NUMW[+t] : t));
}
// colour/color, realise/realize: recognisers spell one way, the target may spell the other
const sameTok = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && lev(a, b) <= 1);
function alignHits(target, said) {
  const n = target.length, m = said.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = sameTok(target[i], said[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hit = new Array(n).fill(false);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (sameTok(target[i], said[j])) { hit[i] = true; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return hit;
}
function heardWord(alts, w) {
  const targets = [w.word, ...(w.forms || [])].map(x => toks(x).join(' ')).filter(Boolean);
  return alts.some(a => {
    const t = toks(a), ts = ' ' + t.join(' ') + ' ';
    return targets.some(x => ts.includes(' ' + x + ' ') || (!x.includes(' ') && x.length >= 5 && t.some(y => lev(y, x) <= 1)));
  });
}
function shadowScore(sentence, alts) {
  const target = toks(sentence);
  let best = { score: -1, hits: [], heard: '' };
  alts.forEach(a => {
    const hits = alignHits(target, toks(a));
    const score = target.length ? hits.filter(Boolean).length / target.length : 0;
    if (score > best.score) best = { score, hits, heard: a };
  });
  return best;
}
// The original sentence with every word the recogniser missed marked.
function markedSentence(sentence, hits) {
  let k = 0;
  return h('div', { class: 'prompt', style: 'font-size:19px' }, sentence.split(/\s+/).map(word => {
    const n = toks(word).length;
    const ok = n === 0 || hits.slice(k, k + n).every(Boolean);
    k += n;
    return [h('span', { class: ok ? 'tok' : 'tok miss' }, word), ' '];
  }));
}

// ----- microphone helpers -----------------------------------------------------
function listenOnce() {
  return new Promise((resolve, reject) => {
    let rec, alts = null, settled = false;
    try { rec = new SR(); } catch (e) { reject('service-not-allowed'); return; }
    rec.lang = recLang(); rec.interimResults = false; rec.maxAlternatives = 5; rec.continuous = false;
    // some iPhones never end a recognition on their own
    const limit = setTimeout(() => { try { rec.stop(); } catch (e) { /* ignore */ } setTimeout(() => { if (!settled) { settled = true; micMode(false); reject('no-speech'); } }, 1500); }, 12000);
    const over = () => { clearTimeout(limit); micMode(false); };
    rec.onresult = e => { const r = e.results[e.results.length - 1]; alts = [...r].map(a => a.transcript); };
    rec.onerror = e => { over(); if (!settled) { settled = true; reject(e.error || 'error'); } };
    rec.onend = () => { over(); if (!settled) { settled = true; alts && alts.length ? resolve(alts) : reject('no-speech'); } };
    SPK.stop = () => { try { rec.stop(); } catch (e) { /* ignore */ } };
    if (TTS) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    micMode(true);
    try { rec.start(); } catch (e) { over(); settled = true; reject('service-not-allowed'); }
  });
}
function transcribeLive(onText) {
  let stopped = false, base = '', lastFin = '', rec = null, restarts = 0;
  const start = () => {
    try { rec = new SR(); } catch (e) { stopped = true; onText(base, '', 'service-not-allowed'); return; }
    lastFin = '';
    rec.lang = recLang(); rec.continuous = true; rec.interimResults = true;
    rec.onresult = e => {
      const all = [...e.results];
      lastFin = all.filter(r => r.isFinal).map(r => r[0].transcript.trim()).join(' ');
      const interim = all.filter(r => !r.isFinal).map(r => r[0].transcript).join(' ');
      onText((base + ' ' + lastFin).trim(), interim);
    };
    rec.onerror = e => { if (SR_FATAL.includes(e.error)) { stopped = true; onText(base, '', e.error); } };
    rec.onend = () => {                               // recognisers stop after silence; keep going until the timer ends
      base = (base + ' ' + lastFin).trim(); lastFin = '';
      if (!stopped && restarts < 60) { restarts++; try { start(); } catch (e) { /* ignore */ } }
    };
    try { rec.start(); } catch (e) { stopped = true; onText(base, '', 'service-not-allowed'); }
  };
  if (TTS) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  micMode(true);
  start();
  return () => { stopped = true; micMode(false); try { rec && rec.stop(); } catch (e) { /* ignore */ } return (base + ' ' + lastFin).trim(); };
}
async function startRecording() {
  if (TTS) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  micMode(true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { micMode(false); throw e; }
  const mr = new MediaRecorder(stream), chunks = [];
  mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const done = new Promise(res => { mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); micMode(false); res(new Blob(chunks, { type: mr.mimeType || 'audio/mp4' })); }; });
  mr.start();
  const stop = () => { if (mr.state !== 'inactive') mr.stop(); return done; };
  SPK.stop = stop;
  return { stop };
}
function audioPlayer(blob) {
  const url = URL.createObjectURL(blob);
  SPK.urls.push(url);
  return h('audio', { controls: true, src: url, style: 'width:100%;margin:8px 0' });
}

// ----- one spoken item, in whichever mode the device supports ------------------
// o: { kicker, prompt, model, idea, evaluate(alts) -> {ok, title, detail}, onDone(ok) }
function speakStep(o) {
  const box = h('div', { class: 'ex' });
  const status = h('div', { class: 'hint', style: 'text-align:center;min-height:22px' });
  const out = h('div');
  const mic = h('button', { class: 'mic', type: 'button', 'aria-label': 'Speak' }, '🎤');
  let finished = false, busy = false, rec = null;
  const finish = ok => { if (finished) return; finished = true; spkStopAll(); o.onDone(ok); };

  const selfRate = () => h('div', { class: 'row', style: 'margin-top:8px' },
    h('button', { class: 'btn good grow', type: 'button', onclick: () => finish(true) }, 'Sounded right'),
    h('button', { class: 'btn grow', type: 'button', onclick: () => finish(false) }, 'Practise again later'));

  function setIdle() {
    const m = speakMode();
    mic.classList.remove('live', 'rec'); mic.textContent = '🎤'; mic.style.display = m === 'self' ? 'none' : '';
    status.textContent = m === 'auto' ? 'Tap the mic and speak' : m === 'record' ? 'Tap to record yourself' : 'Say it aloud — twice is better — then rate yourself';
    if (m === 'self' && !out.childNodes.length) out.replaceChildren(selfRate());
  }
  async function onMic() {
    if (finished) return;
    if (busy) { if (SPK.stop) SPK.stop(); return; }                 // second tap = I'm done talking
    const m = speakMode();
    if (m === 'auto') {
      busy = true; mic.classList.add('live'); status.textContent = 'Listening… speak now';
      try {
        const alts = await listenOnce();
        const r = o.evaluate(alts);
        out.replaceChildren(
          h('div', { class: 'fb ' + (r.ok ? 'good' : r.close ? 'warn' : 'bad') }, h('b', null, r.title), r.msg ? h('div', null, r.msg) : null),
          r.detail || null,
          h('div', { class: 'row', style: 'margin-top:8px' },
            h('button', { class: 'btn grow', type: 'button', onclick: () => { out.replaceChildren(); setIdle(); } }, 'Try again'),
            h('button', { class: 'btn primary grow', type: 'button', onclick: () => finish(r.ok) }, 'Next')));
        status.textContent = '';
      } catch (err) {
        if (SR_FATAL.includes(err)) { srBroke(err); out.replaceChildren(); }
        else status.textContent = 'I didn’t catch that — tap and try again.';
      } finally { busy = false; mic.classList.remove('live'); if (!out.childNodes.length) setIdle(); }
      return;
    }
    if (m === 'record') {
      if (!rec) {
        try { rec = await startRecording(); }
        catch (e) { status.textContent = 'Microphone access was refused. Allow it in the browser settings, or rate yourself.'; out.replaceChildren(selfRate()); return; }
        mic.classList.add('rec'); mic.textContent = '■'; status.textContent = 'Recording… tap to stop';
        return;
      }
      const blob = await rec.stop(); rec = null;
      mic.classList.remove('rec'); mic.textContent = '🎤'; status.textContent = 'Listen back and compare with the model';
      out.replaceChildren(audioPlayer(blob), o.model && TTS ? h('div', { class: 'row', style: 'justify-content:center' }, speakBtn(o.model), h('span', { class: 'muted small' }, 'Model')) : null, selfRate());
    }
  }
  mic.onclick = onMic;
  box.append(...[o.kicker && h('div', { class: 'kicker' }, o.kicker), o.prompt,
    o.model && TTS ? h('div', { class: 'row', style: 'justify-content:center;margin:6px 0' }, speakBtn(o.model), speakBtn(o.model, true), h('span', { class: 'muted small' }, 'Listen first')) : null,
    o.idea || null, mic, status, out].filter(Boolean));
  setIdle();
  return box;
}

function logSpeak() { const l = logToday(); l.speak = (l.speak || 0) + 1; save(); }

function runSpeakDrill(title, items, build) {
  if (!items.length) { toast('Add a few words first.'); return; }
  spkStopAll();
  const F = frame({ title, onClose: () => { spkStopAll(); F.close(); render(); } });
  let i = 0, good = 0;
  const again = [];
  const next = () => {
    spkStopAll(); F.body.replaceChildren(); F.foot.replaceChildren(); F.progress(i / items.length);
    if (i >= items.length) return summary();
    const it = items[i];
    F.body.append(build(it, ok => { if (ok) good++; else again.push(it); i++; logSpeak(); next(); }));
  };
  const summary = () => {
    F.progress(1);
    const label = x => (typeof x === 'string' ? x : x.word);
    put(F.body, h('h1', null, good + ' / ' + items.length),
      h('p', { class: 'sub' }, good === items.length ? 'All clear. Speaking it out loud is what makes words usable in a conversation.' : 'Good work. Say the ones below a few more times today — out loud, not in your head.'),
      again.length ? h('div', { class: 'card' }, h('b', null, 'Practise again'), h('ul', null, again.map(x => h('li', null, label(x))))) : null);
    put(F.foot, h('div', { class: 'row' },
      again.length ? h('button', { class: 'btn', type: 'button', onclick: () => { F.close(); runSpeakDrill(title, again.slice(), build); } }, 'Repeat these') : null,
      h('button', { class: 'btn primary', type: 'button', onclick: () => { F.close(); render(); } }, 'Done')));
  };
  next();
}

// ----- the four drills ---------------------------------------------------------
function weakFirst(n) {
  const live = WORDS();
  const studied = weakest();
  const pool = studied.length >= n ? studied.slice(0, n) : [...studied, ...shuffle(live.filter(w => w.reps === 0))].slice(0, n);
  return shuffle(pool);
}

function drillPronounce() {
  runSpeakDrill('Pronounce', weakFirst(10), (w, done) => speakStep({
    kicker: 'Say the word',
    prompt: h('div', null, h('div', { class: 'prompt word' }, w.word), w.ipa ? h('div', { class: 'muted' }, w.ipa) : null, h('div', { class: 'small muted', style: 'margin-top:4px' }, clip(w.def, 110))),
    model: w.word,
    evaluate: alts => {
      const ok = heardWord(alts, w);
      return { ok, title: ok ? 'Clear — it understood you' : 'Not recognised', msg: ok ? '' : 'Listen to the slow version, then try again.', detail: h('div', { class: 'small muted' }, 'Heard: “' + alts[0] + '”') };
    },
    onDone: done
  }));
}

function drillShadow() {
  const own = shuffle(WORDS().flatMap(w => w.examples || []).filter(s => s.length >= 25 && s.length <= 140));
  const items = [...new Set([...own.slice(0, 5), ...shuffle(SHADOW)])].slice(0, 8);
  runSpeakDrill('Shadowing', items, (s, done) => speakStep({
    kicker: 'Listen, then repeat',
    prompt: h('div', null, h('div', { class: 'prompt', style: 'font-size:19px' }, s), h('div', { class: 'small muted' }, 'Copy the rhythm and where the stress falls, not just the words.')),
    model: s,
    evaluate: alts => {
      const r = shadowScore(s, alts), pct = Math.round(r.score * 100);
      return {
        ok: r.score >= 0.8, close: r.score >= 0.6,
        title: pct >= 90 ? 'Excellent — ' + pct + '%' : pct >= 80 ? 'Good — ' + pct + '%' : pct + '% recognised',
        msg: r.score < 0.8 ? 'The underlined words weren’t recognised. Listen to the slow version and try again.' : '',
        detail: h('div', null, markedSentence(s, r.hits), h('div', { class: 'small muted' }, 'Heard: “' + r.heard + '”'))
      };
    },
    onDone: done
  }));
}

function drillSentence() {
  runSpeakDrill('Use it', weakFirst(5), (w, done) => {
    const ex = (w.examples || [])[0];
    const idea = ex ? h('div', null) : null;
    if (idea) idea.append(h('button', { class: 'btn ghost', type: 'button', style: 'margin:4px 0', onclick: () => { idea.replaceChildren(h('div', { class: 'wc' }, h('ul', null, h('li', null, highlight(ex, w))))); } }, 'Need an idea? Show an example'));
    return speakStep({
      kicker: 'Say your own sentence',
      prompt: h('div', null, h('div', { class: 'prompt' }, 'Make a sentence with ', h('b', null, w.word)),
        h('div', { class: 'small muted' }, clip(w.def, 110)),
        w.pattern ? h('div', { class: 'small', style: 'margin-top:4px' }, h('b', null, 'Pattern: '), w.pattern) : null),
      model: null, idea,
      evaluate: alts => {
        const used = heardWord(alts, w), long = toks(alts[0]).length >= 4;
        return {
          ok: used && long, close: used,
          title: used && long ? 'You used it' : used ? 'Make it a full sentence' : 'I didn’t hear “' + w.word + '”',
          msg: used && long ? 'Now judge the grammar yourself — the recogniser only checks the words.' : '',
          detail: h('div', { class: 'wc' }, h('div', { class: 'meta' }, h('b', null, 'You said: '), '“' + alts[0] + '”'), ex ? h('div', { class: 'meta' }, h('b', null, 'Model: '), ex) : null)
        };
      },
      onDone: done
    });
  });
}

const PHRASES = {
  B1: ['First of all…', 'After that…', 'In the end…', 'What I like about it is…', 'The main thing is…'],
  B2: ['On the one hand… on the other hand…', 'The main reason is…', 'For example…', 'I see your point, but…', 'To sum up…'],
  C1: ['What it comes down to is…', 'Admittedly…', 'That said…', 'It could be argued that…', 'Not only… but also…']
};

function openTalk(p) {
  spkStopAll();
  const F = frame({ title: p.level + ' · Talk', onClose: () => { closed = true; spkStopAll(); F.close(); render(); } });
  let closed = false;
  let secs = S.settings.talkSecs || 60;
  const live = WORDS();
  const targets = shuffle(live.filter(w => w.reps > 0 && !isMastered(w))).concat(shuffle(live)).filter((w, i, a) => a.indexOf(w) === i).slice(0, 3);
  const lesson = p.g ? GRAMMAR.find(l => l.id === p.g) : null;

  const prep = () => {
    spkStopAll(); F.body.replaceChildren(); F.foot.replaceChildren(); F.progress(0);
    const lenChips = h('div', { class: 'chips' }, [60, 90, 120].map(n => h('span', { class: 'chip' + (n === secs ? ' on' : ''), onclick: () => { secs = n; S.settings.talkSecs = n; save(true); prep(); } }, n + ' s')));
    put(F.body,
      h('div', { class: 'kicker' }, 'Talk about'),
      h('div', { class: 'prompt' }, p.q),
      lesson ? h('div', { class: 'card', style: 'padding:12px' }, h('b', null, 'Grammar focus: '), lesson.title, p.gh ? h('div', { class: 'small muted' }, p.gh) : null) : null,
      targets.length ? h('div', null, h('div', { class: 'sugg-title' }, 'Try to use these words of yours'), h('div', { class: 'chips' }, targets.map(w => h('span', { class: 'chip' }, w.word)))) : null,
      h('div', null, h('div', { class: 'sugg-title' }, 'Useful phrases'), h('div', { class: 'small' }, PHRASES[p.level].join(' · '))),
      h('div', { class: 'sugg-title', style: 'margin-top:14px' }, 'How long'), lenChips,
      h('p', { class: 'small muted' }, 'Take 20 seconds to think, then talk without stopping. Mistakes are fine — keeping going is the skill.'));
    put(F.foot, h('button', { class: 'btn primary wide', type: 'button', onclick: talk }, speakMode() === 'self' ? 'Start the timer' : 'Start talking'));
  };

  async function talk() {
    F.body.replaceChildren(); F.foot.replaceChildren();
    const m = speakMode();
    const clock = h('div', { style: 'font-size:56px;font-weight:700;text-align:center;letter-spacing:-.03em;margin:10px 0' }, secs + '');
    const state = h('div', { class: 'hint', style: 'text-align:center' });
    const said = h('div', { class: 'wc', style: 'min-height:90px;font-size:16px' });
    put(F.body, h('div', { class: 'small muted' }, p.q), clock, state, m === 'auto' ? said : null);
    let stopFn = null, recorder = null, ended = false, transcript = '';
    const t0 = Date.now();
    if (m === 'auto') {
      state.textContent = 'Listening…';
      stopFn = transcribeLive((fin, interim, err) => {
        if (err) { srBroke(err); state.textContent = CAN_REC ? 'Automatic checking stopped — your talk so far is kept.' : 'Automatic checking stopped.'; return; }
        said.replaceChildren(document.createTextNode(fin + ' '), h('span', { class: 'muted' }, interim));
      });
      SPK.stop = () => { if (stopFn) transcript = stopFn(); stopFn = null; };
    } else if (m === 'record') {
      try { recorder = await startRecording(); state.textContent = '● Recording'; }
      catch (e) { state.textContent = 'Microphone refused — just talk, the timer still runs.'; }
    } else state.textContent = 'Talk now';
    const tick = setInterval(() => {
      if (closed) { clearInterval(tick); return; }
      const left = Math.max(0, secs - Math.floor((Date.now() - t0) / 1000));
      clock.textContent = left + '';
      F.progress(1 - left / secs);
      if (left <= 0) end();
    }, 250);
    const end = async () => {
      if (ended) return; ended = true; clearInterval(tick);
      let blob = null;
      if (stopFn) { transcript = stopFn(); stopFn = null; }
      if (recorder) { blob = await recorder.stop(); recorder = null; }
      SPK.stop = null;
      logSpeak();
      results(transcript, blob, Math.max(1, (Date.now() - t0) / 1000));
    };
    put(F.foot, h('button', { class: 'btn wide', type: 'button', onclick: end }, 'Stop'));
  }

  function results(text, blob, elapsed) {
    F.body.replaceChildren(); F.foot.replaceChildren(); F.progress(1);
    const n = toks(text).length, wpm = elapsed >= 15 ? Math.round(n / (elapsed / 60)) : null;   // pace means nothing for a few seconds
    const used = targets.map(w => ({ w, ok: text ? heardWord([text], w) : null }));
    const checks = ['I kept talking without long pauses', lesson ? 'I used the grammar focus (' + lesson.title.toLowerCase() + ')' : null, targets.length ? 'I used my target words' : null, 'I gave a reason or an example'].filter(Boolean);
    const pace = wpm < 90 ? 'on the slow side — fine while you’re building fluency' : wpm <= 165 ? 'a natural conversational pace' : 'fast — make sure every word stays clear';
    put(F.body,
      h('h1', null, 'Done'),
      text ? h('div', { class: 'stats' },
        [[n, 'words'], [wpm == null ? '–' : wpm, 'words / min'], [used.filter(x => x.ok).length + '/' + targets.length, 'target words'], [Math.round(elapsed) + 's', 'spoken']]
          .map(([a, b]) => h('div', { class: 'stat' }, h('b', null, a), h('span', null, b)))) : null,
      text && wpm != null ? h('p', { class: 'small muted' }, 'Your pace was ' + pace + '.') : null,
      text && targets.length ? h('div', { class: 'chips', style: 'margin-bottom:10px' }, used.map(x => h('span', { class: 'chip' + (x.ok ? ' on' : '') }, (x.ok ? '✓ ' : '✗ ') + x.w.word))) : null,
      text ? h('div', { class: 'wc' }, h('div', { class: 'meta' }, h('b', null, 'What the recogniser heard')), h('div', null, text)) : null,
      blob ? h('div', null, h('div', { class: 'sugg-title' }, 'Listen back'), audioPlayer(blob)) : null,
      !text && !blob ? h('p', { class: 'muted' }, 'Nothing was recorded on this device, so check yourself against the list below.') : null,
      h('div', { class: 'card' }, h('b', null, 'Quick self-check'), checks.map(c => h('label', { class: 'sw', style: 'cursor:pointer' }, h('span', null, c), h('input', { type: 'checkbox' })))),
      h('p', { class: 'small muted' }, 'Try the same prompt again tomorrow: the second attempt is where fluency shows.'));
    put(F.foot, h('div', { class: 'row' },
      h('button', { class: 'btn grow', type: 'button', onclick: prep }, 'Again'),
      h('button', { class: 'btn primary grow', type: 'button', onclick: () => { spkStopAll(); F.close(); render(); } }, 'Done')));
  }
  prep();
}

// ----- the tab -------------------------------------------------------------------
function viewSpeak() {
  const live = WORDS(), lg = S.log[ymd()] || {}, m = speakMode();
  const lv = UI.talkLevel || 'B2';
  const modeText = m === 'auto' ? 'On this device a speech recogniser checks you automatically. It tells you whether you were understood — it doesn’t grade your accent.'
    : m === 'record' ? 'On this device you record yourself and listen back against the model voice.'
    : 'This browser can’t use the microphone, so you say each item aloud and rate yourself.';
  const drill = (title, sub, fn, need) => h('div', { class: 'card', style: 'cursor:pointer' + (need ? ';opacity:.5' : ''), onclick: () => (need ? toast(need) : fn()) },
    h('div', { class: 'row sp' }, h('div', null, h('b', null, title), h('div', { class: 'small muted' }, sub)), h('span', { class: 'muted' }, '›')));
  const noWords = live.length ? '' : 'Add a few words first';
  return h('div', null, h('h1', null, 'Speaking'), h('p', { class: 'sub' }, (lg.speak || 0) + ' spoken today'),
    h('div', { class: 'card small muted' }, modeText,
      SR && CAN_REC ? h('label', { class: 'sw', style: 'margin-top:6px;color:var(--ink)' }, h('span', null, 'Record myself instead'),
        h('input', { type: 'checkbox', checked: S.settings.speakRecord ? true : null, onchange: e => { S.settings.speakRecord = e.target.checked; save(true); render(); } })) : null),
    h('h2', null, 'Drills'),
    drill('Pronounce your words', 'Your 10 weakest words, one at a time', drillPronounce, noWords),
    drill('Shadow sentences', 'Listen, then repeat with the same rhythm', drillShadow, ''),
    drill('Say it in a sentence', 'Use 5 of your words in sentences you make up', drillSentence, noWords),
    h('h2', null, 'Talk for a minute'),
    h('div', { class: 'chips', style: 'margin:0 0 10px' }, ['B1', 'B2', 'C1'].map(l => h('span', { class: 'chip' + (l === lv ? ' on' : ''), onclick: () => { UI.talkLevel = l; render(); } }, l))),
    PROMPTS.filter(p => p.level === lv).map(p => {
      const lesson = p.g ? GRAMMAR.find(l => l.id === p.g) : null;
      return h('div', { class: 'card', style: 'cursor:pointer', onclick: () => openTalk(p) },
        h('div', { class: 'row sp', style: 'flex-wrap:nowrap' }, h('div', { class: 'grow' }, h('div', null, p.q), lesson ? h('div', { class: 'small muted', style: 'margin-top:4px' }, 'Grammar: ' + lesson.title) : null), h('span', { class: 'muted' }, '›')));
    }));
}

// ----- content -----------------------------------------------------------------------
const SHADOW = [
  'Could you send me the updated version by the end of the day?',
  'I’m not sure I follow — could you give me an example?',
  'Let’s take a step back and look at the bigger picture.',
  'That’s a fair point, but I see it slightly differently.',
  'We should have the results by Thursday at the latest.',
  'If we’d known about the issue earlier, we could have fixed it sooner.',
  'Would it be possible to move the meeting to Friday morning?',
  'I’d rather we didn’t rush this decision.',
  'To be honest, I hadn’t thought about it that way.',
  'The weather was so bad that we decided to stay in.',
  'Not only is it cheaper, but it’s also much faster.',
  'What surprised me most was how quickly they agreed.',
  'Having read the report, I have a couple of questions.',
  'It’s worth considering the risks before we commit.',
  'She’s been working here for almost ten years.',
  'Can I just jump in here for a second?',
  'I’ll look into it and get back to you tomorrow.',
  'There’s no point in worrying about things we can’t control.',
  'As far as I know, nothing has been decided yet.',
  'Thanks for bearing with me while I sort this out.'
];

const PROMPTS = [
  { level: 'B1', q: 'Describe a typical weekday, from the moment you wake up until you go to bed.', g: 'psc', gh: 'Routines in the present simple; anything different this week in the present continuous.' },
  { level: 'B1', q: 'Talk about the last trip you took: where you went, who with, and what happened.', g: 'pst', gh: 'Past simple for the story; watch the irregular verbs.' },
  { level: 'B1', q: 'Describe your home town to someone who has never been there.', g: 'cmp', gh: 'Compare it with another place you know.' },
  { level: 'B1', q: 'What are your plans for next weekend, and what do you think the weather will be like?', g: 'fut', gh: 'going to for plans, will for predictions.' },
  { level: 'B1', q: 'Tell me about a hobby: how you got into it and how long you’ve been doing it.', g: 'pp', gh: 'Present perfect with for / since.' },
  { level: 'B1', q: 'Describe a person who has influenced you, and why.' },
  { level: 'B2', q: 'Explain a process you know well step by step, so that a newcomer could follow it.', g: 'pas', gh: 'Use the passive where the person doing it doesn’t matter.' },
  { level: 'B2', q: 'Should companies let everyone work from home? Give both sides, then your own view.' },
  { level: 'B2', q: 'Describe a problem you had at work or school and how it was solved.', g: 'rel', gh: 'Use relative clauses to add detail about people and things.' },
  { level: 'B2', q: 'If you were mayor of your city for a year, what would you change?', g: 'cond', gh: 'Second conditional: If I were…, I would…' },
  { level: 'B2', q: 'Explain to a non-technical friend why a password on its own is no longer enough.' },
  { level: 'B2', q: 'Give advice to someone starting their first job.', g: 'mod', gh: 'should, must, don’t have to, might want to…' },
  { level: 'B2', q: 'Talk about a skill you’d like to learn and what’s stopped you so far.' },
  { level: 'C1', q: 'Describe a decision that changed your life, and how things would be different now if you’d chosen otherwise.', g: 'mix', gh: 'If I hadn’t…, I wouldn’t be… now.' },
  { level: 'C1', q: 'Argue for or against: “AI will create more jobs than it destroys.”', g: 'inv', gh: 'Use at least one inversion: Not only…, Rarely…, Only when…' },
  { level: 'C1', q: 'Talk about something you wish were different, in your work or your life.', g: 'wish', gh: 'I wish…, If only…, It’s high time…' },
  { level: 'C1', q: 'Summarise a recent news story and how people reacted, without saying who said what.', g: 'rpas', gh: 'It is said that…, He is believed to have…' },
  { level: 'C1', q: 'Persuade a sceptical manager to approve a budget for something you believe in.', g: 'cleft', gh: 'What we need is…, It’s the cost of doing nothing that…' },
  { level: 'C1', q: 'Walk me through a demanding day, linking the events naturally.', g: 'part', gh: 'Having finished…, Not knowing…, Faced with…' },
  { level: 'C1', q: 'What makes a good leader? Support your view with a concrete example.' }
];
