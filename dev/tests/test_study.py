import asyncio, subprocess, time
from playwright.async_api import async_playwright
exec(open('test_tts.py').read().split('async def run(')[0].split('from playwright.async_api import async_playwright')[1])
def out(n, ok, info=''): print(('PASS ' if ok else 'FAIL ') + n + (f'  [{info}]' if info != '' else ''))
SEED="""()=>{S.words=[];S.log={};const now=Date.now();
 [['reluctant','unwilling to act','neochotný'],['scrutiny','careful examination','kontrola'],['mitigate','make less severe','zmierniť'],['prudent','careful and sensible','obozretný'],['hinder','make difficult','brániť']].forEach(([word,def,sk],i)=>S.words.push(newWord({word,def,sk:[sk],pos:'verb',examples:['Here is '+word+' in a sentence.'],reps:3,stage:1,due:now+9*864e5,added:now-9e9+i})));
 for(let i=0;i<12;i++)S.words.push(newWord({word:'novel'+'abcdefghijkl'[i],def:'novel meaning '+i,added:now-1e6+i}));
 S.log[ymd()]={reviews:9,correct:8,newSeen:5,speak:0};save(true);UI.tab='today';render()}"""
async def main():
    srv=subprocess.Popen(['python3','-m','http.server','8911','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1); errs=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        for name,vp,dark in (('phone',(390,844),'dark'),('ipad',(820,1180),'light')):
            c=await b.new_context(viewport={'width':vp[0],'height':vp[1]},color_scheme=dark); await c.add_init_script(FAKE); pg=await c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
            await pg.goto('http://localhost:8911/'); await pg.wait_for_selector('h1'); await pg.evaluate(SEED); await pg.screenshot(path=f'shots/s-{name}-today.png')
            await pg.click('.tabbar >> text=Words'); await pg.locator('.wrow',has_text='scrutiny').click(); await pg.screenshot(path=f'shots/s-{name}-word.png')
            if name=='ipad': continue
            # word page
            t=await pg.inner_text('.sheet'); out('word page: sound, translation, sentence, next review', all(x in t for x in ('kontrola','in a sentence','Next review','(in ')) and await pg.locator('.sheet .spk').count()==2)
            await pg.locator('.sheet .mini').click(); await pg.wait_for_timeout(200); out('sentence plays', any('in a sentence' in x for x in await pg.evaluate('__tts')))
            await pg.click('.sheet >> text=Edit'); await pg.screenshot(path='shots/s-phone-edit.png'); await pg.fill('.sheet textarea','a close look'); await pg.click('.sheet >> text=Save changes'); await pg.wait_for_timeout(100)
            out('saving returns to the updated word page', 'a close look' in await pg.inner_text('.sheet') and await pg.locator('.sheet').count()==1); await pg.click('.sheet >> text=Close')
            await pg.locator('.wrow',has_text='novelc').click(); out('new word shows its place in the queue','2 words before it' in await pg.inner_text('.sheet'))
            await pg.click('.sheet >> text=Edit'); await pg.click('.sheet >> text=Delete'); await pg.locator('.dlg .danger').click(); await pg.wait_for_timeout(100); out('deleting closes everything', await pg.locator('.sheet').count()==0)
            # learn more
            await pg.click('.tabbar >> text=Today'); t=await pg.inner_text('#app'); out('caught up: more words, grammar and speaking offered', all(x in t for x in ('Learn 5 more today','Present perfect','Shadow sentences')))
            await pg.click('text=Learn 5 more today'); out('gets exactly 5 new words', await pg.evaluate("planSession().fresh.length")==5 and await pg.evaluate('S.settings.newPerDay')==5)
            seen=[]
            for _ in range(80):
                if 'Session complete' in await pg.inner_text('.fbody'): break
                if await pg.locator('.ffoot .btn.primary').count(): await pg.click('.ffoot .btn.primary'); continue
                await pg.evaluate("""()=>{const t=document.querySelector('.fbody').innerText,o=[...document.querySelectorAll('.fbody .opt')];const w=WORDS().find(w=>t.split('\\n').slice(0,4).some(l=>l.trim()===w.word||l.endsWith(w.def)));if(o.length)(o.find(e=>e.innerText.includes(w.word)||e.innerText.trim().endsWith(w.def))||o[0]).click();else{document.querySelector('.fbody input').value=w.word;document.querySelector('.fbody .btn.primary').click()}}""")
            f=await pg.inner_text('.ffoot'); out('end of session offers more again','Learn 5 more' in f,f.replace('\n',' | ')); await pg.screenshot(path='shots/s-phone-done.png'); await pg.click('.ffoot .btn.primary')
            out('5 learned, limit untouched, still caught up', await pg.evaluate("S.log[ymd()].newSeen")==10 and await pg.evaluate("planSession().fresh.length")==0)
            out('extra words survive a sync', await pg.evaluate("mergeState(snapshot(),{log:{[ymd()]:{newSeen:1}}}).log[ymd()].extra")==5)
            # typed recall after a miss
            await pg.evaluate("S.words=S.words.slice(0,5);S.words[0].due=1;save(true);UI.tab='today';render()"); await pg.click('.hero >> text=Start'); ks=[]
            await pg.locator('.fbody .opt').evaluate_all("o=>o.find(e=>!e.innerText.includes('reluctant')&&!e.innerText.includes('unwilling')).click()"); await pg.click('.ffoot .btn.primary')
            out('after a miss you must type it', await pg.locator('.fbody input').count()==1); h=[await pg.inner_text('.hint')]
            for i in range(3): await pg.fill('.fbody input','nonsense'); await pg.locator('.fbody .btn.primary').click(); await pg.click('.ffoot .btn.primary'); h.append(await pg.inner_text('.hint'))
            out('each further miss reveals a letter', [x.split(' ')[0] for x in h]==['','r','re','rel'],h); await pg.screenshot(path='shots/s-phone-typed.png')
            await pg.fill('.fbody input','reluctant'); await pg.locator('.fbody .btn.primary').click(); await pg.click('.ffoot .btn.primary'); out('then it counts as done','Session complete' in await pg.inner_text('.fbody') and await pg.evaluate("S.words[0].lapses")==1); await pg.locator('.ffoot .btn.primary').click()
            r=await pg.evaluate("(()=>{const i={w:WORDS()[1],kind:'new',need:2,progress:0,missed:true};const a=pickType(i);i.progress=1;const z=pickType(i);return [a,z]})()"); out('missed new word: choice first, typing last', r[0] in('def2word','meaning','clozeMc') and r[1] in('typed','clozeTyped','fromSk'),r)
            # can't listen
            await pg.evaluate("S.words.slice(0,4).forEach(w=>{w.stage=2;w.due=1});window._p=pickType;let n=0;pickType=(i,a)=>n++===0?'dictation':_p(i,a);save(true);render()"); await pg.click('.hero >> text=Start'); await pg.wait_for_timeout(200); await pg.screenshot(path='shots/s-phone-dict.png'); w0=await pg.evaluate("WORDS().map(w=>w.lapses).join()")
            await pg.click('text=Can’t listen now'); await pg.wait_for_timeout(100); k=await pg.inner_text('.fbody .kicker'); n=await pg.evaluate('__tts.length')
            out("can't listen: other exercise, no penalty", k!='DICTATION' and w0==await pg.evaluate("WORDS().map(w=>w.lapses).join()"),k)
            ty=await pg.evaluate("[...new Set(Array.from({length:300},()=>_p({w:WORDS()[1],kind:'review',need:1,progress:0})))]"); out('no more dictation this session','dictation' not in ty,ty)
            for _ in range(20):
                if 'Session complete' in await pg.inner_text('.fbody'): break
                if await pg.locator('.ffoot .btn.primary').count(): await pg.click('.ffoot .btn.primary'); continue
                await pg.evaluate("(()=>{const t=document.querySelector('.fbody').innerText,w=WORDS().find(w=>t.includes(w.sk[0])||t.includes(w.def)||(w.examples[0]&&0))||WORDS()[0];const o=[...document.querySelectorAll('.fbody .opt')];if(o.length)(o.find(e=>e.innerText.includes(w.word))||o[0]).click();else document.querySelector('.fbody input').value=w.word})()")
                if await pg.locator('.fbody input:not([disabled])').count(): await pg.locator('.fbody .btn.primary').click()
            out('silent for the whole session', await pg.evaluate('__tts.length')==n)
            await pg.click('.ftop .x'); await pg.evaluate("S.words[0].due=1;render()"); await pg.click('.hero >> text=Start'); out('sound is back next session', await pg.evaluate('QUIET.listen')==False)
        await b.close()
    srv.terminate(); print('ERRS',errs)
asyncio.run(main())
