import asyncio, subprocess, time, sys
from playwright.async_api import async_playwright
FAKE = """
(() => {
  const log = []; window.__tts = log;
  const synth = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null, _drop: false,
    getVoices() { return []; },
    cancel() {
      if (this.speaking || this.pending) {           // Safari: a speak() in the same task as a real cancel() is lost
        this._drop = true; setTimeout(() => { this._drop = false; }, 0);
      }
      clearTimeout(this._t); this.speaking = false; this.pending = false;
    },
    speak(u) {
      if (this._drop) { log.push('DROPPED ' + u.text); return; }
      if (u.text.trim()) log.push('spoke ' + u.text);
      this.speaking = true;
      setTimeout(() => u.onstart && u.onstart(), 5);
      this._t = setTimeout(() => { this.speaking = false; u.onend && u.onend(); }, 700);   // a word takes ~0.7 s
    },
    resume() {}, pause() {}
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
})();
"""
async def run(dist, port):
    srv = subprocess.Popen(['python3','-m','http.server',str(port),'-d',dist],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}); await ctx.add_init_script(FAKE)
        pg = await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{port}/'); await pg.wait_for_selector('h1')
        await pg.click('text=Try 6 sample words'); await pg.wait_for_selector('.hero .big')
        await pg.click('.hero >> text=Start'); await pg.wait_for_selector('.full')
        # 1) meet-the-word card: the word plays automatically, then you tap the speaker
        await pg.wait_for_timeout(150)
        await pg.click('.fbody .spk')
        await pg.wait_for_timeout(300)
        # 2) idle tap: wait until silent, tap again
        await pg.wait_for_timeout(900); await pg.click('.fbody .spk'); await pg.wait_for_timeout(300)
        # 3) dictation exercise: auto-play, then the user taps the slow (turtle) button
        await pg.evaluate("""(()=>{const w=S.words[0];w.stage=2;w.reps=2;w.lastType='';})()""")
        await pg.click('.ftop .x'); await pg.wait_for_selector('h1')
        await pg.evaluate("""(()=>{ const w=WORDS()[0]; const F=frame({title:'t',onClose:()=>F.close()}); const ex=(function(){ const orig=pickType; return makeExerciseFixed(w); })(); })""") if False else None
        await pg.evaluate("""(()=>{ const w=WORDS()[0]; const F=frame({title:'t',onClose:()=>F.close()});
                                    const item={w, kind:'review', need:1, progress:0, missed:false, hard:false, met:true};
                                    window.pickType = () => 'dictation';
                                    F.body.append(makeExercise(item, ()=>{}).node); })()""")
        await pg.wait_for_timeout(150)
        await pg.locator('.fbody .spk').nth(1).click()
        await pg.wait_for_timeout(400)
        log = await pg.evaluate("window.__tts")
        toast = await pg.locator('.toast').all_inner_texts()
        await b.close()
    srv.terminate()
    return log, errs, toast
async def main():
    for label, dist, port in [('OLD build', '/tmp/dist_old', 8831), ('NEW build', 'dist', 8833)]:
        log, errs, toast = await run(dist, port)
        dropped = [x for x in log if x.startswith('DROPPED')]
        print(f'{label}: {len(log)-len(dropped)} played, {len(dropped)} dropped')
        for x in log: print('   ', x)
        if errs: print('    ERRS', errs)
        if any('No sound' in t for t in toast): print('    (warning toast shown)')
asyncio.run(main())
