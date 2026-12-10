const CURRENT_BUILD=JSON.parse(fs.readFileSync(new URL('../data/manifest.json',import.meta.url))).buildId;
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LoroDoc} from 'loro-crdt';
import {createRouteDocument, restoreRouteDocument} from '../collaboration/route-document.js';
import {migrateRoute} from '../collaboration/route-migration.js';
import {COMMAND_TYPES} from '../collaboration/route-commands.js';
import {newRoute, newPull, movePull, validateRoute, scoreRoute, encodeRoute, decodeRoute,applyModifierPresets} from '../route-model.js';
import {correctDungeon} from '../data/placement-corrections.js';
import {mapViews} from '../map-views.js';
import {numberedAnnotations} from '../marker-symbols.js';
import {modifierPositions} from '../data/game-modifier-positions.js';
import {routeDictionary} from '../data/route-dictionary.js';
import {activeDifficultyModifiers,populationPositions} from '../difficulty.js';
const read = name => JSON.parse(fs.readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const dungeons = read('dungeons').map(correctDungeon), enemies = new Map(read('enemies').map(e => [e.id, e]));
const dungeon = dungeons.find(d => d.id==='Level.ID.UrrakMarkets'), mapId = mapViews(dungeon)[0].id;
const options = {dungeon, enemies, role: 'player'};
const mobs = dungeon.enemies.filter(p => !enemies.get(p.id)?.isBoss).slice(0, 8).map(p => p.placementId);
const boss = dungeon.enemies.find(p => enemies.get(p.id)?.isBoss).placementId;
test('Difficulty and affix variant round-trip together and suppress inactive placements',async t=>{
  const route=newRoute(dungeon,CURRENT_BUILD);
  applyModifierPresets(route,dungeon,read('modifier-placements'));
  const extra=dungeon.enemies.find(p=>p.illusionOnly&&enemies.get(p.id).dungeonScore>0);
  route.pulls[0].enemies=[extra.placementId];
  const doc=createRouteDocument(route,options);t.after(()=>doc.dispose());
  doc.execute({type:'set-difficulty',value:9,variant:0});
  const initial=doc.snapshot();
  assert.ok(activeDifficultyModifiers(initial).includes('illusions'));
  assert.equal(scoreRoute(initial,dungeon,enemies).count,1);
  assert.equal(populationPositions(dungeon,false).length,159);
  assert.equal(new Set(populationPositions(dungeon,false).map(p=>p.packId)).size,69);
  doc.execute({type:'set-difficulty',value:9,variant:1});
  const saved=doc.snapshot();
  assert.ok(activeDifficultyModifiers(saved).includes('warpstones'));
  const totals=scoreRoute(saved,dungeon,enemies);
  assert.equal(totals.count,0);assert.equal(totals.unknown,0);assert.equal(totals.score,0);
  assert.throws(()=>doc.execute({type:'set-difficulty',value:9,variant:2}),/variant/);
  for(const variant of [initial,saved]){
    const decoded=await decodeRoute(await encodeRoute(variant,dungeon),dungeons,enemies);
    assert.equal(decoded.difficultyVariant,variant.difficultyVariant);
    assert.equal(decoded.difficulty,variant.difficulty);
    assert.deepEqual(activeDifficultyModifiers(decoded),activeDifficultyModifiers(variant));
  }
  doc.undo();assert.equal(doc.snapshot().difficultyVariant,0);
  doc.execute({type:'set-difficulty',value:null});
  assert.equal(doc.snapshot().difficultyVariant,undefined);
});
test('Two witch spawns retain independent assignments, flags, undo and saved transfers',async t=>{
  const dungeon=dungeons.find(d=>d.id==='Level.ID.DesertDunes'),presets=read('modifier-placements');
  // Exercise the multi-spawn format even in rotations with one Witch per dungeon.
  const extra={...presets.dungeons[dungeon.id].witch.spawns[0],placementId:'modifier:witch:2',replacedEnemies:[]};
  const native=modifierPositions[dungeon.id].witch.spawns,ids=routeDictionary(dungeon.id).placements;
  native.push(extra);ids.push(extra.placementId);presets.dungeons[dungeon.id].witch.spawns.push(extra);
  t.after(()=>{native.pop();ids.pop();});
  const route=newRoute(dungeon,dungeon.routeBuildId);applyModifierPresets(route,dungeon,presets);
  const options={dungeon,enemies,role:'player'},doc=createRouteDocument(route,options);t.after(()=>doc.dispose());
  doc.execute({type:'set-modifier',kind:'witch',patch:{active:true}});
  const spawns=presets.dungeons[dungeon.id].witch.spawns;
  assert.equal(spawns.length,2);assert.equal(spawns.filter(s=>!s.replacedEnemies.length).length,1);
  const pullId=route.pulls[0].id;
  for(const spawn of spawns){
    doc.execute({type:'assign-mobs',pullId,mobIds:[spawn.placementId],toggle:true});
    assert.ok(doc.snapshot().pulls[0].enemies.includes(spawn.placementId));
  }
  assert.equal(scoreRoute(doc.snapshot(),dungeon,enemies).score,40);
  const second=spawns[1].placementId;
  doc.execute({type:'set-priority-target',mobId:second,priority:true});
  doc.execute({type:'set-excluded',mobId:second,excluded:true});
  assert.ok(doc.snapshot().priorityTargets.includes(second));assert.ok(doc.snapshot().excluded.includes(second));
  assert.equal(scoreRoute(doc.snapshot(),dungeon,enemies).score,20);
  doc.undo();assert.equal(scoreRoute(doc.snapshot(),dungeon,enemies).score,40);
  const restored=restoreRouteDocument(doc.exportSnapshot(),options);t.after(()=>restored.dispose());
  const json=validateRoute(doc.snapshot(),dungeons,enemies),compact=await decodeRoute(await encodeRoute(json,dungeon),dungeons,enemies);
  for(const result of [restored.snapshot(),json,compact]){
    assert.deepEqual(result.pulls[0].enemies.toSorted(),spawns.map(s=>s.placementId).toSorted());
    assert.ok(result.priorityTargets.includes(second));assert.equal(scoreRoute(result,dungeon,enemies).score,40);
  }
});
const clone = (doc, role = 'player') => restoreRouteDocument(doc.exportSnapshot(), {...options, role});
function seed(t, count = 3) {
  const doc = createRouteDocument({id: 'test-route', dungeonId: dungeon.id, buildId:CURRENT_BUILD, name: 'Route'}, options);
  for (let i = 0; i < count; i++) doc.execute({type: 'add-pull', id: `pull-${i}`});
  t.after(() => doc.dispose());
  return doc;
}
function peer(t, doc, role) {const result = clone(doc, role); t.after(() => result.dispose()); return result;}
function sync(...docs) {
  const packets = docs.map(doc => doc.exportUpdate());
  for (const doc of docs) for (const packet of [...packets].reverse()) {doc.import(packet); doc.import(packet);}
  const expected = docs[0].canonical();
  for (const doc of docs) assert.equal(doc.canonical(), expected);
}
function addDrawing(doc, kind = 'line', key = 'drawing') {
  return doc.execute({type: 'add-drawing', id: key, mapId, kind, points: kind === 'note' ? [[10, 20]] : [[10, 20], [30, 40]],
    pointIds: kind === 'note' ? ['point-0'] : ['point-0', 'point-1'], text: ''});
}
function assertUnchanged(doc, fn, pattern) {
  const before = doc.canonical(), version = doc.version();
  assert.throws(fn, pattern);
  assert.equal(doc.canonical(), before); assert.deepEqual(doc.version(), version);
}

test('Manual affixes merge independently and undo keeps the other player’s switches', t => {
  const a=seed(t), b=peer(t,a);
  a.execute({type:'set-affix',kind:'illusions',active:true});
  b.execute({type:'set-affix',kind:'warpstones',active:true});
  sync(a,b);
  assert.deepEqual(a.snapshot().affixOverrides,{warpstones:true,illusions:true});
  assert.deepEqual(activeDifficultyModifiers(a.snapshot()),['warpstones','illusions']);
  a.undo();sync(a,b);
  assert.deepEqual(a.snapshot().affixOverrides,{warpstones:true});
  a.redo();sync(a,b);
  const restored=peer(t,a,'spectator');
  assert.deepEqual(restored.snapshot().affixOverrides,{warpstones:true,illusions:true});
  a.execute({type:'clear-route'});sync(a,b);
  assert.equal(b.snapshot().affixOverrides,undefined);
  a.undo();sync(a,b);
  assert.deepEqual(b.snapshot().affixOverrides,{warpstones:true,illusions:true});
});

test('Variant defaults store only differences, survive restoration and reset on reselection', async t => {
  const a=seed(t);
  a.execute({type:'set-difficulty',value:9,variant:0});
  a.execute({type:'set-affix',kind:'illusions',active:true});
  assert.equal(a.snapshot().affixOverrides,undefined);
  a.executeBatch([{type:'set-affix',kind:'illusions',active:false},{type:'set-affix',kind:'warpstones',active:true}]);
  const saved=a.snapshot();
  assert.deepEqual(saved.affixOverrides,{warpstones:true,illusions:false});
  assert.deepEqual(activeDifficultyModifiers(saved),['warpstones']);
  const copy=createRouteDocument(saved,options);
  t.after(()=>copy.dispose());
  assert.deepEqual(copy.snapshot(),saved);
  assert.deepEqual(peer(t,a).snapshot(),saved);
  const decoded=await decodeRoute(await encodeRoute(saved,dungeon),dungeons,enemies);
  assert.deepEqual(decoded.affixOverrides,saved.affixOverrides);
  assert.equal(decoded.difficultyVariant,0);
  a.execute({type:'clear-route'});
  assert.deepEqual(a.snapshot().affixOverrides,saved.affixOverrides);
  a.execute({type:'set-difficulty',value:9,variant:1});
  assert.equal(a.snapshot().affixOverrides,undefined);
  assert.deepEqual(activeDifficultyModifiers(a.snapshot()),['warpstones']);
  a.undo();
  assert.equal(a.snapshot().difficultyVariant,0);
  assert.deepEqual(a.snapshot().affixOverrides,saved.affixOverrides);
  a.redo();
  a.execute({type:'set-affix',kind:'illusions',active:true});
  a.execute({type:'set-difficulty',value:null});
  assert.equal(a.snapshot().difficulty,undefined);
  assert.deepEqual(a.snapshot().affixOverrides,{warpstones:true,illusions:true});
  const manual=await decodeRoute(await encodeRoute(a.snapshot(),dungeon),dungeons,enemies);
  assert.equal(manual.difficulty,undefined);
  assert.deepEqual(manual.affixOverrides,a.snapshot().affixOverrides);
  a.execute({type:'set-affix',kind:'warpstones',active:false});
  a.execute({type:'set-affix',kind:'illusions',active:false});
  assert.equal(a.snapshot().affixOverrides,undefined);
});

test('Late switches from a previous variant cannot change a new difficulty choice', t => {
  const a=seed(t);
  a.execute({type:'set-difficulty',value:9,variant:0});
  const b=peer(t,a);
  b.execute({type:'set-affix',kind:'warpstones',active:true});
  a.execute({type:'set-difficulty',value:3});
  sync(a,b);
  assert.equal(a.snapshot().difficulty,3);
  assert.equal(a.snapshot().difficultyVariant,undefined);
  assert.equal(a.snapshot().affixOverrides,undefined);
  assert.deepEqual(activeDifficultyModifiers(a.snapshot()),['stoneskin']);
});

test('Older documents drop the retired Storm Surge switch and retain other overrides', t => {
  const initial=seed(t), packet=initial.exportSnapshot(), legacy=new LoroDoc();
  t.after(()=>legacy.free());
  legacy.import(packet.bytes);
  const overrides=legacy.getMap('meta').get('affixOverrides');
  overrides.set('stormSurge',true);
  overrides.set('illusions',true);
  legacy.commit();
  const restored=restoreRouteDocument({...packet,bytes:legacy.export({mode:'snapshot'})},options);
  t.after(()=>restored.dispose());
  assert.deepEqual(restored.snapshot().affixOverrides,{illusions:true});
  assertUnchanged(restored,()=>restored.execute({type:'set-affix',kind:'stormSurge',active:true}),/affix/i);
  restored.execute({type:'set-affix',kind:'illusions',active:false});
  assert.equal(restored.snapshot().affixOverrides,undefined);
});

test('Earlier snapshots accept independent switches and malformed remote overrides fail atomically', t => {
  const initial=seed(t);
  initial.execute({type:'set-difficulty',value:9,variant:1});
  const packet=initial.exportSnapshot(), legacy=new LoroDoc();
  t.after(()=>legacy.free());
  legacy.import(packet.bytes);
  legacy.getMap('meta').delete('affixOverrides');
  legacy.getMap('meta').delete('manualAffixes');
  legacy.commit();
  const oldPacket={...packet,bytes:legacy.export({mode:'snapshot'})};
  const a=restoreRouteDocument(oldPacket,options), b=peer(t,a);
  t.after(()=>a.dispose());
  assert.equal(a.snapshot().affixOverrides,undefined);
  assert.deepEqual(activeDifficultyModifiers(a.snapshot()),['warpstones']);
  a.execute({type:'set-affix',kind:'warpstones',active:false});
  b.execute({type:'set-affix',kind:'illusions',active:true});
  sync(a,b);
  assert.deepEqual(a.snapshot().affixOverrides,{warpstones:false,illusions:true});
  legacy.getMap('meta').ensureMergeableMap('affixOverrides').set('illusions','false');
  legacy.commit();
  const invalid={...packet,bytes:legacy.export({mode:'snapshot'})};
  assert.throws(()=>restoreRouteDocument(invalid,options),/affix/i);
  assertUnchanged(initial,()=>initial.import(invalid),/affix/i);
});

test('Affix commands validate the dungeon, switch name and value before writing', t => {
  const a=seed(t);
  assertUnchanged(a,()=>a.execute({type:'set-affix',kind:'stoneskin',active:true}),/affix/i);
  assertUnchanged(a,()=>a.execute({type:'set-affix',kind:'warpstones',active:1}),/boolean/i);
  assertUnchanged(a,()=>a.executeBatch([{type:'set-affix',kind:'illusions',active:true},
    {type:'set-difficulty',value:9,variant:2}]),/variant/i);
  for (const affixOverrides of [{unknown:false},{illusions:'true'},[],null]) {
    assert.throws(()=>createRouteDocument({...a.snapshot(),affixOverrides},options),/affix/i);
  }
  const pinnacle=dungeons.find(d=>d.id==='Level.ID.SandTomb');
  const restricted=createRouteDocument({...newRoute(pinnacle,CURRENT_BUILD),affixOverrides:{warpstones:true}},
    {...options,dungeon:pinnacle});
  t.after(()=>restricted.dispose());
  assert.equal(restricted.snapshot().affixOverrides,undefined);
  assertUnchanged(restricted,()=>restricted.execute({type:'set-affix',kind:'warpstones',active:true}),/unavailable/i);
});

test('Priority targets persist, merge per mob, undo, clear and leave scoring unchanged', t => {
  const a=seed(t),b=peer(t,a),beforeScore=scoreRoute(a.snapshot(),dungeon,enemies);
  a.execute({type:'set-priority-target',mobId:mobs[0],priority:true});
  a.undo();assert.deepEqual(a.snapshot().priorityTargets,[]);
  a.redo();assert.deepEqual(a.snapshot().priorityTargets,[mobs[0]]);
  b.execute({type:'set-priority-target',mobId:boss,priority:true});
  sync(a,b);
  const expected=[mobs[0],boss].sort();
  assert.deepEqual(a.snapshot().priorityTargets,expected);
  assert.deepEqual(scoreRoute(a.snapshot(),dungeon,enemies),beforeScore);
  assert.deepEqual(peer(t,a).snapshot().priorityTargets,expected);
  const copy=createRouteDocument(a.snapshot(),options);t.after(()=>copy.dispose());
  assert.deepEqual(copy.snapshot().priorityTargets,expected);
  assertUnchanged(a,()=>a.execute({type:'set-priority-target',mobId:'unknown',priority:true}),/Unknown enemy/);
  assertUnchanged(a,()=>a.execute({type:'set-priority-target',mobId:mobs[0],priority:'yes'}),/boolean/i);
  a.execute({type:'set-priority-target',mobId:mobs[0],priority:false});sync(a,b);
  assert.deepEqual(a.snapshot().priorityTargets,[boss]);
  a.execute({type:'clear-route'});assert.deepEqual(a.snapshot().priorityTargets,[]);
  a.undo();assert.deepEqual(a.snapshot().priorityTargets,[boss]);
});

test('Split pull insertion and reassignment sync and undo as one action',t=>{
  const original=seed(t);
  original.execute({type:'assign-mobs',pullId:'pull-1',mobIds:mobs,toggle:false});
  original.execute({type:'update-pull',pullId:'pull-1',patch:{name:'Named encounter'}});
  original.execute({type:'set-text',group:'pulls',id:'pull-1',text:'Keep this note'});
  const a=peer(t,original),b=peer(t,original),before=a.canonical(),colors=a.snapshot().pulls.map(p=>p.color);
  a.executeBatch([{type:'add-pull',id:'split-result'},{type:'move-pull',pullId:'split-result',afterId:'pull-1'},{type:'assign-mobs',pullId:'split-result',mobIds:mobs.slice(4),toggle:false}]);
  sync(a,b);
  const pulls=a.snapshot().pulls;
  assert.deepEqual(pulls.map(p=>p.id),['pull-0','pull-1','split-result','pull-2']);
  assert.deepEqual(pulls[1].enemies,[...mobs.slice(0,4)].sort());assert.deepEqual(pulls[2].enemies,[...mobs.slice(4)].sort());
  assert.equal(pulls[1].name,'Named encounter');assert.equal(pulls[1].note,'Keep this note');
  assert.deepEqual(pulls.slice(0,3).map(p=>p.color),colors);
  assert.ok(!colors.includes(pulls[3].color));
  const after=a.canonical();a.undo();sync(a,b);assert.equal(a.canonical(),before);
  a.redo();sync(a,b);assert.equal(a.canonical(),after);
});

test('Unified notes keep identity while concurrent symbols, text and position merge and export', async t => {
  const a=seed(t);addDrawing(a,'note','legacy-note');
  a.execute({type:'add-marker',id:'number-note',mapId,position:[20,30],icon:'number',label:'Second'});
  const b=peer(t,a),spectator=peer(t,a,'spectator');
  assert.deepEqual(numberedAnnotations(a.snapshot()).map(d=>d.id),['legacy-note','number-note']);
  a.execute({type:'update-drawing',drawingId:'legacy-note',patch:{icon:'marker-3',color:'#22e628'}});
  b.execute({type:'set-text',group:'drawings',id:'legacy-note',text:'Shared text'});
  b.execute({type:'move-point',drawingId:'legacy-note',pointId:'point-0',position:[40,50]});
  sync(a,b,spectator);
  const note=a.snapshot().drawings[0];
  assert.equal(note.id,'legacy-note');assert.equal(note.icon,'marker-3');assert.equal(note.text,'Shared text');assert.deepEqual(note.points,[[40,50]]);
  assert.deepEqual(numberedAnnotations(a.snapshot()).map(d=>d.id),['number-note']);
  const decoded=await decodeRoute(await encodeRoute(a.snapshot(),dungeon),dungeons,enemies);
  assert.equal(decoded.drawings[0].icon,'marker-3');assert.equal(decoded.markers[0].icon,'number');
  a.undo();sync(a,b);assert.equal(a.snapshot().drawings[0].text,'Shared text');assert.equal(numberedAnnotations(a.snapshot()).length,2);
  a.redo();sync(a,b);assert.equal(a.snapshot().drawings[0].icon,'marker-3');
  a.execute({type:'delete-drawing',drawingId:'legacy-note'});
  b.execute({type:'update-drawing',drawingId:'legacy-note',patch:{icon:'number'}});
  sync(a,b);assert.equal(a.snapshot().drawings.length,0);
});

test('Concurrent inserts and moves converge without duplicate pull IDs; colors stay at positions', t => {
  const a = seed(t), b = peer(t, a), colors = a.snapshot().pulls.map(p => p.color);
  a.execute({type: 'move-pull', pullId: 'pull-0', afterId: 'pull-2'});
  b.execute({type: 'move-pull', pullId: 'pull-0', beforeId: 'pull-1'});
  sync(a, b);
  assert.equal(a.snapshot().pulls.filter(p => p.id === 'pull-0').length, 1);
  assert.deepEqual(a.snapshot().pulls.map(p => p.color), colors);
  a.execute({type: 'add-pull', id: 'from-a', beforeId: 'pull-1'});
  b.execute({type: 'add-pull', id: 'from-b', beforeId: 'pull-1'});
  sync(a, b);
  assert.equal(a.snapshot().pulls.length, 5);
  assert.deepEqual(a.snapshot().pulls.map(p => p.name), ['Pull 1', 'Pull 2', 'Pull 3', 'Pull 4', 'Pull 5']);
});

test('Different pull moves, missing anchors and conflicting relative intentions converge', t => {
  const a = seed(t, 4), b = peer(t, a);
  a.execute({type: 'move-pull', pullId: 'pull-3', beforeId: 'pull-1'});
  b.execute({type: 'move-pull', pullId: 'pull-2', afterId: 'pull-1'});
  sync(a, b);
  a.execute({type: 'move-pull', pullId: 'pull-0', afterId: 'pull-1'});
  b.execute({type: 'move-pull', pullId: 'pull-1', afterId: 'pull-0'});
  sync(a, b);
  a.execute({type: 'move-pull', pullId: 'pull-0', beforeId: 'missing', afterId: 'also-missing'});
  assert.equal(a.snapshot().pulls.at(-1).id, 'pull-0');
  assertUnchanged(a, () => a.execute({type: 'move-pull', pullId: 'pull-0', beforeId: 'pull-0'}), /anchor/);
});

test('Pull deletion wins over move, assignment and rename, including after snapshot restoration', t => {
  const a = seed(t), b = peer(t, a);
  a.execute({type: 'delete-pull', pullId: 'pull-1'});
  b.execute({type: 'move-pull', pullId: 'pull-1', beforeId: 'pull-0'});
  b.execute({type: 'assign-mobs', pullId: 'pull-1', mobIds: [mobs[0]]});
  b.execute({type: 'update-pull', pullId: 'pull-1', patch: {name: 'Late edit'}});
  sync(a, b);
  const restored = peer(t, a); sync(restored, b);
  assert.ok(!restored.snapshot().pulls.some(p => p.id === 'pull-1' || p.enemies.includes(mobs[0])));
  assertUnchanged(restored, () => restored.execute({type: 'add-pull', id: 'pull-1'}), /used/);
});

test('One mob has one assignment; independent pull fields and route fields survive', t => {
  const a = seed(t), b = peer(t, a);
  a.execute({type: 'assign-mobs', pullId: 'pull-0', mobIds: [mobs[0]]});
  b.execute({type: 'assign-mobs', pullId: 'pull-1', mobIds: [mobs[0]]});
  a.execute({type: 'update-pull', pullId: 'pull-0', patch: {name: 'Boss'}});
  b.execute({type: 'update-pull', pullId: 'pull-0', patch: {color: '#abcdef'}});
  a.execute({type: 'set-meta', patch: {name: 'Team route'}});
  b.execute({type: 'set-meta', patch: {shadow: true}});
  sync(a, b);
  const view = a.snapshot();
  assert.equal(view.pulls.flatMap(p => p.enemies).filter(id => id === mobs[0]).length, 1);
  assert.equal(view.pulls[0].name, 'Boss'); assert.equal(view.pulls[0].color, '#abcdef');
  assert.equal(view.name, 'Team route'); assert.equal(view.shadow, true);
});

test('Legacy colors, manual names, scoring and compact view remain compatible with solo moves', t => {
  const route = newRoute(dungeon,dungeon.routeBuildId??'test'); route.pulls.push(newPull(1), newPull(2));
  route.pulls[1].name = 'Boss'; route.pulls[1].customName = true; route.pulls[1].enemies = [mobs[0]];
  route.drawings = [{id: 'saved-note', kind: 'note', mapId, color: '#abcdef', text: '\u041f\u0440\u0438\u0432\u0435\u0442 🧭', points: [[1, 2]]}];
  const a = migrateRoute(route, {dungeons, enemies}); t.after(() => a.dispose());
  a.execute({type: 'move-pull', pullId: route.pulls[1].id, beforeId: route.pulls[0].id});
  movePull(route, 1, 0);
  assert.deepEqual(a.snapshot().pulls, route.pulls);
  assert.deepEqual(scoreRoute(a.snapshot(), dungeon, enemies), scoreRoute(route, dungeon, enemies));
  assert.equal(a.snapshot().drawings[0].id, 'saved-note');
  const restored = peer(t, a); assert.equal(restored.canonical(), a.canonical());
  assert.notEqual(restored.peerId, a.peerId);
  a.execute({type: 'delete-pull', pullId: route.pulls[0].id}); route.pulls.splice(0, 1);
  assert.deepEqual(a.snapshot().pulls.map(p => p.color), route.pulls.map(p => p.color));
});

test('All annotations can be created concurrently; independent marker properties merge', t => {
  const a = seed(t), b = peer(t, a);
  for (const [doc, prefix] of [[a, 'a'], [b, 'b']]) {
    for (const kind of ['line', 'portal', 'invis', 'note']) addDrawing(doc, kind, `${prefix}-${kind}`);
    doc.execute({type: 'add-marker', id: `${prefix}-marker`, mapId, position: [4, 5]});
  }
  sync(a, b); assert.equal(a.snapshot().drawings.length, 8); assert.equal(a.snapshot().markers.length, 2);
  a.execute({type: 'update-marker', markerId: 'a-marker', patch: {position: [60, 70]}});
  b.execute({type: 'update-marker', markerId: 'a-marker', patch: {color: '#fedcba', icon: 'skull'}});
  sync(a, b);
  const marker = a.snapshot().markers.find(m => m.id === 'a-marker');
  assert.deepEqual(marker.position, [60, 70]); assert.equal(marker.color, '#fedcba'); assert.equal(marker.icon, 'skull');
});

test('Concurrent note, pull note and marker label text preserves both users input', t => {
  const a = seed(t); addDrawing(a, 'note', 'note');
  a.execute({type: 'add-marker', id: 'marker', mapId, position: [1, 2]});
  const b = peer(t, a);
  for (const [group, id] of [['pulls', 'pull-0'], ['drawings', 'note'], ['markers', 'marker']]) {
    a.execute({type: 'edit-text', group, id, index: 0, deleteCount: 0, text: 'A🧭'});
    b.execute({type: 'edit-text', group, id, index: 0, deleteCount: 0, text: '\u0411🐉'});
  }
  sync(a, b);
  for (const text of [a.snapshot().pulls[0].note, a.snapshot().drawings[0].text, a.snapshot().markers[0].label]) {
    assert.ok(text.includes('A🧭')); assert.ok(text.includes('\u0411🐉'));
  }
  a.execute({type: 'set-text', group: 'drawings', id: 'note', text: 'hello world'}); sync(a, b);
  a.execute({type: 'set-text', group: 'drawings', id: 'note', text: 'hello brave world'});
  b.execute({type: 'set-text', group: 'drawings', id: 'note', text: 'hello world!'});
  sync(a, b); assert.equal(a.snapshot().drawings[0].text, 'hello brave world!');
});

test('Line insertion and editing another point merge; coordinates are independent per point', t => {
  const a = seed(t); addDrawing(a); const b = peer(t, a);
  a.execute({type: 'insert-point', drawingId: 'drawing', id: 'mid', beforeId: 'point-1', position: [20, 30]});
  b.execute({type: 'move-point', drawingId: 'drawing', pointId: 'point-1', position: [100, 200]});
  sync(a, b);
  assert.deepEqual(a.snapshot().drawings[0].points, [[10, 20], [20, 30], [100, 200]]);
  a.execute({type: 'move-point', drawingId: 'drawing', pointId: 'point-0', position: [5, 6]});
  b.execute({type: 'move-point', drawingId: 'drawing', pointId: 'point-1', position: [7, 8]});
  sync(a, b); assert.deepEqual(a.snapshot().drawings[0].points, [[5, 6], [20, 30], [7, 8]]);
  a.execute({type: 'delete-point', drawingId: 'drawing', pointId: 'mid'});
  b.execute({type: 'move-point', drawingId: 'drawing', pointId: 'mid', position: [999, 999]});
  sync(a, b); assert.deepEqual(a.snapshot().drawings[0].pointIds, ['point-0', 'point-1']);
});

test('Deleted paths, notes and markers cannot reappear through late edits or restores', t => {
  const a = seed(t); addDrawing(a); addDrawing(a, 'note', 'note');
  a.execute({type: 'add-marker', id: 'marker', mapId, position: [1, 2]});
  const b = peer(t, a);
  a.execute({type: 'delete-drawing', drawingId: 'drawing'}); a.execute({type: 'delete-drawing', drawingId: 'note'});
  a.execute({type: 'delete-marker', markerId: 'marker'});
  b.execute({type: 'move-point', drawingId: 'drawing', pointId: 'point-0', position: [3, 4]});
  b.execute({type: 'set-text', group: 'drawings', id: 'note', text: 'late'});
  b.execute({type: 'update-marker', markerId: 'marker', patch: {position: [3, 4]}});
  sync(a, b); const c = peer(t, a); sync(c, b);
  assert.deepEqual(c.snapshot().drawings, []); assert.deepEqual(c.snapshot().markers, []);
});

test('Spectator rejects every command without local operations but receives and exports updates', t => {
  const a = seed(t), b = peer(t, a, 'spectator'), local = [], changes = [];
  b.subscribeLocalUpdates(packet => local.push(packet)); b.subscribe(event => changes.push(event));
  for (const type of [...COMMAND_TYPES, 'undo', 'redo', 'import-route']) {
    assertUnchanged(b, () => b.execute({type}), /Spectators/);
  }
  assert.throws(() => createRouteDocument({dungeonId: dungeon.id}, {...options, role: 'spectator'}), /Spectators/);
  assert.throws(() => migrateRoute(newRoute(dungeon,dungeon.routeBuildId??'test'), {dungeons, enemies, role: 'spectator'}), /Spectators/);
  a.execute({type: 'set-meta', patch: {name: 'Visible to spectator'}});
  b.import(a.exportUpdate(b.version()));
  assert.equal(a.canonical(), b.canonical()); assert.equal(local.length, 0); assert.ok(changes.length);
  const copy = peer(t, b, 'spectator'); assert.equal(copy.canonical(), b.canonical());
  assert.equal(copy.role, 'spectator');
  const view = b.snapshot(); view.name = 'Local JS mutation'; view.pulls.length = 0;
  assert.equal(b.canonical(), a.canonical());
});

test('Malformed commands and Unicode boundaries fail atomically, metadata and UI fields are protected', t => {
  const a = seed(t); addDrawing(a);
  a.execute({type: 'set-text', group: 'pulls', id: 'pull-0', text: '🧭'});
  const commands = [
    {type: 'set-meta', patch: {name: 'changed', routeId: 'other'}},
    {type: 'set-meta', patch: {zoom: 5}},
    {type: 'set-meta', patch: {shadow: 'true'}},
    {type: 'update-pull', pullId: 'pull-0', patch: {name: 'changed', color: 'bad'}},
    {type: 'assign-mobs', pullId: 'pull-0', mobIds: [mobs[0], 'foreign']},
    {type: 'set-excluded', mobId: boss, excluded: true},
    {type: 'add-drawing', mapId, kind: 'line', points: [[1, 2], [3, NaN]]},
    {type: 'add-drawing', mapId: 'foreign', kind: 'note', points: [[1, 2]]},
    {type: 'update-drawing', drawingId: 'drawing', patch: {color: '#abcdef', width: 100}},
    {type: 'insert-point', drawingId: 'drawing', id: 'point-0', position: [1, 2]},
    {type: 'delete-point', drawingId: 'drawing', pointId: 'point-0'},
    {type: 'edit-text', group: 'pulls', id: 'pull-0', index: 1, deleteCount: 0, text: 'bad'},
    {type: 'edit-text', group: 'pulls', id: 'pull-0', index: 0, deleteCount: 1, text: ''},
    {type: 'edit-text', group: 'pulls', id: 'pull-0', index: 2, deleteCount: -1, text: ''},
    {type: 'set-modifier', kind: 'ghorn', patch: {active: true}},
  ];
  for (const command of commands) assertUnchanged(a, () => a.execute(command));
});

test('Foreign identities, schemas, independently initialized JSON copies and corrupt bytes are rejected', t => {
  const a = seed(t), b = createRouteDocument({id: 'foreign', dungeonId: dungeon.id,buildId:dungeon.routeBuildId}, options);
  t.after(() => b.dispose());
  const independent = createRouteDocument({id: a.identity.routeId, dungeonId: dungeon.id,buildId:dungeon.routeBuildId}, options);
  t.after(() => independent.dispose());
  assertUnchanged(a, () => a.import(b.exportSnapshot()), /Different/);
  assertUnchanged(a, () => a.import(independent.exportUpdate()), /Different/);
  const spoofed = {...b.exportSnapshot(), identity: {...a.identity}};
  assertUnchanged(a, () => a.import(spoofed), /identity mismatch/);
  assert.throws(() => restoreRouteDocument(spoofed, options), /identity mismatch/);
  assertUnchanged(a, () => a.import({...a.exportSnapshot(), identity: {...a.identity, schemaVersion: 999}}), /schema/);
  assertUnchanged(a, () => a.import({...a.exportSnapshot(), bytes: new Uint8Array([1, 2, 3])}));
  assertUnchanged(a, () => a.exportUpdate(b.version()), /Different/);
});

test('Out-of-order deltas, duplicate delivery and missed updates heal via version-vector diff without echoes', t => {
  const a = seed(t), b = peer(t, a), out = [], echoes = [];
  const stop = a.subscribeLocalUpdates(packet => out.push(packet));
  b.subscribeLocalUpdates(packet => echoes.push(packet));
  a.execute({type: 'add-pull', id: 'first'});
  a.execute({type: 'update-pull', pullId: 'first', patch: {name: 'Second change'}});
  assert.equal(out.length, 2); b.import(out[1]); b.import(out[1]);
  b.import(a.exportUpdate(b.version()));
  assert.equal(b.canonical(), a.canonical()); assert.equal(echoes.length, 0);
  stop(); a.execute({type: 'set-meta', patch: {name: 'After unsubscribe'}}); assert.equal(out.length, 2);
  sync(a, b);
});

test('Offline edits merge with stale snapshots and late peers restore all entity types and settings', t => {
  const a = seed(t); addDrawing(a); addDrawing(a, 'note', 'note');
  a.execute({type: 'add-marker', id: 'marker', mapId, position: [1, 2]});
  const b = peer(t, a), stale = a.exportSnapshot();
  a.execute({type: 'set-text', group: 'drawings', id: 'note', text: 'A note'});
  b.execute({type: 'update-marker', markerId: 'marker', patch: {color: '#abcdef'}});
  a.execute({type: 'set-excluded', mobId: mobs[0], excluded: true});
  b.execute({type: 'set-modifier', kind: 'empowered', patch: {active: true, enemies: [mobs[1]]}});
  a.import(stale); assert.equal(a.snapshot().drawings.find(d => d.id === 'note').text, 'A note');
  sync(a, b); const c = peer(t, a);
  assert.equal(c.canonical(), a.canonical()); assert.equal(c.snapshot().markers.length, 1);
  assert.deepEqual(c.snapshot().excluded, [mobs[0]]); assert.deepEqual(c.snapshot().modifiers.empowered.enemies, [mobs[1]]);
  assert.equal(c.snapshot().modifiers.empowered.active, true);
});

test('Concurrent replacement choices have a deterministic non-overlapping visible result', t => {
  const dungeon = dungeons.find(d=>d.id==='Level.ID.ElfMines'), options={dungeon,enemies,role:'player'};
  const packId = dungeon.enemies.find(p => !enemies.get(p.id)?.isBoss).packId;
  const a = createRouteDocument(newRoute(dungeon,dungeon.routeBuildId??'test'),options), b = restoreRouteDocument(a.exportSnapshot(),options);
  t.after(()=>{a.dispose();b.dispose();});
  a.execute({type: 'set-modifier', kind: 'ghorn', patch: {packId, active: true}});
  b.execute({type: 'set-modifier', kind: 'witch', patch: {packId, active: true}});
  sync(a, b); const mods = a.snapshot().modifiers;
  assert.equal(mods.ghorn.active, true); assert.equal(mods.witch.active, false);
});

test('Clear observes existing objects, preserves route identity and cannot resurrect objects after late edits', t => {
  const a = seed(t); addDrawing(a); const b = peer(t, a), identity = a.identity;
  a.execute({type: 'clear-route'});
  b.execute({type: 'update-pull', pullId: 'pull-0', patch: {name: 'late'}});
  b.execute({type: 'add-pull', id: 'concurrent-new'});
  sync(a, b); assert.deepEqual(a.identity, identity);
  assert.deepEqual(a.snapshot().pulls.map(p => p.id), ['concurrent-new']); assert.deepEqual(a.snapshot().drawings, []);
});

test('Repeated seeded operations on five independent peers converge and preserve domain invariants', t => {
  const first = seed(t, 4), peers = [first, ...Array.from({length: 4}, () => peer(t, first))];
  let state = 7471;
  const random = n => {state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % n;};
  for (let i = 0; i < 180; i++) {
    const doc = peers[random(peers.length)], view = doc.snapshot(), pulls = view.pulls;
    const pick = pulls.length ? pulls[random(pulls.length)].id : null;
    switch (random(7)) {
      case 0: doc.execute({type: 'add-pull', id: `random-${i}`, beforeId: pick}); break;
      case 1: if (pick) doc.execute({type: 'delete-pull', pullId: pick}); break;
      case 2: if (pick) doc.execute({type: 'assign-mobs', pullId: pick, mobIds: [mobs[random(mobs.length)]]}); break;
      case 3: if (pulls.length > 1) {
        const target = pulls.find(p => p.id !== pick).id;
        doc.execute({type: 'move-pull', pullId: pick, beforeId: target});
      } break;
      case 4: if (pick) doc.execute({type: 'set-text', group: 'pulls', id: pick, text: `Peer update ${i}`}); break;
      case 5: doc.execute({type: 'add-marker', id: `marker-${i}`, mapId, position: [i, i + 1]}); break;
      case 6: if (view.markers.length) doc.execute({type: 'delete-marker', markerId: view.markers[random(view.markers.length)].id}); break;
    }
    if (i % 19 === 0) {
      const target = peers[random(peers.length)];
      target.import(doc.exportUpdate(target.version()));
    }
  }
  sync(...peers);
  const view = first.snapshot(), assigned = view.pulls.flatMap(p => p.enemies);
  assert.equal(new Set(view.pulls.map(p => p.id)).size, view.pulls.length);
  assert.equal(new Set(assigned).size, assigned.length);
  assert.deepEqual(view.pulls.map(p => p.name), view.pulls.map((_, i) => `Pull ${i + 1}`));
  assert.equal(new Set(peers.map(doc => doc.peerId)).size, 5);
});

test('Concurrent lazy modifier initialization merges distinct fields', t => {
  const a = seed(t), b = peer(t, a);
  a.execute({type: 'set-modifier', kind: 'empowered', patch: {active: true}});
  b.execute({type: 'set-modifier', kind: 'empowered', patch: {enemies: [mobs[0], mobs[1]]}});
  sync(a, b);
  assert.equal(a.snapshot().modifiers.empowered.active, true);
  assert.deepEqual(a.snapshot().modifiers.empowered.enemies, [mobs[0], mobs[1]].sort());
});

test('Concurrent deletions cannot expose an invalid one-point line; its tombstones survive', t => {
  const a = seed(t); addDrawing(a);
  a.execute({type: 'insert-point', drawingId: 'drawing', id: 'mid', position: [20, 30], beforeId: 'point-1'});
  const b = peer(t, a);
  a.execute({type: 'delete-point', drawingId: 'drawing', pointId: 'point-0'});
  b.execute({type: 'delete-point', drawingId: 'drawing', pointId: 'point-1'});
  sync(a, b); assert.deepEqual(a.snapshot().drawings, []);
  const c = peer(t, a);
  assertUnchanged(c, () => c.execute({type: 'insert-point', drawingId: 'drawing', id: 'point-0', position: [1, 2]}), /used/);
  c.execute({type: 'insert-point', drawingId: 'drawing', id: 'fresh', position: [2, 3]});
  assert.deepEqual(c.snapshot().drawings[0].pointIds, ['mid', 'fresh']);
});

test('Spectator is the restore default, dispose releases subscriptions and rejects later access', t => {
  const a = seed(t), b = restoreRouteDocument(a.exportSnapshot(), {dungeon, enemies});
  assert.equal(b.role, 'spectator');
  b.dispose(); b.dispose();
  assert.throws(() => b.snapshot(), /disposed/);
  assert.throws(() => b.execute({type: 'clear-route'}), /disposed/);
  assert.throws(() => b.import(a.exportSnapshot()), /disposed/);
});

test('Initial route normalization retains manual names and assigns missing pull IDs', t => {
  const doc = createRouteDocument({dungeonId: dungeon.id,buildId:dungeon.routeBuildId, pulls: [{name: 'Boss', enemies: [mobs[0]]}]}, options);
  t.after(() => doc.dispose());
  assert.equal(doc.snapshot().pulls[0].name, 'Boss');
  assert.ok(doc.snapshot().pulls[0].id); assert.deepEqual(doc.snapshot().pulls[0].enemies, [mobs[0]]);
  assertUnchanged(doc, () => doc.execute({type: 'add-drawing', mapId, kind: 'line',
    points: [[1, 2], [3, 4]], pointIds: ['a', 'a', 'b']}), /Point IDs/);
});
test('Migration covers real routes and modifier presets in every dungeon without changing scores', t => {
  for (const dungeon of dungeons) {
    const legacy = newRoute(dungeon,dungeon.routeBuildId??'test');
    legacy.pulls[0].enemies = dungeon.enemies.map(p => p.placementId);
    const doc = migrateRoute(legacy, {dungeons, enemies, presets: read('modifier-placements')});
    t.after(() => doc.dispose());
    const snapshot = doc.snapshot();
    const expected = validateRoute(legacy, dungeons, enemies);
    assert.equal(snapshot.id, legacy.id);
    assert.equal(snapshot.pulls[0].id, legacy.pulls[0].id);
    assert.deepEqual(scoreRoute(snapshot, dungeon, enemies),
      scoreRoute(expected, dungeon, enemies));
    const copy = restoreRouteDocument(doc.exportSnapshot(), {dungeon, enemies, role: 'spectator'});
    t.after(() => copy.dispose()); assert.equal(copy.canonical(), doc.canonical());
  }
});
test('Local Undo preserves remote fields and text; restored history starts empty', t => {
  const original = seed(t), a = peer(t, original), b = peer(t, original);
  assert.equal(a.canUndo(), false);
  a.execute({type: 'edit-text', group: 'pulls', id: 'pull-0', index: 0, deleteCount: 0, text: 'Alice'});
  b.execute({type: 'edit-text', group: 'pulls', id: 'pull-0', index: 0, deleteCount: 0, text: 'Bob'});
  b.execute({type: 'set-meta', patch: {shadow: true}});
  sync(a, b); a.undo(); sync(a, b);
  assert.equal(a.snapshot().pulls[0].note, 'Bob'); assert.equal(a.snapshot().shadow, true);
  a.redo(); sync(a, b); assert.match(a.snapshot().pulls[0].note, /Alice/); assert.match(a.snapshot().pulls[0].note, /Bob/);
  const restored = peer(t, a); assert.equal(restored.canUndo(), false);
});

test('Undo of a deletion cannot clear a concurrent deletion by another player', t => {
  const original = seed(t); addDrawing(original);
  original.execute({type: 'add-marker', id: 'marker', mapId, position: [1,2]});
  const a = peer(t, original), b = peer(t, original);
  const commands = [{type: 'delete-pull', pullId: 'pull-0'}, {type: 'delete-drawing', drawingId: 'drawing'}, {type: 'delete-marker', markerId: 'marker'}];
  a.executeBatch(commands); b.executeBatch(commands); sync(a,b); a.undo(); sync(a,b);
  assert.equal(a.snapshot().pulls.length, 2); assert.equal(a.snapshot().drawings.length, 0); assert.equal(a.snapshot().markers.length, 0);
  b.undo(); sync(a,b); assert.equal(a.snapshot().pulls.length,3); assert.equal(a.snapshot().drawings[0].id,'drawing'); assert.equal(a.snapshot().markers.length,1);
  a.redo(); sync(a,b); assert.equal(a.snapshot().drawings.length,0);
});

test('Batch validates before writes and creates a single Undo step; spectator cannot use history', t => {
  const original=seed(t), a=peer(t,original), spectator=peer(t,original,'spectator');
  assertUnchanged(a,()=>a.executeBatch([{type:'set-meta',patch:{name:'Changed'}},{type:'delete-pull',pullId:'missing'}]),/deleted|Unknown|exist/i);
  assert.equal(a.canUndo(),false);
  a.executeBatch([{type:'set-meta',patch:{name:'Changed'}},{type:'set-meta',patch:{shadow:true}}]);
  a.undo(); assert.equal(a.canonical(),original.canonical()); assert.equal(a.canUndo(),false);
  a.redo();assert.equal(a.snapshot().name,'Changed');assert.equal(a.snapshot().shadow,true);
  for(const fn of [()=>spectator.undo(),()=>spectator.redo(),()=>spectator.executeBatch([{type:'clear-route'}])])assertUnchanged(spectator,fn,/spectator/i);
  assert.equal(spectator.canUndo(),false);assert.equal(spectator.canRedo(),false);
});

test('Undo clear restores original IDs and geometry, leaving unseen remote inserts untouched', t=>{
  const original=seed(t);addDrawing(original);const a=peer(t,original),b=peer(t,original);
  a.execute({type:'clear-route'});b.execute({type:'add-pull',id:'remote'});sync(a,b);
  a.undo();sync(a,b);assert.equal(a.snapshot().pulls.length,4);assert.deepEqual(a.snapshot().drawings,original.snapshot().drawings);
  a.redo();sync(a,b);assert.deepEqual(a.snapshot().pulls.map(p=>p.id),['remote']);assert.equal(a.snapshot().drawings.length,0);
});

test('Export and independent import preserve text grown beyond one editor limit by concurrent inserts', async t=>{
  const original=seed(t),a=peer(t,original),b=peer(t,original);
  for(const [doc,text] of [[a,'A'.repeat(4000)],[b,'B'.repeat(4000)]])doc.execute({type:'edit-text',group:'pulls',id:'pull-0',index:0,deleteCount:0,text});
  sync(a,b);const encoded=await encodeRoute(a.snapshot(),dungeon);assert.match(encoded,/^R[345]\./);
  const imported=createRouteDocument(await decodeRoute(encoded,[dungeon],enemies),options);t.after(()=>imported.dispose());
  assert.equal(imported.snapshot().pulls[0].note,a.snapshot().pulls[0].note);
});
