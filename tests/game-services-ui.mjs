import {difficultyOptions} from '../difficulty.js';
async function selectAffix(page,kind){const dungeon=await page.locator('#dungeon').inputValue(),current=Number(await page.locator('#difficulty').inputValue()),choice=difficultyOptions(dungeon).find(c=>c.value!==current&&c.modifiers.includes(kind));assert.ok(choice,'Available '+kind+' difficulty');await page.locator('#difficulty').selectOption(String(choice.value));}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {campfires} from '../data/map-campfires.js';
import {mapViews} from '../local-map-views.js';
import {modifierAvailable} from '../game-scoring.js';
const server=spawn(process.execPath,['scripts/server.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
let browser;
try{
 const origin=await new Promise((resolve,reject)=>{server.stdout.on('data',data=>{const m=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);if(m)resolve(m[0]);});server.on('error',reject);server.on('exit',code=>reject(Error('Server exited '+code)));});
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await page.goto(origin);await page.locator('#map-loading').waitFor({state:'hidden'});
 await page.locator('#dungeon').selectOption('Level.ID.ElfMines');
 await page.locator('#ghorn img').waitFor({state:'visible'});
 for(const id of ['shadow','empowered','ghorn','witch','warpstones','illusions']){
  const icon=await page.locator('#'+id+' img').boundingBox();
  assert.equal(icon.width,20,id+' toolbar icon width');assert.equal(icon.height,20,id+' toolbar icon height');
 }
 const dungeons=JSON.parse(fs.readFileSync('data/dungeons.json')),presets=JSON.parse(fs.readFileSync('data/modifier-placements.json'));
 for(const d of dungeons){
  await page.locator('#dungeon').selectOption(d.id);
  // Two consecutive maps may have the same number of campfires.
  await page.waitForFunction(path=>document.querySelector('#map-image')?.getAttribute('href')===path,mapViews(d)[0].path);
  await page.locator('#map-loading').waitFor({state:'hidden'});
  await page.waitForFunction(count=>document.querySelectorAll('[data-campfire]').length===count,campfires[d.id].length);
  assert.equal(await page.locator('[data-campfire]').count(),campfires[d.id].length,d.name);
  assert.equal(await page.locator('#map-start [aria-label="Dungeon start"]').count(),1,d.name+' start');
  const start=await page.locator('#map-start [aria-label="Dungeon start"]').boundingBox();
  const map=await page.locator('#map').boundingBox();
  assert.ok(start&&start.x+start.width>map.x&&start.x<map.x+map.width&&start.y+start.height>map.y&&start.y<map.y+map.height,d.name+' visible start');
  if(['Level.ID.DemonicRitual','Level.ID.MythicForest'].includes(d.id)){
   fs.mkdirSync('tmp/game-entrances-markers/screenshots',{recursive:true});
   await page.screenshot({path:'tmp/game-entrances-markers/screenshots/'+d.id+'.png'});
  }
  for(const kind of ['shadow','empowered','ghorn','witch']){
   const row=presets.dungeons[d.id],placed=kind==='shadow'||(kind==='empowered'?row.empowered.length:row[kind]);
   assert.equal(await page.locator('#'+kind).isEnabled(),modifierAvailable(d.id,kind)&&!!placed,d.name+' '+kind+' manual availability');
   if(!modifierAvailable(d.id,kind))assert.match(await page.locator('#'+kind).getAttribute('title'),/Unavailable in this dungeon/);
  }
  for(const kind of ['warpstones','illusions']){
   const button=page.locator('#'+kind),available=modifierAvailable(d.id,kind);
   assert.equal(await button.isVisible(),available,d.name+' '+kind+' visibility');
   assert.equal(await button.isEnabled(),available,d.name+' '+kind+' availability');
  }
  if(d.warpstones?.length){
   const toggle=page.locator('#warpstones');
   await toggle.click();
   // Nearby portals from different pairs in Wyrmheart need separate hover targets.
   const hits=page.locator('.warpstone-hit');
   assert.equal(await hits.count(),d.warpstones.length*2,d.name);
   const labels=await page.locator('[data-warpstone]').evaluateAll(ends=>ends.map(e=>[e.getAttribute('aria-label'),e.querySelector('text').textContent]));
   assert.deepEqual(labels,d.warpstones.flatMap((_,i)=>['A','B'].map(end=>['Warpstone '+(i+1)+end,String(i+1)])),d.name+' entrance labels');
   const pairs=await page.locator('.warpstone-pair').evaluateAll(groups=>groups.map(group=>({
    color:group.dataset.color,link:getComputedStyle(group.querySelector('.warpstone-link')).stroke,
    rims:[...group.querySelectorAll('.warpstone-rim')].map(rim=>getComputedStyle(rim).stroke),
   })));
   assert.deepEqual(pairs.map(p=>p.color),d.warpstones.map(([stone])=>stone.color),d.name);
   assert.equal(new Set(pairs.map(p=>p.link)).size,pairs.length,d.name+' distinct portal colors');
   for(const {link,rims} of pairs)assert.deepEqual(rims,[link,link],d.name+' matching rims and link');
   assert.ok(await hits.evaluateAll(ends=>ends.every(end=>{
    const {x,y,width,height}=end.getBoundingClientRect();
    return height>width&&document.elementFromPoint(x+width/2,y+height/2)===end;
   })),d.name+' portal centers are independently reachable');
   await page.locator('#undo').click();
   assert.equal(await hits.count(),0);
  }
  if(modifierAvailable(d.id,'shadow')){
   await selectAffix(page,'shadow');assert.equal(await page.locator('#shadow').getAttribute('aria-pressed'),'true');
   await page.locator('#undo').click();
  }
  for(const kind of ['ghorn','witch'])if(presets.dungeons[d.id][kind]&&modifierAvailable(d.id,kind)){
   await selectAffix(page,kind);
   assert.equal(await page.locator(`[data-placement="modifier:${kind}"]`).count(),1,d.name+' '+kind);
   const portrait=page.locator(`[data-placement="modifier:${kind}"] image`);
   assert.equal(await portrait.count(),1,d.name+' '+kind+' game portrait');
   assert.ok(await portrait.evaluate(async e=>{const i=new Image();i.src=e.getAttribute('href');await i.decode();return i.naturalWidth>0;}));
   if(d.id==='Level.ID.MythicForest'&&kind==='witch'){fs.mkdirSync('tmp/game-services/screenshots',{recursive:true});await page.screenshot({path:'tmp/game-services/screenshots/grove-witch.png'});}
   await page.locator('#undo').click();
  }
 }
 const icons=(await import('../scripts/image-assets.mjs')).usedImages().filter(p=>/^images\/(?:modifiers|pois|hero-items|relics)\//.test(p));
 for(const src of icons)assert.ok(await page.evaluate(async src=>{const i=new Image();i.src=src;await i.decode();return i.naturalWidth>0;},src));
 assert.deepEqual(errors,[]);console.log(dungeons.length+' dungeons and entrances, modifier availability, campfires, available modifier portraits, '+icons.length+' native icons: browser checks passed.');
}finally{await browser?.close();server.kill();server.stdout.destroy();server.stderr.destroy();server.unref();}
