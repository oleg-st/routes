// The development server has its own module allowlist. Test the worker over
// real HTTP here, independently of the bundled production worker and OAuth.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';

const server=spawn(process.execPath,['scripts/server.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
let browser;
try{
  const origin=await new Promise((resolve,reject)=>{
    server.stdout.on('data',chunk=>{
      const match=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
      if(match)resolve(match[0]);
    });
    server.once('error',reject);
    server.once('exit',code=>reject(new Error(`Development server exited with code ${code}`)));
  });
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage(),failed=[];
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  page.on('response',response=>{
    if(!response.ok()&&response.url().endsWith('.js'))failed.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(origin);
  const result=await page.evaluate(async()=>{
    const {runLogMatching}=await import('/log-import/matcher-client.js');
    const dungeon={id:'test',name:'Test',mapImages:[],enemies:[
      {id:'mob',placementId:'spawn',packId:'pack',worldPosition:{x:50,y:25}},
    ]};
    const catalog=new Map([['mob',{id:'mob',gameId:123,name:'Mob'}]]);
    const log={complete:true,reportCode:'test',fight:{id:1,startTime:0,endTime:1000,dungeonPulls:[{id:1,startTime:0,endTime:1000}]},
      actors:[{id:1,type:'Player'},{id:2,type:'NPC',gameID:123}],
      events:[{fight:1,type:'damage',timestamp:100,sourceID:1,targetID:2,targetResources:{x:25,y:50,hitPoints:90,maxHitPoints:100}},
        {fight:1,type:'death',timestamp:900,targetID:2}]};
    return runLogMatching(log,{dungeon,catalog,presets:{},dungeonData:'custom',signal:AbortSignal.timeout(10000)});
  }).catch(error=>{throw new Error([error.message,...failed].join('\n'),{cause:error});});
  assert.deepEqual(failed,[]);
  assert.equal(result.variants.length,1);
  assert.deepEqual(result.variants[0].pulls.map(p=>p.groups.flatMap(id=>result.groups[id].enemies)),[['spawn']]);
  console.log('Development server loaded the matching worker and matched one pack.');
}finally{await browser?.close();server.kill();}
