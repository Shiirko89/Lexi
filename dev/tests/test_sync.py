import asyncio, subprocess, time, json
from playwright.async_api import async_playwright

GISTS = {}   # id -> {"files": {"lexi.json": {"content": str}}}
NEXT = {"n": 1}

async def gh_route(route):
    req = route.request
    url, method = req.url, req.method
    def ok(body): return route.fulfill(status=200, content_type='application/json',
                                       headers={'access-control-allow-origin':'*'}, body=json.dumps(body))
    if method == 'OPTIONS':
        return await route.fulfill(status=204, headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'})
    if req.headers.get('authorization') != 'Bearer good_token':
        return await route.fulfill(status=401, content_type='application/json',
                                   headers={'access-control-allow-origin':'*'}, body='{"message":"Bad credentials"}')
    if '/gists?' in url and method == 'GET':
        return await ok([{"id": gid, "files": {"lexi.json": {}}} for gid in GISTS])
    if method == 'POST' and url.rstrip('/').endswith('/gists'):
        body = json.loads(req.post_data); gid = 'g%d' % NEXT['n']; NEXT['n'] += 1
        GISTS[gid] = {"files": body['files']}
        return await ok({"id": gid, "files": body['files']})
    gid = url.rsplit('/', 1)[-1].split('?')[0]
    if method == 'GET' and gid in GISTS:
        f = GISTS[gid]['files']['lexi.json']
        return await ok({"id": gid, "files": {"lexi.json": {"content": f['content'], "truncated": False}}})
    if method == 'PATCH' and gid in GISTS:
        body = json.loads(req.post_data)
        GISTS[gid]['files'].update(body['files'])
        return await ok({"id": gid, "files": GISTS[gid]['files']})
    return await route.fulfill(status=404, headers={'access-control-allow-origin':'*'}, body='{}')

async def device(browser, srv_port, errs, label):
    ctx = await browser.new_context(viewport={'width':390,'height':844})
    await ctx.route('**api.github.com**', gh_route)
    await ctx.route('**dictionaryapi.dev**', lambda r: r.fulfill(json=[], headers={'access-control-allow-origin':'*'}))
    await ctx.route('**wiktionary.org**', lambda r: r.fulfill(json={}, headers={'access-control-allow-origin':'*'}))
    await ctx.route('**mymemory**', lambda r: r.fulfill(json={}, headers={'access-control-allow-origin':'*'}))
    await ctx.route('**datamuse**', lambda r: r.fulfill(json=[], headers={'access-control-allow-origin':'*'}))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(label+' PAGEERR '+str(e)))
    pg.on('console', lambda m: errs.append(label+' '+m.text) if m.type=='error' else None)
    await pg.goto(f'http://localhost:{srv_port}/'); await pg.wait_for_selector('h1')
    return pg

async def connect(pg):
    await pg.click('.tabbar >> text=Settings'); await pg.wait_for_selector('text=Sync across devices')
    await pg.fill('.card input[type=password]', 'good_token')
    await pg.click("button:has-text(\"Connect\")")
    await pg.wait_for_function('SY.at > 0 && !syncState.busy', timeout=15000)

async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8801','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    errs=[]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        A = await device(b, 8801, errs, 'A')
        B = await device(b, 8801, errs, 'B')

        await A.evaluate("S.words=[newWord({word:'alpha',def:'first'}),newWord({word:'beta',def:'second'})];save(true);render()")
        await connect(A)
        print('A gist created:', list(GISTS.keys()))

        await connect(B)
        print('B pulled words:', await B.evaluate("WORDS().map(w=>w.word).sort()"))

        # B edits one, deletes the other, studies
        await B.evaluate("""(()=>{const w=WORDS().find(x=>x.word==='alpha');w.def='FIRST (edited on B)';touch(w);
                             const d=WORDS().find(x=>x.word==='beta');d.deleted=Date.now();touch(d);
                             S.words.push(newWord({word:'gamma',def:'third'}));save(true);})()""")
        await B.evaluate("syncNow(false)"); await B.wait_for_timeout(1200)

        # A had an older edit to alpha -> should lose; and A adds delta meanwhile
        await A.evaluate("""(()=>{const w=WORDS().find(x=>x.word==='alpha');w.def='stale edit';w.updated=Date.now()-60000;
                             S.words.push(newWord({word:'delta',def:'fourth'}));save(true);})()""")
        await A.evaluate("syncNow(false)"); await A.wait_for_timeout(1200)
        print('A after sync:', await A.evaluate("WORDS().map(w=>w.word).sort()"), '| alpha def:', await A.evaluate("WORDS().find(w=>w.word==='alpha').def"))

        await B.evaluate("syncNow(false)"); await B.wait_for_timeout(1200)
        print('B after sync:', await B.evaluate("WORDS().map(w=>w.word).sort()"))
        print('tombstone kept but hidden:', await B.evaluate("S.words.length"), 'stored vs', await B.evaluate("WORDS().length"), 'shown')

        # review progress merges: A studies alpha
        await A.evaluate("""(()=>{const w=WORDS().find(x=>x.word==='alpha');w.stage=4;w.reps=5;w.due=Date.now()+86400000;touch(w);save(true);})()""")
        await A.evaluate("syncNow(true)"); await A.wait_for_timeout(1000)
        await B.evaluate("syncNow(true)"); await B.wait_for_timeout(1000)
        print('B sees progress:', await B.evaluate("(()=>{const w=WORDS().find(x=>x.word==='alpha');return {stage:w.stage,reps:w.reps};})()"))

        # bad token path
        C = await device(b, 8801, errs, 'C')
        await C.click('.tabbar >> text=Settings'); await C.fill('.card input[type=password]','wrong')
        await C.click("button:has-text(\"Connect\")"); await C.wait_for_timeout(1500)
        print('bad token message:', (await C.inner_text('#app')).count('rejected')>0, '| still offers Connect:', await C.locator("button:has-text(\"Connect\")").count()>0)
        await C.screenshot(path='shots/sync-badtoken.png')
        await B.screenshot(path='shots/sync-connected.png')
        await b.close()
    srv.terminate()
    print('ERRS', errs[:6])
asyncio.run(main())
