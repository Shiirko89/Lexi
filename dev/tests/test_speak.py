import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
FAKE_SR = """
class FakeSR {
  start(){ const s=this; setTimeout(()=>{
    if (window.__srError){ s.onerror && s.onerror({error: window.__srError}); s.onend && s.onend(); return; }
    if (s.continuous){ const r=Object.assign([{transcript: window.__say||''}],{isFinal:true}); s.onresult && s.onresult({results:[r],resultIndex:0}); s._live=true; }
    else { const r=Object.assign((window.__alts||[window.__say||'']).map(t=>({transcript:t})),{isFinal:true}); s.onresult && s.onresult({results:[r],resultIndex:0}); s.onend && s.onend(); }
  },60); }
  stop(){ if(this._live){ this._live=false; this.onend && this.onend(); } }
}
window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
"""
NO_SR = "delete window.SpeechRecognition; delete window.webkitSpeechRecognition; window.SpeechRecognition=undefined; window.webkitSpeechRecognition=undefined;"
NO_MIC = NO_SR + " Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true});"
async def page(b, init, errs, tag):
    ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, permissions=['microphone'])
    await ctx.add_init_script(init)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(tag+' PAGEERR '+str(e)))
    pg.on('console', lambda m: errs.append(tag+' '+m.text) if m.type=='error' else None)
    await pg.goto('http://localhost:8817/'); await pg.wait_for_selector('h1')
    await pg.click('text=Try 6 sample words'); await pg.wait_for_selector('.hero')
    await pg.click('.tabbar >> text=Speak'); await pg.wait_for_selector('text=Drills')
    return pg
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8817','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    errs=[]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        # ---------- AUTO ----------
        A = await page(b, FAKE_SR, errs, 'AUTO')
        print('AUTO mode:', await A.evaluate("speakMode()"), '| tabs:', await A.evaluate("[...document.querySelectorAll('.tabbar button')].map(b=>b.textContent)"))
        await A.screenshot(path='shots/speak-tab.png', full_page=True)
        await A.click('text=Pronounce your words')
        results=[]
        for i in range(10):
            if not await A.locator('.fbody .prompt.word').count(): break
            word = (await A.inner_text('.fbody .prompt.word')).strip()
            await A.evaluate(f"window.__alts=null; window.__say={json.dumps(word if i!=2 else 'banana')}")
            await A.click('.fbody .mic'); await A.wait_for_selector('.fbody .fb', timeout=5000)
            results.append((await A.inner_text('.fbody .fb b')).strip())
            if i==0: await A.screenshot(path='shots/speak-pronounce.png')
            await A.locator('.fbody button', has_text='Next').click(); await A.wait_for_timeout(80)
        print('pronounce feedback:', results[:3], '…', '| summary:', (await A.inner_text('.fbody h1')).strip())
        await A.locator('.ffoot button', has_text='Done').click(); await A.wait_for_timeout(100)
        # shadowing with one word wrong + British/American spelling + number
        await A.click('text=Shadow sentences')
        s = (await A.inner_text('.fbody .prompt')).strip()
        words = s.split(); words[1] = 'xyzzy'
        await A.evaluate(f"window.__alts=[{json.dumps(' '.join(words))}]")
        await A.click('.fbody .mic'); await A.wait_for_selector('.fbody .fb')
        print('shadow:', (await A.inner_text('.fbody .fb b')).strip(), '| missed words marked:', await A.locator('.fbody .tok.miss').count())
        await A.screenshot(path='shots/speak-shadow.png')
        await A.click('.ftop .x'); await A.wait_for_timeout(100)
        print('scoring unit:', await A.evaluate("""JSON.stringify({
          colour: shadowScore('The colour of the sky', ['the color of the sky']).score,
          ten: shadowScore('She has worked here for ten years.', ['she has worked here for 10 years']).score,
          apos: shadowScore('I’d rather we didn’t rush this.', ["I'd rather we didn't rush this"]).score,
          heardForm: heardWord(['they depleted the budget fast'], {word:'deplete', forms:['depleted']}),
          heardNear: heardWord(['we need to mitigat this'], {word:'mitigate', forms:[]}),
          notHeard: heardWord(['we need to move on'], {word:'mitigate', forms:[]})})"""))
        # own sentence
        await A.click('text=Say it in a sentence')
        w = await A.evaluate("document.querySelector('.fbody .prompt b').textContent")
        await A.evaluate(f"window.__alts=['I think we should {w} it soon']")
        await A.click('.fbody .mic'); await A.wait_for_selector('.fbody .fb')
        print('sentence:', (await A.inner_text('.fbody .fb b')).strip())
        await A.click('.ftop .x'); await A.wait_for_timeout(100)
        # talk
        await A.click('.chips >> text=C1'); await A.wait_for_timeout(100)
        print('C1 prompts:', await A.locator('#app .card >> text=Grammar:').count())
        await A.locator('#app .card').filter(has_text='mixed').first.click() if False else await A.locator('#app .card', has_text='decision that changed').click()
        tw = await A.evaluate("[...document.querySelectorAll('.fbody .chip')].filter(c=>!/ s$/.test(c.textContent)).map(c=>c.textContent)")
        print('talk prep: focus card =', await A.locator('.fbody >> text=Grammar focus').count(), '| target words =', tw)
        await A.screenshot(path='shots/speak-talk-prep.png')
        await A.evaluate(f"window.__say={json.dumps('If I had not moved to Bratislava I would not be working in security now and honestly ' + (tw[0] if tw else '') + ' was the key ' + (tw[1] if len(tw)>1 else ''))}")
        await A.locator('.ffoot button').click(); await A.wait_for_timeout(1500)
        print('live transcript shown:', len((await A.inner_text('.fbody .wc')).strip())>10)
        await A.locator('.ffoot button', has_text='Stop').click(); await A.wait_for_selector('text=Quick self-check')
        print('talk results:', (await A.inner_text('.fbody .stats')).replace('\n',' '), '| target chips:', await A.evaluate("[...document.querySelectorAll('.fbody .chips .chip')].map(c=>c.textContent)"))
        await A.screenshot(path='shots/speak-talk-result.png', full_page=True)
        await A.locator('.ffoot button', has_text='Done').click(); await A.wait_for_timeout(100)
        print('spoken today:', await A.inner_text('#app .sub'), '| streak counts speaking:', await A.evaluate("streak()"))
        # fatal SR error -> falls back to recording
        await A.evaluate("window.__srError='service-not-allowed'")
        await A.click('text=Pronounce your words'); await A.click('.fbody .mic'); await A.wait_for_timeout(400)
        print('fallback after SR error:', await A.evaluate("speakMode()"), '|', (await A.inner_text('.fbody .hint')).strip())
        await A.click('.ftop .x')
        # ---------- RECORD ----------
        R = await page(b, NO_SR, errs, 'REC')
        print('RECORD mode:', await R.evaluate("speakMode()"))
        await R.click('text=Pronounce your words')
        await R.click('.fbody .mic'); await R.wait_for_timeout(900)
        print('recording state:', (await R.inner_text('.fbody .hint')).strip())
        await R.click('.fbody .mic'); await R.wait_for_selector('.fbody audio', timeout=5000)
        print('playback + self-rate:', await R.locator('.fbody audio').count(), await R.locator('text=Sounded right').count())
        await R.screenshot(path='shots/speak-record.png')
        await R.click('text=Sounded right'); await R.wait_for_timeout(100)
        print('advanced to item 2:', await R.locator('.fbody .prompt.word').count()==1)
        await R.click('.ftop .x')
        # ---------- SELF ----------
        Sg = await page(b, NO_MIC, errs, 'SELF')
        print('SELF mode:', await Sg.evaluate("speakMode()"))
        await Sg.click('text=Shadow sentences')
        print('mic hidden:', await Sg.evaluate("getComputedStyle(document.querySelector('.fbody .mic')).display")=='none', '| self-rate:', await Sg.locator('text=Sounded right').count())
        await b.close()
    srv.terminate()
    print('ERRS', [e for e in errs if 'TUNNEL' not in e][:6])
asyncio.run(main())
