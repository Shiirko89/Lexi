import asyncio, subprocess, time
from playwright.async_api import async_playwright
def out(n, ok, info=''): print(('PASS ' if ok else 'FAIL ') + n + (f'  [{info}]' if info != '' else ''))
SEED="""()=>{S.words=[];S.log={};const now=Date.now();
 [['reluctant','unwilling to act','neochotný',6,1],['scrutiny','careful examination','kontrola',4,3],['mitigate','make less severe','zmierniť',5,5],['prudent','careful and sensible','obozretný',1,2],['hinder','make difficult','brániť',0,3]].forEach(([word,def,sk,lapses,stage],i)=>S.words.push(newWord({word,def,sk:[sk],pos:'verb',examples:['Here is '+word+' in a sentence.'],reps:9,lapses,stage,due:now+9*864e5,added:now-9e9+i})));
 for(let i=0;i<8;i++)S.words.push(newWord({word:'novel'+'abcdefgh'[i],def:'novel meaning '+i,added:now-1e6+i}));
 for(let d=0;d<30;d++){if(d%6===4)continue;const r=14+(d*7)%23;S.log[ymd(new Date(now-d*864e5))]={reviews:r,correct:Math.round(r*(.9-d*.008)),newSeen:d%2?5:3,speak:d%5===0?6:0}}
 S.log[ymd()].newSeen=0;save(true);UI.tab='today';UI.filter='all';render()}"""
async def main():
    srv=subprocess.Popen(['python3','-m','http.server','8941','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); errs=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        for name,vp,dark in (('ipad',(820,1180),'light'),('phone',(390,844),'dark')):
            pg=await (await b.new_context(viewport={'width':vp[0],'height':vp[1]},color_scheme=dark)).new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
            await pg.goto('http://localhost:8941/'); await pg.wait_for_selector('h1'); await pg.evaluate(SEED); await pg.evaluate("document.querySelector('.month').scrollIntoView({block:'center'})")
            bx=await pg.locator('.month').bounding_box(); await pg.mouse.click(bx['x']+bx['width']*29.5/30,bx['y']+40); await pg.screenshot(path=f'shots/m-{name}-today.png',full_page=True)
        t=await pg.inner_text('#app'); out('30 days: count matches the log','Practised on 25 of 30 days' in t and await pg.evaluate("Object.keys(S.log).length")==25); out('tap a day shows its numbers','14 answers, 93% right · 6 spoken' in t, [x for x in t.split('\n') if 'answers,' in x]); out('accuracy by week', t.count('earlier')==3)
        exp=await pg.evaluate("(()=>{let r=0,c=0;for(let i=0;i<7;i++){const l=S.log[ymd(new Date(inDays(-i)))]||{reviews:0,correct:0};r+=l.reviews;c+=l.correct}return Math.round(100*c/r)+'%'})()"); out('last week is right', exp in await pg.locator('.wk').first.inner_text(), exp)
        # hard words
        await pg.click('text=2 hard words'); await pg.wait_for_timeout(100); r=await pg.locator('.wrow .w').all_inner_texts(); out('hard list: missed 4+ and not settled', sorted(r)==['reluctant','scrutiny'],r); await pg.screenshot(path='shots/m-phone-hard.png')
        await pg.locator('.wrow',has_text='reluctant').click(); await pg.fill('.sheet textarea','re-LUCK-tant: no luck, no wish'); await pg.fill('.sheet input','I feel nothing'); await pg.locator('.sheet h3').click()
        out('sentence without the word is refused', 'doesn’t contain' in await pg.inner_text('.sheet')); await pg.fill('.sheet input','I was reluctant to swim.'); await pg.screenshot(path='shots/m-phone-trick.png'); await pg.locator('.sheet h3').click()
        out('trick and sentence saved by themselves', await pg.evaluate("(()=>{const w=JSON.parse(localStorage['lexi.v1']).words[0];return w.note.startsWith('re-LUCK')&&w.examples[0]==='I was reluctant to swim.'})()")); await pg.click('.sheet >> text=Close')
        before=await pg.evaluate("S.words.map(w=>[w.stage,w.lapses,w.due]).join()"); await pg.click('text=Practise all 2'); out('hard practice asks you to recall', await pg.locator('.fbody input').count()==1); await pg.click('.ftop .x')
        async def miss(word):
            await pg.evaluate("w=>startSession('practice',WORDS().filter(x=>x.word===w))", word); await pg.fill('.fbody input','wrongword'); await pg.locator('.fbody .btn.primary').click()
        await miss('reluctant'); out('a miss shows your trick','re-LUCK' in await pg.inner_text('.fbody') and await pg.locator('text=Missed often').count()==0); await pg.click('.ftop .x')
        await miss('scrutiny'); await pg.click('text=Missed often'); await pg.wait_for_timeout(500); await pg.screenshot(path='shots/m-phone-offer.png'); await pg.locator('.fbody textarea').fill('my hook'); await pg.click('.ffoot .btn.primary')
        out('no trick yet: offered, and kept when you tap Continue', await pg.evaluate("WORDS().find(w=>w.word==='scrutiny').note")=='my hook'); await pg.click('.ftop .x'); out('practice leaves the schedule alone', before==await pg.evaluate("S.words.map(w=>[w.stage,w.lapses,w.due]).join()"))
        # learn next
        await pg.evaluate("UI.filter='new';render()"); await pg.locator('.wrow',has_text='novelh').click(); await pg.screenshot(path='shots/m-phone-next.png'); await pg.click('text=Learn this next'); await pg.wait_for_timeout(100)
        t=await pg.inner_text('.sheet'); out('Learn next: first in line, button gone','Next in line' in t and 'Learn this next' not in t); out('and first in the session', await pg.evaluate("planSession().fresh.map(w=>w.word).join()")=='novelh,novela,novelb,novelc,noveld'); out('toast tells when','in your next session' in await pg.inner_text('.toast'))
        out('order reaches other devices', await pg.evaluate("mergeState({words:[]},JSON.parse(JSON.stringify(snapshot()))).words.find(w=>w.word==='novelh').prio>0")); await pg.click('.sheet >> text=Close')
        await pg.evaluate("S=defaults();save(true);UI.tab='today';render()"); out('brand-new user sees no empty chart', await pg.locator('.month').count()==0)
        await b.close()
    srv.terminate(); print('ERRS',errs)
asyncio.run(main())
