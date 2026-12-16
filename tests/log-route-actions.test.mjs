import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {correctDungeon} from '../data/placement-corrections.js';
import {extractWarpstones,logRouteActions} from '../log-import/route-actions.js';
import {matchLiveLog} from '../log-import/live-matcher.js';
import {createReviewSession} from '../log-import/review-session.js';
import {analyzeRouteEvents,interpolatePlayerPositions} from '../log-import/live-analysis.js';
import {createGapApproach} from '../log-import/gap-approach.js';
import {buildMovementTrail} from '../log-import/movement-trail.js';
import {applyModifierPresets,newRoute,newPull,scoreRoute,scorePull} from '../route-model.js';
import {applyDifficulty} from '../difficulty.js';

const dungeon=correctDungeon(JSON.parse(fs.readFileSync('data/dungeons.json')).find(d=>d.id==='Level.ID.MythicForest'));
const fight={id:1,startTime:1000,endTime:901000,friendlyPlayers:[1,2]};
const actors=[{id:1,type:'Player'},{id:2,type:'Player'},{id:3,type:'NPC'}];
const resources=({worldPosition:{x,y}})=>({x:Math.trunc(y),y:Math.trunc(x),hitPoints:100,maxHitPoints:100});
const warp=(seconds,pair,exit,player=1)=>({
  fight:1,timestamp:fight.startTime+seconds*1000,type:'applydebuff',abilityGameID:1003371,sourceID:player,targetID:player,
  targetResources:resources(dungeon.warpstones[pair-1][exit]),
});
const pull=(start,end,...groups)=>({start,end,groups});
const shroud=(id,usedAt,afterTime)=>({id,kind:'invis',usedAt,afterTime});
const order=({actions})=>actions.map(a=>[a.at,a.kind==='shroud'?a.id:`WS${a.pair}.${a.end}`]);

test('Everdawn Grove uses the opposite endpoint, the first party arrival, and the Shroud cast time',()=>{
  const events=[warp(26,1,1),warp(27,1,1,2),warp(102,1,0),warp(104,1,0,2),
    warp(227,2,1),warp(310,1,0),warp(404,1,1),warp(408,1,1,2)];
  const fixture={
    drawings:[shroud('first',9,22),shroud('second',213,225),shroud('last',406,421)],
    warpstoneUsages:extractWarpstones({fight,actors,events:events.reverse()},dungeon),
  };
  const state={complete:true,pulls:[
    pull(30,81,'a'),pull(103,206,'b'),pull(234,288,'c'),pull(299,305),pull(319,379,'e'),pull(419,541,'f'),
  ]};
  const result=logRouteActions(fixture,state,dungeon);
  assert.deepEqual(order(result),[[0,'first'],[0,'WS1.0'],[1,'WS1.1'],[2,'second'],[2,'WS2.0'],[3,'WS1.1'],[4,'WS1.0'],[4,'last']]);
  assert.equal(new Set(result.actions.map(a=>a.id)).size,8);
  assert.deepEqual(result.drawings,['first','second','last'].map(id=>({id,kind:'invis'})));
});

const groveRun='private/logs/route-import-bjdC1VvYcTBxp8Kg-40.json';
test('Grove #40 skips the three living Razorbacks before 1B and keeps the boss encounter at zero points',
  {skip:!fs.existsSync(groveRun)},async()=>{
  const {log}=JSON.parse(fs.readFileSync(groveRun));
  const catalog=new Map(JSON.parse(fs.readFileSync('data/enemies.json')).map(e=>[e.id,e]));
  const presets=JSON.parse(fs.readFileSync('data/modifier-placements.json'));
  const fixture=await matchLiveLog(log,{dungeon,catalog,presets:presets.dungeons[dungeon.id],dungeonData:'custom'});
  assert.deepEqual(fixture.pullSurvivors.map(s=>s.key).sort(),['61:10','61:11','61:12']);
  assert.ok(fixture.variants.length);
  for(const variant of fixture.variants){
    assert.deepEqual(variant.pulls.map(p=>p.id),[1,2,3,5,6].map(i=>'segment-'+i));
    const steps=logRouteActions(fixture,{complete:true,pulls:variant.pulls},dungeon);
    assert.deepEqual(order(steps),[[0,'log-invis-0'],[0,'WS1.0'],[1,'WS1.1'],[2,'log-invis-1'],[2,'WS2.0'],[3,'WS1.1'],[4,'WS1.0'],[4,'log-invis-2']]);
    const route=newRoute(dungeon,dungeon.routeBuildId);
    applyModifierPresets(route,dungeon,presets);
    route.difficulty=fixture.difficulty;route.difficultyVariant=fixture.difficultyVariant;
    applyDifficulty(route);
    route.pulls=variant.pulls.map((p,i)=>({...newPull(i),enemies:p.groups.flatMap(id=>fixture.groups[id].enemies)}));
    assert.equal(scoreRoute(route,dungeon,catalog).score,140);
    assert.equal(scorePull(route.pulls.at(-1),dungeon,catalog,route).score,0);
    assert.deepEqual(route.pulls.at(-1).enemies.map(id=>dungeon.enemies.find(p=>p.placementId===id).id).sort(),['mf-bossnecrolord','mf-bossunicorn']);
  }
});

test('Only a confirmed Warpstone arrival at one unambiguous exit creates a step',()=>{
  const use=warp(26,1,1);
  const events=[{...use,abilityGameID:1002176},{...use,type:'removedebuff'},{...use,fight:2},
    {...use,targetResources:null},{...use,targetResources:{x:0,y:0}},warp(28,1,1,3),{...use,fake:true}];
  assert.deepEqual(extractWarpstones({events,fight,actors},dungeon),[]);
  assert.deepEqual(extractWarpstones({events:[use],fight,actors},{warpstones:[dungeon.warpstones[0],dungeon.warpstones[0]]}),[]);
  assert.deepEqual(extractWarpstones({events:[use],fight,actors},{}),[]);
});

test('Review shows only the current approach, skips empty segments and repositions on back/choice',()=>{
  const fixture={
    groups:{a:{label:'G1'},b:{label:'G2'}},
    variants:[{pulls:[pull(10,20,'a'),pull(60,70,'b')]},{pulls:[pull(10,20),pull(60,70,'b')]}],
    drawings:[shroud('a',1,5),{id:'portal',kind:'portal',afterTime:29},shroud('b',37,44),{id:'note',kind:'note',afterTime:75}],
    warpstoneUsages:extractWarpstones({fight,actors,events:[warp(6,1,1),warp(54,1,0)]},dungeon),
  };
  const review=createReviewSession(fixture);
  const projected=()=>logRouteActions(fixture,review.state(),dungeon);
  const pending=projected();
  assert.deepEqual(order(pending),[[0,'a'],[0,'WS1.0']]);
  review.choose('a');
  assert.deepEqual(order(projected()),[[0,'a'],[0,'WS1.0'],[1,'b'],[1,'WS1.1']]);
  assert.deepEqual(projected().drawings.map(d=>d.kind),['invis','portal','invis','note']);
  review.back();
  assert.deepEqual(projected(),pending);
  review.choose('finish-pull');
  assert.deepEqual(order(projected()),[[0,'a'],[0,'WS1.0'],[0,'b'],[0,'WS1.1']]);
});

test('Live matching emits one step per distinct skip and reuses the same Shroud path after a pull',async()=>{
  const catalog=new Map(JSON.parse(fs.readFileSync('data/enemies.json')).map(e=>[e.id,e]));
  const boss=dungeon.enemies.find(p=>catalog.get(p.id).isBoss);
  const skip=time=>[
    {fight:1,timestamp:time,type:'cast',sourceID:1,abilityGameID:1486,sourceResources:resources(dungeon.enemies[0])},
    {fight:1,timestamp:time,type:'applybuff',sourceID:1,targetID:1,abilityGameID:1002146,targetResources:resources(dungeon.enemies[0])},
    {fight:1,timestamp:time+1000,type:'removebuff',sourceID:1,targetID:1,abilityGameID:1002146,targetResources:resources(dungeon.warpstones[0][0])},
  ];
  const input={complete:true,reportCode:'test',fight:{...fight,name:dungeon.name,dungeonPulls:[{id:1,startTime:51000,endTime:101000}]},
    actors:[actors[0],{id:3,type:'NPC',subType:'Boss',gameID:catalog.get(boss.id).gameId}],
    events:[...skip(2000),...skip(31000),warp(40,1,1),
      {fight:1,timestamp:51000,type:'damage',sourceID:1,targetID:3,targetInstance:1,targetResources:resources(boss),sourceResources:resources(boss)},
      warp(110,1,0),...skip(120000)]};
  const fixture=await matchLiveLog(input,{dungeon,catalog,presets:{},dungeonData:'custom'});
  const state=createReviewSession(fixture).state();
  assert.equal(state.complete,true);
  assert.deepEqual(fixture.drawings.map(d=>d.usedAt),[1,119]);
  assert.deepEqual(order(logRouteActions(fixture,state,dungeon)),[[0,'log-invis-0'],[0,'WS1.0'],[1,'WS1.1'],[1,'log-invis-1']]);
});

test('Warpstone jumps cannot be used as evidence of walking into another pack',()=>{
  const event=warp(1,1,1);
  const playerSample=(timestamp,y)=>({fight:1,type:'heal',sourceID:1,timestamp,sourceResources:{x:0,y,hitPoints:100}});
  const log={actors,fight,events:[playerSample(1000,-1000),{...event,targetResources:null},playerSample(2500,1000)]};
  const {trajectories}=analyzeRouteEvents(log,{enemies:[]},new Map());
  assert.deepEqual(interpolatePlayerPositions(trajectories,[1800]),[]);
  const check=createGapApproach({events:log.events,trajectories,packs:[{id:'p',placements:[{worldPosition:{x:0,y:0}}]}]});
  assert.equal(check('p',2400,100),null);
  assert.deepEqual(buildMovementTrail(log,trajectories,dungeon).players,[]);
});
