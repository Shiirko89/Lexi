import asyncio, subprocess, time, json, pathlib, shutil
from playwright.async_api import async_playwright
exec(open('test_speak.py').read().split('NO_SR =')[0].split('from playwright.async_api import async_playwright')[1])
def out(n, ok, info=''): print(('PASS ' if ok else 'FAIL ') + n + (f'  [{info}]' if info != '' else ''))
DEFS = {'reluctant': ('adjective','Not wanting to take some action; unwilling.','She was reluctant to go home early.'), 'loiter': ('verb','To stand about without any aim or purpose.','They loiter outside the shop all day.'),
        'loitered': ('verb','simple past and past participle of loiter',''), 'interested': ('adjective','Having or showing interest in something.','I am interested in old maps.'), 'scrutiny': ('noun','Intense study of someone or something.','The plan came under close scrutiny.')}
async def api(route):
    u = route.request.url; J = lambda b: route.fulfill(json=b, headers={'access-control-allow-origin': '*'})
    if 'dictionaryapi' in u:
        w = u.rsplit('/', 1)[-1]
        if w not in DEFS: return await route.fulfill(status=404, headers={'access-control-allow-origin': '*'}, body='{}')
        p, d, e = DEFS[w]; return await J([{"word": w, "phonetic": "/x/", "meanings": [{"partOfSpeech": p, "definitions": [{"definition": d, "example": e}], "synonyms": ["unwilling"] if w == 'reluctant' else []}]}])
    if 'mymemory' in u: return await J({"responseData": {"translatedText": "preklad"}, "matches": []})
    if 'datamuse' in u: return await J([])
    return await J({})
async def main():
    shutil.rmtree('/tmp/srv2', ignore_errors=True); shutil.copytree('dist', '/tmp/srv2')
    srv = subprocess.Popen(['python3','-m','http.server','8851','-d','/tmp/srv2'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, permissions=['microphone'])
        await ctx.add_init_script(FAKE_SR + "Object.defineProperty(navigator,'audioSession',{value:{_t:'auto',log:[],get type(){return this._t},set type(v){this._t=v;this.log.push(v)}}});")
        for g in ('dictionaryapi.dev','wiktionary.org','mymemory','datamuse','wikipedia.org'): await ctx.route(f'**{g}**', api)
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8851/'); await pg.wait_for_selector('h1')
        # add a word in one go, without pressing Look up
        await pg.click('.fab') if await pg.locator('.fab').count() else None
        await pg.fill('.sheet input.inp.big', 'scrutiny'); await pg.click('.sheet >> text=Add word'); await pg.wait_for_timeout(700)
        out('Add word looks the word up by itself', 'Intense' in await pg.input_value('.sheet textarea'))
        await pg.mouse.click(195, 5); out('tap beside the sheet keeps what you typed', await pg.locator('.sheet').count() == 1)
        await pg.click('.sheet >> text=Add word'); await pg.wait_for_timeout(200)
        # whole list
        await pg.click('.tabbar >> text=Words'); await pg.click('text=Add a list')
        await pg.fill('.sheet textarea', '1. reluctant - neochotný, zdráhavý\nloitered\ninterested, scrutiny\nqwertyx')
        await pg.click('text=Look up and add'); await pg.wait_for_function("/not found/.test(document.querySelector('.sheet').innerText)")
        ws = await pg.evaluate("WORDS().map(w=>w.word+':'+w.sk.join('/'))")
        out('list added, base form used, translation kept', ws == ['scrutiny:preklad','reluctant:neochotný/zdráhavý','loiter:preklad','interested:preklad'], ws)
        out('unknown word left for you to fix', await pg.input_value('.sheet textarea') == 'qwertyx')
        await pg.screenshot(path='shots/r-list.png'); await pg.click('.sheet >> text=Close')
        # search
        await pg.click('#wsearch'); await pg.keyboard.type('neoch', delay=20)
        out('Slovak search, keyboard focus kept', await pg.locator('.wrow').count() == 1 and await pg.evaluate("document.activeElement.id") == 'wsearch')
        await pg.fill('#wsearch', ''); await pg.screenshot(path='shots/r-words.png')
        # synonym + overrule
        await pg.evaluate("window._pick=pickType; UI.tab='today'; S.words.forEach(w=>{if(w.word!=='reluctant')w.deleted=1;else{w.reps=3;w.stage=3;w.due=1}}); pickType=(i,a)=>a?'typed':'fromSk'; render()")
        await pg.click('.hero >> text=Start'); await pg.fill('.fbody input', 'unwilling'); await pg.keyboard.press('Enter')
        out('synonym gets a second try', 'Good synonym' in await pg.inner_text('.fbody') and await pg.locator('.fb').count() == 0); await pg.screenshot(path='shots/r-syn.png')
        await pg.fill('.fbody input', 'hesitant'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200); await pg.screenshot(path='shots/r-over.png')
        await pg.click('text=My answer was right too'); await pg.wait_for_selector('text=Session complete')
        r = await pg.evaluate("(()=>{const w=WORDS()[0];return [w.stage,w.lapses,S.log[ymd()].correct]})()"); out('overruling counts as correct', r == [4, 0, 1], r)
        await pg.click('.ffoot .btn.primary')
        # speaking in a session: failing recogniser swaps the exercise
        await pg.evaluate("window.__srError='service-not-allowed'; WORDS()[0].due=1; pickType=(i,a)=>a==='speak'?'typed':'speak'; render()")
        await pg.click('.hero >> text=Start'); await pg.click('.mic'); await pg.wait_for_selector('.fbody input')
        out('no speech recognition: another exercise instead', (await pg.inner_text('.fbody .kicker')).upper() == 'RECALL THE WORD' and await pg.evaluate("WORDS()[0].lapses") == 0)
        await pg.click('.ftop .x')
        # microphone mode
        await pg.evaluate("navigator.audioSession.log.length=0; UI.tab='speak'; render()")
        await pg.click('text=Pronounce your words'); await pg.click('.mic'); await pg.wait_for_timeout(500); mid = await pg.evaluate("navigator.audioSession.type"); await pg.click('.mic'); await pg.wait_for_selector('audio')
        out('mic mode on while recording, off after', [mid, await pg.evaluate("navigator.audioSession.type")] == ['play-and-record','playback'], mid); await pg.click('.ftop .x')
        out('definition never shows its own answer', await pg.evaluate("maskWord('To deplete; depleted of resources',{word:'deplete',forms:[]})") == 'To ____; ____ of resources')
        out('irregular forms found', await pg.evaluate("[findInSentence('She brought it up again','bring up',[])===null, findInSentence('He withdrew the money','withdraw',[]).match, baseForm('ran',[])].join()") == 'true,withdrew,run')
        # today = session
        await pg.evaluate("S.words=[];S.log={};for(let i=0;i<40;i++)S.words.push(newWord({word:'w'+i,def:'d'+i,reps:2,stage:2,due:5}));for(let i=0;i<9;i++)S.words.push(newWord({word:'n'+i,def:'e'+i}));save(true);UI.tab='today';render()")
        t = (await pg.inner_text('.hero')).split('\n'); q = await pg.evaluate("buildQueue('main').length"); out('Today shows the real session size', t[0] == str(q) == '18' and '25 more' in ' '.join(t), t); await pg.screenshot(path='shots/r-today.png')
        s = await pg.evaluate("new Set(Array.from({length:8},()=>buildQueue('practice').map(i=>i.w.word).sort().join())).size"); out('practice words vary', s > 5, s)
        # import adds
        bk = await pg.evaluate("JSON.stringify({words:[{id:'old1',word:'legacy',def:'x'},{id:S.words[0].id,word:'w0',def:'d0',reps:9,stage:6,due:9e12}],log:{}})")
        await pg.evaluate("importData(%s)" % json.dumps(bk)); r = await pg.evaluate("[WORDS().length,S.words[0].stage,Array.isArray(WORDS().at(-1).sk)]"); out('import adds instead of replacing', r == [50, 6, True], r)
        # updates wait for the session to end
        await pg.evaluate("pickType=window._pick; 0"); await pg.click('.hero >> text=Start'); pathlib.Path('/tmp/srv2/version.json').write_text('{"build":"2099"}')
        await pg.evaluate("window.__mark=1; sessionStorage.removeItem('lexi.upd'); checkVersion()"); await pg.wait_for_timeout(2600); a = await pg.evaluate("window.__mark===1 && !!document.querySelector('.full')")
        await pg.click('.ftop .x'); await pg.wait_for_timeout(3500); out('update waits until the session is over', a and await pg.evaluate("window.__mark===undefined"))
        # offline launch
        await pg.wait_for_timeout(800); srv.terminate(); srv.wait(); await pg.goto('http://localhost:8851/?v=whatever'); await pg.wait_for_selector('h1'); out('opens with no connection', await pg.evaluate("WORDS().length") == 50)
        await pg.evaluate("forceUpdate()"); await pg.wait_for_timeout(600); await pg.reload(); out('update check offline does no harm', await pg.locator('h1').count() == 1)
        # mixed grammar
        await pg.click('.tabbar >> text=Grammar'); await pg.screenshot(path='shots/r-grammar.png'); await pg.click('text=Mixed practice'); n = 0; ks = set()
        while await pg.locator('.fbody .kicker').count():
            n += 1; ks.add(await pg.inner_text('.fbody .kicker'))
            if n == 1: await pg.screenshot(path='shots/r-mixed.png')
            if await pg.locator('.fbody .opt').count(): await pg.locator('.fbody .opt').first.click()
            else: await pg.fill('.fbody input', 'x'); await pg.keyboard.press('Enter')
            await pg.click('.ffoot .btn')
        out('mixed grammar: 10 questions, many lessons', n == 10 and len(ks) >= 8, f'{n}/{len(ks)}')
        await b.close()
    print('ERRS', errs)
asyncio.run(main())
