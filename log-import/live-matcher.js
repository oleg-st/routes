import {analyzeRouteEvents,routeHealthEvidence,interpolatePlayerPositions} from './live-analysis.js';
import {correctImportPacks} from './pack-corrections.js';
import {placementDistance} from './placement-geometry.js';
import {minimumAssignment,hasCompatibleAssignment,hasRequiredAssignment} from './assignment.js';
import {solveCompletePacks} from './pack-solver.js';
import {createApproachFilter} from './approach-filter.js';
import {withOpeningPackEvidence,createPackOpeningCheck} from './pack-attack-evidence.js';
import {dormantSpawnEvidence} from './dormant-spawn-evidence.js';
import {reverseApproachEvidence,scoreReverseApproach,compareReverseRank} from './reverse-approach.js';
import {classifySummons} from './summon-evidence.js';
import {chickenReplacements} from './chicken-replacements.js';
import {modifierEvidence,createEmpoweredConstraint,loggedDifficultyVariant} from './modifier-evidence.js';
import {extractInvisibility,createVisibilityIndex} from './invisibility.js';
import {extractPortals} from './portals.js';
import {bossIntervals,outsideBossCombat,deduplicateRelicUsages} from './route-relics.js';
import {firstEngagements,engagementSegmentIndex} from './intended-pulls.js';
import {matchingConfig} from './matching-config.js';
import {createPathProximity,combineProximity} from './path-proximity.js';
import {buildMovementTrail} from './movement-trail.js';
import {createAggroEvidence,combineAggroEvidence} from './aggro-evidence.js';
import {createGapApproach} from './gap-approach.js';
import {mapViews,worldMapCoordinates,worldMapImage,mapCampfires} from '../map-views.js';
import {encounterIdentity} from './boss-encounters.js';
import {createNeighborApproach} from './neighbor-approach.js';
import {confirmedDeathSkips} from './death-skips.js';
import {createDeathSkipAssignment} from './death-skip-assignment.js';
import {abandonedPullSurvivors} from './pull-survivors.js';
import {populationPositions} from '../difficulty.js';

const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0));
export async function matchLiveLog(log,{dungeon,catalog,presets,dungeonData,signal,onProgress=()=>{},config=matchingConfig,adaptiveRadius=false,allowPartial=false,neighborRadius=0}){
  if(!log.complete)throw new Error('Incomplete log; no route was created.');
  const {fight,actors,events}=log;
  onProgress('Matching enemies to the selected dungeon data…');await yieldUI();signal?.throwIfAborted();
  const affixes=modifierEvidence(fight,actors,events);
  const difficultyVariant=loggedDifficultyVariant(dungeon.id,fight);
  dungeon={...dungeon,enemies:populationPositions(dungeon,affixes.illusions)};
  const encounters=encounterIdentity(log,dungeon);
  const pullSegments=encounters.pulls??fight.dungeonPulls;
  const {npcRows,trajectories}=analyzeRouteEvents(log,dungeon,catalog,encounters);
  // Half-health Beguilers produce the same 2:1 contrast as Empowered.
  // Keep direct Victory Rush evidence even when HP alone is ambiguous.
  const health=affixes.illusions?[]:routeHealthEvidence(npcRows);
  const empoweredCompatible=createEmpoweredConstraint({...affixes.empowered,empoweredPlacements:presets?.empowered??[],healthEvidence:health});
  const removed=new Set(['ghorn','witch'].flatMap(k=>affixes[k].active?presets?.[k]?.replacedEnemies??[]:[]));
  const packs=correctImportPacks([...Map.groupBy(dungeon.enemies,p=>p.packId)].map(([id,all],i)=>{
    const placements=all.filter(p=>!removed.has(p.placementId));
    return {id,number:`G${i+1}`,placements,counts:Object.fromEntries([...Map.groupBy(placements,p=>catalog.get(p.id).gameId)].map(([t,ps])=>[t,ps.length]))};
  }).filter(p=>p.placements.length),{dungeonID:dungeon.id,catalog,dungeonData});
  const packByID=new Map(packs.map(p=>[p.id,p])),packByPlacement=new Map(packs.flatMap(p=>p.placements.map(m=>[m.placementId,p])));
  const staticTypes=new Set(packs.flatMap(p=>Object.keys(p.counts).map(Number)));
  const chickenCasts=events.filter(e=>e.fight===fight.id&&e.type==='cast'&&e.abilityGameID===1478);
  const chickenKeys=new Set(chickenCasts.map(e=>`${e.targetID}:${e.targetInstance??1}`));
  const replacements=chickenReplacements(chickenCasts,npcRows);
  let rows=npcRows;
  // Replacement geometry is a hint; original identity always comes from the cast.
  // Xul can first record the chicken 7.7 seconds later, after another cast.
  // Only a unique one-to-one replacement supplies geometry, never a spawn anchor.
  rows=rows.map(r=>{
    if(r.firstPosition||!chickenKeys.has(r.key))return r;
    const cast=chickenCasts.find(e=>`${e.targetID}:${e.targetInstance??1}`===r.key);
    const chickens=replacements.get(r.key)??[];
    return {...r,firstTime:cast.timestamp,firstPosition:chickens.length===1?chickens[0].firstPosition:undefined};
  });
  // A cast-only Chicken target can also be a boss add. Let summon checks
  // use its unique replacement's position, without making it a spawn anchor.
  const positioned=new Map(rows.map(r=>[r.key,r]));
  const summonRows=npcRows.map(r=>{
    const p=positioned.get(r.key)?.firstPosition;
    if(r.firstPosition||!p)return r;
    return {...r,firstPosition:p,nearest:dungeon.enemies.filter(e=>catalog.get(e.id).gameId===r.gameID)
      .map(e=>({placementId:e.placementId,distance:Math.hypot(p.y-e.worldPosition.x,p.x-e.worldPosition.y)})).sort((a,b)=>a.distance-b.distance).slice(0,2)};
  });
  const summons=new Set(classifySummons({fightID:fight.id,actors,rows:summonRows,events,bossAddRadius:config.bossAddRadius??matchingConfig.bossAddRadius}).map(r=>r.key));
  // Ambiguous pairs may still establish a boss add when EVERY feasible
  // replacement supports that classification. Never pick an arbitrary position
  // or reuse one chicken for multiple targets to discard ordinary map enemies.
  for(const row of summonRows){
    const possible=replacements.get(row.key);
    if(row.firstPosition||summons.has(row.key)||!possible?.length)continue;
    if(possible.every(chicken=>{
      const p=chicken.firstPosition;if(!p)return false;
      const candidate={...row,firstPosition:p,nearest:dungeon.enemies.filter(e=>catalog.get(e.id).gameId===row.gameID)
        .map(e=>({placementId:e.placementId,distance:Math.hypot(p.y-e.worldPosition.x,p.x-e.worldPosition.y)})).sort((a,b)=>a.distance-b.distance).slice(0,2)};
      return classifySummons({fightID:fight.id,actors,rows:summonRows.map(r=>r===row?candidate:r),events,
        bossAddRadius:config.bossAddRadius??matchingConfig.bossAddRadius}).some(r=>r.key===row.key);
    }))summons.add(row.key);
  }
  rows=rows.filter(r=>staticTypes.has(r.gameID)&&!summons.has(r.key));
  const pullSurvivors=abandonedPullSurvivors(log,rows,encounters),survivorKeys=new Set(pullSurvivors.map(r=>r.key));
  const deathSkipEncounters=confirmedDeathSkips(log,rows,{...encounters,dungeonID:dungeon.id});
  const deathSkips=deathSkipEncounters.flatMap(s=>s.enemyKeys.map(key=>({key,pullID:s.pullID,reason:'survived-death-skip'}))),skippedKeys=new Set(deathSkips.map(r=>r.key));
  // Skipped observations still constrain identity and reserve distinct map
  // positions, but do not require their untouched siblings to be observed.
  // A known summon can be Chickenized, but has no original map placement.
  // Only unresolved targets need manual analysis.
  const unknownChickens=chickenCasts.filter(c=>!summons.has(`${c.targetID}:${c.targetInstance??1}`)&&!rows.some(r=>r.key===`${c.targetID}:${c.targetInstance??1}`));
  if(unknownChickens.length&&!allowPartial)throw Object.assign(new Error('A Chicken target could not be identified. The route needs manual analysis.'),{diagnostics:{code:'unknown-chicken-target'}});
  if(!rows.length)throw new Error('No enemies could be matched to this dungeon.');
  const players=actors.filter(a=>a.type==='Player'),actorByID=new Map(actors.map(a=>[a.id,a]));
  const invisible=extractInvisibility(events,{fightID:fight.id,players,complete:true}),visibility=createVisibilityIndex(invisible.intervals);
  const combat=new Set(['damage','cast','begincast','death']);
  const observations=trajectories.flatMap(row=>{
    const activeSince=row.positions.find(p=>combat.has(p.eventType))?.t,deathTime=row.deaths[0]?.timestamp??Infinity;
    return row.positions.filter(p=>row.type==='Player'?p.hp>0:Number.isFinite(activeSince)&&p.t>=activeSince&&p.t<=deathTime).map(p=>({
      x:p.y,y:p.x,hp:p.hp,t:p.t,key:row.key,type:row.type,activeSince,deathTime,visibility:row.type==='Player'?visibility.stateAt(row.actorID,p.t):undefined}));
  });
  observations.push(...interpolatePlayerPositions(trajectories,rows.map(r=>r.firstTime),{visibility,mapChanges:events.filter(e=>e.type==='mapchange')}));
  const anchor=r=>encounters.placements.get(r.key)??(r.nearest[0]?.distance<2&&(!r.nearest[1]||r.nearest[1].distance>=2)?r.nearest[0].placementId:null);
  const emerged=dormantSpawnEvidence({fightID:fight.id,actors,events,rows:npcRows,packs,catalog,key:e=>encounters.key(e,'source')});
  const placementIdentity=r=>anchor(r)??emerged.get(r.key);
  const anchors=Map.groupBy(rows.filter(anchor),r=>packByPlacement.get(anchor(r))?.id);
  const neighbors=neighborRadius?createNeighborApproach({packs,radius:neighborRadius,confirmed:[...anchors].flatMap(([packId,rs])=>{
    const pack=packByID.get(packId);
    return pack&&!pack.placements.some(p=>catalog.get(p.id).isBoss)?[{packId,pack:pack.number,time:Math.min(...rs.map(r=>r.firstTime))}]:[];
  })}):null;
  const retainedKeys=new Set(rows.filter(r=>!skippedKeys.has(r.key)).map(r=>r.key));
  const attacks=withOpeningPackEvidence(events.filter(e=>['cast','damage'].includes(e.type)&&e.abilityGameID!==1002109&&actorByID.get(e.sourceID)?.type==='Player'&&actorByID.get(e.targetID)?.type==='NPC'&&Number.isFinite(e.sourceResources?.x)&&Number.isFinite(e.sourceResources?.y))
    .map(e=>({x:e.sourceResources.y,y:e.sourceResources.x,t:e.timestamp,key:`${e.sourceID}:1`,targetKey:encounters.key(e,'target'),type:e.type,fake:e.fake,abilityGameID:e.abilityGameID,range:config.attackRange})),
    {packs,rows:npcRows.filter(r=>retainedKeys.has(r.key)),catalog,pullSegments});
  const radiusAttempts=[];
  const step=config.aggroRadiusStep??matchingConfig.aggroRadiusStep;
  const maximum=adaptiveRadius?Math.max(config.aggroRadius,config.maxAggroRadius??matchingConfig.maxAggroRadius):config.aggroRadius;
  if(!Number.isFinite(step)||step<=0||!Number.isFinite(maximum)||!Number.isFinite(config.aggroRadius)||config.aggroRadius<0)throw new Error('Invalid matching radius configuration.');
  const forward=createApproachFilter({packs:packs.map(p=>({...p,memberKeys:(anchors.get(p.id)??[]).map(r=>r.key)})),observations,attacks,
    playerRadius:config.aggroRadius,chainRadius:config.aggroRadius,buriedRadius:config.buriedRadius,maxPlayerRadius:maximum,maxChainRadius:maximum});
  let gapApproach;
  for(let radius=config.aggroRadius;radius<=maximum;radius+=step){
    signal?.throwIfAborted();
    onProgress(neighborRadius?`Searching near confirmed pulled packs with approach radius ${radius}…`:`Matching packs with approach radius ${radius}…`);await yieldUI();
    try{
      let result;
      try{result=await matchAtRadius({...config,aggroRadius:radius});}
      catch(error){
        if(error.diagnostics?.code!=='no-compatible-route'||error.diagnostics.counts.some(c=>c.observed>c.available))throw error;
        gapApproach??=createGapApproach({packs,trajectories,events,invisibility:invisible.intervals});
        onProgress('Checking possible movement through gaps in the log…');
        result=await matchAtRadius({...config,aggroRadius:radius},true);
      }
      return {...result,matching:{aggroRadius:radius,buriedRadius:config.buriedRadius,attackRange:config.attackRange,...(neighborRadius?{neighborRadius}:{}),
        radiusAttempts:[...radiusAttempts,{radius,matched:true}]}};
    }catch(error){
      if(error.diagnostics?.code!=='no-compatible-route')throw error;
      radiusAttempts.push({radius,matched:false});
      error.diagnostics={...error.diagnostics,aggroRadius:radius,radiusAttempts:[...radiusAttempts]};
      // More recorded instances than map placements cannot be fixed by proximity.
      if(error.diagnostics.counts.some(c=>c.observed>c.available)||radius+step>maximum)throw error;
    }
  }

  // Event analysis and summon/visibility classification are shared by all attempts.
  // Stop at the first successful radius; never merge wider, weaker candidates.
  async function matchAtRadius(config,allowGaps=false){
  const reverse=reverseApproachEvidence({packs,observations,radius:config.aggroRadius,startTime:fight.startTime,endTime:fight.endTime,
    buriedRadius:config.buriedRadius,removedPlacementIDs:[...removed],engagedAt:new Map([...anchors].map(([id,rs])=>[id,Math.min(...rs.map(r=>r.firstTime))]))});
  await yieldUI();signal?.throwIfAborted();
  const allPlacements=packs.flatMap(p=>p.placements),byType=Map.groupBy(allPlacements,p=>catalog.get(p.id).gameId);
  const pair=new Map();
  for(const r of rows)for(const p of byType.get(r.gameID)??[]){
    const support=forward.check(p.packId,r.firstTime,r.key,{playerRadius:config.aggroRadius,chainRadius:config.aggroRadius}),identity=placementIdentity(r)===p.placementId||byType.get(r.gameID).length===1&&catalog.get(p.id).isBoss;
    const reasons=[];
    if(placementIdentity(r)&&placementIdentity(r)!==p.placementId)reasons.push('different-spawn-position');
    if(!empoweredCompatible(r.key,p.placementId))reasons.push('empowered-mismatch');
    const gap=!support.supported&&!identity&&allowGaps?gapApproach(p.packId,r.firstTime,config.aggroRadius):null;
    const neighbor=!support.supported&&!identity&&!gap?neighbors?.(p.packId,r.firstTime):null;
    if(!support.supported&&!identity&&!gap&&!neighbor)reasons.push(support.reason);
    pair.set(`${r.key}|${p.placementId}`,{allowed:!reasons.length,reasons,gap,neighbor,
      distance:r.firstPosition?placementDistance({x:r.firstPosition.y,y:r.firstPosition.x},p).distance:0});
  }
  const rowsByType=Map.groupBy(rows,r=>r.gameID),retainedRows=rows.filter(r=>!skippedKeys.has(r.key));
  const requiredIDs=[...new Set(retainedRows.filter(placementIdentity).map(r=>packByPlacement.get(placementIdentity(r))?.id).filter(Boolean))];
  const compatibleRows=new Map(allPlacements.map(p=>[p.placementId,(rowsByType.get(catalog.get(p.id).gameId)??[])
    .filter(r=>pair.get(`${r.key}|${p.placementId}`).allowed).map(r=>r.key)]));
  const assignSkipped=skippedKeys.size?createDeathSkipAssignment({rows,placements:allPlacements,skippedKeys,pair,catalog,
    engagementByKey:new Map(rows.map(r=>[r.key,engagementSegmentIndex(pullSegments,r.firstTime)]))}):null;
  const positionsByRow=assignSkipped?rows.map(r=>allPlacements.filter(p=>pair.get(`${r.key}|${p.placementId}`)?.allowed)):null;
  onProgress('Checking complete pack combinations…');await yieldUI();signal?.throwIfAborted();
  const candidates=[],attempts=[];let closestRejected=null;
  let partial=null;
  if(allowPartial){
    // Explicit recovery only: one-to-one matches retain identity, movement and
    // empowered checks, but may omit observations and leave packs incomplete.
    const assignments=[],skipped=[];
    for(const [type,rs]of rowsByType){
      signal?.throwIfAborted();await yieldUI();
      const ps=byType.get(type)??[],unit=1e7,omit=(rs.length+1)*unit,blocked=(rs.length+1)*omit;
      const allowed=(r,p)=>pair.get(`${r.key}|${p.placementId}`).allowed&&
        (r.firstPosition||anchor(r)===p.placementId||ps.length===1&&catalog.get(p.id).isBoss);
      const result=minimumAssignment(rs.map(r=>[...ps.map(p=>allowed(r,p)?Math.min(unit,pair.get(`${r.key}|${p.placementId}`).distance):blocked),...rs.map(()=>omit)]));
      result.columns.forEach((col,i)=>{
        const r=rs[i],p=ps[col];
        if(p&&allowed(r,p)){
          const neighbor=pair.get(`${r.key}|${p.placementId}`).neighbor;
          assignments.push({key:r.key,placementId:p.placementId,firstTime:r.firstTime,...(neighbor?{neighbor}:{})});
        }else skipped.push({key:r.key,name:r.name,gameID:r.gameID,pull:engagementSegmentIndex(pullSegments,r.firstTime)+1,reason:'No unused compatible map position'});
      });
    }
    for(const c of unknownChickens){
      const key=`${c.targetID}:${c.targetInstance??1}`;
      if(!skipped.some(r=>r.key===key))skipped.push({key,name:'Unknown Chicken target',pull:engagementSegmentIndex(pullSegments,c.timestamp)+1,reason:'Original map enemy could not be identified'});
    }
    if(!assignments.length)throw new Error('No enemies could be matched. Download import diagnostics to investigate.');
    partial={matched:assignments.filter(a=>!skippedKeys.has(a.key)).length,skipped};
    const packIDs=[...new Set(assignments.map(a=>packByPlacement.get(a.placementId).id))];
    candidates.push({packIDs,assignments,reverse:scoreReverseApproach(reverse,packIDs)});
  }
  // One missing sibling is the existing intended-route hypothesis, never a
  // silently invented whole pack. It requires explicit review in the UI.
  for(const missingBudget of allowPartial?[]:[0,1]){
  const feasible=packs.filter(pack=>[...Map.groupBy(pack.placements,p=>catalog.get(p.id).gameId)].every(([type,ps])=>{
    const rs=rowsByType.get(type)??[];
    return rs.length+missingBudget>=ps.length&&minimumAssignment(ps.map(p=>[...rs.map(r=>pair.get(`${r.key}|${p.placementId}`).allowed?0:1),...Array(missingBudget).fill(0)])).cost===0;
  }));
  const attempt={missingBudget,feasiblePacks:feasible.map(p=>p.id),infeasibleRequiredPacks:requiredIDs.filter(id=>!feasible.some(p=>p.id===id))};attempts.push(attempt);
  if(attempt.infeasibleRequiredPacks.length)continue;
  const skipAssignments=new Map(),assignmentKey=ids=>ids.join('|');
  const enumeration=solveCompletePacks(feasible,Object.fromEntries([...Map.groupBy(retainedRows,r=>r.gameID)].map(([t,rs])=>[t,rs.length])),{requiredIDs,wildcards:missingBudget,maxSolutions:20000,maxNodes:1000000,
    ...(skippedKeys.size?{optionalTarget:Object.fromEntries([...Map.groupBy(rows.filter(r=>skippedKeys.has(r.key)),r=>r.gameID)].map(([t,rs])=>[t,rs.length])),
      canContinue:(ids,remaining)=>{
        const available=new Set([...ids,...remaining]);
        const choices=positionsByRow.map((ps,i)=>ps.filter(p=>skippedKeys.has(rows[i].key)||available.has(p.packId)).map(p=>p.placementId));
        for(let i=0;i<missingBudget;i++)choices.push(allPlacements.map(p=>p.placementId));
        return hasRequiredAssignment(choices,ids.flatMap(id=>packByID.get(id).placements.map(p=>p.placementId)));
      },
      canComplete:ids=>{
        const result=assignSkipped(ids.flatMap(id=>packByID.get(id).placements),missingBudget);
        if(!result)return false;
        // Selecting a whole pack occupied only by survivors adds no route
        // information. Its observations can use the same positions outside
        // the selected set, without enumerating redundant skip-only supersets.
        const retainedPacks=new Set(result.assignments.filter(a=>!skippedKeys.has(a.key)).map(a=>packByPlacement.get(a.placementId).id));
        if(ids.some(id=>!retainedPacks.has(id)))return false;
        skipAssignments.set(assignmentKey(ids),result);return true;
      }}:{}),
    canSelect:assignSkipped?undefined:ids=>hasCompatibleAssignment(ids.flatMap(id=>packByID.get(id).placements.map(p=>compatibleRows.get(p.placementId))),missingBudget)});
  if(!enumeration.exhaustive)throw Object.assign(new Error('Too many pack combinations to check completely. No route was created.'),{diagnostics:{code:'matching-limit',nodes:enumeration.nodes,combinations:enumeration.solutions.length}});
  attempt.combinations=enumeration.solutions.length;
  for(let index=0;index<enumeration.solutions.length;index++){
    if(index%100===0){await yieldUI();signal?.throwIfAborted();}
    const s=enumeration.solutions[index],placements=s.packIDs.flatMap(id=>packByID.get(id).placements);
    const skipAssignment=skipAssignments.get(assignmentKey(s.packIDs)),assignments=skipAssignment?.assignments??[];let valid=true,score=skipAssignment?.score??0;
    for(const [type,rs]of skipAssignment?[]:rowsByType){
      const ps=placements.filter(p=>catalog.get(p.id).gameId===type);
      const result=minimumAssignment(rs.map(r=>ps.map(p=>{const e=pair.get(`${r.key}|${p.placementId}`);return e.allowed?e.distance+(e.gap||e.neighbor?1e9:0):1e12;})));
      result.columns.forEach((col,i)=>{const r=rs[i],p=ps[col],e=pair.get(`${r.key}|${p.placementId}`);valid&&=e.allowed;score+=e.distance;assignments.push({key:r.key,placementId:p.placementId,firstTime:r.firstTime,...(e.gap?{gap:e.gap}:{}),...(e.neighbor?{neighbor:e.neighbor}:{})});});
    }
    if(missingBudget){
      const matched=new Set(assignments.map(a=>a.placementId));
      for(const p of placements.filter(p=>!matched.has(p.placementId))){
        const siblings=assignments.filter(a=>!a.inferred&&packByPlacement.get(a.placementId).id===p.packId);
        if(!siblings.length){valid=false;continue;}
        assignments.push({key:`unobserved:${p.placementId}`,placementId:p.placementId,firstTime:Math.min(...siblings.map(a=>a.firstTime)),inferred:true});
      }
    }
    if(valid)candidates.push({...s,score,assignments,reverse:scoreReverseApproach(reverse,[...new Set(assignments.map(a=>packByPlacement.get(a.placementId).id))])});
    else{
      const rejected=assignments.filter(a=>!a.inferred&&!pair.get(`${a.key}|${a.placementId}`).allowed);
      if(!closestRejected||rejected.length<closestRejected.length)closestRejected=rejected.map(a=>({...a,...pair.get(`${a.key}|${a.placementId}`)}));
    }
  }
  if(candidates.length)break;
  }
  if(!candidates.length){
    const unmatched=rows.filter(r=>!(byType.get(r.gameID)??[]).some(p=>pair.get(`${r.key}|${p.placementId}`).allowed));
    const counts=[...rowsByType].map(([gameID,rs])=>({gameID,name:rs[0].name,observed:rs.length,available:byType.get(gameID)?.length??0}));
    const excess=counts.filter(c=>c.observed>c.available);
    const detail=excess.length?`The log contains more instances than the map for: ${excess.map(c=>`${c.name} (${c.observed} in log, ${c.available} on map)`).join('; ')}.`:
      unmatched.length?`${unmatched.length} of ${rows.length} enemies have no compatible map position under the current movement and empowered checks.`:
      'Individual enemies have possible matches, but their counts and pack membership do not form a complete route.';
    const error=new Error(`Could not match this run. ${detail} Download import diagnostics to investigate.`);
    const infeasibleRequired=[...new Set(attempts.flatMap(a=>a.infeasibleRequiredPacks))].map(id=>({id,placements:packByID.get(id).placements.map(p=>({id:p.placementId,name:catalog.get(p.id).name,
      compatibleRows:rows.filter(r=>pair.get(`${r.key}|${p.placementId}`)?.allowed).map(r=>r.key)}))}));
    const rejectedPacks=packs.filter(p=>!attempts[0].feasiblePacks.includes(p.id)).map(pack=>({id:pack.id,number:pack.number,placements:pack.placements.map(p=>({placementId:p.placementId,name:catalog.get(p.id).name,
      nearestRows:(rowsByType.get(catalog.get(p.id).gameId)??[]).map(r=>({key:r.key,...pair.get(`${r.key}|${p.placementId}`)})).sort((a,b)=>a.distance-b.distance).slice(0,3)}))}));
    error.diagnostics={code:'no-compatible-route',counts,attempts,closestRejected,infeasibleRequired,rejectedPacks,unmatched:unmatched.map(r=>({key:r.key,name:r.name,gameID:r.gameID,firstTime:r.firstTime,
      placements:(byType.get(r.gameID)??[]).map(p=>({placementId:p.placementId,packId:p.packId,...pair.get(`${r.key}|${p.placementId}`)}))}))};
    throw error;
  }
  // Exhaustive enumeration is already bounded by maxSolutions/maxNodes above.
  // Independent choices can produce hundreds of complete routes while each
  // review step still has only a few packs. Keep every candidate for review.
  const gapCount=c=>new Set(c.assignments.filter(a=>a.gap||a.neighbor).map(a=>packByPlacement.get(a.placementId).id)).size;
  candidates.sort((a,b)=>gapCount(a)-gapCount(b)||compareReverseRank(a,b));
  for(const c of candidates)c.routeAssignments=[...Map.groupBy(c.assignments,a=>packByPlacement.get(a.placementId).id).values()]
    // Complete candidates passed the joint whole-pack engagement checks.
    .flatMap(as=>as.some(a=>!a.inferred&&!skippedKeys.has(a.key)&&!survivorKeys.has(a.key))?as:[])
    // Match the complete observed pack before removing its surviving members.
    // Their identities still reserve map positions; they are not Chickens.
    .filter(a=>!survivorKeys.has(a.key)&&!skippedKeys.has(a.key));
  const inferredPlacements=[...new Set(candidates.flatMap(c=>c.routeAssignments.filter(a=>a.inferred).map(a=>a.placementId)))];
  const movementHypotheses=[...new Map(candidates.flatMap(c=>c.assignments.filter(a=>a.gap).map(a=>[`${a.placementId}|${a.gap.key}|${a.gap.start}`,{placementId:a.placementId,pack:packByPlacement.get(a.placementId).number,...a.gap}]))).values()];
  const neighborHypotheses=[...new Map(candidates.flatMap(c=>c.assignments.filter(a=>a.neighbor).map(a=>[a.placementId,{placementId:a.placementId,pack:packByPlacement.get(a.placementId).number,source:a.neighbor}]))).values()];
  const assumption=[partial?`Partial import: ${partial.matched} enemies matched, ${partial.skipped.length} observations skipped. Pack membership and ambiguous positions need manual review.${partial.skipped.length?' Skipped: '+[...Map.groupBy(partial.skipped,r=>r.name)].map(([name,rs])=>`${name} ×${rs.length}`).join(', ')+'.':''}`:null,
    inferredPlacements.length?'Each candidate includes one unobserved pack member by the whole-pack rule. It may instead be absent or replaced; choose only if you accept this intended-route hypothesis.':null,
    movementHypotheses.length?`Possible approach to ${[...new Set(movementHypotheses.map(h=>h.pack))].join(', ')} is estimated across gaps in the log. The actual path is unknown; review this movement hypothesis before accepting.`:null].filter(Boolean).join(' ')||null;
  const groups={},variants=[],groupByIdentity=new Map(),variantByPulls=new Map(),first=firstEngagements(events,{fightID:fight.id,actors,key:encounters.key});
  // Only highlight openings for ordinary, complete matches. Use original NPC
  // samples here, never coordinates borrowed from Chicken replacements.
  const openingCheck=candidates.length>1&&!neighborRadius&&!partial&&!inferredPlacements.length&&!movementHypotheses.length?
    createPackOpeningCheck({rows:npcRows,byType,pair,pullSegments}):null;
  const pathProximity=createPathProximity(packs,observations);
  const playerPassage=createAggroEvidence(packs,observations.filter(p=>p.type==='Player'),{buriedRadius:config.buriedRadius});
  const aggroEvidence=createAggroEvidence(packs,observations.map(p=>({...p,
    confirmedSource:rows.some(r=>r.key===p.key&&anchor(r)&&!skippedKeys.has(r.key))})),{buriedRadius:config.buriedRadius});
  const empoweredKeys=new Set([...affixes.empowered.confirmedInstances.map(r=>r.key),...health.filter(r=>r.empoweredCandidate).map(r=>r.key)]);
  for(const [index,candidate] of candidates.entries()){
    if(index%100===0){await yieldUI();signal?.throwIfAborted();}
    const proximity={},aggro={},openingGroups=[];
    const pulls=pullSegments.map(p=>({id:`segment-${p.id}`,start:(p.startTime-fight.startTime)/1000,end:(p.endTime-fight.startTime)/1000,groups:[]}));
    const packAssignments=Map.groupBy(candidate.routeAssignments,a=>packByPlacement.get(a.placementId));
    for(const [pack,as]of packAssignments){
      const members=as.map(a=>a.placementId).sort(),excluded=as.filter(a=>chickenKeys.has(a.key)).map(a=>a.placementId).sort(),empowered=as.filter(a=>empoweredKeys.has(a.key)).map(a=>a.placementId).sort();
      const time=Math.min(...as.map(a=>first.get(a.key)??a.firstTime));
      const segment=engagementSegmentIndex(pullSegments,time);
      const identity=JSON.stringify([members,excluded,empowered]);
      let id=groupByIdentity.get(identity);
      if(!id){id=`group-${groupByIdentity.size}`;groupByIdentity.set(identity,id);groups[id]={id,label:pack.number,enemies:members,excluded,empowered};}
      if(openingCheck?.(pack,as,segment))openingGroups.push(id);
      proximity[id]=null;
      aggro[id]=aggroEvidence(pack.id,Math.max(pullSegments[segment-1]?.endTime??fight.startTime,time-10000),time,as.map(a=>a.key));
      const gap=as.filter(a=>a.gap).sort((a,b)=>a.gap.distance-b.gap.distance)[0]?.gap;
      if(gap&&!proximity[id])proximity[id]={minDistance:gap.distance,maxDistance:gap.distance,sources:[gap.source],patrol:gap.patrol,estimated:true};
      const neighbor=as.filter(a=>a.neighbor).sort((a,b)=>a.neighbor.distance-b.neighbor.distance)[0]?.neighbor;
      if(neighbor&&!proximity[id])proximity[id]={minDistance:neighbor.distance,maxDistance:neighbor.distance,sources:[neighbor.pack],patrol:false,estimated:true,basis:'neighbor'};
      pulls[segment].groups.push(id);
    }
    for(const kind of ['ghorn','witch'])if(affixes[kind].active){
      const npcs=npcRows.filter(r=>r.gameID===affixes[kind].gameID);
      const spawns=presets?.[kind]?.spawns??[{placementId:`modifier:${kind}`}];
      if(npcs.length>spawns.length||spawns.length>1&&npcs.some(r=>!r.firstPosition))throw new Error('Mini-boss positions are missing or ambiguous in this log.');
      const costs=npcs.map(r=>spawns.map(s=>spawns.length===1?0:Math.hypot(r.firstPosition.y-s.worldPosition.x,r.firstPosition.x-s.worldPosition.y)));
      if(spawns.length>1&&costs.some(row=>row.filter(v=>v===Math.min(...row)).length!==1))throw new Error('Mini-boss positions are ambiguous in this log.');
      const {columns}=minimumAssignment(costs);
      for(const [i,npc]of npcs.entries()){
        const id=spawns[columns[i]].placementId,segment=engagementSegmentIndex(pullSegments,npc.firstTime);
        groups[id]={id,label:kind==='ghorn'?'Ghorn':'Witch',enemies:[id],excluded:[],empowered:[]};pulls[segment].groups.push(id);
      }
    }
    pulls.forEach(p=>p.groups.sort());
    const routeKey=JSON.stringify(pulls),duplicate=variantByPulls.get(routeKey);
    if(duplicate){
      for(const id of Object.keys(proximity)){
        duplicate.proximity[id]=combineProximity([duplicate.proximity[id],proximity[id]]);
        duplicate.aggro[id]=combineAggroEvidence([duplicate.aggro[id],aggro[id]]);
      }
      if(openingCheck)duplicate.openingGroups=duplicate.openingGroups.filter(id=>openingGroups.includes(id));
    }
    else{const variant={pulls,proximity,aggro,...(openingCheck?{openingGroups}:{})};variants.push(variant);variantByPulls.set(routeKey,variant);}
  }
  const kept=variants[0].pulls.map((_,i)=>i).filter(i=>variants.some(v=>v.pulls[i].groups.length));
  for(const v of variants)v.pulls=kept.map((i,n)=>({...v.pulls[i],label:`Pull ${n+1}`}));
  // Use the same window as the movement overlay, after empty/death-skip pulls
  // have been removed: the approach plus this entire pull. Later visible player
  // crossings rank choices but never prune route candidates.
  for(const variant of variants){
    variant.passage={};
    for(const [index,pull]of variant.pulls.entries()){
      const start=fight.startTime+Math.max(0,(variant.pulls[index-1]?.end??0)-5)*1000;
      const end=fight.startTime+pull.end*1000;
      for(const id of pull.groups){
        const pack=packByPlacement.get(groups[id].enemies[0]);
        if(!pack)continue;
        variant.proximity[id]=pathProximity(pack.id,end,start)??variant.proximity[id];
        variant.passage[id]=playerPassage(pack.id,start,end);
      }
    }
  }
  const portals=extractPortals(events,{fightID:fight.id,players,endTime:fight.endTime});
  const intervals=bossIntervals(events,fight.id,fight.endTime),view=mapViews(dungeon)[0];
  const usages=deduplicateRelicUsages([...invisible.usages.map(u=>({...u,kind:'invis'})),...portals.usages].filter(u=>outsideBossCombat(u,intervals)));
  const skippedRelics=[];
  const drawings=usages.flatMap((u,i)=>{
    const endpoints=[u.start,u.end].map(b=>{
      const change=events.filter(e=>e.type==='mapchange'&&e.timestamp<=b.time).at(-1);
      const world={x:b.position.y,y:b.position.x},map=worldMapImage(world,dungeon,change?.mapName??'Start');
      // Older diagnostics can contain layer coordinates but no displayable map.
      const point=map&&view&&worldMapCoordinates(world,map.id,view,dungeon);
      return {time:b.time,world,mapName:change?.mapName??'Start',mapImageId:map?.id??null,point:point?.every(Number.isFinite)?point:null};
    });
    // Relic annotations are optional. Missing floor evidence must not discard
    // matched enemies or invent an endpoint on an arbitrary overlapping layer.
    if(endpoints.some(b=>!b.point)){
      skippedRelics.push({kind:u.kind,reason:'unprojectable-position',endpoints});
      return [];
    }
    return [{id:`log-${u.kind}-${i}`,mapId:view.id,kind:u.kind,color:u.kind==='portal'?'#70d9ff':'#bb86fc',
      points:endpoints.map(b=>b.point),afterTime:(u.end.time-fight.startTime)/1000}];
  });
  const relicWarning=skippedRelics.length?`${skippedRelics.length} relic marker${skippedRelics.length===1?' was':'s were'} omitted because the recorded positions could not be placed reliably on the map. Add the missing portal or invisibility marker manually.`:null;
  const fires=view?mapCampfires(dungeon,view):[];
  for(const skip of deathSkipEncounters){
    const fire=fires.find(f=>f.id===skip.campfireID);if(!fire)continue;
    drawings.push({id:`log-death-skip-${skip.pullID}`,mapId:view.id,kind:'note',icon:'number',color:'#ffffff',
      text:'Death skip',
      points:[[fire.point[0]-view.width*34/1400,fire.point[1]]],afterTime:(skip.endTime-fight.startTime)/1000});
  }
  drawings.sort((a,b)=>a.afterTime-b.afterTime);
  return {id:`${log.reportCode}-${fight.id}`,live:true,...(partial?{partial}:{}),assumption:[assumption,relicWarning].filter(Boolean).join(' ')||null,...(skippedRelics.length?{skippedRelics}:{}),inferredPlacements,movementHypotheses,...(neighborRadius?{neighborHypotheses}:{}),dungeonData,title:dungeon.name,dungeonID:dungeon.id,reportCode:log.reportCode,fightID:fight.id,
    difficulty: fight.difficultyLevel,...(difficultyVariant===undefined?{}:{difficultyVariant}),
    duration:Math.round((fight.endTime-fight.startTime)/1000),groups,variants,drawings,movementTrail:buildMovementTrail(log,trajectories,dungeon),deathSkips,deathSkipEncounters,...(pullSurvivors.length?{pullSurvivors}:{}),shadow:affixes.shadowlord.active===true,empowered:affixes.empowered.active===true,
    replacement:Object.fromEntries(['ghorn','witch'].map(k=>[k,{active:affixes[k].active===true}])),
    note:'Matched from the selected log using current dungeon data. Packs stay in their first pull; repeated attempts are omitted.'+
      (pullSurvivors.length?` ${pullSurvivors.length} enemies left alive after failed pulls are omitted.`:'')};
  }
}
