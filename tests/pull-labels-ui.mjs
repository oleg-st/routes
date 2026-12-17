import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {encodeRoute,newRoute,newPull,routeShareHash} from '../route-model.js';

// Wyrmheart: the middle of the second pull sits on Warpstone 1A.
const dungeon=JSON.parse(readFileSync('data/dungeons.json')).find(d=>d.id==='Level.ID.IceCave');
const route=newRoute(dungeon,dungeon.routeBuildId);
const members=(...packs)=>dungeon.enemies.filter(p=>packs.includes(p.packId)).map(p=>p.placementId);
route.pulls[0].enemies=members(
  'pack-game-9bce258a430376232f7bb7c6','pack-game-66cff388848d07ce733cbda4','pack-game-67eab02b9fc6fdd97afa02c6',
  'pack-game-2e46d374f9a7c70bff4103f6','pack-game-d3eb514e3167af0092b8e0a7');
route.pulls.push({...newPull(1),enemies:members(
  'pack-game-96e89d1548967cdb5e9f79a3','pack-game-625522b6c2b125e4ab65d6d7','pack-game-d8fa5b8b54bf4609baa5de9c',
  'pack-game-9f7bc1db68f27038c7c3723e','pack-game-459de630ef8e7ae45ebae659','pack-game-637db865ac292d0937a24281',
  'pack-game-cc7dbe4a5cbb5ddf44067191')});
route.affixOverrides={warpstones:true};
const hash=routeShareHash(await encodeRoute(route,dungeon));

// Look for a separating axis between a disk and an oval on screen.
// Include the number's 1px outer stroke when testing a pull label.
function clearOf(disk,oval,outline=1){
  const dx=Math.abs(disk.x-oval.x),dy=Math.abs(disk.y-oval.y);
  if(Math.abs(oval.rx-oval.ry)<.001)return Math.hypot(dx,dy)>=disk.rx+outline+oval.rx;
  for(let degree=0;degree<=90;degree++){
    const angle=degree*Math.PI/180,u=Math.cos(angle),v=Math.sin(angle);
    if(dx*u+dy*v>=disk.rx+outline+Math.hypot(oval.rx*u,oval.ry*v))return true;
  }
  return false;
}

// Sample the rendered curve and the full arrowhead outline in screen
// space every half pixel, including endpoints, regardless of path shape.
const arrowParts=arrows=>arrows.evaluateAll(groups=>groups.flatMap(group=>
  [...group.querySelectorAll('.warpstone-shaft,.route-arrowhead')].map(path=>{
    const shaft=path.classList.contains('warpstone-shaft'),style=getComputedStyle(path);
    const matrix=path.getScreenCTM(),length=path.getTotalLength(),scale=Math.hypot(matrix.a,matrix.b);
    const steps=Math.ceil(length*scale*2),rx=parseFloat(style.strokeWidth)*scale/2;
    const points=Array.from({length:steps+1},(_,i)=>{
      const {x,y}=path.getPointAtLength(length*i/steps).matrixTransform(matrix);
      return {x,y,rx};
    });
    return {part:shaft?'shaft':'head',color:shaft?style.stroke:style.fill,points};
  })
));

// A pack of two bosses can change orientation during marker separation.
// Project the previous center through the new camera, independent of the hull.
const labelStep=(map,previous=[])=>map.evaluate((svg,previous)=>{
  const screen=svg.getScreenCTM(),toMap=screen.inverse();
  return [...svg.querySelectorAll('#pull-labels [data-pull-label]')].map((el,i)=>{
    const box=el.querySelector('circle').getBoundingClientRect();
    const center=new DOMPoint(box.x+box.width/2,box.y+box.height/2);
    const {x,y}=center.matrixTransform(toMap);
    const old=previous[i],expected=old?new DOMPoint(old.x,old.y).matrixTransform(screen):center;
    return {x,y,diameter:box.width,move:Math.hypot(center.x-expected.x,center.y-expected.y)};
  });
},previous);

const server=spawn(process.execPath,['scripts/server.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
let browser;
try{
  const origin=await new Promise((resolve,reject)=>{
    server.stdout.on('data',data=>{const url=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);if(url)resolve(url[0]);});
    server.on('error',reject);server.on('exit',code=>reject(Error('Server exited '+code)));
  });
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/'+hash);
  await page.locator('#map-loading').waitFor({state:'hidden'});
  const map=page.locator('#map'),toggle=page.locator('#warpstones');
  await page.locator('[data-warpstone="1"][data-end="0"]').waitFor();
  const geometry=(surface=page)=>surface.evaluate(()=>{
    const shape=el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return {x:x+width/2,y:y+height/2,rx:width/2,ry:height/2};
    };
    const labels=[...document.querySelectorAll('#pull-labels [data-pull-label]')].map(el=>{
      const outline=document.querySelector(`[data-pull-outline="${el.dataset.pullLabel}"] polygon`);
      const label=shape(el.querySelector('circle'));
      const matrix=outline.getScreenCTM(),center=new DOMPoint(label.x,label.y).matrixTransform(matrix.inverse());
      // Measure against the real edges, since the corners of a pull's bounds can be empty.
      const vertices=[...outline.points].map(p=>p.matrixTransform(matrix));
      const edge=Math.min(...vertices.map((p,i)=>{
        const q=vertices[(i+1)%vertices.length],dx=q.x-p.x,dy=q.y-p.y;
        const t=Math.max(0,Math.min(1,((label.x-p.x)*dx+(label.y-p.y)*dy)/(dx*dx+dy*dy)));
        return Math.hypot(label.x-p.x-t*dx,label.y-p.y-t*dy);
      }));
      return {number:el.querySelector('text').textContent,...label,box:shape(outline),inside:outline.isPointInFill(center),edge};
    });
    const mobs=[...document.querySelectorAll('#markers .mob-ring')].map(el=>({
      name:el.parentElement.getAttribute('aria-label'),assigned:el.classList.contains('assigned-ring'),
      ...shape(el),stroke:parseFloat(getComputedStyle(el).strokeWidth)/2,
    }));
    const gates=[...document.querySelectorAll('#warpstone-markers [data-warpstone]')].map(el=>({
      name:el.dataset.warpstone+(el.dataset.end==='0'?'A':'B'),...shape(el.querySelector('.warpstone-highlight')),
    }));
    return {labels,gates,mobs};
  });
  const gate=(await geometry()).gates.find(g=>g.name==='1A');
  await toggle.click();
  const original=await geometry();
  assert.equal(original.gates.length,0);
  // The symmetric padding of the pull outline preserves the mob bounds' center.
  const {box,rx}=original.labels[1];
  assert.ok(!clearOf({x:box.x,y:box.y,rx},gate),'The fixture must exercise the collision with 1A');
  await toggle.click();
  const views=new Set(),overlaps=[];
  for(const deltaY of [0,-200,-200,-200,-300,900]){
    if(deltaY)await map.dispatchEvent('wheel',{clientX:gate.x,clientY:gate.y,deltaY});
    views.add(await map.getAttribute('viewBox'));
    const {labels,gates}=await geometry();
    assert.deepEqual(labels.map(l=>l.number),['1','2']);
    assert.equal(gates.length,8);
    for(const label of labels)for(const entrance of gates){
      if(!clearOf(label,entrance))overlaps.push(`Pull ${label.number} overlaps Warpstone ${entrance.name} at radius ${entrance.rx}px`);
    }
  }
  assert.ok(views.size>=5,'Wheel input must exercise multiple zoom levels');
  assert.deepEqual(overlaps,[]);
  assert.deepEqual(errors,[]);
  console.log('Wyrmheart pull numbers clear all eight Warpstone entrances at every tested zoom.');

  // In this shared route the red 2A arrow used to start behind 4A and
  // disappear under Pull 1 near the exit. Use a fresh, empty route store.
  for(const viewport of [{width:1440,height:1000},{width:820,height:850}]){
    const shared=await browser.newPage({viewport});
    shared.on('pageerror',error=>errors.push(error.message));
    await shared.goto(origin+'/'+routeShareHash('R5.AEUCj6UlHGCGt5x80ZK88k757ZpFytOK8A'));
    await shared.locator('#map-loading').waitFor({state:'hidden'});
    const action=shared.locator('[data-route-action=warpstone]').filter({hasText:'Warpstone 2A'});
    const arrow=shared.locator(`.warpstone-route-arrow[data-action-id="${await action.getAttribute('data-id')}"]`);
    const red=await shared.locator('.pull-card').first().evaluate(el=>getComputedStyle(el).borderLeftColor);
    const entrance=(await geometry(shared)).gates.find(g=>g.name==='2A');
    const sharedMap=shared.locator('#map'),arrowViews=new Set(),crossings=[];
    const viewWidth=()=>sharedMap.evaluate(el=>el.viewBox.baseVal.width),fit=await viewWidth();
    for(const deltaY of [0,-100,-300,-200,-200,-200,600,400]){
      if(deltaY)await sharedMap.dispatchEvent('wheel',{clientX:entrance.x,clientY:entrance.y,deltaY});
      const zoom=(fit/await viewWidth()).toFixed(2)+'x';
      arrowViews.add(zoom);
      const {labels,gates}=await geometry(shared);
      const neighbor=gates.find(g=>g.name==='4A'),pull=labels.find(l=>l.number==='1');
      const parts=await arrowParts(arrow);
      assert.ok(parts.some(p=>p.part==='head')&&parts.some(p=>p.part==='shaft'));
      for(const {part,color,points} of parts){
        assert.equal(color,red);
        assert.ok(points.length>1);
        if(points.some(p=>!clearOf(p,neighbor,0)))crossings.push(`2A ${part} crosses Warpstone 4A at ${zoom}`);
        if(points.some(p=>!clearOf(p,pull)))crossings.push(`2A ${part} crosses Pull 1 at ${zoom}`);
      }
    }
    assert.ok(arrowViews.size>=6);
    assert.deepEqual(crossings,[],`Arrow collisions at ${viewport.width}×${viewport.height}`);
    await shared.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Wyrmheart Warpstone 2A arrow clears Warpstone 4A and Pull 1 at every tested zoom.');

  // The first three Wyrmheart numbers used to obscure portraits at map fit.
  // Grove includes multiple trips through the same Warpstone.
  const wyrmheart={name:'Wyrmheart',code:'R5.AEUChemEORlIQIiKxdC8EN7zj0XSX8JFgrrjyxLxcrRIr3Q',
    pulls:4,assigned:54,gates:8,arrows:3};
  const grove={name:'Everdawn Grove',code:'R5.AEYBQbpEsnmIL6uU5UNIipXum3gMgAL4Ia7jxFGS9V3hl0P1y-dszOfxsxVM9zpVQ9XG77NzuZEZlZwA',
    pulls:5,assigned:64,gates:6,arrows:5};
  const wide={...grove,viewport:{width:1669,height:1120}};
  // At 820px wide, one wheel step used to put Grove labels 1 and 3 onto
  // mobs. The first free spot can be farther from the outline at this size.
  const narrow={...grove,viewport:{width:820,height:850},maxEdge:43};
  for(const fixture of [wyrmheart,grove,wide,narrow]){
    const viewport=fixture.viewport??{width:1440,height:1000};
    const crowded=await browser.newPage({viewport});
    crowded.on('pageerror',error=>errors.push(error.message));
    await crowded.goto(origin+'/'+routeShareHash(fixture.code));
    await crowded.locator('#map-loading').waitFor({state:'hidden'});
    await crowded.locator('#pull-labels [data-pull-label]').nth(fixture.pulls-1).waitFor();
    const area=crowded.locator('#map'),initial=await geometry(crowded),center=initial.labels[1].box;
    const width=()=>area.evaluate(el=>el.viewBox.baseVal.width),fullWidth=await width();
    const wheel=deltaY=>area.dispatchEvent('wheel',{clientX:center.x,clientY:center.y,deltaY});
    if(fixture===wide){
      for(const label of initial.labels.slice(0,3)){
        assert.ok(label.inside&&label.edge>=label.rx+1,`Grove Pull ${label.number} should fit fully inside its outline at map fit`);
      }
    }
    if(fixture.code===grove.code){
      // Count only jumps larger than the label's diameter in the new frame.
      const jumps=initial.labels.map(()=>0);
      let previous=await labelStep(area);
      for(const deltaY of [-25,25]){
        for(let step=0;step<24;step++){
          await wheel(deltaY);
          previous=await labelStep(area,previous);
          assert.equal(previous.length,fixture.pulls);
          for(const [i,label] of previous.entries())if(label.move>label.diameter)jumps[i]++;
        }
        if(deltaY<0)assert.ok(fullWidth/await width()>2,'Zoom must at least double during the small wheel steps');
      }
      console.log(`Grove (${viewport.width}px) jumps by pull over 48 small zoom steps: ${jumps.join(', ')}.`);
      assert.deepEqual(jumps,Array(fixture.pulls).fill(0),'Grove labels should stay anchored while zooming');
    }
    const collisions=[],zooms=[];
    for(const deltaY of [0,-100,-300,-200,-200,-1600,2400]){
      if(deltaY)await wheel(deltaY);
      const zoom=+(fullWidth/await width()).toFixed(2);
      zooms.push(zoom);
      const {labels,gates,mobs}=await geometry(crowded);
      const arrows=await arrowParts(crowded.locator('.warpstone-route-arrow'));
      assert.deepEqual(labels.map(l=>l.number),Array.from({length:fixture.pulls},(_,i)=>String(i+1)));
      assert.equal(mobs.filter(m=>m.assigned).length,fixture.assigned);
      assert.equal(gates.length,fixture.gates);
      for(const part of ['shaft','head'])assert.equal(arrows.filter(a=>a.part===part).length,fixture.arrows);
      for(const [i,label] of labels.entries()){
        const where=`${fixture.name} (${viewport.width}px) Pull ${label.number} at ${zoom}x`;
        const mob=mobs.find(m=>!clearOf(label,m,1+m.stroke));
        if(mob)collisions.push(`${where} overlaps ${mob.name}`);
        for(const other of labels.slice(i+1))if(!clearOf(label,other,2))collisions.push(`${where} overlaps Pull ${other.number}`);
        for(const gate of gates)if(!clearOf(label,gate))collisions.push(`${where} overlaps Warpstone ${gate.name}`);
        for(const {part,points} of arrows)if(points.some(p=>!clearOf(p,label)))collisions.push(`${where} overlaps arrow ${part}`);
        if(!label.inside)assert.ok(label.edge<=(fixture.maxEdge??3*label.rx),`${where} is ${label.edge}px from the outline`);
      }
    }
    assert.equal(zooms[0],1);assert.equal(Math.max(...zooms),24);assert.equal(zooms.at(-1),1);
    assert.deepEqual(collisions,[]);
    if(fixture===wide){
      // Editing a pull while zoomed in invalidates its overview position.
      // Give it a new anchor and follow it on the first way back out.
      await wheel(-600);
      const target=crowded.locator('#markers > g[data-placement]:not(:has(.assigned-ring))').first();
      const id=await target.getAttribute('data-placement');
      const marker=crowded.locator(`#markers > g[data-placement="${id}"]`);
      for(let i=0;i<fixture.pulls;i++){
        await crowded.locator('.pull-card').nth(i).dispatchEvent('click');
        await marker.dispatchEvent('click');
        assert.equal(await marker.locator('.assigned-ring').count(),1);
        await marker.dispatchEvent('click');
        assert.equal(await marker.locator('.assigned-ring').count(),0);
      }
      let prev=await labelStep(area);
      for(let i=0;i<24;i++){
        await wheel(25);
        prev=await labelStep(area,prev);
        for(const [j,label] of prev.entries()){
          assert.ok(label.move<=label.diameter,`Edited Pull ${j+1} jumped ${label.move}px at step ${i+1}`);
        }
      }
    }
    assert.deepEqual(errors,[]);
    await crowded.close();
    console.log(`${fixture.name} (${viewport.width}px) pull numbers avoid mobs, other numbers, Warpstones and arrows from map fit to maximum zoom.`);
  }
}finally{await browser?.close();server.kill();}
