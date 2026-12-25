"""Regression checks for the December review. Usage: test_review.py <dist> <port>"""
import asyncio, subprocess, time, json, sys
from playwright.async_api import async_playwright
DIST, PORT = sys.argv[1], int(sys.argv[2])
G = {"gists": {}, "n": 0, "delay": 0.0, "patches": 0, "cache_modes": []}
H = {'access-control-allow-origin': '*'}
async def gh(route):
    r = route.request; url, m = r.url, r.method
    if m == 'OPTIONS':
        return await route.fulfill(status=204, headers={**H, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
    ok = lambda b: route.fulfill(status=200, content_type='application/json', headers={**H, 'cache-control': 'private, max-age=60'}, body=json.dumps(b))
    if '/gists?' in url: return await ok([{"id": k, "files": {"lexi.json": {}}} for k in G["gists"]])
    if m == 'POST':
        G["n"] += 1; gid = f'g{G["n"]}'; G["gists"][gid] = json.loads(r.post_data)["files"]["lexi.json"]["content"]
        return await ok({"id": gid})
    gid = url.rsplit('/', 1)[-1].split('?')[0]
    if gid not in G["gists"]: return await route.fulfill(status=404, headers=H, body='{}')
    if m == 'PATCH':
        G["patches"] += 1; G["gists"][gid] = json.loads(r.post_data)["files"]["lexi.json"]["content"]; return await ok({"id": gid})
    body = G["gists"][gid]
    if G["delay"]: await asyncio.sleep(G["delay"])
    return await ok({"id": gid, "files": {"lexi.json": {"content": body, "truncated": False}}})
def remote(): return json.loads(next(iter(G["gists"].values())))
def out(name, good, info=''): print(('PASS ' if good else 'FAIL ') + name + (f'  [{info}]' if info != '' else ''))
async def dev(b):
    c = await b.new_context(viewport={'width': 390, 'height': 844}); await c.route('**api.github.com**', gh)
    pg = await c.new_page(); await pg.goto(f'http://localhost:{PORT}/'); await pg.wait_for_selector('h1'); return pg
CONN = "SY={token:'t',gistId:'',at:0};saveSync();"
SEED = "S.words=[];['alpha','beta','gamma','delta'].forEach((x,i)=>{const w=newWord({word:x,def:'meaning of number '+i,id:'id'+i});w.reps=2;w.stage=1;w.due=Date.now()-864e5;S.words.push(w)});save(true);render();"
async def answer_all(pg):
    for _ in range(60):
        if 'Session complete' in await pg.inner_text('.fbody'): return
        if await pg.locator('.ffoot .btn').count(): await pg.click('.ffoot .btn'); continue
        await pg.evaluate("""()=>{const o=[...document.querySelectorAll('.fbody .opt')];const t=document.querySelector('.fbody .prompt').innerText;
          const w=WORDS().find(w=>t.includes(w.def)||t.trim().startsWith(w.word)); (o.find(e=>e.innerText.includes(w.word)||e.innerText.includes(w.def))||o[0]).click()}""")
async def main():
    srv = subprocess.Popen(['python3', '-m', 'http.server', str(PORT), '-d', DIST], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        A = await dev(b); await A.evaluate(CONN + SEED); await A.evaluate("syncNow(true)")
        # 1. start a session while the start-up sync is still loading
        G["delay"] = 1.0
        await A.evaluate("void syncNow(true)"); await A.wait_for_timeout(200)
        await A.click('.hero >> text=Start'); await A.wait_for_timeout(1500); G["delay"] = 0
        await answer_all(A); await A.locator('.ffoot .btn').click(); await A.wait_for_timeout(300)
        st = await A.evaluate("JSON.parse(localStorage['lexi.v1']).words.map(w=>w.reps)")
        out('review progress survives a sync at session start', all(x == 3 for x in st), st)
        # 2. edit a word while a sync comes in
        await A.evaluate("openWordSheet(WORDS()[0])"); await A.evaluate("syncNow(true)")
        await A.fill('.sheet textarea', 'edited definition'); await A.click('.sheet >> text=Save changes')
        out('word edit survives a sync', await A.evaluate("WORDS().some(w=>w.def==='edited definition')"))
        # 3. settings travel
        await A.evaluate("syncNow(true)"); B = await dev(b); await B.evaluate(CONN); await B.evaluate("syncNow(true)")
        await A.click('.tabbar >> text=Settings'); await A.locator('.step button').nth(1).click(); await A.evaluate("syncNow(true)")
        await B.evaluate("syncNow(true)")
        out('settings reach the other device', await B.evaluate("S.settings.newPerDay") == 6, await B.evaluate("S.settings.newPerDay"))
        # 4. quiet when nothing changed
        G["patches"] = 0
        for d in (A, B, A, B): await d.evaluate("syncNow(true)")
        out('no needless uploads', G["patches"] == 0, G["patches"])
        # 5. fresh reads (GitHub allows 60 s of browser caching)
        out('sync bypasses the browser cache', "no-store" in await A.evaluate("gh.toString()"))
        # 6. same word added on two devices
        await A.evaluate("S.words.push(newWord({word:'twin',def:'x'}));save(true)"); await B.evaluate("S.words.push(newWord({word:'Twin',def:'y'}));save(true)")
        for d in (A, B, A, B): await d.evaluate("syncNow(true)")
        tw = [await d.evaluate("WORDS().filter(w=>norm(w.word)==='twin').length") for d in (A, B)]
        out('same word on two devices becomes one', tw == [1, 1], tw)
        # 7. sync file deleted on GitHub
        G["gists"].clear(); await A.evaluate("syncNow(true)")
        out('deleted sync file is recreated', len(G["gists"]) == 1, await A.evaluate("syncState.err"))
        # 8. unreadable sync file must not be overwritten
        if not G['gists']: await A.evaluate("SY.gistId='';saveSync()"); await A.evaluate('syncNow(true)')
        k = next(iter(G["gists"])); good = G["gists"][k]; G["gists"][k] = '{"words":[broken'; await A.evaluate("syncNow(true)")
        out('unreadable sync file is left alone', G["gists"][k].endswith('broken')); G["gists"][k] = good
        # 9. grammar: right answer position
        await B.click('.tabbar >> text=Grammar'); pos = []
        for _ in range(6):
            await B.evaluate("openLesson(GRAMMAR.find(l=>l.id==='pas'))"); await B.click('.ffoot .btn')
            for i in range(5):
                await B.locator('.fbody .opt').first.click(); pos.append(await B.evaluate("[...document.querySelectorAll('.fbody .opt')].findIndex(o=>o.classList.contains('right'))")); await B.click('.ffoot .btn')
            await B.click('.ffoot .btn.primary')
        out('grammar answer position varies', len(set(pos)) > 1, ''.join(map(str, pos)))
        # 10. erase with sync on
        await B.evaluate("UI.tab='more';render()"); await B.click('text=Erase everything'); await B.locator('.dlg .danger').click()
        await B.wait_for_timeout(3500)
        out('erase stays erased with sync on', await B.evaluate("WORDS().length") == 0, await B.evaluate("WORDS().length"))
        # 11. caches of other apps on the same address
        await A.evaluate("caches.open('other-app-v1').then(c=>c.put('/x',new Response('1')))")
        await A.reload(); await A.wait_for_timeout(1200); await A.evaluate("typeof forceUpdate==='function'&&void forceUpdate(true)"); await A.wait_for_timeout(1500)
        out('leaves other apps’ offline cache alone', await A.evaluate("caches.has('other-app-v1')"))
        n = await A.evaluate("caches.keys().then(async ks=>{let n=0;for(const k of ks)if(k.startsWith('lexi'))n+=(await (await caches.open(k)).keys()).filter(r=>r.url.includes('version.json')).length;return n})")
        out('version checks do not pile up in the cache', n == 0, n)
        await b.close()
    srv.terminate()
asyncio.run(main())
