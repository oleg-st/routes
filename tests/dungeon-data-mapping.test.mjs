import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {deflateRawSync} from 'node:zlib';
import {legacyDictionary} from '../route-legacy.js';
import {modifierPlacementIds} from '../data/modifier-spawns.js';
import {correctDungeon} from '../data/placement-corrections.js';
import {routeMapping} from '../data/route-mapping.js';
import {encodeMembers,decodeMembers,routeDictionary} from '../data/route-dictionary.js';
import {newRoute,encodeRoute,decodeRoute,validateRoute,scoreRoute,effectivePositions} from '../route-model.js';
import {createRouteDocument,restoreRouteDocument} from '../collaboration/route-document.js';
const urrakControls=JSON.parse(fs.readFileSync('tests/fixtures/urrak-pack-controls.json'));
const read=p=>JSON.parse(fs.readFileSync(p));
const raw=read('data/dungeons.json'),enemies=new Map(read('data/enemies.json').map(e=>[e.id,e]));
const gameDungeons=Object.fromEntries(raw.map(d=>[d.id,d]));
const customDungeons=Object.fromEntries(raw.map(d=>[d.id,{packs:[...Map.groupBy(d.enemies,p=>p.packId)].map(([id,members])=>({id,members:members.map(p=>p.placementId).sort()}))}]));
const variants=['fellership','custom'].map(mode=>raw.map(d=>correctDungeon(d,mode)));

test('Custom covers active game placements exactly once and supports lossless source switching',()=>{
  for(const d of raw){
    const original=correctDungeon(d,'fellership'),custom=correctDungeon(d,'custom'),definition=customDungeons[d.id];
    assert.equal(new Set(definition.packs.flatMap(p=>p.members)).size,custom.enemies.length);
    assert.equal(definition.packs.flatMap(p=>p.members).length,custom.enemies.length);
    assert.deepEqual(correctDungeon(custom,'fellership'),original);
    assert.deepEqual(correctDungeon(original,'custom'),custom);
    assert.deepEqual(correctDungeon(custom),custom);
    assert.ok(custom.enemies.every(p=>p.gameGuid));
    for(const p of original.enemies)assert.ok(custom.enemies.some(q=>q.placementId===p.placementId)||custom.retiredPlacementIds.includes(p.placementId));
    const dictionary=routeDictionary(d.id);
    for(const p of definition.packs)assert.ok(dictionary.packs.some(q=>q.id===p.id&&JSON.stringify(q.members.map(i=>dictionary.placements[i]).sort())===JSON.stringify(p.members)));
  }
});



test('Every game patrol member has a matching projected path',()=>{
  let checked=0;
  for(const original of variants[0]){
    const custom=variants[1].find(d=>d.id===original.id);
    for(const p of custom.enemies){
      if(p.patrolPath){
        checked++;
        assert.ok(p.patrolPath.length>1);assert.equal(p.mapPatrolPath.length,p.patrolPath.length);
      }else{
        assert.equal(p.mapPatrolPath,null);
      }
    }
    assert.deepEqual(correctDungeon(custom,'fellership'),original);
    assert.deepEqual(correctDungeon(correctDungeon(custom,'fellership'),'custom'),custom);
  }
  assert.equal(checked,371);
});

test('Current game model includes conditional spawns and keeps Dormant actors separate',()=>{
  assert.equal(Object.values(customDungeons).reduce((n,d)=>n+d.packs.length,0),793);
  assert.equal(Object.values(gameDungeons).reduce((n,d)=>n+d.enemies.length,0),2136);
  assert.equal(Object.values(gameDungeons).flatMap(d=>d.enemies.filter(p=>p.illusionOnly)).length,74);
  const dormant=Object.values(gameDungeons).flatMap(d=>d.enemies.filter(p=>p.dormant));
  assert.equal(dormant.length,87);
  for(const d of Object.values(gameDungeons))for(const p of d.enemies.filter(p=>p.dormant))assert.equal(d.enemies.filter(q=>q.packId===p.packId).length,1);
});

test('Ransack retains the original mapping but no longer offers the invalid 40-member pack',async t=>{
  const dungeon=gameDungeons['Level.ID.VikingVillageAttack'],dictionary=routeDictionary(dungeon.id);
  assert.deepEqual(dictionary.retiredPacks,[15]);
  const pack=dictionary.packs[15],ids=decodeMembers(dictionary,[15]);
  assert.equal(ids.length,40);
  assert.equal(dungeon.enemies.length,165);
  assert.ok(!dungeon.enemies.some(p=>ids.includes(p.placementId)));
  const groups=[...Map.groupBy(dungeon.enemies,p=>p.packId).values()];
  assert.equal(groups.length,63);
  assert.equal(groups[5].length,4);
  const live=groups[5][0],old={...dungeon,enemies:[...dungeon.enemies,...ids.map(placementId=>({...live,placementId,packId:pack.id}))]};
  const route=newRoute(old,old.routeBuildId);
  route.pulls[0].enemies=[...ids,live.placementId];
  route.pulls[0].note='Keep this note';
  route.priorityTargets=[ids[0],live.placementId];
  route.excluded=[ids[1]];
  route.modifiers.empowered.enemies=[ids[2]];
  function check(view){
    assert.deepEqual(view.pulls[0].enemies,[live.placementId]);
    assert.equal(view.pulls[0].note,'Keep this note');
    assert.deepEqual(view.priorityTargets,[live.placementId]);
    assert.deepEqual(view.excluded,[]);
    assert.deepEqual(view.modifiers.empowered.enemies,[]);
    assert.equal(scoreRoute(view,dungeon,enemies).unknown,0);
  }
  check(validateRoute(route,[dungeon],enemies));
  check(await decodeRoute(await encodeRoute(route,old),[dungeon],enemies));
  const doc=createRouteDocument(route,{dungeon:old,enemies});
  t.after(()=>doc.dispose());
  const restored=restoreRouteDocument(doc.exportSnapshot(),{dungeon,enemies,role:'player'});
  t.after(()=>restored.dispose());
  check(restored.snapshot());
  check(await decodeRoute(await encodeRoute(restored.snapshot(),dungeon),[dungeon],enemies));
  assert.equal(route.pulls[0].enemies.length,41);
  const prior=await legacyDictionary(old,modifierPlacementIds(dungeon.id));
  const indexes=[ids[0],live.placementId].map(id=>prior.placements.indexOf(id));
  const payload=[dungeon.id.slice(9),old.routeBuildId,prior.fingerprint,'Previous',[[indexes]]];
  for(const prefix of ['R1.','R2.']){
    const link=prefix+deflateRawSync(JSON.stringify(payload)).toString('base64url');
    assert.deepEqual((await decodeRoute(link,[dungeon],enemies)).pulls[0].enemies,[live.placementId]);
  }
  route.modifiers.ghorn={active:true,packId:pack.id,replacedEnemies:ids};
  route.pulls[0].enemies.push('modifier:ghorn');
  const migrated=validateRoute(route,[dungeon],enemies);
  check(migrated);
  assert.deepEqual(migrated.modifiers.ghorn,{active:false,packId:null});
  route.pulls[0].enemies.push('foreign');
  assert.throws(()=>validateRoute(route,[dungeon],enemies),/another dataset/);
});














test('Pack references preserve old members after splits, partial selections, and appended compositions',async()=>{
  const d=variants[0].find(d=>d.id==='Level.ID.UrrakMarkets'),custom=variants[1].find(c=>c.id===d.id),r=newRoute(d,d.routeBuildId??'test');
  const group=[...Map.groupBy(d.enemies,p=>p.packId).values()].find(ps=>ps.length>=4);r.pulls[0].enemies=group.map(p=>p.placementId);
  const text=await encodeRoute(r,d),dictionary=routeDictionary(d.id);
  assert.equal(encodeMembers(dictionary,r.pulls[0].enemies).length,1,'A complete old pack is one mapping reference');
  const copy=await decodeRoute(text,[custom],enemies);assert.deepEqual(copy.pulls[0].enemies,r.pulls[0].enemies);
  const before=JSON.stringify(dictionary),n=dictionary.packs.length;
  try{
    dictionary.packs.push({id:'pack-future-example',members:[dictionary.placements.indexOf(group[0].placementId),dictionary.placements.indexOf(group[2].placementId)]});
    assert.deepEqual((await decodeRoute(text,[custom],enemies)).pulls[0].enemies,r.pulls[0].enemies);
    assert.deepEqual(decodeMembers(dictionary,[n]),[group[0].placementId,group[2].placementId]);
  }finally{dictionary.packs.length=n;}
  assert.equal(JSON.stringify(dictionary),before);
  r.pulls[0].enemies=[group[3].placementId,group[0].placementId,'modifier:ghorn'];
  assert.deepEqual(decodeMembers(dictionary,encodeMembers(dictionary,r.pulls[0].enemies)),r.pulls[0].enemies);
  r.pulls[0].enemies.pop();
  assert.deepEqual((await decodeRoute(await encodeRoute(r,custom),[d],enemies)).pulls[0].enemies,r.pulls[0].enemies);
});

test('Historical replacement members survive switching data and restoring a collaborative document',async()=>{
  const d=variants[0].find(d=>d.id==='Level.ID.ElfMines'),custom=variants[1].find(c=>c.id===d.id),r=newRoute(d,d.routeBuildId??'test');
  const ps=[...Map.groupBy(d.enemies,p=>p.packId).values()].find(ps=>ps.length>=3&&!ps.some(p=>enemies.get(p.id).isBoss));
  r.modifiers.ghorn={active:true,packId:ps[0].packId};r.pulls[0].enemies=['modifier:ghorn'];
  const imported=await decodeRoute(await encodeRoute(r,d),[custom],enemies);
  assert.deepEqual([...imported.modifiers.ghorn.replacedEnemies].sort(),ps.map(p=>p.placementId).sort());
  const visible=effectivePositions(imported,custom);assert.ok(ps.every(p=>!visible.some(q=>q.placementId===p.placementId)));
  const doc=createRouteDocument(imported,{dungeon:custom,enemies,role:'player'});
  const restored=restoreRouteDocument(doc.exportSnapshot(),{dungeon:d,enemies,role:'player'});
  try{assert.deepEqual(restored.snapshot().modifiers.ghorn,imported.modifiers.ghorn);}finally{doc.dispose();restored.dispose();}
  assert.throws(()=>validateRoute({...r,modifiers:{...r.modifiers,ghorn:{active:true,packId:'invented',replacedEnemies:[ps[0].placementId]}}},[custom],enemies),/replacement pack/);
});
