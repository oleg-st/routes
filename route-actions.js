// 'at' counts the pulls before an action. Actions in the same gap keep their
// array order. A Shroud shares its ID and lifetime with its map drawing.
export function routeActions(route) {
  if (route.actions !== undefined) return route.actions;
  return (route.drawings ?? []).filter(d => d.kind === 'invis')
    .map(d => ({kind: 'shroud', id: d.id, at: 0}));
}

export function normalizeRouteActions(route, dungeon) {
  const actions = routeActions(route);
  if (!Array.isArray(actions) || actions.length > 10000) throw new Error('Invalid route actions.');
  const shrouds = new Set((route.drawings ?? []).filter(d => d.kind === 'invis').map(d => d.id));
  const seen = new Set();
  let gap = 0;
  const result = actions.map(action => {
    const {kind, id, at, pair, end} = action ?? {};
    if (typeof id !== 'string' || !id || id.length > 200 || seen.has(id) ||
        !Number.isInteger(at) || at < gap || at > route.pulls.length) throw new Error('Invalid route action.');
    seen.add(id);
    gap = at;
    if (kind === 'shroud' && shrouds.delete(id)) return {kind, id, at};
    if (kind === 'warpstone' && Number.isInteger(pair) && pair > 0 &&
        (end === 0 || end === 1) && dungeon.warpstones?.[pair - 1]?.[end]) return {kind, id, pair, end, at};
    throw new Error('Unknown route action or missing map object.');
  });
  if (shrouds.size) throw new Error('Missing Shroud in route actions.');
  return result;
}

export function routeEntries(route) {
  const actions = routeActions(route), entries = [];
  let next = 0;
  for (const [index, pull] of route.pulls.entries()) {
    while (actions[next]?.at === index) entries.push(actions[next++]);
    entries.push({kind: 'pull', id: pull.id, index});
  }
  return entries.concat(actions.slice(next));
}

export function actionGap(route, pullId) {
  const i = route.pulls.findIndex(pull => pull.id === pullId);
  if (i < 0) return route.pulls.length;
  return route.pulls[i].enemies.length ? i + 1 : i;
}
