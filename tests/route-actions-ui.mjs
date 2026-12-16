import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';

const server=spawn(process.execPath,['scripts/server.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
let browser;
try{
  const origin=await new Promise((resolve,reject)=>{
    server.stdout.on('data',data=>{
      const url=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
      if(url)resolve(url[0]);
    });
    server.on('error',reject);
    server.on('exit',code=>reject(new Error('Server exited: '+code)));
  });
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const url of [origin,pathToFileURL(process.cwd()+'/local.html').href]){
    const page=await browser.newPage({viewport:{width:1480,height:970}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const ui=selector=>page.locator(selector);
    const labels=async(...expected)=>assert.deepEqual(await ui('#pulls .pull-name').allTextContents(),expected);
    const stone=end=>ui(`[data-warpstone="1"][data-end="${end}"]`);
    const hit=end=>stone(end).locator('.warpstone-hit');
    const shroud=ui('[data-route-action=shroud]'),warp=ui('[data-route-action=warpstone]');
    const arrows=ui('.warpstone-route-arrow');
    const shroudArrow=ui('#drawings [aria-label="Shroud"] .route-arrowhead');
    const checkArrowColor=async(group,pullIndex)=>{
      const color=await ui('.pull-card').nth(pullIndex).evaluate(el=>getComputedStyle(el).borderLeftColor);
      assert.deepEqual(await group.evaluate(el=>[
        getComputedStyle(el.querySelector('.annotation-line,.warpstone-shaft')).stroke,
        getComputedStyle(el.querySelector('.route-arrowhead')).fill,
      ]),[color,color]);
    };
    const towardEntrance=async end=>{
      const direction=await shroudArrow.first().evaluate((head,end)=>{
        const gate=document.querySelector('[data-warpstone="1"][data-end="'+end+'"]').getScreenCTM();
        const group=head.closest('[data-drawing]');
        const [to,from]=[...group.querySelectorAll('.relic-frame')].map(frame=>{
          const box=frame.getBoundingClientRect();
          const x=box.x+box.width/2,y=box.y+box.height/2;
          return {x,y,d:Math.hypot(x-gate.e,y-gate.f)};
        }).sort((a,b)=>a.d-b.d);
        const m=head.getScreenCTM();
        const distanceToLine=p=>Math.abs((p.x-m.e)*m.b-(p.y-m.f)*m.a)/Math.hypot(m.a,m.b);
        const shafts=[...group.querySelectorAll('polyline')].map(line=>{
          const points=[...line.points].map(p=>p.matrixTransform(line.getScreenCTM()));
          return points.every(p=>distanceToLine(p)<.1&&(p.x-m.e)*m.a+(p.y-m.f)*m.b<0);
        });
        return {offset:Math.hypot(m.e-to.x,m.f-to.y),aligned:distanceToLine(to)<.1&&distanceToLine(from)<.1,
          forward:(to.x-m.e)*m.a+(to.y-m.f)*m.b>0,shafts};
      },end);
      assert.ok(direction.forward&&direction.aligned,'the arrow follows the visible icons toward the entrance');
      assert.ok(Math.abs(direction.offset-16)<.5,'the tip stays just outside the destination icon');
      assert.deepEqual(direction.shafts,[true,true],'both dashed strokes stop behind the tip');
    };
    const rings=ui('#action-highlight .action-focus-ring');
    const animations=()=>rings.evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).animationName));
    const checkReplay=async(card,count)=>{
      assert.deepEqual(await animations(),Array(count).fill('mob-focus-pulse'));
      for(let i=0;i<2;i++){
        await rings.evaluateAll(nodes=>nodes.forEach(el=>el.getAnimations().forEach(a=>a.finish())));
        await card.click();
        assert.deepEqual(await rings.evaluateAll(nodes=>nodes.map(el=>el.getAnimations()[0]?.playState)),Array(count).fill('running'));
      }
    };
    const a='Warpstone 1A',b='Warpstone 1B',s='Shroud',p='Pull 1',q='Pull 2';
    await page.goto(url);
    await ui('#map-loading').waitFor({state:'hidden'});
    await ui('#dungeon').selectOption('Level.ID.MythicForest');
    await page.waitForFunction(()=>document.querySelector('#map-image').getAttribute('href')?.includes('mythicforest'));
    await ui('#warpstones').click();
    const bounds=await ui('#map').boundingBox();
    const click=(x,y)=>page.mouse.click(bounds.x+x,bounds.y+y);
    // Drop a Shroud on the entrance. Both icons must remain independently usable.
    await ui('[data-tool=invis]').click();await click(710,600);await hit(0).click();
    await labels(s,p);
    assert.equal(await shroudArrow.count(),0,'no direction without a target');
    // Let the handle sit on the rim, keeping the digit visible and the
    // rendered path attached to the displaced icon.
    const icon=await ui('#drawings [data-endpoint="1"]').boundingBox();
    const entrance=await hit(0).boundingBox(),digit=await stone(0).locator('text').boundingBox();
    const overlap=box=>Math.max(0,Math.min(icon.x+icon.width,box.x+box.width)-Math.max(icon.x,box.x))
      *Math.max(0,Math.min(icon.y+icon.height,box.y+box.height)-Math.max(icon.y,box.y));
    const covered=overlap(entrance)/(entrance.width*entrance.height);
    assert.ok(covered>.05&&covered<.35,'Expected slight Shroud overlap, got '+covered);
    assert.equal(overlap(digit),0);
    const endPoint=await ui('#drawings .annotation-line').evaluate(line=>{
      const {x,y}=line.points.getItem(1).matrixTransform(line.getScreenCTM());
      return {x,y};
    });
    assert.ok(Math.hypot(endPoint.x-icon.x-icon.width/2,endPoint.y-icon.y-icon.height/2)<1);
    await shroud.hover();
    const centers=locator=>locator.evaluateAll(nodes=>nodes.map(el=>[el.getAttribute('cx'),el.getAttribute('cy')]));
    assert.deepEqual(await centers(rings),await centers(ui('#drawings .relic-frame')),'pulse follows the offset Shroud icons');
    for(const [end,label] of [[0,a],[1,b]]){
      await hit(end).hover();
      assert.equal(await ui('#tooltip').innerText(),label);
      assert.equal(await stone(end).locator('text').textContent(),'1');
      await hit(end).click();
      await labels(s,label,p);
      await towardEntrance(end);
      if(end===0){
        const map=ui('#map'),before=await map.getAttribute('viewBox');
        await map.dispatchEvent('wheel',{clientX:entrance.x+entrance.width/2,clientY:entrance.y+entrance.height/2,deltaY:-800});
        assert.notEqual(await map.getAttribute('viewBox'),before);
        await towardEntrance(end);
        await map.press('f');
        await towardEntrance(end);
      }
      await warp.dragTo(shroud);await labels(label,s,p);
      assert.equal(await shroudArrow.count(),0,'an entrance before Shroud does not guide it');
      await ui('#undo').click();await labels(s,label,p);
      await towardEntrance(end);
      await shroud.hover();
      await page.waitForFunction(()=>{
        const path=document.querySelector('#drawings .route-highlighted .shroud-path');
        return path&&getComputedStyle(path).opacity==='1'&&['.route-arrow-shadow','.route-arrowhead']
          .every(selector=>getComputedStyle(path.querySelector(selector)).stroke==='rgb(255, 255, 255)');
      });
      assert.equal(await arrows.evaluate(el=>getComputedStyle(el).opacity),'0.68');
      await warp.hover();
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('#drawings .shroud-path')).opacity==='0.68');
      await page.waitForFunction(()=>[...document.querySelectorAll('.warpstone-pair:has(.route-highlighted) .warpstone-highlight,.warpstone-route-arrow.arrow-active')]
        .filter(el=>getComputedStyle(el).opacity==='1').length===3);
      assert.equal(await arrows.getAttribute('data-action-id'),await warp.getAttribute('data-id'));
      // The tail and tip of the dashed arrow should be closest to the entry
      // and exit respectively, including when traversing the pair backwards.
      assert.equal(await arrows.locator('.warpstone-shaft').getAttribute('stroke-dasharray'),'7 6');
      assert.deepEqual(await arrows.evaluate(arrow=>{
        const path=arrow.querySelector('.warpstone-shaft'),head=arrow.querySelector('.route-arrowhead');
        const gates=[...document.querySelectorAll('[data-warpstone="1"] .warpstone-hit')].map(el=>el.getScreenCTM());
        return [path,head].map(el=>{
          const point=el.getPointAtLength(0).matrixTransform(el.getScreenCTM());
          const distance=gate=>Math.hypot(point.x-gate.e,point.y-gate.f);
          return distance(gates[0])<distance(gates[1])?0:1;
        });
      }),[end,1-end]);
      await checkReplay(warp,1);
      assert.equal(await ui('[data-warpstone].route-highlighted').getAttribute('data-end'),String(end));
      await hit(end).click();
      await labels(s,p);
      assert.equal(await arrows.count(),0);
      assert.equal(await shroudArrow.count(),0);
    }
    const activeName=()=>ui('.pull-card.selected .pull-name').textContent();
    const counts=()=>ui('.pull-mob-count').evaluateAll(nodes=>nodes.map(el=>parseInt(el.textContent,10)));
    const pickPack=()=>ui('#markers > g[data-placement]:not(:has(.assigned-ring))').first().click({timeout:4000});
    const drawShroud=async()=>{
      await ui('[data-tool=invis]').click();await click(320,480);await click(440,540);
    };
    await hit(0).click();
    assert.equal(await activeName(),p,'an empty pull stays selected after an entrance is added before it');
    await towardEntrance(0);
    await pickPack();
    await towardEntrance(0);
    await checkArrowColor(arrows.first(),0);
    await checkArrowColor(ui('#drawings .shroud-path').first(),0);
    assert.equal(await shroudArrow.count(),1);
    assert.equal(await shroudArrow.evaluate(el=>getComputedStyle(el).fill),await ui('.pull-card.selected').evaluate(el=>getComputedStyle(el).borderLeftColor));
    const [firstCount]=await counts();
    assert.ok(firstCount>0);
    const score=await ui('#total-percent').textContent();
    // The next pack goes straight to the new pull with no extra selection.
    await hit(1).click();await labels(s,a,p,b,q);
    await checkArrowColor(arrows.last(),1);
    assert.equal(await activeName(),q);
    assert.deepEqual(await counts(),[firstCount,0]);
    await pickPack();await labels(s,a,p,b,q);
    const [unchanged,secondCount]=await counts();
    assert.equal(unchanged,firstCount);assert.ok(secondCount>0);
    await ui('#undo').click();await labels(s,a,p,b,q);
    await ui('#undo').click();await labels(s,a,p);
    assert.equal(await activeName(),p);
    await drawShroud();await labels(s,a,p,s,q);
    assert.equal(await activeName(),q);
    assert.deepEqual(await counts(),[firstCount,0]);
    await pickPack();await labels(s,a,p,s,q);
    await checkArrowColor(ui('#drawings .shroud-path').last(),1);
    assert.deepEqual(await counts(),[firstCount,secondCount]);
    await ui('#undo').click();await labels(s,a,p,s,q);
    await ui('#undo').click();await labels(s,a,p);
    assert.equal(await ui('#drawings > g').count(),1);
    assert.equal(await activeName(),p);
    await hit(1).click();await labels(s,a,p,b,q);
    await hit(0).click();await labels(s,a,p,b,a,q);
    assert.equal(await arrows.count(),3);
    await checkArrowColor(arrows.nth(1),1);
    await checkArrowColor(arrows.nth(2),1);
    await warp.last().hover();
    assert.equal(await ui('.warpstone-route-arrow.arrow-active').getAttribute('data-action-id'),await warp.last().getAttribute('data-id'));
    await page.waitForFunction(()=>[...document.querySelectorAll('.warpstone-route-arrow:not(.arrow-active)')]
      .every(el=>Number(getComputedStyle(el).opacity)<.4));
    await hit(0).click();await labels(s,a,p,b,q);
    await drawShroud();await labels(s,a,p,b,s,q);
    assert.equal(await activeName(),q);
    const lineStyle=()=>ui('#drawings .annotation-line').last().evaluate(line=>{
      const {stroke,strokeWidth,filter}=getComputedStyle(line);return {stroke,strokeWidth,filter};
    });
    const cardStyle=()=>shroud.last().evaluate(card=>{
      const {backgroundColor,borderColor}=getComputedStyle(card);
      const {borderRadius,animationName,boxShadow}=getComputedStyle(card.querySelector('img.action-icon'));
      return {backgroundColor,borderColor,borderRadius,animationName,boxShadow};
    });
    const restingLine=await lineStyle(),restingCard=await cardStyle();
    await shroud.last().hover();
    assert.equal(await ui('#drawings .route-highlighted').getAttribute('data-drawing'),await shroud.last().getAttribute('data-id'));
    await checkReplay(shroud.last(),2);
    assert.deepEqual(await lineStyle(),restingLine);
    assert.deepEqual(await ui('#drawings .route-highlighted circle.relic-frame').evaluateAll(frames=>frames.map(r=>getComputedStyle(r).stroke)),
      ['rgb(255, 255, 255)','rgb(255, 255, 255)']);
    assert.equal(restingCard.borderRadius,'50%');
    assert.deepEqual(await cardStyle(),restingCard,'hover highlights the map only');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.deepEqual(await cardStyle(),restingCard);
    assert.deepEqual(await animations(),['mob-focus-fade','mob-focus-fade']);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await shroud.last().locator('.pull-delete').click();
    assert.equal(await ui('#drawings > g').count(),1);
    await labels(s,a,p,b,q);
    await hit(1).click();await labels(s,a,p,q);
    await ui('#undo').click();await labels(s,a,p,b,q);
    await warp.last().dragTo(shroud);
    await labels(b,s,a,p,q);
    await ui('#undo').click();await labels(s,a,p,b,q);
    assert.equal(await ui('#total-percent').textContent(),score);
    assert.equal(await ui('#pull-count').textContent(),'2');
    // Advancing to an existing populated pull must not steal an immediate
    // second click or create a third pull.
    await pickPack();
    await ui('.pull-card .pull-name').first().click();
    await hit(0).click();await labels(s,a,p,b,a,q);
    assert.equal(await activeName(),q);
    assert.deepEqual(await counts(),[firstCount,secondCount]);
    await hit(0).click();await labels(s,a,p,b,q);
    await ui('.pull-card .pull-name').first().click();
    await drawShroud();await labels(s,a,p,b,s,q);
    assert.equal(await activeName(),q);
    assert.deepEqual(await counts(),[firstCount,secondCount]);
    await ui('#undo').click();await labels(s,a,p,b,q);
    await ui('#storage-status[data-state=saved]').waitFor({state:'attached'});
    await page.reload();await ui('#map-loading').waitFor({state:'hidden'});
    await labels(s,a,p,b,q);
    await ui('#drawings [data-endpoint="1"]').click({button:'right'});
    await page.getByRole('menuitem',{name:'Delete Shroud'}).click();await labels(a,p,b,q);
    await ui('#undo').click();await labels(s,a,p,b,q);
    // A trailing Warpstone previews the actual color of the next new pull,
    // including when a custom color has taken the next slot in the palette.
    {
      const pulls=ui('.pull-card'),tail=warp.last();
      const arrow=ui('.warpstone-route-arrow[data-action-id="'+await tail.getAttribute('data-id')+'"]');
      const border=card=>card.evaluate(el=>getComputedStyle(el).borderLeftColor);
      const tailColor=async()=>{
        const color=await border(tail);
        assert.equal(await arrow.evaluate(el=>getComputedStyle(el).color),color);
        return color;
      };
      const secondColor=await border(pulls.last());
      const custom=await pulls.last().evaluate(el=>el.style.getPropertyValue('--pull-color').trim());
      await pulls.last().locator('.pull-delete').click();await labels(s,a,p,b);
      assert.equal(await tailColor(),secondColor);
      await ui('[data-action=rename]').click();
      await ui('#edit-pull-color').fill(custom);await ui('#apply-pull').click();
      assert.equal(await border(pulls.first()),secondColor);
      assert.equal(await border(warp.first()),secondColor);
      const preview=await tailColor();
      assert.notEqual(preview,secondColor);
      await ui('#add-pull').click();await labels(s,a,p,b,q);
      assert.equal(await border(pulls.last()),preview);
      assert.equal(await tailColor(),preview);
    }
    // This is a local display preference, including for previously saved routes.
    const toggle=page.getByRole('checkbox',{name:'Shroud & Warpstone arrows'});
    const layers=ui('#layers'),line=ui('#drawings [aria-label="Shroud"] .annotation-line');
    const checkPlainPath=async()=>{
      assert.equal(await arrows.count(),0);
      assert.equal(await shroudArrow.count(),0);
      assert.equal(await ui('#drawings .route-arrow-shadow').count(),0);
      assert.equal(await line.getAttribute('stroke-dasharray'),'7 6');
      assert.equal(await line.evaluate(el=>getComputedStyle(el).stroke),'rgb(187, 134, 252)');
      assert.equal(await line.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
      assert.ok(await line.evaluate(el=>{
        const icons=el.closest('[data-drawing]').querySelectorAll('.relic-frame');
        return [...el.points].every(({x,y},i)=>Math.hypot(x-icons[i].cx.baseVal.value,y-icons[i].cy.baseVal.value)<.01);
      }),'the plain dash connects the visible handles');
    };
    await layers.click();assert.ok(await toggle.isChecked());
    await toggle.uncheck();await layers.click();
    await labels(s,a,p,b,q);await checkPlainPath();
    await warp.first().hover();
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.warpstone-pair:has(.route-highlighted) .warpstone-link')).opacity==='1');
    await checkPlainPath();
    await ui('#storage-status[data-state=saved]').waitFor({state:'attached'});
    await page.reload();await ui('#map-loading').waitFor({state:'hidden'});
    await labels(s,a,p,b,q);await checkPlainPath();
    const handle=ui('#drawings [data-endpoint="0"]').first(),box=await handle.boundingBox();
    const originalPoints=await line.getAttribute('points');
    await handle.hover();await page.mouse.down();
    await page.mouse.move(box.x+45,box.y+55,{steps:4});
    await checkPlainPath();assert.notEqual(await line.getAttribute('points'),originalPoints);
    await page.mouse.up();await checkPlainPath();
    await layers.click();assert.equal(await toggle.isChecked(),false);
    await toggle.check();await layers.click();
    assert.equal(await arrows.count(),2);
    await towardEntrance(0);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Route actions passed: '+(url===origin?'server':'local file'));
  }
}finally{await browser?.close();server.kill();}
