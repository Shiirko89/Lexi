import asyncio, json, subprocess, time, random
from playwright.async_api import async_playwright
SOLVE = """() => { const body=document.querySelector('.fbody'); const t=(document.querySelector('.fbody .prompt')||body).innerText.replace(/\\s+/g,' ');
  const kick=(document.querySelector('.fbody .kicker')||{}).innerText||'';
  const norm1=s=>s.replace(/\\s+/g,' ').trim();
  for(const w of S.words){ if(kick==='RECALL THE WORD' && t.includes(w.def.slice(0,30))) return w.word; }
  if(kick==='DICTATION'){ return S.words.find(w=>w.lastType==='dictation'&&w._d)?.word || S.words.filter(w=>w.lastType==='dictation').map(w=>w.word)[0]; }
  for(const w of S.words){ for(const e of w.examples){ const f=findInSentence(e,w.word,w.forms); if(f && t.startsWith(norm1(f.before).slice(0,18))) return f.match; } }
  for(const w of S.words){ for(const c of w.colls){ const f=findInSentence(c,w.word,w.forms); if(f && t.startsWith(norm1(f.before).slice(0,5)) && t.includes(norm1(f.after).trim().slice(0,3))) return f.match; } }
  return 'zzz'; }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8786','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    errors=[]; kinds={}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2)
        page = await ctx.new_page()
        page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
        page.on('pageerror', lambda e: errors.append('PAGEERR '+str(e)))
        await page.goto('http://localhost:8786/'); await page.wait_for_selector('h1')
        await page.evaluate("""() => { SAMPLES.forEach((s,i)=>{ const w=newWord(s); w.stage=[2,3,4,5,6,7][i]; w.reps=3; w.due=Date.now()-1000; S.words.push(w); }); S.settings.sessionSize=30; save(); render(); }""")
        shots=set()
        for rnd in range(4):
            await page.evaluate("S.words.forEach(w=>{ w.due=Date.now()-1000; w.reps=Math.max(w.reps,3); }); render()")
            await page.click('.hero >> text=Start'); await page.wait_for_selector('.full')
            steps=0
            while steps<120:
                steps+=1; await page.wait_for_timeout(80)
                body = await page.inner_text('.fbody'); foot = await page.inner_text('.ffoot')
                if 'Session complete' in body: break
                kick = (await page.locator('.fbody .kicker').first.inner_text()) if await page.locator('.fbody .kicker').count() else ''
                answered = await page.locator('.fbody .fb').count()>0
                if not answered:
                    kinds[kick]=kinds.get(kick,0)+1
                    if kick not in shots and kick: shots.add(kick); await page.screenshot(path=f'shots/ex-{kick.lower().replace(" ","-")}.png')
                if 'Got it' in foot: await page.click('.ffoot .btn'); continue
                if answered: await page.click('.ffoot .btn.primary'); continue
                if await page.locator('.mic').count(): await page.locator('.ffoot, .fbody').locator('button', has_text='speak now').click(); continue
                if await page.locator('.fbody textarea').count():
                    await page.fill('.fbody textarea','They tried to mitigate the problem quickly.'); await page.click('.fbody >> text=Check'); await page.click('text=Natural and correct'); continue
                n = await page.locator('.fbody .opt').count()
                if n:
                    await page.locator('.fbody .opt').nth(random.randint(0, n-1)).click(); continue
                if await page.locator('.fbody input.inp').count():
                    ans = await page.evaluate(SOLVE)
                    if rnd==0 and random.random()<.3: ans='qqqq'
                    await page.fill('.fbody input.inp', ans or 'x'); await page.keyboard.press('Enter'); continue
            if rnd==0: await page.screenshot(path='shots/ex-summary-misses.png')
            await page.locator('.ffoot button', has_text='Done').click(); await page.wait_for_selector('h1')
        print('kinds', kinds)
        print(json.dumps(await page.evaluate("S.words.map(w=>[w.word,w.stage,w.reps,w.lapses])")))
        await b.close()
    srv.terminate(); print('ERRORS', errors)
asyncio.run(main())
