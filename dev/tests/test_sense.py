import asyncio, subprocess, time
from playwright.async_api import async_playwright
def out(n, ok, info=''): print(('PASS ' if ok else 'FAIL ') + n + (f'  [{info}]' if info != '' else ''))
D=lambda d,e='':{"definition":d,"example":e}
DICT={'fret':[D('To make rough, to agitate or disturb; to cause to ripple.','to fret the surface of water'),D('To be anxious or worried about something.','She frets about her exams every year.'),D('To press down the string behind a fret.','to fret a guitar')],
      'candid':[D('Honest and direct in what you say.','He gave a candid answer to the board.')]}
async def api(r):
    u=r.request.url; J=lambda b:r.fulfill(json=b,headers={'access-control-allow-origin':'*'})
    if 'dictionaryapi' in u:
        w=u.rsplit('/',1)[-1]; return await J([{"word":w,"meanings":[{"partOfSpeech":"verb","definitions":DICT[w]}]}]) if w in DICT else await r.fulfill(status=404,body='{}',headers={'access-control-allow-origin':'*'})
    if 'mymemory' in u: return await J({"responseData":{"translatedText":"rozčuľovať sa"},"matches":[]})
    return await J([] if 'datamuse' in u else {})
async def main():
    srv=subprocess.Popen(['python3','-m','http.server','8971','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); errs=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); c=await b.new_context(viewport={'width':390,'height':844},color_scheme='dark')
        for g in ('dictionaryapi.dev','wiktionary.org','mymemory','datamuse','wikipedia.org'): await c.route(f'**{g}**',api)
        pg=await c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); await pg.goto('http://localhost:8971/'); await pg.wait_for_selector('h1')
        out('phrases are not sentences', await pg.evaluate("['to fret a guitar','to fret the surface of water','come under scrutiny','She frets about her exams.','we depend on the mailman to come'].map(s=>+fullSentence(s)).join('')")=='00011')
        r=await pg.evaluate("autoWord({word:'fret',sk:[]}).then(x=>[x.w.def,x.w.examples])"); out('new word: meaning with a real sentence, one sense only', 'anxious' in r[0] and r[1]==['She frets about her exams every year.'], r)
        # his exact case
        await pg.evaluate("""()=>{S.words=[newWord({word:'fret',pos:'verb',def:'To make rough, to agitate or disturb; to cause to ripple.',sk:['rozčuľovať sa'],examples:['to fret the surface of water','to fret a guitar','I always fret before flying.'],reps:6,stage:1,lapses:4,due:1}),
          newWord({word:'candid',def:'Honest and direct in what you say.',sk:['úprimný'],examples:['He gave a candid answer to the board.'],reps:3,stage:2,due:9e12}),...['aptitude','stagger','tedious'].map(x=>newWord({word:x,def:'about '+x,reps:2,stage:2,due:9e12}))];save(true);render()}""")
        s=await pg.evaluate("[...new Set(Array.from({length:60},()=>{const c=clozeFor(WORDS()[0]);return c&&c.sentence}))]"); out('the guitar phrase is never asked', s==['I always fret before flying.'], s)
        await pg.evaluate("window._p=pickType;pickType=()=>'clozeMc';0"); await pg.click('.hero >> text=Start'); t=await pg.inner_text('.fbody'); out('gap question says which meaning', 'Slovak: rozčuľovať sa' in t); await pg.screenshot(path='shots/q1.png')
        await pg.evaluate("[...document.querySelectorAll('.fbody .opt')].find(o=>!o.innerText.includes('fret')).click()"); await pg.wait_for_timeout(400); await pg.screenshot(path='shots/q2.png')
        await pg.click('text=Wrong meaning'); await pg.wait_for_timeout(500); await pg.screenshot(path='shots/q3.png'); await pg.locator('.pickable',has_text='anxious').click(); await pg.click('.sheet >> text=Save changes'); await pg.wait_for_timeout(200)
        t=await pg.inner_text('.fbody'); out('meaning changed mid-session, card updates', 'anxious' in t and await pg.locator('.sheet').count()==0 and await pg.locator('.full').count()==1)
        r=await pg.evaluate("[WORDS()[0].examples,WORDS()[0].reps,WORDS()[0].sk]"); out('sentences follow the meaning, own one and progress kept', r[0]==['I always fret before flying.','She frets about her exams every year.'] and r[1]==6, r)
        await pg.click('.ffoot .btn.primary'); out('session goes on', await pg.locator('.fbody .kicker').count()==1); await pg.click('.ftop .x')
        # clean up old words
        await pg.evaluate("Object.assign(WORDS()[0],{def:'To make rough, to agitate or disturb; to cause to ripple.',examples:['to fret a guitar','I always fret before flying.']});save(true);UI.tab='more';render()"); await pg.click('text=Check examples'); await pg.click('text=Check my words'); await pg.wait_for_function("/checked,/.test(document.querySelector('.sheet').innerText)")
        t=await pg.inner_text('.sheet'); r=await pg.evaluate("WORDS().slice(0,2).map(w=>w.examples)"); out('check removes only the wrong-meaning sentence', '1 corrected' in t and r==[['I always fret before flying.','to fret the surface of water'],['He gave a candid answer to the board.']], r); await pg.screenshot(path='shots/q4.png')
        await pg.locator('.sheet .wrow').click(); await pg.wait_for_timeout(400); out('tap a corrected word to pick its meaning', await pg.locator('.pickable').count()==3)
        await b.close()
    srv.terminate(); print('ERRS',errs)
asyncio.run(main())
