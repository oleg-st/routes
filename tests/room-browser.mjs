import {difficultyOptions} from '../difficulty.js';
import {encodeRoute,newRoute,routeShareHash} from '../route-model.js';
async function selectAffix(page,kind){const dungeon=await page.locator('#dungeon').inputValue(),current=Number(await page.locator('#difficulty').inputValue()),choice=difficultyOptions(dungeon).find(c=>c.value!==current&&c.modifiers.includes(kind));assert.ok(choice,'Available '+kind+' difficulty');await page.locator('#difficulty').selectOption(String(choice.value));}
// Native RTCPeerConnection + Trystero in independent browser profiles.
// Deterministic mode replaces only the Nostr relay, never the WebRTC transport.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const realPublic=process.env.RT_PUBLIC_SIGNALING==='1',site=process.env.RT_SITE==='1';
const bundle=site?null:await build({entryPoints:['app.js'],bundle:true,format:'esm',write:false,alias:{'loro-crdt':'loro-crdt/base64'},plugins:realPublic?[]:[{name:'local-signaling',setup(b){
  b.onLoad({filter:/[/\\]room-config\.js$/},()=>({loader:'js',contents:"export const roomAppId='route-together-browser-test';export const roomTransportConfig={relayConfig:{urls:['wss://relay.route-together.test'],redundancy:1},rtcConfig:{iceServers:[]},_test_only_mdnsHostFallbackToLoopback:true};"}));
  // Failed automatic TURN must still allow real direct WebRTC and route synchronization.
  b.onLoad({filter:/[/\\]turn-service-config\.js$/},()=>({loader:'js',contents:"export const turnServiceConfig={endpoint:'https://relay.test/credentials',siteKey:'test-public-key'};"}));
  b.onLoad({filter:/[/\\]turn-verification\.js$/},()=>({loader:'js',contents:"export async function verifyTurnstile(){window.turnAttempts=(window.turnAttempts||0)+1;throw new Error('Connection verification failed. Reconnect to try again.');}"}));
}}]});
const root=path.resolve(site?'dist':'.'),prefix=site?'/RoutePlanner/':'/';
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');if(!url.pathname.startsWith(prefix)){res.writeHead(404).end();return;}
  const file=path.resolve(root,url.pathname.slice(prefix.length)||'index.html');if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,bytes)=>{if(error){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.avif':'image/avif'}[path.extname(file)]||'application/octet-stream'});res.end(bytes);});
});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;const sockets=new Map(),events=[];
function relay(ws){
  const subscriptions=new Map();sockets.set(ws,subscriptions);
  const matches=(e,f)=>(!f.kinds||f.kinds.includes(e.kind))&&(!f['#x']||e.tags?.some(([k,v])=>k==='x'&&f['#x'].includes(v)))&&(!f.since||e.created_at>=f.since);
  ws.onMessage(message=>{
    const [type,id,...rest]=JSON.parse(String(message));
    if(type==='REQ'){subscriptions.set(id,rest);for(const e of events)if(rest.some(f=>matches(e,f)))ws.send(JSON.stringify(['EVENT',id,e]));ws.send(JSON.stringify(['EOSE',id]));}
    if(type==='CLOSE')subscriptions.delete(id);
    if(type==='EVENT'){const e=id;events.push(e);for(const [socket,subs]of sockets)for(const [sub,filters]of subs)if(filters.some(f=>matches(e,f)))socket.send(JSON.stringify(['EVENT',sub,e]));ws.send(JSON.stringify(['OK',e.id,true,'']));}
  });ws.onClose(()=>sockets.delete(ws));
}
const {buildId}=JSON.parse(fs.readFileSync('data/manifest.json'));
function bookmarks(page){
  return page.evaluate(build=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('fellowship-route-together-'+build);
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('bookmarks')){
        db.close();
        reject(new Error('Missing bookmarks store for build '+build));
        return;
      }
      const read=db.transaction('bookmarks').objectStore('bookmarks').getAll();
      read.onsuccess=()=>resolve(read.result);
      read.onerror=()=>reject(read.error);
      db.close();
    };
  }),buildId);
}
async function saveChoice(page,action){
  await page.locator('#route-save-'+action).click();
  await page.locator('#route-save-dialog').waitFor({state:'hidden'});
}
function failBookmarkSaves(page,count){
  return page.evaluate(failures=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name!=='bookmarks')return put.apply(this,args);
      if(--failures===0)IDBObjectStore.prototype.put=put;
      throw new Error('Save failed');
    };
  },count);
}
async function checkRoomActions(host,guest,viewer){
  const all=[host,guest,viewer];
  const shroud='[data-route-action="shroud"]',stone='[data-route-action="warpstone"]';
  const entrance=end=>'[data-warpstone="1"][data-end="'+end+'"]';
  const shared=(...labels)=>Promise.all(all.map(p=>p.waitForFunction(([expected,count])=>
    document.querySelector('#room-status').dataset.sync==='synced'&&
    document.querySelector('#pull-count').textContent===String(count)&&
    [...document.querySelectorAll('#pulls .pull-name')].map(e=>e.textContent.trim()).join('|')===expected,
    [labels.join('|'),labels.filter(name=>name.startsWith('Pull ')).length])));
  // The guest drew the Shroud before the spectator joined.
  await shared('Shroud','Pull 1','Pull 2');
  const selected=()=>Promise.all(all.map(p=>p.locator('.pull-card.selected .pull-name').textContent()));
  const counts=expected=>Promise.all(all.map(p=>p.waitForFunction(values=>{
    const cards=[...document.querySelectorAll('.pull-card .pull-mob-count')];
    return cards.length===values.length&&cards.every((card,i)=>parseInt(card.textContent,10)===values[i]);
  },expected)));
  const checkShroudArrow=count=>Promise.all(all.map(async p=>{
    assert.equal(await p.locator('#drawings [aria-label="Shroud"] .route-arrowhead').count(),count);
  }));
  const checkColors=(...nextPulls)=>Promise.all(all.map(async p=>{
    // Reordering can put a pull under a stationary cursor. Compare resting
    // backgrounds without the pull's own hover treatment.
    await p.mouse.move(0,0);
    const {pulls,cards,paths}=await p.evaluate(()=>{
      const border=el=>getComputedStyle(el).borderLeftColor;
      const pulls=[...document.querySelectorAll('#pulls .pull-card')].map(el=>({
        color:border(el),background:getComputedStyle(el).backgroundColor,
      }));
      const cards=[...document.querySelectorAll('#pulls .route-action')].map(el=>({
        id:el.dataset.id,kind:el.dataset.routeAction,color:border(el),background:getComputedStyle(el).backgroundColor,
        inactive:el.classList.contains('is-inactive'),
      }));
      const paths=[...document.querySelectorAll('.warpstone-route-arrow[data-action-id],#drawings .shroud-path')].map(group=>{
        const id=group.dataset.actionId??group.closest('[data-drawing]').dataset.drawing;
        const shaft=group.querySelector('.warpstone-shaft,.annotation-line'),head=group.querySelector('.route-arrowhead');
        return {id,color:getComputedStyle(shaft).stroke,head:head&&getComputedStyle(head).fill};
      });
      return {pulls,cards,paths};
    });
    assert.equal(cards.length,nextPulls.length);
    assert.equal(paths.length,cards.filter(card=>!card.inactive).length);
    for(const [i,card] of cards.entries()){
      const path=paths.find(path=>path.id===card.id);
      if(card.inactive){assert.equal(path,undefined);continue;}
      const n=nextPulls[i],next=pulls[n-1].color;
      assert.deepEqual({color:card.color,background:card.background},pulls[n-1]);
      assert.ok(path,card.kind+' path missing');
      if(card.kind==='warpstone'||path.head)assert.equal(path.head,next);
      assert.equal(path.color,next);
    }
  }));
  // Only the guest who adds the route action advances. Both the existing and
  // newly created next pull must be empty, and a single undo restores the list.
  await host.locator('.pull-card .pull-name').last().click();
  await viewer.locator('.pull-card .pull-name').first().click();
  for(const [index,action] of [[1,'Warpstone 1A'],[0,'Warpstone 1A'],[1,'Shroud']]){
    await guest.locator('.pull-card .pull-name').nth(index).click();
    await guest.locator('#markers > g[data-placement]').first().press('Enter');
    const n=parseInt(await guest.locator('.pull-card.selected .pull-mob-count').innerText(),10);
    assert.ok(n>0);
    const before=index?[0,n]:[n,0];
    await counts(before);
    if(action==='Shroud'){
      const map=await guest.locator('#map').boundingBox();
      await guest.locator('[data-tool=invis]').click();
      for(const x of [280,600])await guest.mouse.click(map.x+x,map.y+600);
    }else await guest.locator(entrance(0)+' .warpstone-hit').click();
    if(index)await shared('Shroud','Pull 1','Pull 2',action,'Pull 3');
    else await shared('Shroud','Pull 1',action,'Pull 2');
    if(action==='Shroud')await checkColors(1,3);
    await counts(index?[0,n,0]:before);
    assert.deepEqual(await selected(),['Pull 2',index?'Pull 3':'Pull 2','Pull 1']);
    await guest.locator('#undo').click();
    await shared('Shroud','Pull 1','Pull 2');
    if(action==='Shroud')await checkColors(1);
    await counts(before);
    const [leader,,spectator]=await selected();
    assert.deepEqual([leader,spectator],['Pull 2','Pull 1']);
    await guest.locator('#undo').click();
    await counts([0,0]);
  }
  await guest.locator('.pull-card .pull-name').first().click();
  // Both editors now use the same pair, entering through opposite ends.
  await host.locator('#pulls .pull-card').first().click();
  await host.locator(entrance(0)+' .warpstone-hit').click();
  await shared('Shroud','Warpstone 1A','Pull 1','Pull 2');
  await guest.locator('#pulls .pull-card').last().click();
  await guest.locator(entrance(1)+' .warpstone-hit').click();
  await shared('Shroud','Warpstone 1A','Pull 1','Warpstone 1B','Pull 2');
  await checkColors(1,1,2);
  await checkShroudArrow(1);

  // The spectator's display setting must not affect the shared route or either editor.
  await viewer.locator('#layers').click();
  const showArrows=viewer.locator('#layers-panel #show-route-arrows');
  assert.ok(await showArrows.isChecked());
  await showArrows.uncheck();
  await shared('Shroud','Warpstone 1A','Pull 1','Warpstone 1B','Pull 2');
  for(const p of all){
    assert.equal(await p.locator('.warpstone-route-arrow').count(),p===viewer?0:2);
    assert.equal(await p.locator('#drawings .shroud-path').count(),p===viewer?0:1);
    assert.equal(await p.locator('#drawings [aria-label="Arrow"] .annotation-line').count(),1);
  }
  await showArrows.check();await viewer.locator('#layers').click();
  await shared('Shroud','Warpstone 1A','Pull 1','Warpstone 1B','Pull 2');
  await checkColors(1,1,2);
  await checkShroudArrow(1);

  assert.ok(await viewer.locator('[data-tool=invis]').isDisabled());
  for(const card of await viewer.locator('.route-action').all()){
    assert.ok(await card.locator('.pull-delete').isDisabled());
    assert.equal(await card.getAttribute('draggable'),'false');
  }
  const frames=viewer.locator('#drawings [aria-label="Shroud"] .annotation-handle circle.relic-frame');
  const strokes=()=>frames.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).stroke));
  const original=await strokes(),white='rgb(255, 255, 255)';
  assert.equal(original.length,2);
  assert.ok(original.every(color=>color!==white));
  await frames.first().hover();
  assert.deepEqual(await strokes(),[white,white]);
  await viewer.mouse.move(0,0);
  assert.deepEqual(await strokes(),original);
  const rings=viewer.locator('#action-highlight circle');
  const replay=async(card,count)=>{
    const check=async()=>assert.deepEqual(await rings.evaluateAll(nodes=>nodes.map(node=>
      node.classList.contains('action-focus-ring')&&getComputedStyle(node).animationName!=='none')),Array(count).fill(true));
    await card.hover();await check();
    for(let i=0;i<2;i++){
      const previous=await rings.elementHandles();
      await card.click();await check();
      for(const ring of previous){
        assert.equal(await ring.evaluate(node=>node.isConnected),false,'Each click must replace every pulse ring');
        await ring.dispose();
      }
    }
    assert.ok(await card.locator('.pull-delete').isDisabled());
    assert.equal(await card.getAttribute('draggable'),'false');
  };
  await replay(viewer.locator(shroud),2);
  assert.equal(await viewer.locator('#drawings .route-highlighted').getAttribute('data-drawing'),
    await viewer.locator(shroud).getAttribute('data-id'));
  for(const end of [0,1]){
    await replay(viewer.locator(stone).nth(end),1);
    assert.equal(await viewer.locator(entrance(end)+'.route-highlighted').count(),1);
    assert.equal(await viewer.locator(entrance(end)).getAttribute('aria-disabled'),'true');
  }
  await viewer.locator(shroud).press('Alt+ArrowDown');
  await viewer.locator(entrance(0)).press('Enter');
  await shared('Shroud','Warpstone 1A','Pull 1','Warpstone 1B','Pull 2');

  // Move another editor's action across a pull, then move the pull itself.
  await guest.locator(stone).first().dragTo(guest.locator('.pull-card').first());
  await shared('Shroud','Pull 1','Warpstone 1A','Warpstone 1B','Pull 2');
  await checkColors(1,2,2);
  await checkShroudArrow(0);
  await host.locator('.pull-card').first().press('Alt+ArrowUp');
  await shared('Pull 1','Shroud','Warpstone 1A','Warpstone 1B','Pull 2');
  await checkColors(2,2,2);
  await checkShroudArrow(1);

  // Keep the entrance out of view so a disabled card cannot silently pan to it.
  const viewerMap=viewer.locator('#map'),bounds=await viewerMap.boundingBox();
  const hit=await viewer.locator(entrance(0)+' .warpstone-hit').boundingBox();
  const farSide=hit.x+hit.width/2<bounds.x+bounds.width/2 ? .9 : .1;
  await viewerMap.dispatchEvent('wheel',{clientX:bounds.x+bounds.width*farSide,clientY:bounds.y+bounds.height/2,deltaY:-1400});
  const zoomed=await viewerMap.getAttribute('viewBox');
  const toggleStones=async enabled=>{
    await host.locator('#warpstones').click();
    await Promise.all(all.map(p=>p.waitForFunction(value=>
      document.querySelector('#warpstones').getAttribute('aria-pressed')===String(value),enabled)));
    await shared('Pull 1','Shroud','Warpstone 1A','Warpstone 1B','Pull 2');
    await checkColors(2,2,2);
    for(const p of all){
      assert.equal(await p.locator(stone+'.is-inactive').count(),enabled?0:2);
      assert.deepEqual(await p.locator(stone+' .action-status:visible').allTextContents(),enabled?[]:['Disabled','Disabled']);
      assert.equal(await p.locator(entrance(0)).count(),Number(enabled));
    }
  };
  await toggleStones(false);
  await checkShroudArrow(0);
  for(const p of all){
    const card=p.locator(stone).first(),highlight=p.locator('#action-highlight circle,#map .route-highlighted');
    assert.equal(await card.getAttribute('draggable'),String(p!==viewer));
    assert.equal(await card.locator('.pull-delete').isDisabled(),p===viewer);
    await card.hover();assert.equal(await highlight.count(),0);
    await card.click();assert.equal(await highlight.count(),0);
  }
  assert.equal(await viewerMap.getAttribute('viewBox'),zoomed);
  // With the entrance disabled, the next pull supplies Shroud's target.
  await guest.locator('.pull-card .pull-name').last().click();
  await guest.locator('#markers > g[data-placement]').first().press('Enter');
  const members=parseInt(await guest.locator('.pull-card.selected .pull-mob-count').innerText(),10);
  assert.ok(members>0);await counts([0,members]);
  await checkShroudArrow(1);await checkColors(2,2,2);
  await guest.locator('#undo').click();await counts([0,0]);await checkShroudArrow(0);
  // Inactive cards can still be reordered and explicitly removed by editors.
  await guest.locator(stone).first().press('Alt+ArrowDown');
  await shared('Pull 1','Shroud','Warpstone 1B','Warpstone 1A','Pull 2');
  await guest.locator(stone+' .pull-delete').first().click();
  await shared('Pull 1','Shroud','Warpstone 1A','Pull 2');
  await guest.locator('#undo').click();
  await shared('Pull 1','Shroud','Warpstone 1B','Warpstone 1A','Pull 2');
  await guest.locator('#undo').click();
  await shared('Pull 1','Shroud','Warpstone 1A','Warpstone 1B','Pull 2');
  await toggleStones(true);
  await checkShroudArrow(1);
  await replay(viewer.locator(stone).first(),1);
  assert.notEqual(await viewerMap.getAttribute('viewBox'),zoomed);
  await viewerMap.press('f');

  await host.locator(shroud).dragTo(host.locator('.pull-card').first());
  await shared('Shroud','Pull 1','Warpstone 1A','Warpstone 1B','Pull 2');
  await checkColors(1,2,2);
  await guest.locator(stone+' .pull-delete').first().click();
  await shared('Shroud','Pull 1','Warpstone 1B','Pull 2');
  await checkColors(1,2);
  await host.locator(stone+' .pull-delete').click();
  await shared('Shroud','Pull 1','Pull 2');
  await checkColors(1);
  await host.locator(shroud+' .pull-delete').click();
  await shared('Pull 1','Pull 2');
  await checkColors();
  for(const p of all)assert.equal(await p.locator('#drawings > g').count(),4);
  await host.locator('#undo').click();
  await shared('Shroud','Pull 1','Pull 2');
  await checkColors(1);
  for(const p of all)assert.equal(await p.locator('#drawings > g').count(),5);
  console.log('Room actions passed: Shroud, both Warpstone entrances, shared moves, delete/undo and read-only hover.');
}
async function checkRoomImports(host,guest,viewer,origin){
  const all=[host,guest,viewer],roomHash=new URL(host.url()).hash;
  const original=await host.locator('#route-name').inputValue(),id=await host.locator('#dungeon').inputValue();
  const dungeon=JSON.parse(fs.readFileSync('data/dungeons.json')).find(d=>d.id===id);
  const hash=routeShareHash(await encodeRoute(newRoute(dungeon,buildId,'Imported route'),dungeon));
  const shared=name=>Promise.all(all.map(p=>p.waitForFunction(value=>document.querySelector('#route-name').value===value&&document.querySelector('#room-status').dataset.sync==='synced',name)));
  const discardCopies=()=>Promise.all([guest,viewer].map(p=>saveChoice(p,'discard')));
  const openSaved=async (name,decision)=>{
    await host.locator('#library').click();
    await host.locator('.library-item').filter({has:host.getByText(name,{exact:true})}).locator('[data-load]').click();
    if(decision)await saveChoice(host,decision);
    await host.locator('#dialog').waitFor({state:'hidden'});await shared(name);
    await discardCopies();
  };
  for(const p of all)for(const button of ['#library','#import','#import-log-button']){
    assert.ok(await p.locator(button).isVisible());
    assert.equal(await p.locator(button).isEnabled(),p===host);
  }
  // The guest also has a saved copy for this dungeon. Only the creator can switch routes.
  for(const p of all)assert.equal(await p.locator('#route-picker').isVisible(),p===host);
  await guest.evaluate(value=>location.hash=value,hash);
  await guest.getByText(/Only the room creator can change the shared route/).waitFor();
  assert.equal(new URL(guest.url()).hash,roomHash);await shared(original);
  await guest.locator('#add-pull').click();
  await Promise.all(all.map(p=>p.waitForFunction(()=>document.querySelector('#pull-count').textContent==='3')));
  await host.locator('#import').click();
  await host.locator('#import-route-text').fill('R5.broken');
  await host.locator('#import-route-button').click();await host.locator('#import-error').waitFor();
  await shared(original);assert.ok(await host.locator('#route-save-dialog').isHidden());
  await host.locator('#import-route-text').fill(origin+hash);
  await host.locator('#import-route-button').click();await saveChoice(host,'discard');
  await shared('Imported route');await discardCopies();
  await openSaved(original,'discard');
  for(const p of all)assert.equal(await p.locator('#pull-count').textContent(),'2','Reopening a saved route must exclude the discarded pull');
  // The host restored a fresh working document. Only the spectator lacks a
  // local copy of this version. Opening it again should reuse that document.
  await host.evaluate(value=>location.hash=value,hash);await shared('Imported route');
  await saveChoice(viewer,'discard');
  assert.ok(await guest.locator('#route-save-dialog').isHidden());
  await host.locator('#route-picker').click();
  await host.locator('#route-picker-list [data-pick]').filter({hasText:original}).click();
  await saveChoice(host,'discard');await shared(original);await discardCopies();
  assert.ok(await host.locator('#route-picker-list').isHidden());
  await guest.locator('#route-name').fill('Temporary title');await guest.locator('#route-name').blur();
  await shared('Temporary title');await host.evaluate(value=>location.hash=value,hash);
  await saveChoice(host,'discard');await shared('Imported route');await discardCopies();
  assert.equal(new URL(host.url()).hash,roomHash);

  // Return from OAuth without a hash. Mock only the service responses. The real
  // matcher sees two possible Withering Magi and needs a local review.
  await host.evaluate(()=>{
    sessionStorage.setItem('fellowship-log-probe-pkce',JSON.stringify({state:'test-state',verifier:'a'.repeat(43),createdAt:Date.now()}));
    sessionStorage.setItem('fellowship-route-import-pending',JSON.stringify({url:'https://www.fellowshiplogs.com/reports/c4nFLaThdAxtVpYv?fight=5',dungeonData:'custom',roomHash:location.hash}));
  });
  await host.route('https://www.fellowshiplogs.com/**',r=>{
    if(r.request().url().endsWith('/oauth/token'))return r.fulfill({json:{token_type:'Bearer',access_token:'mock-token'}});
    const fight={id:5,name:'Empyrean Sands',startTime:100,endTime:10000,kill:true,friendlyPlayers:[1],dungeonPulls:[{id:1,startTime:100,endTime:10000}]};
    const resources={x:-12355.929,y:1197.7595,hitPoints:99,maxHitPoints:100};
    const damage={type:'damage',fight:5,timestamp:200,sourceID:1,targetID:2,targetInstance:1,sourceResources:resources,targetResources:resources};
    const death={type:'death',fight:5,timestamp:900,targetID:2,targetInstance:1};
    const report={fights:[fight],masterData:{actors:[{id:1,type:'Player'},{id:2,type:'NPC',gameID:173}]},events:{data:[damage,death],nextPageTimestamp:null}};
    return r.fulfill({json:{data:{reportData:{report}}}});
  });
  await host.goto(origin+'?code=mock-code&state=test-state');
  const choice=host.locator('[data-log-choice]').first();
  await choice.waitFor();assert.equal(new URL(host.url()).hash,roomHash);
  await host.waitForFunction(()=>document.querySelector('#room-status').dataset.sync==='synced');
  assert.equal(await host.locator('#dungeon').inputValue(),'Level.ID.DesertDunes');
  assert.equal(await guest.locator('#dungeon').inputValue(),id);
  assert.equal(await viewer.locator('#route-name').inputValue(),'Imported route');
  assert.equal(await host.locator('#import').isDisabled(),true);
  await guest.locator('#add-pull').click();
  await viewer.waitForFunction(()=>document.querySelector('#pull-count').textContent==='2');
  await host.locator('[data-log-cancel]').click();await shared('Imported route');
  assert.equal(await host.locator('#pull-count').textContent(),'2');
  await host.locator('#import-log-button').click();await host.locator('#log-load').click();
  await choice.waitFor();
  await guest.locator('#route-name').fill('Edited during review');await guest.locator('#route-name').blur();
  await viewer.waitForFunction(()=>document.querySelector('#route-name').value==='Edited during review');
  // A failed local save must leave the room and preview intact for retry.
  await failBookmarkSaves(host,2);
  await choice.click();await saveChoice(host,'confirm');await host.locator('[data-log-retry]').waitFor();
  assert.equal(await guest.locator('#route-name').inputValue(),'Edited during review');
  for(const p of [guest,viewer])assert.ok(await p.locator('#route-save-dialog').isHidden());
  await host.locator('[data-log-back]').click();await host.locator('[data-log-choice]').last().click();
  await saveChoice(host,'confirm');await host.locator('[data-log-retry]').click();
  await saveChoice(host,'confirm');await host.locator('#log-review').waitFor({state:'hidden'});
  await shared('Empyrean Sands · #5');await discardCopies();
  assert.equal(await viewer.locator('#add-pull').isDisabled(),true);
  assert.equal(await guest.locator('#add-pull').isEnabled(),true);
  await openSaved('Edited during review','discard');
  assert.equal(await host.locator('#pull-count').textContent(),'2');
  await openSaved(original);
  assert.equal(await viewer.locator('#drawings > g').count(),5);
  assert.equal(await viewer.locator('#pull-count').textContent(),'2');
  console.log('Room imports passed: creator access, shared links, library, OAuth return, private review, cancel and commit.');
}
try{
  const origin=`http://127.0.0.1:${server.address().port}${prefix}`;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const errors=[],contexts=[];
  async function page(hash=''){const context=await browser.newContext({viewport:{width:1440,height:1000}});contexts.push(context);if(!realPublic)await context.routeWebSocket(/wss?:\/\//,relay);if(bundle)await context.route(origin+'app.js',r=>r.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text}));const p=await context.newPage();p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+hash);await p.locator('#map-loading').waitFor({state:'hidden'});return p;}
  const waiting=await page();await waiting.locator('#add-pull').click();
  await waiting.evaluate(()=>location.hash='room=ZZZZZZZZ2345');
  await waiting.locator('#room-name').fill('Waiting');await waiting.locator('#room-join').click();
  await saveChoice(waiting,'confirm');await waiting.locator('#dialog').waitFor({state:'hidden'});
  await waiting.locator('#room-waiting').waitFor();
  assert.deepEqual((await bookmarks(waiting)).map(r=>r.pulls.length),[2]);
  assert.equal(await waiting.locator('#workspace').isHidden(),true);assert.equal(await waiting.locator('#export').isDisabled(),true);
  await waiting.locator('#room-leave').click();await waiting.locator('#workspace').waitFor();
  if(!realPublic){
    // Sharing a different map must neither publish nor overwrite an unrelated solo draft.
    const soloMap=await waiting.locator('#dungeon').inputValue();
    await waiting.locator('#route-name').fill('Solo draft');await waiting.locator('#route-name').blur();
    await waiting.locator('#dungeon').selectOption('Level.ID.TreeVillage');
    await waiting.waitForFunction(()=>document.querySelector('#route-name').value!=='Solo draft');
    await waiting.locator('#together').click();await waiting.locator('#room-create').click();
    await waiting.locator('#dialog').waitFor({state:'hidden'});
    const sharedName=await waiting.locator('#route-name').inputValue();
    await waiting.locator('#dungeon').selectOption(soloMap);
    await waiting.waitForFunction(name=>document.querySelector('#route-name').value!==name,sharedName);
    assert.notEqual(await waiting.locator('#route-name').inputValue(),'Solo draft');
    await waiting.locator('#room-leave').click();await saveChoice(waiting,'cancel');
    assert.ok(await waiting.locator('#room-bar').isVisible());
    await waiting.locator('#room-leave').click();await saveChoice(waiting,'confirm');
    await waiting.locator('#room-bar').waitFor({state:'hidden'});
    assert.deepEqual((await bookmarks(waiting)).map(r=>r.name),['Solo draft']);
  }
  await waiting.context().close();
  const a=await page();
  if(!realPublic&&!site){
    // Godfall Quarry has a level with both Ghorn and Greater Warpstones.
    await a.locator('#dungeon').selectOption('Level.ID.ElfMines');
    await a.locator('#warpstones').waitFor();
    await a.locator('#map-loading').waitFor({state:'hidden'});
  }
  await a.locator('#together').click();await a.locator('#room-name').fill('Leader');await a.locator('#room-class-button').click();await a.locator('[data-class-id="rime"]').click();await a.locator('#room-create').click();await a.locator('#dialog').waitFor({state:'hidden'});const code=await a.locator('#room-code-display').textContent();console.log('Created room',code);
  async function join(role='player',name='Guest') {const p=await page('#room='+code);await p.locator('#room-name').fill(name);await p.locator('#room-class-button').click();await p.locator('[data-class-id="lisa"]').click();assert.equal(await p.locator('#room-code').inputValue(),code.replaceAll('-',''));await p.locator('#room-role').selectOption(role);await p.locator('#room-join').click();await p.locator('#dialog').waitFor({state:'hidden'});return p;}
  const creatorSession=await a.locator('#room-avatars [data-avatar-session]').getAttribute('data-avatar-session');
  await a.reload();await a.waitForFunction(()=>!document.querySelector('#room-bar').hidden&&!document.querySelector('#workspace').hidden);
  assert.equal(await a.locator('#room-avatars [data-avatar-session]').count(),1);assert.equal(await a.locator('#room-avatars .room-crown').count(),1);
  assert.match(await a.locator('#room-avatars').innerText(),/Leader/);assert.equal(await a.locator('#room-session-count').innerText(),'Sessions 1/4');
  assert.notEqual(await a.locator('#room-avatars [data-avatar-session]').getAttribute('data-avatar-session'),creatorSession);
  assert.equal(await a.locator('#dungeon').isEnabled(),true);assert.equal(await a.locator('#room-code-display').textContent(),code);
  const kicked=await join('player','Remove me');await kicked.waitForFunction(()=>document.querySelector('#room-status').dataset.sync==='synced');
  assert.equal(await kicked.locator('[data-kick-session]').count(),0);
  const kickSession=await kicked.locator('#room-session-list [data-session]').first().getAttribute('data-session');
  await a.locator('[data-avatar-session="'+kickSession+'"]').hover();await a.locator('[data-kick-session="'+kickSession+'"]').click();await a.locator('#room-kick-cancel').click();assert.equal(await kicked.locator('#room-bar').isVisible(),true);
  await a.locator('[data-avatar-session="'+kickSession+'"]').hover();await a.locator('[data-kick-session="'+kickSession+'"]').click();await a.screenshot({path:'tmp/route-together-kick.png'});await a.locator('#room-kick-confirm').click();
  await kicked.locator('#room-bar').waitFor({state:'hidden'});assert.equal(new URL(kicked.url()).hash,'');assert.equal(await kicked.evaluate(()=>sessionStorage.getItem('rt-room')),null);assert.equal(await kicked.locator('#add-pull').isEnabled(),true);
  await kicked.getByText('You were disconnected by the room creator.',{exact:true}).waitFor();assert.equal(await a.locator('#room-code-display').textContent(),code);
  await kicked.reload();assert.equal(await kicked.locator('#room-bar').isHidden(),true);await kicked.context().close();
  const b=await join();
  assert.ok(new URL(b.url()).hash.startsWith('#room='),'Accepting an invitation must retain the room URL');
  await b.waitForFunction(()=>!document.querySelector('#workspace').hidden,{},{timeout:realPublic?60000:20000});console.log('WebRTC connected');
  await a.locator('#add-pull').click();await b.waitForFunction(()=>document.querySelector('#pull-count').textContent==='2');
  if(!realPublic&&!site){
    await b.waitForFunction(()=>document.querySelector('#room-status').dataset.sync==='synced');
    assert.equal(await b.locator('#room-diagnostic').isVisible(),true);
    assert.match(await b.locator('#room-diagnostic').textContent(),/TURN unavailable.*using direct connection.*Reconnect to retry TURN/);
    const attempts=await b.evaluate(()=>window.turnAttempts);
    await b.locator('#room-reconnect').click();await b.waitForFunction(count=>window.turnAttempts===count+1,attempts);
    await b.waitForFunction(()=>document.querySelector('#room-status').dataset.sync==='synced');
    assert.equal(await b.locator('#room-diagnostic').isVisible(),true);
  }
  await selectAffix(b,'ghorn');
  await a.waitForFunction(()=>document.querySelector('#ghorn').getAttribute('aria-pressed')==='true');
  await a.locator('[data-placement="modifier:ghorn"]').waitFor({state:'attached'});
  const map=await b.locator('#map').boundingBox(),click=(x,y)=>b.mouse.click(map.x+x,map.y+y);
  await b.locator('[data-tool=marker]').click();await click(400,380);await b.locator('#marker-label').fill('Team marker');await b.locator('#place-marker').click();
  await b.locator('[data-tool=marker]').click();await click(500,420);await b.locator('[data-marker-icon="number"]').click();await b.locator('#marker-label').fill('Shared note');await b.locator('#place-marker').click();
  for(const [tool,y] of [['line',220],['portal',300],['invis',500]]){await b.locator('[data-tool='+tool+']').click();await click(280,y);await click(600,y);}
  await a.waitForFunction(()=>document.querySelectorAll('#drawings > g').length===5);
  const viewer=await join('spectator','Guest');await viewer.waitForFunction(()=>!document.querySelector('#workspace').hidden);
  await viewer.waitForFunction(()=>document.querySelectorAll('#drawings > g').length===5);assert.equal(await viewer.locator('#add-pull').isDisabled(),true);assert.equal(await viewer.locator('#undo').isDisabled(),true);await viewer.keyboard.press('n');assert.equal(await viewer.locator('#pull-count').textContent(),'2');
  if(!realPublic&&!site)await checkRoomActions(a,b,viewer);
  await a.locator('#room-sessions').evaluate(e=>e.open=true);await a.waitForFunction(()=>document.querySelectorAll('#room-session-list li[data-session]').length===3);
  assert.equal(new Set(await a.locator('#room-session-list [data-session]').evaluateAll(es=>es.map(e=>e.dataset.session))).size,3);
  await a.waitForFunction(()=>document.querySelector('#room-session-list [data-leader=true]')?.textContent.includes('Rime'));
  assert.equal(await a.locator('#room-avatars [data-avatar-session]').count(),3);assert.equal(await a.locator('#room-avatars .room-empty-slot').count(),1);assert.equal(await a.locator('#room-avatars .room-crown').count(),1);await a.locator('#room-avatars img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())));await a.locator('#room-avatars').screenshot({path:'tmp/route-together-roster.png'});
  const originalSession=await b.locator('#room-session-list [data-session]').first().getAttribute('data-session');
  await b.locator('#room-profile').click();await b.waitForFunction(()=>document.querySelector('#room-network-check')?.dataset.state==='direct');await b.locator('#room-name').fill('Cursor player');await b.locator('#room-class-button').click();await b.locator('[data-class-id="warmaster"]').click();await b.locator('#room-profile-save').click();
  await a.waitForFunction(()=>[...document.querySelectorAll('#room-session-list li')].some(li=>li.textContent.includes('Cursor player')&&li.textContent.includes('Helena')));
  assert.equal(await b.locator('#room-session-list [data-session]').first().getAttribute('data-session'),originalSession);
  const remote=a.locator('#remote-cursors [data-cursor-session="'+originalSession+'"]');
  const moveCursor=async(p)=>{const target=await p.locator('#map').evaluate(el=>{const v=el.viewBox.baseVal,point=el.createSVGPoint();point.x=v.x+v.width*.42;point.y=v.y+v.height*.48;const screen=point.matrixTransform(el.getScreenCTM());return {x:point.x,y:point.y,clientX:screen.x,clientY:screen.y};});await p.mouse.move(target.clientX,target.clientY);return target;};
  await a.locator('#room-sessions').evaluate(e=>e.open=false);const target=await moveCursor(b);
  // The earlier Warpstone interactions can leave the same cursor visible.
  // Wait for this move to arrive over WebRTC before inspecting its position.
  await a.waitForFunction(({session,x})=>{
    const cursor=document.querySelector('#remote-cursors [data-cursor-session="'+session+'"]');
    return cursor&&Math.abs(Number(cursor.dataset.mapX)-x)<1;
  },{session:originalSession,x:target.x});
  const portrait=JSON.parse(fs.readFileSync('data/heroes.json','utf8')).find(hero=>hero.id==='warmaster').images[0].path;
  assert.ok(Math.abs(Number(await remote.getAttribute('data-map-x'))-target.x)<1);assert.equal(await remote.locator('text').textContent(),'Cursor player');assert.equal(await remote.locator('path').getAttribute('fill'),'#B46831');assert.equal(await remote.locator('image').getAttribute('href'),portrait);await remote.locator('image').evaluate(el=>new Promise((resolve,reject)=>{const image=new Image();image.onload=resolve;image.onerror=reject;image.src=el.getAttribute('href');}));await a.screenshot({path:'tmp/route-together-cursor.png'});await remote.screenshot({path:'tmp/route-together-cursor-detail.png'});
  await viewer.locator('#remote-cursors [data-cursor-session="'+originalSession+'"] ').waitFor();
  await a.waitForFunction(()=>[...document.querySelectorAll('.room-ping')].filter(e=>/^\d+ ms$/.test(e.textContent)).length===2);
  await viewer.waitForFunction(()=>[...document.querySelectorAll('.room-ping')].filter(e=>/^\d+ ms$/.test(e.textContent)).length===2);
  assert.match(await a.locator('#room-session-list').textContent(),/Ping \d+ ms/);
  assert.equal(await a.locator('.room-ping').first().textContent(),'you');
  await a.locator('#room-avatars').screenshot({path:'tmp/route-together-ping.png'});
  await a.setViewportSize({width:820,height:850});
  for(const ping of await a.locator('.room-ping').all())assert.equal(await ping.isVisible(),true);
  await a.locator('#room-avatars').screenshot({path:'tmp/route-together-ping-narrow.png'});
  await a.setViewportSize({width:1180,height:850});await a.mouse.move(450,450);await a.mouse.wheel(0,-300);await remote.waitFor();assert.ok(Math.abs(Number(await remote.getAttribute('data-map-x'))-target.x)<1,'Remote coordinates must survive another viewport and zoom');
  const viewerSession=await viewer.locator('#room-session-list [data-session]').first().getAttribute('data-session');await moveCursor(viewer);assert.equal(await a.locator('#remote-cursors [data-cursor-session="'+viewerSession+'"]').count(),0);
  await b.mouse.move(10,10);assert.equal(await remote.count(),1);
  await moveCursor(b);await remote.waitFor();await b.evaluate(()=>window.dispatchEvent(new Event('blur')));assert.equal(await remote.count(),1);
  await b.locator('#room-profile').click();assert.equal(await remote.count(),1);await b.locator('#close-dialog').click();
  // Simulate a hidden tab and wait beyond the former cursor TTL; the last point remains.
  await b.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
  await new Promise(resolve=>setTimeout(resolve,3200));assert.equal(await remote.count(),1);assert.ok(Math.abs(Number(await remote.getAttribute('data-map-x'))-target.x)<1);
  await b.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  // The creator can switch everyone to another dungeon and restore its previous room route.
  const previousDungeon=await a.locator('#dungeon').inputValue(),otherDungeon='Level.ID.TreeVillage',nextDungeon='Level.ID.SandTomb';
  const firstName=await a.locator('#route-name').inputValue();
  const switched=(id,count)=>Promise.all([a,b,viewer].map(p=>p.waitForFunction(([id,count])=>
    document.querySelector('#dungeon').value===id&&document.querySelector('#pull-count').textContent===String(count)&&
    document.querySelector('#room-status').dataset.sync==='synced',[id,count])));
  assert.equal(await a.locator('#dungeon').isDisabled(),false);assert.equal(await b.locator('#dungeon').isDisabled(),true);assert.equal(await viewer.locator('#dungeon').isDisabled(),true);
  const browse=async(id,count)=>{
    await a.locator('#dungeon').selectOption(id);
    await switched(id,count);
    for(const p of [a,b,viewer])assert.ok(await p.locator('#route-save-dialog').isHidden());
  };
  await browse(otherDungeon,1);
  await b.locator('#add-pull').click();await switched(otherDungeon,2);
  await browse(previousDungeon,2);
  assert.equal(await a.locator('#drawings > g').count(),5);
  // An explicit import still offers to save the previous route, even across dungeons.
  const targetDungeon=JSON.parse(fs.readFileSync('data/dungeons.json')).find(d=>d.id===nextDungeon);
  const imported=await encodeRoute(newRoute(targetDungeon,buildId,'Second room route'),targetDungeon);
  await a.locator('#import').click();await a.locator('#import-route-text').fill(imported);
  await a.locator('#import-route-button').click();await saveChoice(a,'cancel');
  await switched(previousDungeon,2);assert.equal(await a.locator('#drawings > g').count(),5);
  for(const p of [a,b,viewer]){
    assert.ok(await p.locator('#route-save-dialog').isHidden());
    assert.deepEqual(await bookmarks(p),[]);
  }
  await a.locator('#import-route-button').click();await saveChoice(a,'confirm');
  await switched(nextDungeon,1);
  assert.equal(await remote.count(),0);assert.equal(await b.locator('#room-code-display').textContent(),code);assert.equal(await b.locator('#room-session-list [data-session]').first().getAttribute('data-session'),originalSession);assert.equal(await viewer.locator('#add-pull').isDisabled(),true);
  // Both participants keep syncing the new route while deciding about their local copies.
  for(const p of [b,viewer]){
    await p.locator('#route-save-dialog').waitFor();
    assert.ok((await p.locator('#route-save-dialog').innerText()).includes(firstName));
    assert.ok(await p.locator('#route-save-cancel').isHidden());
    assert.deepEqual(await bookmarks(p),[]);
  }
  await failBookmarkSaves(b,1);await b.locator('#route-save-confirm').click();
  await b.locator('#route-save-error').waitFor();assert.deepEqual(await bookmarks(b),[]);
  await a.locator('#add-pull').click();await switched(nextDungeon,2);
  await saveChoice(b,'confirm');
  const secondName=await a.locator('#route-name').inputValue();
  await a.locator('#library').click();
  await a.locator('.library-item').filter({hasText:firstName}).locator('[data-load]').click();await saveChoice(a,'discard');
  await switched(previousDungeon,2);
  await saveChoice(b,'discard');
  // The spectator still has the first prompt. Each decision belongs to its own route.
  assert.ok((await viewer.locator('#route-save-dialog').innerText()).includes(firstName));
  await viewer.locator('#route-save-discard').click();
  await viewer.locator('#route-save-dialog').filter({hasText:secondName}).waitFor();
  await saveChoice(viewer,'confirm');
  assert.equal(await b.locator('#drawings > g').count(),5);
  assert.equal(await b.locator('#ghorn').getAttribute('aria-pressed'),'true');
  // An explicitly discarded route stays discarded. The other map still has its draft.
  await browse(nextDungeon,1);
  assert.notEqual(await a.locator('#route-name').inputValue(),secondName);
  await browse(previousDungeon,2);
  await b.locator('#route-name').fill('Unpublished edit');await b.locator('#route-name').blur();
  await a.waitForFunction(()=>document.querySelector('#route-name').value==='Unpublished edit');
  await browse(otherDungeon,2);await browse(previousDungeon,2);
  for(const p of [a,b,viewer]){
    assert.equal(await p.locator('#route-name').inputValue(),'Unpublished edit');
    assert.deepEqual((await bookmarks(p)).map(r=>[r.name,r.pulls.length]),[[p===viewer?secondName:firstName,2]]);
  }
  assert.ok(await a.locator('#save-route').isEnabled());
  await a.locator('#route-name').fill(firstName);await a.locator('#route-name').blur();
  await b.waitForFunction(name=>document.querySelector('#route-name').value===name,firstName);
  console.log('Room save choices passed: silent dungeon drafts, cancel, independent copies, uninterrupted sync and discarded draft.');
  if(!realPublic)await checkRoomImports(a,b,viewer,origin);
  await a.reload();await a.waitForFunction(()=>!document.querySelector('#room-bar').hidden&&!document.querySelector('#workspace').hidden);await a.waitForFunction(()=>document.querySelector('#room-session-list [data-leader=true]')?.textContent.includes('(you)'));
  // Persisting and reconnecting keeps lineage and role without sharing IndexedDB across contexts.
  await b.locator('#storage-status[data-state=saved]').waitFor({state:'attached'});await b.reload();await b.waitForFunction(()=>!document.querySelector('#room-bar').hidden&&!document.querySelector('#workspace').hidden);
  assert.deepEqual((await bookmarks(b)).map(r=>[r.name,r.pulls.length]),[[firstName,2]]);
  assert.deepEqual((await bookmarks(a)).map(r=>r.name).sort(),(realPublic?[firstName]:[firstName,'Edited during review']).sort());
  assert.equal(await b.locator('#pull-count').textContent(),'2');await b.locator('#add-pull').click();await a.waitForFunction(()=>document.querySelector('#pull-count').textContent==='3');
  await moveCursor(a);const creatorCursor=b.locator('#remote-cursors [data-cursor-session]');await creatorCursor.waitFor();await a.locator('#room-leave').click();await creatorCursor.waitFor({state:'detached'});await b.waitForFunction(()=>document.querySelectorAll('#room-session-list li[data-session]').length===2);
  assert.equal(await b.locator('#room-session-list [data-leader=true]').count(),0);
  const late=await join('player','Late');await late.waitForFunction(()=>!document.querySelector('#workspace').hidden);assert.equal(await late.locator('#pull-count').textContent(),'3');
  assert.equal(await late.locator('#drawings > g').count(),5);
  if(!realPublic){
    const fourth=await join('player','Fourth');await fourth.waitForFunction(()=>!document.querySelector('#workspace').hidden);
    await b.waitForFunction(()=>document.querySelectorAll('#room-session-list [data-session]').length===4&&document.querySelector('#room-status').dataset.state==='connected');
    const started=Date.now();await b.locator('#add-pull').click();await Promise.all([viewer,late,fourth].map(p=>p.waitForFunction(()=>document.querySelector('#pull-count').textContent==='4',{}, {timeout:2500})));await b.waitForFunction(()=>document.querySelector('#room-status').dataset.state==='connected',{}, {timeout:2500});console.log('Four-session edit + acknowledgment: '+(Date.now()-started)+' ms (local machine)');
    await Promise.all([b,viewer,late,fourth].map(p=>p.waitForFunction(()=>document.querySelector('#room-status').dataset.sync==='synced')));
    const fourthSession=await fourth.locator('#room-session-list [data-session]').first().getAttribute('data-session');await moveCursor(fourth);await b.locator('#remote-cursors [data-cursor-session="'+fourthSession+'"]').waitFor();
    const fifth=await join('player','Fifth');await fifth.waitForFunction(()=>document.querySelector('#room-status').dataset.state==='full');assert.equal(await fifth.locator('#workspace').isHidden(),true);
    await fourth.locator('#room-leave').click();await b.waitForFunction(()=>document.querySelectorAll('#room-session-list li[data-session]').length===3);
    await fifth.locator('#room-reconnect').click();await fifth.waitForFunction(()=>!document.querySelector('#workspace').hidden).catch(async error=>{console.log('Fifth reconnect:',await fifth.locator('#room-bar').innerText(),await b.locator('#room-bar').innerText());throw error;});await b.waitForFunction(()=>document.querySelectorAll('#room-session-list li[data-session]').length===4);
  }
  await b.locator('#room-sessions').evaluate(e=>e.open=true);await b.screenshot({path:'tmp/route-together-room.png'});
  assert.deepEqual(errors,[]);console.log(`Room UI: native WebRTC, ${realPublic?'public':'controlled'} Nostr, ${site?'Pages bundle':'source bundle'}, isolated storage, player/spectator, session roster, refresh and creator departure passed.`);
  for(const c of contexts)await c.close();
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
