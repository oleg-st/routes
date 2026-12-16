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

// A separating axis between the number's circle and the entrance's oval
// must leave space for the label's 1px outer stroke at every zoom.
function clearOf(label,gate){
  const dx=Math.abs(label.x-gate.x),dy=Math.abs(label.y-gate.y);
  for(let degree=0;degree<=90;degree++){
    const angle=degree*Math.PI/180,u=Math.cos(angle),v=Math.sin(angle);
    if(dx*u+dy*v>=label.rx+1+Math.hypot(gate.rx*u,gate.ry*v))return true;
  }
  return false;
}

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
  const geometry=()=>page.evaluate(()=>{
    const shape=el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return {x:x+width/2,y:y+height/2,rx:width/2,ry:height/2};
    };
    const labels=[...document.querySelectorAll('#pull-labels [data-pull-label]')].map(el=>({
      number:el.querySelector('text').textContent,...shape(el.querySelector('circle')),
    }));
    const gates=[...document.querySelectorAll('#warpstone-markers [data-warpstone]')].map(el=>({
      name:el.dataset.warpstone+(el.dataset.end==='0'?'A':'B'),...shape(el.querySelector('.warpstone-highlight')),
    }));
    return {labels,gates};
  });
  const gate=(await geometry()).gates.find(g=>g.name==='1A');
  await toggle.click();
  const original=await geometry();
  assert.equal(original.gates.length,0);
  assert.ok(!clearOf(original.labels[1],gate),'The fixture must exercise the collision with 1A');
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
}finally{await browser?.close();server.kill();}
