import asyncio, json, sys, subprocess, time, re
from playwright.async_api import async_playwright

DICT = [{"word":"resilient","phonetic":"/rɪˈzɪliənt/","phonetics":[{"text":"/rɪˈzɪliənt/"}],"meanings":[{"partOfSpeech":"adjective","definitions":[{"definition":"Able to recover quickly after difficulties.","example":"The company proved resilient during the crisis."},{"definition":"Able to spring back into shape.","example":""}],"synonyms":["tough"]}]}]
def fam(): return [{"word":"resilience","score":1},{"word":"resiliency","score":1},{"word":"resilient","score":1},{"word":"resile","score":1}]

async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8785','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    errors=[]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await ctx.new_page()
        page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
        page.on('pageerror', lambda e: errors.append('PAGEERR '+str(e)))
        async def route(r):
            u=r.request.url
            if 'dictionaryapi.dev' in u: await r.fulfill(json=DICT, headers={'access-control-allow-origin':'*'})
            elif 'datamuse' in u:
                body = fam() if 'sp=' in u else [{"word":"highly","score":5},{"word":"the","score":4}] if 'rel_bgb' in u else [{"word":"to","score":3},{"word":"enough","score":2}] if 'rel_bga' in u else [{"word":"remarkably","score":1}]
                await r.fulfill(json=body, headers={'access-control-allow-origin':'*'})
            else: await r.continue_()
        await ctx.route('**/*', route)
        await page.goto('http://localhost:8785/')
        await page.wait_for_selector('h1')
        await page.screenshot(path='shots/01-empty.png')

        # ---- unit checks
        res = await page.evaluate("""() => ({
          a: findInSentence('Heavy use will deplete the battery quickly.','deplete',[]).match,
          b: findInSentence('The long drought depleted the water supply.','deplete',['depletion']).match,
          c: findInSentence('The proposal came under close scrutiny.','scrutiny',['scrutinize']).match,
          d: findInSentence('He is stopping now','stop',[]) && findInSentence('He is stopping now','stop',[]).match,
          e: findInSentence('Many studies exist','study',[]) ,
          f: checkText('depleted','depleted','deplete').ok, g: checkText('deplete','depleted','deplete'), h: checkText('deplet','deplete').close, i: checkText('xyz','deplete').ok,
          j: checkText('  Mitigate. ','mitigate').ok, k: lev('kitten','sitting'),
          l: findInSentence('She likes to give up quickly','give up',['gave up']) && findInSentence('She likes to give up quickly','give up',[]).match,
          m: findInSentence('They gave up early','give up',['gave up']).match,
          n: lettersHint('give up')
        })""")
        print('unit', json.dumps(res, ensure_ascii=False))

        # ---- samples + today
        await page.click('text=Try 6 sample words')
        await page.wait_for_selector('.hero .big')
        print('today todo:', await page.inner_text('.hero .big'))
        await page.screenshot(path='shots/02-today.png')

        # ---- session
        await page.click('.hero >> text=Start')
        await page.wait_for_selector('.full')
        await page.screenshot(path='shots/03-meet.png')
        types=set(); steps=0
        while steps<80:
            steps+=1
            await page.wait_for_timeout(120)
            foot = await page.inner_text('.ffoot')
            body = await page.inner_text('.fbody')
            if 'Session complete' in body: break
            # meet card
            if 'Got it' in foot:
                await page.click('text=Got it — test me'); continue
            if await page.locator('.fbody .opt').count():
                if await page.locator('.fbody .fb').count()==0:
                    # try to be correct: pick option using page knowledge
                    idx = await page.evaluate("""() => { const opts=[...document.querySelectorAll('.fbody .opt')].map(o=>o.innerText.replace(/^\\d\\n?/,'').trim()); const promptText=document.querySelector('.fbody .prompt').innerText; 
                       for(const w of S.words){ const wd=w.word; if(promptText.includes(wd)){ const i=opts.findIndex(o=>o.includes(w.def.slice(0,40))); if(i>=0) return i; }
                         if(promptText.includes(w.def.slice(0,30))){ const i=opts.findIndex(o=>o===wd); if(i>=0) return i; } }
                       // cloze: find word whose example matches the sentence
                       for(const w of S.words){ for(const e of w.examples){ const f=findInSentence(e,w.word,w.forms); if(f && promptText.replace(/\\s+/g,' ').startsWith(f.before.trim().slice(0,20))){ const i=opts.findIndex(o=>o.toLowerCase()===f.match.toLowerCase()); if(i>=0) return i; } } }
                       return 0; }""")
                    await page.locator('.fbody .opt').nth(idx).click(); continue
            if await page.locator('.fbody input.inp').count() and await page.locator('.fbody .fb').count()==0:
                ans = await page.evaluate("""() => { const t=document.querySelector('.fbody .prompt')?.innerText||document.querySelector('.fbody').innerText;
                   for(const w of S.words){ if(t.includes(w.def.slice(0,30))) return w.word; }
                   for(const w of S.words){ for(const e of w.examples){ const f=findInSentence(e,w.word,w.forms); if(f && t.replace(/\\s+/g,' ').startsWith(f.before.trim().slice(0,20))) return f.match; } }
                   // dictation / colloc: take word with lastType
                   const cur=S.words.filter(w=>w.lastType==='dictation'); if(document.querySelector('.fbody').innerText.includes('Dictation')&&cur.length) return cur[0].word;
                   for(const w of S.words){ for(const c of w.colls){ const f=findInSentence(c,w.word,w.forms); if(f && t.replace(/\\s+/g,' ').startsWith(f.before.trim().slice(0,6))) return f.match; } }
                   return 'zzz'; }""")
                await page.fill('.fbody input.inp', ans); await page.keyboard.press('Enter'); continue
            if await page.locator('.fbody textarea').count() and await page.locator('.fbody .fb').count()==0:
                await page.fill('.fbody textarea','This is my own sentence.'); await page.click('text=Check'); await page.click('text=Natural and correct'); continue
            if 'Continue' in foot:
                if steps in (4,9): await page.screenshot(path=f'shots/04-feedback-{steps}.png')
                await page.click('.ffoot .btn'); continue
        state = await page.evaluate("S.words.map(w=>({w:w.word,stage:w.stage,reps:w.reps,lapses:w.lapses,due:new Date(w.due).toDateString(),t:w.lastType}))")
        print('after session', json.dumps(state))
        await page.screenshot(path='shots/05-summary.png')
        await page.locator('.ffoot button', has_text='Done').click()
        await page.wait_for_selector('h1')
        await page.screenshot(path='shots/06-today-after.png')

        # ---- add word with mocked lookup
        await page.click('.fab'); await page.fill('.sheet input.inp.big','resilient'); await page.keyboard.press('Enter')
        await page.wait_for_selector('text=Found it')
        await page.click('text=Able to recover quickly')
        await page.click('.sheet .chip.sugg >> text=resilience')
        await page.screenshot(path='shots/07-add.png')
        await page.click('text=Add word')
        await page.wait_for_timeout(300)
        print('words now', await page.evaluate("S.words.length"), await page.evaluate("JSON.stringify(S.words.at(-1))"))

        # ---- words tab, grammar, settings
        await page.click('.tabbar >> text=Words'); await page.wait_for_selector('.wrow'); await page.screenshot(path='shots/08-words.png')
        await page.click('.tabbar >> text=Grammar'); await page.wait_for_selector('.card'); await page.screenshot(path='shots/09-grammar.png')
        await page.click('text=Present perfect vs past simple'); await page.wait_for_selector('.lesson'); await page.screenshot(path='shots/10-lesson.png')
        await page.click('text=Practice (5 questions)')
        for i in range(5):
            await page.wait_for_selector('.fbody .opt'); await page.locator('.fbody .opt').first.click(); await page.wait_for_selector('.ffoot .btn'); 
            if i==0: await page.screenshot(path='shots/11-quiz.png')
            await page.click('.ffoot .btn')
        await page.wait_for_selector('text=/ 5'); await page.screenshot(path='shots/12-result.png')
        print('grammar', await page.evaluate("JSON.stringify(S.grammar)"))
        await page.locator('.ffoot button', has_text='Done').click()
        await page.click('.tabbar >> text=Settings'); await page.wait_for_selector('text=Backup'); await page.screenshot(path='shots/13-settings.png')

        # ---- persistence
        await page.reload(); await page.wait_for_selector('h1')
        print('persisted words', await page.evaluate("S.words.length"))
        # sw
        await page.wait_for_timeout(800)
        print('sw', await page.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r)"))
        # iPad dark
        ctx2 = await b.new_context(viewport={'width':820,'height':1180}, color_scheme='dark', device_scale_factor=1)
        pg2 = await ctx2.new_page(); await pg2.goto('http://localhost:8785/'); await pg2.click('text=Try 6 sample words'); await pg2.wait_for_selector('.hero .big'); await pg2.screenshot(path='shots/14-ipad-dark.png')
        await b.close()
    srv.terminate()
    print('ERRORS', errors)
asyncio.run(main())
