import {buildSiteAssets} from './build-site-assets.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {projectRoot, usedImages, publicMapPath} from './image-assets.mjs';
import {fullMaps, fullMapBuildId} from '../data/full-maps.js';
import {combinedLayouts, combinedBuildId} from '../data/combined-layouts.js';
import {compactPublicData} from './compact-public-data.mjs';
import {dataNames} from '../data/runtime-loader.js';
import {verifyPublicData} from './verify-public-data.mjs';

verifyPublicData('data');

const check = spawnSync(process.execPath, ['scripts/verify-data.mjs', '--public'], {stdio: 'inherit'});
if (check.status !== 0) throw new Error('Image/data verification failed.');
// Explicit publication allowlist: private originals and build tooling never enter dist.
const files = ['index.html', 'app.js', 'route-model.js', 'route-actions.js', 'route-legacy.js', 'route-binary.js', 'route-dense.js', 'data/route-codebooks.js', 'route-build.js', 'game-scoring.js', 'blood.js', 'difficulty.js', 'map-geometry.js', 'pull-split.js', 'map-views.js', 'marker-symbols.js', 'styles.css',
  ...['import-ui','import-issues','review-session','fight-label','live-import','live-api','live-analysis','live-matcher','chicken-replacements','matcher-client','matcher-worker','oauth','report-url',
    'pack-corrections','placement-geometry','assignment','pack-solver','approach-filter','pack-attack-evidence','dormant-spawn-evidence','reverse-approach','summon-evidence','summon-patterns','game-summons','boss-encounters',
    'modifier-evidence','invisibility','portals','route-relics','route-actions','intended-pulls','death-skips','death-skip-assignment','pull-survivors','matching-config','activation','path-proximity','gap-approach','neighbor-approach','movement-trail','aggro-evidence'].map(name=>`log-import/${name}.js`),
  ...fs.readdirSync('collaboration').filter(file=>file.endsWith('.js')).map(file=>'collaboration/'+file),
  ...dataNames.map(name=>`data/${name}.json`),
  ...['full-maps','map-starts','map-campfires','game-blood','combined-layouts','combined-maps',
    'boss-encounters','placement-corrections','route-mapping','route-dictionary','game-modifier-stats',
    'game-modifier-positions','modifier-spawns','game-service-rules','game-difficulty','game-summon-rules','ability-corrections','enemy-marker-sizes','marker-anchors',
    'compact-data','runtime-loader','dungeon-loader'].map(name=>`data/${name}.js`),
  ...usedImages()];
if (files.some(file => file.startsWith('private/') || file.includes('..'))) throw new Error('Private path in publication allowlist.');
const destination = path.resolve(projectRoot, 'dist');
if (destination !== path.join(path.resolve(projectRoot), 'dist')) throw new Error('Invalid publication directory.');
fs.rmSync(destination, {recursive: true, force: true});
for (const file of files) {
  const target = path.join(destination, file);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.copyFileSync(file, target);
}
// Keep only calibration needed by Full map; no Referenced view or private URLs.
// Local background choices never enter the published application module graph.
fs.writeFileSync(path.join(destination,'local-map-views.js'),"export {mapViews} from './map-views.js';\n");
const selectFields = (row, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]));
const coordinates = Object.fromEntries(Object.entries(fullMaps).map(([id, map]) =>
  [id, selectFields(map, ['id', 'width', 'height', 'sources', 'nativeProjection', 'displayRegions'])]));
fs.writeFileSync(path.join(destination, 'data/full-maps.js'),
  `// Reference coordinates for Full map.\nexport const fullMapBuildId=${JSON.stringify(fullMapBuildId)};\nexport const fullMaps=${JSON.stringify(coordinates)};\n`);
// Source frames remain for route import/projection, but only the main map is offered.
const dungeons=JSON.parse(fs.readFileSync('data/dungeons.json','utf8'));
for(const dungeon of dungeons)for(const map of dungeon.mapImages){
  if(combinedLayouts[dungeon.id])delete map.path;
  else map.path=publicMapPath(map);
  delete map.sourcePath;
}
fs.writeFileSync(path.join(destination,'data/dungeons.json'),JSON.stringify(dungeons,null,2)+'\n');
const layouts = Object.fromEntries(Object.entries(combinedLayouts).map(([id, map]) => {
  const layout = selectFields(map, ['id', 'name', 'kind', 'path', 'width', 'height', 'referenceId', 'placements', 'patrols', 'placementPatrols']);
  layout.sources = Object.fromEntries(Object.entries(map.sources).map(([layer, tile]) =>
    [layer, selectFields(tile, ['x', 'y', 'width', 'height'])]));
  return [id, layout];
}));
fs.writeFileSync(path.join(destination, 'data/combined-layouts.js'),
  `// Full map projections.\nexport const combinedBuildId=${JSON.stringify(combinedBuildId)};\nexport const combinedLayouts=${JSON.stringify(layouts)};\n`);
const html=fs.readFileSync(path.join(destination,'index.html'),'utf8')
  .replace(/    <div id="floor-panel"[^\n]+\r?\n/,'')
  .replace(/<label id="floor-panel-option">.*?<\/label>/,'');
fs.writeFileSync(path.join(destination,'index.html'),html);
compactPublicData(destination);
await buildSiteAssets(destination);
verifyPublicData(destination);
console.log(`Prepared ${files.length} public files in dist/. Publish only this directory.`);
