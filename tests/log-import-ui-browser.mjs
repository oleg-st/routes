// Component test: prepared fixtures are test inputs only, never public UI data.
import assert from 'node:assert/strict';
import http from 'node:http';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({stdin:{contents:`
  import {createLogImportUI} from './log-import/import-ui.js';
  import {logFixtures} from './tests/fixtures/log-review.js';
  import {routeImportIssues} from './log-import/import-issues.js';
  window.result={};window.example='JLhT1y4Fa3n9Xjx8-6';
  const dialog=document.querySelector('dialog');
  window.ui=createLogImportUI({panel:document.querySelector('#panel'),
    showDialog:(title,html)=>{dialog.innerHTML=html;dialog.showModal();},closeDialog:()=>dialog.close(),
    live:{connected:()=>true,load:async()=>{if(window.failure)throw new Error('No complete route');const result=window.extraFixture??logFixtures.find(f=>f.id===window.example&&f.dungeonData==='custom');if(routeImportIssues(result).length){window.pending=result;return null;}return result;},
      priorityTargets:async state=>{if(!state.complete)throw new Error('Priority ran before all packs were chosen');
        window.result.priorityCalls=(window.result.priorityCalls??0)+1;window.result.priorityInput=state;return ['focused-mob'];},
      diagnostics:()=>window.failure?.diagnostics??(window.pending?{log:{reportCode:'JLhT1y4Fa3n9Xjx8',fight:{id:6}}}:null),missingEnemies:()=>window.failure?.skipped,
      issues:()=>window.pending?routeImportIssues(window.pending):window.failure&&!window.failure.done?[{message:'Some enemies could not be matched and will be omitted.'}]:[],
      cancelImport:()=>{window.failure=null;window.pending=null;},
      canFindMissing:()=>Boolean(window.failure&&!window.failure.searched),canContinue:()=>Boolean(window.pending||window.failure&&!window.failure.done),
      expandSearch:async()=>{window.failure.searched=true;window.failure.skipped=window.failure.skipped.filter(r=>r.pull===2);return null;},
      continueImport:async()=>{if(window.pending){const result=window.pending;window.pending=null;return result;}window.failure.done=true;return window.extraFixture;}},
    preview:async(fixture,state)=>{window.result.preview=state;},commit:async()=>{window.result.saved=true;},cancel:async()=>{window.result.cancelled=true;},
    movement:visible=>{window.result.movement=visible;},
    frame:ids=>{window.result.frame=ids;},
    heroes:[{name:'Xavian',classColor:'#077365'}],
    highlight:(ids,{excluded=[]}={})=>{window.result.highlight=ids;window.result.chickens=excluded;},focus:(ids,{excluded=[]}={})=>{window.result.focus=ids;window.result.chickens=excluded;},describe:ids=>ids.length+' enemies',onError:error=>{if(window.captureWarnings)window.result.warning=error;else throw new Error(error);}});
  window.ui.open();`,resolveDir:process.cwd(),loader:'js'},bundle:true,format:'iife',write:false});
const html=`<!doctype html><html><body><dialog></dialog><section id="panel" hidden></section><script>${bundle.outputFiles[0].text}</script></body></html>`;
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(html);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const submit=async()=>{await page.locator('#log-url').fill('https://www.fellowshiplogs.com/reports/JLhT1y4Fa3n9Xjx8?fight=6');await page.locator('#log-load').click();};
  await submit();await page.locator('[data-log-choice]').first().waitFor();
  assert.deepEqual((await page.evaluate(()=>window.result.frame)).sort(),['b','c'],'frame includes every choice, not earlier pulls');
  const before=await page.evaluate(()=>window.result.preview);await page.locator('[data-log-choice]').first().hover();assert.ok((await page.evaluate(()=>window.result.highlight)).length);
  await page.locator('[data-log-focus]').first().click();assert.ok((await page.evaluate(()=>window.result.focus)).length);
  await page.evaluate(()=>window.ui.choosePlacement('not-an-option'));assert.deepEqual(await page.evaluate(()=>window.result.preview),before);
  await page.evaluate(()=>window.ui.choosePlacement('b'));await page.locator('[data-log-back]').click();assert.deepEqual(await page.evaluate(()=>window.result.preview),before);
  await page.locator('[data-log-cancel]').click();assert.equal(await page.evaluate(()=>window.result.cancelled),true);
  await page.evaluate(()=>{window.example='c4nFLaThdAxtVpYv-5';window.ui.open();});await submit();
  assert.equal(await page.evaluate(()=>window.result.saved),true);assert.equal(await page.locator('#panel').isHidden(),true);
  await page.evaluate(()=>{
    window.captureWarnings=true;window.result.saved=false;
    window.extraFixture={title:'Relic warning',groups:{a:{label:'G1',enemies:['a']}},variants:[{pulls:[{groups:['a']}]}],
      skippedRelics:[{kind:'portal'}],assumption:'1 relic marker was omitted. Add the missing portal manually.'};
    window.ui.open();
  });await submit();
  assert.equal(await page.evaluate(()=>window.result.saved),false);
  assert.equal(await page.locator('dialog').evaluate(d=>d.open),true);
  assert.match(await page.locator('#log-import-issues').textContent(),/1 portal marker.*will be omitted/);
  await page.locator('#log-url').fill('https://www.fellowshiplogs.com/reports/JLhT1y4Fa3n9Xjx8?fight=7');
  assert.equal(await page.locator('#log-continue').isHidden(),true);
  assert.equal(await page.locator('#log-import-issues').isHidden(),true);
  await submit();
  await page.locator('#log-dismiss').click();
  assert.equal(await page.evaluate(()=>window.result.saved),false);
  assert.equal(await page.locator('#log-import-issues').isHidden(),true);
  await submit();
  await page.getByRole('button',{name:'Skip issues and import',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.result.saved),true);
  assert.equal(await page.evaluate(()=>window.result.warning),undefined);
  assert.equal(await page.locator('#panel').isHidden(),true);
  await page.evaluate(()=>{delete window.extraFixture;window.captureWarnings=false;});
  await page.evaluate(()=>{window.result.saved=false;window.example='rgTQYB9dqPzjJFha-7';window.ui.open();});await submit();
  assert.match(await page.locator('#panel').textContent(),/hypothesis/);await page.locator('[data-log-choice]').first().click();
  assert.equal(await page.evaluate(()=>window.result.saved),true);assert.equal(await page.locator('#panel').isHidden(),true);assert.deepEqual(errors,[]);
  await page.evaluate(()=>{
    window.result={};
    window.extraFixture={title:'Suggested packs',
      groups:{a:{label:'G11',enemies:['a1','a2']},b:{label:'G26',enemies:['b1','b2']},
        c:{label:'G35',enemies:['c1','c2']},d:{label:'G48',enemies:['d1','d2']}},
      variants:[{pulls:[{groups:['a']},{groups:['c']}],openingGroups:['c']},
        {pulls:[{groups:['a']},{groups:['d']}],openingGroups:[]},
        {pulls:[{groups:['b']},{groups:['d']}],openingGroups:[]}]};
    window.ui.open();
  });await submit();
  const checkHint=async(id,reason,remaining)=>{
    const state=await page.evaluate(()=>window.result.preview);
    assert.equal(state.remaining,remaining);
    assert.equal(state.complete,false);
    assert.equal(Object.hasOwn(state,'suggestion'),false);
    assert.equal(state.options.find(o=>o.id===id).suggestion,reason);
    assert.equal(await page.locator('[data-log-choice]').count(),2);
    assert.equal(await page.locator('#panel .log-option-likely').count(),1);
    assert.equal(await page.locator(`#panel .log-option-likely [data-log-choice="${id}"] .log-suggestion-badge`).count(),1);
    assert.equal(await page.locator('[data-log-suggested]').count(),0);
    assert.equal(await page.getByRole('button',{name:/Use suggested matches|Import suggested route/}).count(),0);
    assert.equal(await page.evaluate(()=>window.result.saved),undefined);
  };
  await checkHint('a','composition',3);
  await page.locator('[data-log-choice="a"]').click();
  await checkHint('c','opening',2);
  await page.locator('[data-log-back]').click();
  await checkHint('a','composition',3);
  await page.locator('[data-log-choice="a"]').click();
  await page.locator('[data-log-choice="d"]').click();
  assert.equal(await page.evaluate(()=>window.result.saved),true);
  assert.deepEqual(await page.evaluate(()=>window.result.preview.pulls.map(p=>p.groups)),[['a'],['d']]);
  assert.equal(await page.locator('#panel').isHidden(),true);
  await page.evaluate(()=>{
    const score=d=>({minDistance:d,maxDistance:d,sources:['player'],patrol:false});
    window.extraFixture={title:'Path ranking',fightID:1,reportCode:'example',duration:10,
      movementTrail:{players:[{id:'1:1',name:'Tank',className:'Xavian'}]},
      groups:{a:{label:'G1',enemies:['a']},b:{label:'G2',enemies:['b']}},
      variants:[{pulls:[{groups:['a']}],proximity:{a:score(900)}},{pulls:[{groups:['b']}],proximity:{b:score(200)}}]};
    window.ui.open();
  });await submit();
  assert.equal(await page.locator('[data-log-choice]').first().getAttribute('data-log-choice'),'b');
  assert.match(await page.locator('[data-log-choice]').first().textContent(),/Closest to player path.*200 world units.*player/);
  assert.match(await page.locator('[data-log-choice]').last().textContent(),/Path distance.*900 world units/);
  assert.match(await page.locator('.log-proximity').first().getAttribute('title'),/approach and the whole pull/);
  assert.match(await page.locator('[data-log-movement]').locator('..').textContent(),/approach \+ combat/);
  assert.equal(await page.locator('[data-log-choice]').count(),2);assert.deepEqual(errors,[]);
  assert.equal(await page.locator('[data-log-player]').count(),0);
  assert.equal(await page.locator('.log-movement-legend').textContent(),'Tank');
  assert.equal(await page.locator('.log-movement-legend i').getAttribute('style'),'background:#077365');
  await page.locator('[data-log-movement]').uncheck();
  assert.equal(await page.evaluate(()=>window.result.movement),false);
  await page.locator('[data-log-cancel]').click();
  await page.evaluate(()=>{
    window.extraFixture.variants[0].aggro={a:{distance:900,range:1100,sources:['player']}};
    window.ui.open();
  });await submit();
  assert.equal(await page.locator('[data-log-choice]').first().getAttribute('data-log-choice'),'a');
  assert.equal(await page.locator('.log-option-likely').count(),1);
  assert.equal(await page.locator('.log-aggro-badge').textContent(),'within aggro');
  assert.equal(await page.locator('[data-log-choice]').count(),2);
  await page.locator('[data-log-cancel]').click();
  await page.evaluate(()=>{
    window.extraFixture.variants[1].passage={b:{distance:200,range:1100,sources:['player']}};
    window.ui.open();
  });await submit();
  assert.equal(await page.locator('[data-log-choice]').first().getAttribute('data-log-choice'),'b');
  assert.equal(await page.locator('.log-option-likely [data-log-choice="b"]').count(),1);
  assert.equal(await page.locator('[data-log-choice="b"] .log-aggro-badge').textContent(),'player passed nearby');
  assert.match(await page.locator('[data-log-choice="b"] .log-aggro-badge').getAttribute('title'),/Living, visible player.*during the approach or this pull/);
  await page.locator('[data-log-cancel]').click();
  await page.evaluate(()=>{delete window.extraFixture.variants[1].passage;});
  await page.evaluate(()=>{delete window.extraFixture.variants[0].aggro;});
  await page.evaluate(()=>{
    window.result.saved=false;
    window.extraFixture.variants[1].proximity.b.estimated=true;
    window.extraFixture.assumption='The actual path is unknown; review this movement hypothesis before accepting.';
    window.extraFixture.movementHypotheses=[{placementId:'b'}];
    window.ui.open();
  });await submit();
  assert.equal(await page.locator('[data-log-choice]').first().getAttribute('data-log-choice'),'a');
  assert.match(await page.locator('[data-log-choice="b"]').textContent(),/Estimated approach across log gap/);
  assert.match(await page.locator('#panel').textContent(),/actual path is unknown/);
  await page.locator('[data-log-cancel]').click();
  await page.evaluate(()=>{window.extraFixture.variants=window.extraFixture.variants.slice(1);window.ui.open();});await submit();
  assert.equal(await page.locator('[data-log-choice]').count(),0);
  assert.equal(await page.evaluate(()=>window.result.saved),true);assert.equal(await page.locator('#panel').isHidden(),true);assert.deepEqual(errors,[]);
  await page.evaluate(()=>{
    window.result.saved=false;window.extraFixture.expandedSearch={maxRadius:3000};
    window.extraFixture.assumption='Nearby packs may not have been pulled.';window.ui.open();
  });await submit();
  assert.equal(await page.evaluate(()=>window.result.saved),true,'a complete expanded result saves without another confirmation');
  assert.equal(await page.locator('#panel').isHidden(),true);assert.deepEqual(errors,[]);
  await page.evaluate(()=>{
    delete window.extraFixture.expandedSearch;
    window.failure={diagnostics:{log:{reportCode:'JLhT1y4Fa3n9Xjx8',fight:{id:6}}},skipped:[
      {name:'Raider',pull:1},{name:'Shade',pull:1},{name:'Shade',pull:1},{name:'Soul',pull:2}]};
    window.ui.open();
  });await submit();
  assert.match(await page.locator('#log-missing-enemies').textContent(),/Pull 1Raider ×1Shade ×2Pull 2Soul ×1/);
  assert.equal(await page.locator('#log-expand').isVisible(),true);
  assert.equal(await page.locator('#log-expand').textContent(),'Find missing mobs');
  assert.match(await page.locator('#log-expand').getAttribute('title'),/near confirmed packs.*Newly found packs do not extend/);
  assert.equal(await page.locator('#log-live-form > p.muted').count(),0);
  const previousURL=await page.locator('#log-url').inputValue();
  await page.evaluate(()=>{window.cancelledFailure=window.failure;window.result.saved=false;});
  await page.locator('#log-dismiss').click();
  assert.equal(await page.locator('dialog').evaluate(d=>d.open),true);
  assert.equal(await page.locator('#log-url').inputValue(),previousURL);
  assert.equal(await page.locator('#log-load').evaluate(e=>e.classList.contains('primary')&&e===document.activeElement),true);
  for(const selector of ['#log-missing-enemies','#log-expand','#log-continue','#log-dismiss','#log-live-error'])assert.equal(await page.locator(selector).isHidden(),true);
  assert.equal(await page.getByRole('button',{name:'Download import diagnostics'}).isHidden(),true);
  assert.equal(await page.evaluate(()=>window.result.saved),false);
  await page.evaluate(()=>{window.failure=window.cancelledFailure;});await submit();
  assert.equal(await page.locator('#log-expand').evaluate(e=>e.classList.contains('primary')),true);
  await page.locator('#log-expand').click();
  assert.equal(await page.locator('#log-missing-enemies').textContent(),'Pull 2Soul ×1');
  assert.equal(await page.locator('#log-expand').isHidden(),true);
  assert.equal(await page.getByRole('button',{name:'Download import diagnostics'}).isVisible(),true);
  await page.getByRole('button',{name:'Skip issues and import',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.result.saved),true);assert.deepEqual(errors,[]);
  // Reduced ty6T7RgJADPpZWcH-16 scenario: G24 has identical members and
  // proximity, but only two of the three routes Chickenize one of its wolves.
  await page.evaluate(()=>{
    window.result.saved=false;window.failure=null;
    const pack={label:'G24',enemies:['wolf-1','wolf-2','chopper-1','chopper-2','chopper-3'],empowered:['wolf-1']};
    const score={minDistance:797,maxDistance:797,sources:['player'],patrol:false};
    window.extraFixture={title:'Chicken assignment',fightID:16,reportCode:'ty6T7RgJADPpZWcH',duration:10,
      groups:{chicken:{...pack,excluded:['wolf-2']},normal:{...pack,excluded:[]},
        other:{label:'G37',enemies:['wolf-3'],excluded:['wolf-3'],empowered:[]},
        a:{label:'G1',enemies:['a']},b:{label:'G2',enemies:['b']}},
      variants:[
        {pulls:[{groups:['chicken']},{groups:['a']}],proximity:{chicken:score},openingGroups:['chicken']},
        {pulls:[{groups:['chicken']},{groups:['b']}],proximity:{chicken:score},openingGroups:['chicken']},
        {pulls:[{groups:['normal','other']},{groups:['a']}],proximity:{normal:score}},
      ]};window.ui.open();
  });await submit();
  const chicken=page.locator('[data-log-choice="chicken"]'),normal=page.locator('[data-log-choice="normal"]');
  assert.equal(await page.locator('[data-log-choice]').count(),3);
  assert.deepEqual((await page.evaluate(()=>window.result.frame)).sort(),['chopper-1','chopper-2','chopper-3','wolf-1','wolf-2','wolf-3']);
  assert.match(await chicken.textContent(),/G24.*5 enemies.*Chickenized: 1 enemies.*Empowered: 1 enemies.*797/);
  assert.match(await normal.textContent(),/G24.*5 enemies.*Chickenized: None.*Empowered: 1 enemies.*797/);
  assert.match(await page.locator('[data-log-choice="other"]').textContent(),/Chickenized: 1 enemies.*Empowered: None/);
  await chicken.hover();assert.deepEqual(await page.evaluate(()=>window.result.chickens),['wolf-2']);
  await normal.hover();assert.deepEqual(await page.evaluate(()=>window.result.chickens),[]);
  await chicken.focus();assert.deepEqual(await page.evaluate(()=>window.result.chickens),['wolf-2']);
  await page.locator('[data-log-focus="chicken"]').click();assert.deepEqual(await page.evaluate(()=>window.result.chickens),['wolf-2']);
  await page.locator('body').click({position:{x:0,y:0}});assert.deepEqual(await page.evaluate(()=>window.result.chickens),[]);
  await page.evaluate(()=>window.ui.choosePlacement('wolf-2'));
  assert.equal(await page.locator('[data-log-map-choice]').count(),2);
  assert.equal(await page.locator('dialog .log-option-likely [data-log-map-choice="chicken"] .log-suggestion-badge').count(),1);
  assert.equal(await page.locator('dialog [data-log-map-choice="normal"] .log-suggestion-badge').count(),0);
  assert.equal(await page.locator('[data-log-suggested]').count(),0);
  assert.equal((await page.evaluate(()=>window.result.preview)).remaining,3,'ambiguous map clicks must not choose a modifier assignment');
  await page.locator('[data-log-map-choice="chicken"]').click();
  assert.equal((await page.evaluate(()=>window.result.preview)).remaining,2,'both compatible downstream routes survive');
  assert.equal(await page.evaluate(()=>window.result.saved),false);
  assert.equal(await page.locator('[data-log-choice]').count(),2);
  assert.doesNotMatch(await page.locator('#panel .log-options').textContent(),/Chickenized|Empowered/,'unmodified choices stay concise');
  await page.locator('[data-log-back]').click();
  assert.match(await chicken.textContent(),/Chickenized: 1 enemies/);
  await page.evaluate(()=>window.ui.choosePlacement('wolf-2'));
  await page.locator('[data-log-map-choice="normal"]').click();
  assert.equal(await page.evaluate(()=>window.result.saved),true);
  assert.deepEqual((await page.evaluate(()=>window.result.preview)).pulls[0].groups,['normal','other']);
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>{
    window.result={};window.extraFixture={live:true,title:'Import without inferred priority',fightID:1,reportCode:'example',
      groups:{first:{label:'G1',enemies:['focused-mob']},a:{label:'G2',enemies:['a']},b:{label:'G3',enemies:['b']}},
      variants:['a','b'].map(id=>({pulls:[{groups:['first']},{groups:[id]}],priorityAssignments:[[{id:'first',mobKeys:['11:1']}]]}))};
    window.ui.open();
  });await submit();
  assert.equal(await page.evaluate(()=>window.result.priorityCalls??0),0);
  assert.equal(await page.evaluate(()=>window.result.preview.pullIndex),1);
  assert.equal(await page.evaluate(()=>Object.hasOwn(window.result.preview,'priorityTargets')),false);
  await page.locator('[data-log-choice="a"]').click();
  assert.equal(await page.evaluate(()=>window.result.priorityCalls??0),0);
  assert.equal(await page.evaluate(()=>window.result.saved),true);
  assert.deepEqual(await page.evaluate(()=>window.result.preview.pulls.map(p=>p.groups)),[['first'],['a']]);
  assert.equal(await page.evaluate(()=>Object.hasOwn(window.result.preview,'priorityTargets')),false);
  assert.equal(await page.evaluate(()=>Object.hasOwn(window.result.preview,'priorityAssignments')),false);
  assert.deepEqual(errors,[]);
  console.log('Log import UI: choices, recovery by pull, search tooltip, expanded import and no automatic priority passed.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
