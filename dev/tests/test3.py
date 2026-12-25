import asyncio, subprocess, time
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8787','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    errors=[]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2)).new_page()
        page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
        page.on('pageerror', lambda e: errors.append('PAGEERR '+str(e)))
        await page.goto('http://localhost:8787/'); await page.wait_for_selector('h1')
        # single word, no deck for MCQ, offline lookup failure path
        await page.route('**/api.*', lambda r: r.abort()); await page.route('**/*datamuse*', lambda r: r.abort())
        await page.click('.hero >> text=Add your first word')
        await page.fill('.sheet input.inp.big','prudent'); await page.keyboard.press('Enter')
        await page.wait_for_selector('text=reach the online dictionary')
        await page.fill('.sheet textarea >> nth=0','careful and sensible when making decisions about the future')
        await page.fill('.sheet input[placeholder="Add a sentence you met or wrote"]','It is prudent to back up your data.'); await page.keyboard.press('Enter')
        await page.click('.sheet >> text=Add word'); await page.wait_for_selector('.hero .big')
        await page.click('.hero >> text=Start'); await page.click('text=Got it — test me')
        await page.wait_for_selector('.fbody input'); print('kicker:', await page.inner_text('.fbody .kicker'), '| hint:', await page.inner_text('.fbody .hint'))
        await page.fill('.fbody input','prudnt'); await page.keyboard.press('Enter'); await page.wait_for_selector('.fb')
        print('close feedback:', (await page.inner_text('.fb')).replace('\n',' | '))
        await page.screenshot(path='shots/t3-close.png')
        await page.click('.ffoot .btn'); await page.wait_for_selector('.fbody input'); 
        await page.fill('.fbody input','wrong'); await page.keyboard.press('Enter'); await page.wait_for_selector('.fb.bad'); await page.screenshot(path='shots/t3-wrong.png')
        print('wrong feedback:', (await page.inner_text('.fb')).replace('\n',' | '))
        await page.click('.ffoot .btn.primary')   # re-asked
        await page.wait_for_selector('.fbody input'); print('re-ask kicker', await page.inner_text('.fbody .kicker'))
        # backup/import roundtrip
        data = await page.evaluate("JSON.stringify(S)")
        await page.click('.x'); await page.wait_for_selector('h1')
        await page.click('.tabbar >> text=Settings'); await page.fill('textarea[placeholder^="Paste"]', data.replace('prudent','prudent2')); await page.click('text=Import from text')
        await page.wait_for_timeout(300); print('imported:', await page.evaluate("S.words.map(w=>w.word)"))
        await b.close()
    srv.terminate(); print('ERRORS', errors)
asyncio.run(main())
