import test from 'node:test';
import assert from 'node:assert/strict';
import {withOpeningPackEvidence} from '../log-import/pack-attack-evidence.js';
import {createApproachFilter} from '../log-import/approach-filter.js';
import {matchLiveLog} from '../log-import/live-matcher.js';

const catalog=new Map([['boar',{gameId:342,name:'Raging Razorback'}]]);
const placement=(x,extra={})=>({id:'boar',worldPosition:{x,y:0},...extra});
const packs=[{id:'pack',placements:[placement(0),placement(700),placement(1500)]}];
const attack={type:'cast',t:1000,x:-2537,y:0,key:'player',targetKey:'boar:1',abilityGameID:966,range:6000};
const row={key:'boar:1',gameID:342,firstTime:1000,firstPosition:{t:1001,x:0,y:4.53,hp:100,maxHP:100,eventType:'applydebuff'}};
const enrich=(a=attack,r=row,ps=packs)=>withOpeningPackEvidence([a],{packs:ps,rows:[r],catalog})[0];

test('A fresh opening cast near an isolated spawn supports later pack members at the normal radius',()=>{
  const confirmed=enrich();assert.equal(confirmed.confirmedPackId,'pack');
  assert.equal(attack.confirmedPackId,undefined,'original evidence is not mutated');
  const filter=createApproachFilter({packs,observations:[],attacks:[confirmed],playerRadius:1500,chainRadius:1500});
  assert.equal(filter.check('pack',2000,'boar:2').witness.scope,'established-pack-member');
  assert.equal(filter.check('pack',999,'earlier-mob').supported,false);
  const distant=createApproachFilter({packs,observations:[],attacks:[{...confirmed,x:-10000}],playerRadius:1500,chainRadius:1500});
  assert.equal(distant.check('pack',2000,'boar:2').supported,false,'targeted range still applies');
});

test('Damaged, delayed, passive, distant or inferred positions do not establish pack membership',()=>{
  for(const patch of [{hp:99},{maxHP:undefined},{hp:0,maxHP:0},{t:999},{t:1251},{eventType:'damage'},{eventType:'applybuff'},{y:10.01},{x:NaN}]){
    assert.equal(enrich(attack,{...row,firstPosition:{...row.firstPosition,...patch}}).confirmedPackId,undefined,JSON.stringify(patch));
  }
  assert.equal(enrich(attack,{...row,firstPosition:undefined}).confirmedPackId,undefined);
  for(const patch of [{type:'damage'},{fake:true},{abilityGameID:1478},{t:1100},{targetKey:'other'}]){
    assert.equal(enrich({...attack,...patch}).confirmedPackId,undefined,JSON.stringify(patch));
  }
});

test('Other same-type spawns and patrol paths veto ambiguous membership',()=>{
  for(const competing of [placement(50),placement(5000,{patrolPath:[{x:-50,y:0},{x:50,y:0}]})]){
    assert.equal(enrich(attack,row,[...packs,{id:'other',placements:[competing]}]).confirmedPackId,undefined);
  }
  for(const extra of [{patrolPath:[{x:0,y:0}]},{buried:true},{activation:'player-contact'}]){
    assert.equal(enrich(attack,row,[{id:'pack',placements:[placement(0,extra)]}]).confirmedPackId,undefined);
  }
});

const patrolCatalog=new Map([...catalog,['caster',{gameId:343,name:'Caster'}]]);
const patrol={id:'patrol',placements:[
  placement(4000,{patrolPath:[{x:-100,y:0},{x:100,y:0}]}),
  placement(4300,{id:'caster',patrolPath:[{x:200,y:50},{x:400,y:50}]}),
]};
const caster={key:'caster:1',gameID:343,firstTime:1470,firstPosition:{t:1470,x:50,y:300,hp:200,maxHP:200,eventType:'begincast'}};

test('An opening cast on a patrol needs a second type starting combat on its own isolated path',()=>{
  const check=({a=attack,target=row,witness=caster,ps=[patrol],pullSegments}={})=>
    withOpeningPackEvidence([a],{packs:ps,rows:[target,...(witness?[witness]:[])],catalog:patrolCatalog,pullSegments})[0].confirmedPackId;
  assert.equal(check(),'patrol');
  assert.equal(check({witness:null}),undefined);
  assert.equal(check({pullSegments:[{startTime:1000,endTime:1200},{startTime:1400,endTime:5000}]}),undefined);
  assert.equal(check({witness:{...caster,gameID:342,firstPosition:{...caster.firstPosition,x:0,y:1}}}),undefined);
  assert.equal(check({witness:{...caster,firstTime:999}}),undefined);
  assert.equal(check({witness:{...caster,firstTime:2001,firstPosition:{...caster.firstPosition,t:2001}}}),undefined);
  assert.equal(check({a:{...attack,range:2000}}),undefined);
  assert.equal(check({target:{...row,firstPosition:{...row.firstPosition,x:2.01}}}),undefined);
  for(const patch of [{x:52.01},{hp:199},{hp:0,maxHP:0},{t:1721},{eventType:'applybuff'},{passive:true},{side:'target'}]){
    assert.equal(check({witness:{...caster,firstPosition:{...caster.firstPosition,...patch}}}),undefined,JSON.stringify(patch));
  }
  for(const rival of [placement(50),placement(300,{id:'caster'}),placement(5000,{id:'caster',patrolPath:[{x:300,y:0},{x:300,y:100}]})]){
    assert.equal(check({ps:[patrol,{id:'other',placements:[rival]}]}),undefined);
  }
  for(const patch of [{buried:true},{patrolPath:[{x:300,y:50}]},{patrolPath:[{x:200,y:50},null,{x:400,y:50}]}]){
    assert.equal(check({ps:[{...patrol,placements:[patrol.placements[0],{...patrol.placements[1],...patch}]}]}),undefined);
  }
});

test('A ranged opening on two patrolling types imports the pack without expanding the approach radius',async()=>{
  const enemies=patrol.placements.map(p=>({...p,placementId:p.id,packId:patrol.id}));
  const resources=(x,y=0)=>({x:y,y:x,hitPoints:100,maxHitPoints:100});
  const log={complete:true,reportCode:'example',fight:{id:1,startTime:0,endTime:5000,dungeonPulls:[{id:1,startTime:1000,endTime:5000}]},
    actors:[{id:1,type:'Player'},{id:2,type:'NPC',gameID:342},{id:3,type:'NPC',gameID:343}],events:[
      {fight:1,type:'cast',timestamp:1000,sourceID:1,targetID:2,abilityGameID:966,sourceResources:resources(-2537)},
      {fight:1,type:'applydebuff',timestamp:1001,sourceID:1,targetID:2,targetResources:resources(5)},
      {fight:1,type:'cast',fake:true,timestamp:1470,sourceID:3,targetID:1,sourceResources:resources(300,50)},
      {fight:1,type:'begincast',timestamp:1470,sourceID:3,targetID:1,sourceResources:resources(300,50)},
      {fight:1,type:'death',timestamp:4000,targetID:2,targetInstance:1},
      {fight:1,type:'death',timestamp:4500,targetID:3,targetInstance:1},
    ]};
  const options={dungeon:{id:'test',name:'Test',mapImages:[],enemies},catalog:patrolCatalog,presets:{},dungeonData:'custom'};
  const result=await matchLiveLog(log,options);
  assert.deepEqual(result.matching.radiusAttempts,[{radius:1500,matched:true}]);
  assert.equal(result.variants.length,1);
  assert.deepEqual(Object.values(result.groups)[0].enemies,['boar','caster']);
  assert.equal(result.assumption,null);
  log.events[3].sourceResources.hitPoints=99;
  await assert.rejects(matchLiveLog(log,options),e=>e.diagnostics?.code==='no-compatible-route');
});

test('Small spawn discrepancies do not lose ranged-pulled siblings in a full import',async()=>{
  const enemies=packs[0].placements.map((p,i)=>({...p,placementId:`boar-${i}`,packId:'pack'}));
  const dungeon={id:'test',name:'Test',mapImages:[],enemies};
  const resources=x=>({x:0,y:x,hitPoints:100,maxHitPoints:100});
  const log={complete:true,reportCode:'example',fight:{id:1,startTime:0,endTime:10000,dungeonPulls:[{id:1,startTime:1000,endTime:10000}]},
    actors:[{id:1,type:'Player'},{id:2,type:'NPC',gameID:342}],events:[
      {fight:1,type:'cast',timestamp:1000,sourceID:1,targetID:2,targetInstance:1,abilityGameID:966,sourceResources:resources(-2537)},
      {fight:1,type:'applydebuff',timestamp:1001,sourceID:1,targetID:2,targetInstance:1,abilityGameID:1001241,targetResources:resources(4.53)},
      ...[1,2,3].map((instance,i)=>({fight:1,type:'damage',timestamp:5000+i*1000,sourceID:2,sourceInstance:instance,targetID:1,
        sourceResources:resources(-4500-i*300),targetResources:resources(-5000-i*300)})),
      ...[1,2,3].map(targetInstance=>({fight:1,type:'death',timestamp:9000+targetInstance,targetID:2,targetInstance})),
    ]};
  const options={dungeon,catalog,presets:{},dungeonData:'custom'};
  const result=await matchLiveLog(log,options);
  assert.deepEqual(result.matching.radiusAttempts,[{radius:1500,matched:true}]);
  assert.equal(result.variants.length,1);
  assert.deepEqual(Object.values(result.groups).flatMap(g=>g.enemies).sort(),['boar-0','boar-1','boar-2']);
  assert.equal(result.partial,undefined);
  assert.deepEqual(result.inferredPlacements,[]);
  // A stale or already-damaged target must not confer the new pack evidence.
  for(const mutate of [e=>e.timestamp=1400,e=>e.targetResources.hitPoints=99]){
    const bad=structuredClone(log);mutate(bad.events[1]);
    await assert.rejects(matchLiveLog(bad,options),e=>e.diagnostics?.code==='no-compatible-route');
  }
});
