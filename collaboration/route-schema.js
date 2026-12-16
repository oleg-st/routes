// Internal schema helpers. Only route-document.js exposes an application API.
export const SCHEMA_VERSION = 2;
export const GROUPS = ['pulls', 'drawings', 'markers'];
export const MODIFIERS = ['empowered', 'ghorn', 'witch'];
export function readAffixOverrides(meta) {
  const map = meta.get('affixOverrides');
  if (map === undefined) return undefined;
  invariant(map?.kind?.() === 'Map', 'Invalid affix overrides.');
  return Object.fromEntries(map.entries());
}
export const uuid = () => globalThis.crypto.randomUUID();
export function invariant(condition, message) {
  if (!condition) throw new Error(message);
}
export function record(value, allowed) {
  invariant(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  invariant(Object.keys(value).every(key => allowed.includes(key)), 'Unsupported field.');
  return value;
}
export function string(value, max = 200) {
  invariant(typeof value === 'string' && value.length <= max, 'Invalid text.');
  return value;
}
export function id(value) {
  string(value);
  invariant(value.length > 0, 'Missing ID.');
  return value;
}
export function boolean(value) {
  invariant(typeof value === 'boolean', 'Expected a boolean.');
  return value;
}
export function color(value) {
  invariant(typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value), 'Invalid color.');
  return value;
}
export function position(value) {
  invariant(Array.isArray(value) && value.length === 2 && value.every(n => Number.isFinite(n) && Math.abs(n) < 100000), 'Invalid coordinates.');
  return [...value];
}
export function ids(value) {
  invariant(Array.isArray(value) && value.length <= 10000, 'Invalid ID list.');
  return [...new Set(value.map(id))];
}
export function role(value) {
  invariant(value === 'player' || value === 'spectator', 'Invalid participant role.');
  return value;
}
export function assertPlayer(value) {
  invariant(value === 'player', 'Spectators cannot edit the route.');
}
export const rows = (doc, group) => doc.getMap(group);
export const order = (doc, group) => doc.getMovableList(`${group}Order`);
export const deleted = (doc, group) => doc.getMap(`${group}Deleted`);
// Read the CRDT deletion map once per traversal. Older documents use plain
// IDs, newer ones can have several independently undoable [id, uuid] tokens.
function deletedIds(map) {
  const ids = new Set();
  for (const [token, active] of map.entries()) {
    if (active !== true) continue;
    ids.add(token);
    if (!token.startsWith('["')) continue;
    try {
      const pair = JSON.parse(token);
      if (pair.length === 2 && typeof pair[0] === 'string') ids.add(pair[0]);
    } catch { /* A legacy ID can start with [" without being a token. */ }
  }
  return ids;
}
export function visibleIds(doc, group) {
  const seen = deletedIds(deleted(doc, group)), records = rows(doc, group);
  return order(doc, group).toArray().filter(key => {
    // Action references have no record in the pulls map and are skipped here.
    if (typeof key !== 'string' || seen.has(key) || !records.get(key)) return false;
    seen.add(key);
    return true;
  });
}
export function existing(doc, group, key) {
  id(key);
  invariant(!isDeleted(deleted(doc, group), key), 'Object was deleted.');
  const row = rows(doc, group).get(key);
  invariant(row, 'Object does not exist.');
  return row;
}
export function newId(doc, group, requested) {
  const key = id(requested ?? uuid());
  invariant(!rows(doc, group).get(key) && !isDeleted(deleted(doc, group), key), 'ID has already been used.');
  return key;
}
// Resolve anchors against the live order. A missing pair falls back to the end.
export function targetIndex(current, {beforeId, afterId}) {
  if (beforeId != null) id(beforeId);
  if (afterId != null) id(afterId);
  const before = current.indexOf(beforeId), after = current.indexOf(afterId);
  if (before >= 0) return before;
  if (after >= 0) return after + 1;
  return current.length;
}
// The pull and action cards share one movable list so dragging one row is one
// CRDT move. Older clients only understand string IDs and ignore any that do
// not refer to a pull. Shrouds retain their separate map order and lifetime.
export function assignShroudEntry(doc, key) {
  const entryId = uuid();
  rows(doc, 'drawings').get(key).set('entryId', entryId);
  return entryId;
}
export function insertEntry(doc, value, at, afterId) {
  const list = order(doc, 'pulls'), anchor = afterId ?? visibleIds(doc, 'pulls')[at];
  const index = anchor === undefined ? list.length : list.toArray().indexOf(anchor) + (afterId === undefined ? 0 : 1);
  list.insert(index, value);
}
export function orderedEntries(doc, pulls = visibleIds(doc, 'pulls'), shrouds = visibleIds(doc, 'drawings')
  .filter(key => rows(doc, 'drawings').get(key).get('kind') === 'invis')) {
  const live = new Map(), pending = new Set(shrouds), entries = [];
  for (const id of pulls) live.set(id, {kind: 'pull', id});
  for (const id of pending) {
    const ref = rows(doc, 'drawings').get(id).get('entryId');
    if (ref !== undefined) live.set(ref, {kind: 'shroud', id});
  }
  const removed = deletedIds(deleted(doc, 'warpstones'));
  for (const [id, {entryId, pair, end}] of rows(doc, 'warpstones').entries()) {
    if (!removed.has(id)) live.set(entryId, {kind: 'warpstone', id, pair, end});
  }
  for (const [raw, ref] of order(doc, 'pulls').toArray().entries()) {
    const entry = live.get(ref);
    if (!entry) continue;
    live.delete(ref);
    if (entry.kind === 'shroud') pending.delete(entry.id);
    entries.push({...entry, raw});
  }
  // Old snapshots only recorded the drawing. Reading them must be side-effect
  // free, including when a spectator joins an existing room.
  return [...pending].map(id => ({kind: 'shroud', id, raw: -1})).concat(entries);
}
export function moveEntry(doc, entries, from, to) {
  if (from === to) return;
  const list = order(doc, 'pulls');
  if (entries[from].raw < 0 || entries[to].raw < 0) {
    // Give legacy rows positions on first drag. If two editors migrate the
    // same drawing concurrently, its entryId picks one position on every peer.
    let offset = 0;
    for (const entry of entries) {
      if (entry.raw >= 0) {entry.raw += offset; continue;}
      entry.raw = offset++;
      list.insert(entry.raw, assignShroudEntry(doc, entry.id));
    }
  }
  list.move(entries[from].raw, entries[to].raw);
}
export function pointIds(row) {
  const points = row.get('points'), seen = deletedIds(row.get('pointsDeleted'));
  return row.get('pointOrder').toArray().filter(key => {
    if (seen.has(key) || !points.get(key)) return false;
    seen.add(key);
    return true;
  });
}
export function writePoint(row, key, coordinates, index) {
  row.ensureMergeableMap('points').ensureMergeableMap(key).set('position', coordinates);
  row.ensureMergeableMovableList('pointOrder').insert(index, key);
}
export function writeMembership(map, values) {
  const chosen = new Set(values);
  for (const key of map.keys()) if (!chosen.has(key)) map.set(key, false);
  for (const key of chosen) map.set(key, true);
}
export const members = map => map ? map.entries().filter(([, on]) => on === true).map(([key]) => key).sort() : [];
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

// Each deletion is its own undoable token. Undoing A's deletion cannot erase B's token.
export function isDeleted(map, key) {
  const prefix = JSON.stringify([key]).slice(0, -1) + ',';
  return map.entries().some(([token, value]) => value === true && (token === key || token.startsWith(prefix)));
}
export function markDeleted(map, key) {map.set(JSON.stringify([key, uuid()]), true);}
