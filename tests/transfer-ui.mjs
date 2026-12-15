import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import fs from 'node:fs';
import {encodeRoute,decodeRoute} from '../route-model.js';
import {correctDungeon} from '../data/placement-corrections.js';

const dungeons=JSON.parse(fs.readFileSync('data/dungeons.json')).map(correctDungeon);
const enemies=new Map(JSON.parse(fs.readFileSync('data/enemies.json')).map(e=>[e.id,e]));
const encode=route=>encodeRoute(route,dungeons.find(d=>d.id===route.dungeonId));
const decode=text=>decodeRoute(text,dungeons,enemies);
const content=route=>JSON.parse(JSON.stringify(route,(key,value)=>key==='id'?undefined:value));
const copied=async(page,selector)=>{
  await page.evaluate(()=>{window.copiedText=null;});await page.locator(selector).click();
  await page.waitForFunction(()=>typeof window.copiedText==='string');
  return page.evaluate(()=>window.copiedText);
};

const server=spawn(process.execPath,['scripts/server.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
let browser;
try{
  const origin=await new Promise((resolve,reject)=>{
    server.stdout.on('data',data=>{const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);if(match)resolve(match[0]);});
    server.on('error',reject);server.on('exit',code=>reject(new Error(`Server exited: ${code}`)));
  });
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const url of [origin,pathToFileURL(`${process.cwd()}/local.html`).href]){
    const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await context.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedText=text;}}}));
    const ready=async()=>page.locator('#map-loading').waitFor({state:'hidden'});
    const exported=async()=>decode(await copied(page,'#export'));
    const paste=async(text,{invalid=false,cancelFirst=false}={})=>{
      await page.locator('#import').click();await page.locator('#import-route-text').fill(text);await page.locator('#import-route-button').click();
      if(cancelFirst){
        await page.locator('#route-save-cancel').click();
        assert.equal(await page.locator('#import-route-text').inputValue(),text);
        assert.ok(await page.locator('#import-error').isHidden());
        await page.locator('#import-route-button').click();
      }
      if(!invalid)await page.locator('#route-save-discard').click();
      await page.waitForFunction(()=>!document.querySelector('#dialog').open||!document.querySelector('#import-error').hidden);
    };
    await page.goto(url);await ready();
    await page.locator('#route-name').fill('\u041c\u0430\u0440\u0448\u0440\u0443\u0442 #1 — 🐉 & 50%');
    await page.locator('#add-pull').click();
    const source=await exported();assert.equal(source.pulls.length,2);
    source.pulls[0].note='\u0421\u0442\u0440\u043e\u043a\u0430 1\n\u0421\u0442\u0440\u043e\u043a\u0430 2 <keep> #?&%';
    await paste(await encode(source),{cancelFirst:true});assert.equal(await page.locator('#dialog').evaluate(el=>el.open),false);
    const imported=await exported();
    assert.deepEqual(content(imported),content(source));
    const link=await copied(page,'#share'),shared=new URL(link);
    assert.match(shared.hash,/^#r5=/);
    assert.deepEqual(content(await decode(link)),content(imported));
    // A new tab must reconstruct the route solely from the link, without stored drafts.
    const other=await context.newPage();await other.goto(link);await other.locator('#map-loading').waitFor({state:'hidden'});
    await other.waitForFunction(name=>document.querySelector('#route-name').value===name,source.name);
    await other.waitForFunction(()=>location.hash==='');
    const restored=await decode(await copied(other,'#export'));
    assert.deepEqual(content(restored),content(imported));await other.close();
    await paste(link);assert.equal(await page.locator('#dialog').evaluate(el=>el.open),false);
    const before=await exported();
    for(const invalid of ['', 'R1.broken', '#route=%ZZ', '#r5=%ZZ', '#r5=', JSON.stringify(source)]){
      await paste(invalid,{invalid:true});assert.equal(await page.locator('#import-error').isVisible(),true);
      await page.locator('#close-dialog').click();assert.deepEqual(content(await exported()),content(before));
    }
    const changed={...source,name:'Changed through hash'};
    // A link opened in a new tab must not silently replace this dungeon's only
    // draft. Cancelling also consumes the link so a refresh keeps the draft.
    const incomingTab=await context.newPage();
    await incomingTab.goto(url+'#route='+await encode(changed));
    await incomingTab.locator('#route-save-cancel').click();
    await incomingTab.waitForFunction(()=>location.hash==='');
    await incomingTab.reload();await incomingTab.locator('#map-loading').waitFor({state:'hidden'});
    assert.equal(await incomingTab.locator('#route-name').inputValue(),before.name);
    assert.ok(await incomingTab.locator('#route-save-dialog').isHidden());
    await incomingTab.close();
    await page.evaluate(value=>{location.hash='route='+value;},await encode(changed));
    await page.locator('#route-save-discard').click();
    await page.waitForFunction(()=>document.querySelector('#route-name').value==='Changed through hash');
    await page.waitForFunction(()=>location.hash==='');
    changed.name='Changed through short hash';
    const changedCode=await encode(changed);assert.match(changedCode,/^R5\./);
    await page.evaluate(value=>{location.hash='r5='+value.slice(3);},changedCode);
    await page.locator('#route-save-discard').click();
    await page.waitForFunction(()=>document.querySelector('#route-name').value==='Changed through short hash'&&location.hash==='');
    await page.evaluate(()=>{location.hash='r5=%ZZ';});
    await page.waitForFunction(()=>document.querySelector('#toast').textContent.startsWith('Import:'));
    assert.equal(await page.locator('#route-name').inputValue(),changed.name);
    assert.equal(new URL(page.url()).hash,'#r5=%ZZ');
    // Clipboard denial leaves selectable text instead of losing the export.
    await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw new Error('Denied');};document.execCommand=()=>false;});
    await page.locator('#export').click();
    await page.locator('#copy-route-text').waitFor();
    assert.equal((await decode(await page.locator('#copy-route-text').inputValue())).name,changed.name);
    assert.equal(await page.locator('#copy-route-text').evaluate(el=>el.selectionEnd-el.selectionStart===el.value.length),true);
    await page.locator('#close-dialog').click();
    await page.locator('#share').click();await page.locator('#copy-route-text').waitFor();assert.match(await page.locator('#copy-route-text').inputValue(),/#r5=/);
    await page.locator('#close-dialog').click();
    await paste(fs.readFileSync('tests/fixtures/compact-route-r3.txt','utf8'),{invalid:true});
    assert.equal(await page.locator('#import-error').isVisible(),true,'Historical builds stay rejected');
    await page.locator('#close-dialog').click();
    await paste(fs.readFileSync('tests/fixtures/compact-route-current-r4.txt','utf8'));
    assert.equal(await page.locator('#dialog').evaluate(el=>el.open),false);
    await page.locator('#export').click();await page.locator('#copy-route-text').waitFor();
    const compact=await page.locator('#copy-route-text').inputValue();assert.match(compact,/^R5\./);
    await page.locator('#close-dialog').click();
    await paste(compact);assert.equal(await page.locator('#dialog').evaluate(el=>el.open),false);
    const compactTab=await context.newPage();await compactTab.goto(url+'#route='+compact);
    await compactTab.waitForFunction(()=>document.querySelector('#route-name')?.value==='Crown of the Wild · #7');
    assert.deepEqual(content(await decode(await copied(compactTab,'#export'))),content(await decode(compact)));
    await compactTab.close();
    assert.deepEqual(errors,[]);await context.close();
    console.log(`Export, Import, Share, hash loading and clipboard fallback passed: ${url}`);
  }
  const context=await browser.newContext({permissions:['clipboard-read','clipboard-write']}),page=await context.newPage();
  await page.goto(origin);await page.locator('#map-loading').waitFor({state:'hidden'});await page.locator('#export').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Route copied to clipboard.');
  const clipboard=await page.evaluate(()=>navigator.clipboard.readText());
  assert.match(clipboard,/^R[345]\./);
  assert.equal((await decode(clipboard)).version,2);
  await page.locator('#share').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Route link copied to clipboard.');
  assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/#r5=/);
  await context.close();console.log('Native clipboard Export and Share passed.');
}finally{await browser?.close();server.kill();}
