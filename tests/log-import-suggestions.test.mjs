import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {matchLiveLog} from '../log-import/live-matcher.js';
import {createReviewSession} from '../log-import/review-session.js';
import {populationPositions} from '../difficulty.js';
import {modifierEvidence} from '../log-import/modifier-evidence.js';
import {newRoute,newPull,scoreRoute,encodeRoute,decodeRoute} from '../route-model.js';

function example(){
  const catalog=new Map([['mob',{gameId:123,name:'Mob'}]]);
  const enemies=[0,200,1200,1400].map((x,i)=>({id:'mob',placementId:'p'+i,packId:i<2?'near':'other',worldPosition:{x,y:0}}));
  const resources=x=>({x:0,y:x,hitPoints:99,maxHitPoints:100});
  const log={complete:true,reportCode:'example',fight:{id:1,startTime:0,endTime:5000,dungeonPulls:[{id:1,startTime:1000,endTime:5000}]},
    actors:[{id:1,type:'Player'},{id:2,type:'NPC',gameID:123}],
    events:[40,260].map((x,i)=>({fight:1,timestamp:1000+i*500,type:'damage',sourceID:1,targetID:2,targetInstance:i+1,
      sourceResources:resources(1100),targetResources:resources(x)}))};
  log.events.push(...[1,2].map(targetInstance=>({fight:1,type:'death',timestamp:3000,targetID:2,targetInstance})));
  return {log,options:{dungeon:{id:'test',name:'Test',mapImages:[],enemies},catalog,presets:{},dungeonData:'custom'}};
}

const suggested=state=>state.options.filter(o=>o.suggestion);

test('A whole pack recorded together is highlighted independently of path proximity',async()=>{
  const {log,options}=example();
  const result=await matchLiveLog(log,options),review=createReviewSession(result),initial=review.state();
  assert.equal(initial.remaining,2);
  assert.equal(initial.complete,false);
  assert.equal(initial.options.length,2);
  assert.equal(initial.options[0].label,'G2','path proximity alone would favor the other pack');
  assert.deepEqual(suggested(initial).map(o=>[o.label,o.suggestion]),[['G1','opening']]);
  const accepted=review.choose(suggested(initial)[0].id);
  assert.equal(accepted.complete,true);
  assert.deepEqual(result.groups[accepted.pulls[0].groups[0]].enemies,['p0','p1']);
  assert.deepEqual(review.back(),initial);
  assert.deepEqual(review.choose(initial.options[0].id).pulls[0].groups,[initial.options[0].id]);
});

test('Conflicting positions, stale samples and split engagements leave the choices manual',async()=>{
  for(const change of [
    ({log})=>log.events[1].timestamp=2001,
    ({log})=>log.events[1].targetResources.hitPoints=20,
    ({log})=>log.events[1].fake=true,
    ({log})=>log.events[1].targetResources.y=470,
    ({log})=>{log.fight.dungeonPulls[0].endTime=1200;log.fight.dungeonPulls.push({id:2,startTime:1400,endTime:5000});},
    ({options})=>options.dungeon.enemies[2].patrolPath=[{x:80,y:10},{x:100,y:0}],
    ({options})=>options.neighborRadius=6000,
  ]){
    const sample=example();change(sample);
    const review=createReviewSession(await matchLiveLog(sample.log,sample.options));
    assert.equal(review.state().remaining,2);
    assert.deepEqual(suggested(review.state()),[],String(change));
  }
});

test('Suggestions preserve unrelated choices, respect previous picks and never mix incompatible routes',()=>{
  const groups=Object.fromEntries(['a','b','c','d'].map(id=>[id,{label:id}]));
  const variant=(a,b,...openingGroups)=>({pulls:[{groups:[a]},{groups:[b]}],openingGroups});
  const variants=[variant('a','c','a'),variant('a','d','a'),variant('b','c')];
  const review=createReviewSession({groups,variants}),initial=review.state();
  assert.deepEqual(suggested(initial).map(o=>o.id),['a']);
  const next=review.choose('a');
  assert.equal(next.complete,false);
  assert.equal(next.pullIndex,1);
  assert.deepEqual(next.options.map(o=>o.id),['c','d']);
  assert.deepEqual(suggested(next),[]);
  assert.deepEqual(review.back(),initial);
  assert.equal(review.choose('b').complete,true);
  const conflicting=createReviewSession({groups,variants:[...variants,variant('b','d','b')]});
  assert.deepEqual(suggested(conflicting.state()),[]);
  assert.equal(conflicting.state().remaining,4);
});

test('Only choices shared by every compatible route are marked, including the end of a pull',()=>{
  const groups=Object.fromEntries(['a','b','c','d'].map(id=>[id,{label:id}]));
  const variants=[
    {pulls:[{groups:['a']},{groups:['c']}],openingGroups:['c']},
    {pulls:[{groups:['a','b']},{groups:['d']}],openingGroups:[]},
    {pulls:[{groups:['b']},{groups:['d']}],openingGroups:[]},
  ];
  const review=createReviewSession({groups,variants});
  assert.deepEqual(suggested(review.state()).map(o=>[o.id,o.suggestion]),[['a','composition']]);
  const next=review.choose('a');
  assert.equal(next.remaining,2);
  assert.deepEqual(suggested(next).map(o=>[o.id,o.suggestion]),[['finish-pull','composition']]);
  assert.deepEqual(review.choose('b').pulls[1].groups,['d']);
  assert.deepEqual(review.back(),next);
  assert.deepEqual(review.choose('finish-pull').pulls[1].groups,['c']);
  const split=createReviewSession({groups,variants:[...variants,{pulls:[{groups:['a','b']},{groups:['c']}],openingGroups:['c']}]});
  assert.deepEqual(suggested(split.choose('a')),[]);
});

const file='private/logs/route-import-2Fbw4JtZLcQzGyAP-13.json';
test('Urrak Markets fight 13 highlights the exact G35 variant and keeps all three choices manual', {skip:!fs.existsSync(file)},async()=>{
  const {log,matching}=JSON.parse(fs.readFileSync(file));
  const {dungeon}=matching,catalog=new Map(matching.catalog.map(e=>[e.id,e]));
  const result=await matchLiveLog(log,{...matching,catalog});
  assert.deepEqual(result.matching.radiusAttempts,[{radius:1500,matched:true}]);
  assert.equal(result.partial,undefined);
  assert.equal(result.assumption,null);
  assert.equal(result.pullSurvivors.length,13);
  const review=createReviewSession(result),initial=review.state();
  assert.equal(initial.remaining,8);
  assert.equal(initial.pullIndex,2);
  assert.deepEqual(suggested(initial).map(o=>[o.label,o.suggestion]),[['G11','opening']]);
  const second=review.choose(suggested(initial)[0].id);
  assert.equal(second.remaining,4);
  assert.equal(second.pullIndex,4);
  assert.deepEqual(second.options.filter(o=>o.label==='G35').map(o=>result.groups[o.id].enemies.length).sort(),[1,2]);
  assert.deepEqual(suggested(second).map(o=>[o.label,result.groups[o.id].enemies.length,o.suggestion]),[['G35',2,'opening']]);
  const third=review.choose(suggested(second)[0].id);
  assert.equal(third.remaining,2);
  assert.equal(third.pullIndex,4);
  assert.deepEqual(suggested(third).map(o=>[o.id,o.suggestion]),[['finish-pull','composition']]);
  assert.deepEqual(review.back(),second);
  assert.deepEqual(review.choose(suggested(second)[0].id),third);
  const chosen=review.choose('finish-pull');
  assert.equal(chosen.complete,true);
  assert.equal(chosen.remaining,1);
  assert.ok(chosen.pulls[2].groups.some(id=>result.groups[id].label==='G12'));
  assert.ok(chosen.pulls[5].groups.some(id=>result.groups[id].label==='G52'));
  const positions=populationPositions(dungeon,modifierEvidence(log.fight,log.actors,log.events).illusions);
  const g49=[...Map.groupBy(positions,p=>p.packId).values()][48];
  assert.deepEqual(g49.map(p=>catalog.get(p.id).name).sort(),['Cruel Slaver','Gorestained Butcher','Hoofed Outrunner','Hoofed Outrunner']);
  const slaver=g49.find(p=>catalog.get(p.id).name==='Cruel Slaver');
  for(const variant of result.variants){
    const imported=variant.pulls[4].groups.map(id=>result.groups[id]).find(g=>g.label==='G49');
    assert.deepEqual(imported.enemies,[slaver.placementId]);
  }
  const route=newRoute(dungeon,dungeon.routeBuildId);
  route.pulls=chosen.pulls.map((p,i)=>({...newPull(i),enemies:p.groups.flatMap(id=>result.groups[id].enemies)}));
  route.excluded=chosen.pulls.flatMap(p=>p.groups.flatMap(id=>result.groups[id].excluded));
  assert.deepEqual(route.pulls.map(p=>p.enemies.length),[12,8,14,12,3,18,2]);
  assert.equal(route.excluded.length,1);
  assert.equal(new Set(route.pulls.flatMap(p=>p.enemies)).size,69);
  const restored=await decodeRoute(await encodeRoute(route,dungeon),[dungeon],catalog);
  assert.deepEqual(restored.pulls.map(p=>p.enemies),route.pulls.map(p=>p.enemies));
  assert.deepEqual(restored.excluded,route.excluded);
  assert.equal(scoreRoute(restored,dungeon,catalog).percent,101.875);
});
