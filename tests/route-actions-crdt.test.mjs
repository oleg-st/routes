import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LoroDoc} from 'loro-crdt';
import {createRouteDocument, restoreRouteDocument} from '../collaboration/route-document.js';
import {correctDungeon} from '../data/placement-corrections.js';
import {mapViews} from '../map-views.js';
import {routeEntries} from '../route-actions.js';

const read = name => JSON.parse(fs.readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
const dungeon = correctDungeon(read('dungeons').find(d => d.id === 'Level.ID.MythicForest'));
const options = {dungeon, enemies: new Map(read('enemies').map(enemy => [enemy.id, enemy])), role: 'player'};
const route = {dungeonId: dungeon.id, buildId: read('manifest').buildId, pulls: [{id: 'p1'}, {id: 'p2'}]};
const shroud = id => ({id, kind: 'invis', mapId: mapViews(dungeon)[0].id, points: [[10, 10], [50, 50]]});
const warp = (id, at, end = 0) => ({type: 'add-warpstone', id, at, pair: 1, end});
const draw = (id, at) => ({type: 'add-drawing', ...shroud(id), at});
const move = (kind, id, to) => ({type: 'move-entry', kind, id, to});
const ids = doc => routeEntries(doc.snapshot()).map(entry => entry.id);
function track(t, doc) {t.after(() => doc.dispose()); return doc;}
const create = (t, value = route) => track(t, createRouteDocument(value, options));
const restore = (t, packet) => track(t, restoreRouteDocument(packet, options));
function sync(a, b) {
  const left = a.exportUpdate(), right = b.exportUpdate();
  a.import(right); b.import(left);
  assert.equal(a.canonical(), b.canonical());
}

test('Shroud and both Warpstone directions persist in the chosen gaps without consuming pull colors', t => {
  const doc = create(t), pulls = doc.snapshot().pulls;
  doc.executeBatch([draw('skip', 0), warp('out', 0), warp('back', 1, 1)]);
  assert.deepEqual(ids(doc), ['skip', 'out', 'p1', 'back', 'p2']);
  assert.deepEqual(doc.snapshot().pulls, pulls);
  assert.deepEqual(doc.snapshot().actions, [
    {kind: 'shroud', id: 'skip', at: 0},
    {kind: 'warpstone', id: 'out', pair: 1, end: 0, at: 0},
    {kind: 'warpstone', id: 'back', pair: 1, end: 1, at: 1},
  ]);
  const saved = doc.snapshot();
  assert.deepEqual(restore(t, doc.exportSnapshot()).snapshot(), saved);
  assert.deepEqual(create(t, saved).snapshot(), saved);
  doc.undo(); assert.deepEqual(ids(doc), ['p1', 'p2']);
  doc.redo(); assert.deepEqual(doc.snapshot(), saved);
  doc.execute({type: 'delete-drawing', drawingId: 'skip'});
  assert.deepEqual(ids(doc), ['out', 'p1', 'back', 'p2']);
  assert.deepEqual(doc.snapshot().drawings, []);
  doc.undo(); assert.deepEqual(doc.snapshot(), saved);
  doc.execute({type: 'clear-route'});
  assert.deepEqual(ids(doc), []);
  doc.undo(); assert.deepEqual(doc.snapshot(), saved);
});

test('Undoable Warpstone deletions only hide the exact ID even with JSON punctuation', t => {
  const doc = create(t), id = 'waypoint",["return"]';
  doc.executeBatch([warp('waypoint', 0), warp(id, 1, 1)]);
  doc.execute({type: 'delete-warpstone', id});
  assert.deepEqual(ids(doc), ['waypoint', 'p1', 'p2']);
  doc.undo();
  assert.deepEqual(ids(doc), ['waypoint', 'p1', id, 'p2']);
});

test('Mixed moves leave adjacent actions in place and preserve map order independently', t => {
  const doc = create(t);
  doc.executeBatch([draw('first', 1), warp('out', 1), draw('last', 1), warp('back', 1, 1)]);
  const colors = doc.snapshot().pulls.map(p => p.color);
  doc.execute(move('shroud', 'first', 4));
  assert.deepEqual(ids(doc), ['p1', 'out', 'last', 'back', 'first', 'p2']);
  doc.execute(move('warpstone', 'back', 5));
  doc.execute(move('pull', 'p1', 4));
  assert.deepEqual(ids(doc), ['out', 'last', 'first', 'p2', 'p1', 'back']);
  assert.deepEqual(doc.snapshot().drawings.map(d => d.id), ['first', 'last']);
  assert.deepEqual(doc.snapshot().pulls.map(p => p.color), colors);
  assert.deepEqual(create(t, doc.snapshot()).snapshot(), doc.snapshot());
  doc.execute({type: 'add-pull', id: 'p3'});
  doc.execute({type: 'add-pull', id: 'split', afterId: 'p1'});
  assert.deepEqual(ids(doc), ['out', 'last', 'first', 'p2', 'p1', 'split', 'back', 'p3']);
  doc.execute({type: 'move-pull', pullId: 'p3', afterId: 'split'});
  assert.deepEqual(ids(doc), ['out', 'last', 'first', 'p2', 'p1', 'split', 'p3', 'back']);
  doc.execute({type: 'delete-pull', pullId: 'p2'});
  doc.execute({type: 'delete-warpstone', id: 'out'});
  doc.execute(move('warpstone', 'back', 0));
  assert.deepEqual(ids(doc), ['back', 'last', 'first', 'p1', 'split', 'p3']);
  doc.undo(); assert.deepEqual(ids(doc), ['last', 'first', 'p1', 'split', 'p3', 'back']);
});

// Model an existing database or room: only drawingsOrder knows about Shrouds.
function oldSnapshot(t) {
  const value = {...route, drawings: [shroud('s1'), {...shroud('portal'), kind: 'portal'}, shroud('s2')]};
  const doc = create(t, value);
  assert.deepEqual(ids(doc), ['s1', 's2', 'p1', 'p2']);
  const packet = doc.exportSnapshot(), old = new LoroDoc();
  try {
    old.import(packet.bytes);
    assert.ok(old.getMovableList('pullsOrder').toArray().every(key => typeof key === 'string'));
    old.getMovableList('pullsOrder').delete(0, 2);
    for (const id of ['s1', 's2']) old.getMap('drawings').get(id).delete('entryId');
    return {...packet, bytes: old.export({mode: 'snapshot'})};
  } finally {old.free();}
}
test('Legacy documents expose Shrouds first without rewriting the snapshot or requiring an edit', t => {
  const packet = oldSnapshot(t);
  const viewer = track(t, restoreRouteDocument(packet, {...options, role: 'spectator'}));
  const a = restore(t, packet), before = a.snapshot();
  assert.deepEqual(ids(viewer), ['s1', 's2', 'p1', 'p2']);
  assert.equal(viewer.versionKey(), a.versionKey());
  assert.equal(a.canUndo(), false);
  a.execute(move('shroud', 's1', 2));
  assert.deepEqual(ids(a), ['s2', 'p1', 's1', 'p2']);
  a.undo(); assert.deepEqual(a.snapshot(), before);
  a.redo(); assert.deepEqual(ids(a), ['s2', 'p1', 's1', 'p2']);
  a.execute(move('pull', 'p2', 0)); sync(a, viewer);
  assert.deepEqual(ids(viewer), ['p2', 's2', 'p1', 's1']);
});
test('Concurrent migration, reordering and removal never duplicate or resurrect cards', t => {
  const packet = oldSnapshot(t), a = restore(t, packet), b = restore(t, packet);
  a.execute(move('shroud', 's2', 3));
  b.execute(move('pull', 'p2', 0));
  sync(a, b);
  assert.deepEqual(ids(a).sort(), ['p1', 'p2', 's1', 's2']);
  a.execute(move('shroud', 's2', 0)); sync(a, b);
  assert.equal(ids(a)[0], 's2');
  a.execute(warp('out', 0)); b.execute(warp('back', 1, 1)); sync(a, b);
  a.execute({type: 'delete-warpstone', id: 'out'});
  a.execute({type: 'delete-drawing', drawingId: 's1'});
  b.execute(move('warpstone', 'out', 5));
  b.execute(move('shroud', 's1', 0)); sync(a, b);
  assert.deepEqual(ids(restore(t, a.exportSnapshot())).sort(), ['back', 'p1', 'p2', 's2']);
});
test('Malformed action commands and invalid Warpstone entrances fail before any mutation', t => {
  const doc = create(t);
  doc.execute(draw('s', 0));
  const version = doc.versionKey();
  for (const command of [
    warp('s', 0), warp('negative', -1), warp('high', 3), warp('invalidEnd', 0, 2),
    {...warp('invalidPair', 0), pair: dungeon.warpstones.length + 1},
    draw('tooFar', 3), {...draw('notShroud', 0), kind: 'portal'},
    move('shroud', 's', -1), move('shroud', 's', 3), move('warpstone', 's', 1),
  ]) {
    assert.throws(() => doc.execute(command));
    assert.equal(doc.versionKey(), version);
  }
  assert.throws(() => doc.executeBatch([warp('ok', 0), warp('bad', 1, 5)]));
  assert.equal(doc.versionKey(), version);
  assert.deepEqual(ids(doc), ['s', 'p1', 'p2']);
});

test('A malformed remote Warpstone cannot invalidate a saved route or a live document', t => {
  const doc = create(t);
  doc.execute(warp('out', 1));
  const packet = doc.exportSnapshot(), version = doc.versionKey(), remote = new LoroDoc();
  try {
    remote.import(packet.bytes);
    const stones = remote.getMap('warpstones');
    stones.set('out', {...stones.get('out'), pair: dungeon.warpstones.length + 1});
    const invalid = {...packet, bytes: remote.export({mode: 'snapshot'})};
    assert.throws(() => restore(t, invalid), /route action/i);
    assert.throws(() => doc.import(invalid), /route action/i);
    assert.equal(doc.versionKey(), version);
    assert.equal(doc.snapshot().actions[0].pair, 1);
  } finally {remote.free();}
});
