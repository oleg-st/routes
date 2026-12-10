import {dungeonDifficulties,healthAffixRules} from './data/game-difficulty.js';
export const difficultyOptions=dungeonId=>dungeonDifficulties[dungeonId]??[];
export const defaultDifficulty=dungeonId=>difficultyOptions(dungeonId)[0]?.value;
export const difficultyChoice=(dungeonId,value)=>difficultyOptions(dungeonId).find(row=>row.value===value);
// This order is also used by compact route strings.
export const manualAffixKinds=Object.freeze(['warpstones','illusions']);
const manualAssignments=new Map();
for(const [id,choices] of Object.entries(dungeonDifficulties)){
 const assigned=new Map();
 for(const kind of manualAffixKinds){
  const levels=choices.filter(choice=>choice.modifiers.includes(kind)||choice.variants?.some(row=>row.includes(kind)));
  if(levels.length)assigned.set(kind,levels);
 }
 manualAssignments.set(id,assigned);
}
export function manualAffixAvailable(dungeonId,kind){
 return manualAssignments.get(dungeonId)?.has(kind)===true;
}
export function affixDifficulties(dungeonId,kind){
 return manualAssignments.get(dungeonId)?.get(kind)??[];
}
export function normalizeAffixOverrides(dungeonId,overrides){
 if(overrides===undefined)return {};
 if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw new Error('Invalid affix overrides.');
 const result={};
 for(const [kind,active] of Object.entries(overrides)){
  // Ignore the retired switch in already saved routes and shared documents.
  if(kind==='stormSurge'&&typeof active==='boolean')continue;
  if(!manualAffixKinds.includes(kind)||typeof active!=='boolean')throw new Error('Invalid affix override.');
  if(manualAffixAvailable(dungeonId,kind))result[kind]=active;
 }
 return result;
}
export function populationPositions(dungeon,illusions){
 if(illusions)return dungeon.enemies;
 return dungeon.enemies.filter(p=>!p.illusionOnly).map(p=>p.basePackId?{...p,packId:p.basePackId}:p);
}
export function defaultDifficultyModifiers(route,difficulty=route.difficulty){
 const choice=difficultyChoice(route.dungeonId,difficulty);
 if(!choice)return [];
 // An incomplete combat log may identify the tier but not its variant.
 const index=difficulty===route.difficulty?route.difficultyVariant:undefined;
 return choice.variants&&index!==undefined?[...choice.modifiers,...choice.variants[index]]:choice.modifiers;
}
export function activeDifficultyModifiers(route,difficulty=route.difficulty){
 const defaults=defaultDifficultyModifiers(route,difficulty);
 if(!route.affixOverrides||difficulty!==route.difficulty)return defaults;
 const active=defaults.filter(kind=>route.affixOverrides[kind]!==false);
 for(const kind of manualAffixKinds){
  if(route.affixOverrides[kind]===true&&!active.includes(kind)&&manualAffixAvailable(route.dungeonId,kind))active.push(kind);
 }
 return active;
}
export function setManualAffix(route,kind,active){
 if(!manualAffixAvailable(route.dungeonId,kind))throw new Error('Modifier unavailable in this dungeon.');
 if(typeof active!=='boolean')throw new Error('Invalid affix override.');
 const overrides={...route.affixOverrides};
 if(defaultDifficultyModifiers(route).includes(kind)===active)delete overrides[kind];
 else overrides[kind]=active;
 if(Object.keys(overrides).length)route.affixOverrides=overrides;
 else delete route.affixOverrides;
}
export function illusionTier(dungeonId,difficulty){
 if(difficulty!==undefined)return difficultyChoice(dungeonId,difficulty);
 // Only preview a specific set of four without a level if the assignment is unique.
 const levels=affixDifficulties(dungeonId,'illusions');
 return levels.length===1?levels[0]:undefined;
}
export function isIllusionTarget(route,placementId,difficulty=route.difficulty){
 const choice=illusionTier(route.dungeonId,difficulty);
 return Boolean(choice?.illusionPlacements?.includes(placementId)&&activeDifficultyModifiers(route,difficulty).includes('illusions'));
}
const healthTargets=Object.fromEntries(Object.entries(healthAffixRules.targets).map(([kind,ids])=>[kind,new Set(ids)]));
export function difficultyHealthModifiers(route,enemyId,{difficulty=route.difficulty,isBossMinion=false}={}){
 const modifiers=defaultDifficultyModifiers(route,difficulty);
 return {stoneskin:!isBossMinion&&modifiers.includes('stoneskin')&&healthTargets.stoneskin.has(enemyId),ultimatum:modifiers.includes('ultimatum')&&healthTargets.ultimatum.has(enemyId)};
}
export function checkDifficulty(dungeonId,value,variant){
 const choice=difficultyChoice(dungeonId,value);
 if(!choice)throw new Error('Difficulty unavailable in this dungeon.');
 if(variant!==undefined&&(!Number.isInteger(variant)||variant<0||variant>=(choice.variants?.length??0)))throw new Error('Difficulty variant unavailable in this dungeon.');
 return value;
}
export function applyDifficulty(route){
 if(route.difficulty===undefined)return route; // Unspecified difficulty uses manual affixes.
 checkDifficulty(route.dungeonId,route.difficulty,route.difficultyVariant);
 const modifiers=defaultDifficultyModifiers(route);
 route.shadow=modifiers.includes('shadow');
 for(const kind of ['empowered','ghorn','witch'])if(route.modifiers?.[kind])route.modifiers[kind].active=modifiers.includes(kind);
 return route;
}
export function formatHealth(value){
 if(!Number.isFinite(value))return '—';
 const magnitude=Math.abs(value);
 for(const [threshold,suffix] of [[1e12,'t'],[1e9,'b'],[1e6,'m'],[1e3,'k']])if(magnitude>=threshold-.005*(threshold/1000))return (value/threshold).toFixed(2)+suffix;
 return Math.round(value).toLocaleString('en-US');
}
