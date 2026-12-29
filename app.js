import {uid,enemyHealth,newRoute,hasRouteChanges,newPull,pullColor,scorePull,scoreRoute,placementScore,dungeonPackEfficiencies,packEfficiencyColor,englishDefaultLabel,effectivePositions,bloodTimeline,shadowTimeline,shadowTarget,orbCount,applyModifierPresets,encodeRoute,decodeRoute,isRouteHash,routeShareHash} from './route-model.js';
import {bloodRules,placementBloodDrop,positionsBlood} from './blood.js';
import {actionGap,routeActions,routeEntries} from './route-actions.js';
import {pullOutline,pullLabelArea,pullLabelPosition,pullLabelRadius,separateMarkerCenters,warpstoneArrowTip,warpstoneArrowPath,addWarpstoneLabelObstacles,shroudDestination} from './map-geometry.js';
import {planPullSplit} from './pull-split.js';
import {markerSymbols,markerColors,markerIcon,numberedAnnotations,markerSymbol,legacyMarkerGlyph} from './marker-symbols.js';
import {onMap,mapCoordinates,drawingOnMap,drawingPointFromMap,mapStart,mapCampfires,mapBloodTowers,mapPatrols} from './map-views.js';
import {mapViews} from './local-map-views.js';
import {correctDungeon,placementName} from './data/placement-corrections.js';
import {enemyAbilities} from './data/ability-corrections.js';
import {enemyMarkerScale,enemyMarkerRadius} from './data/enemy-marker-sizes.js';
import {modifierStats} from './data/game-modifier-stats.js';
import {replacementMembers} from './data/route-dictionary.js';
import {gameServiceRules} from './data/game-service-rules.js';
import {modifierAvailable} from './game-scoring.js';
import {
  difficultyOptions,difficultyChoice,applyDifficulty,formatHealth,defaultDifficultyModifiers,
  activeDifficultyModifiers,manualAffixKinds,manualAffixAvailable,setManualAffix,affixDifficulties,illusionTier,isIllusionTarget,populationPositions
} from './difficulty.js';
import {placementHealth,positionsHealth,routeHealth,shadowHealth,nextPullColor} from './route-model.js';
import {markerAnchor} from './data/marker-anchors.js';
import {fullMapBuildId} from './data/full-maps.js';
import {combinedBuildId} from './data/combined-layouts.js';
import {loadData} from './data/runtime-loader.js';
import {createDungeonLoader} from './data/dungeon-loader.js';
import {createCursorOverlay} from './collaboration/cursor-overlay.js';
import {createRoomSession} from './collaboration/room-manager.js';
import {createRoomUI} from './collaboration/room-ui.js';
import {newRoomCode,roomCode} from './collaboration/room-protocol.js';
import {createRouteDocument,restoreRouteDocument} from './collaboration/route-document.js';
import {openRouteStorage} from './collaboration/route-storage.js';
import {serializeStorageBackup} from './collaboration/storage-backup.js';
import {createLogImportUI} from './log-import/import-ui.js';
import {loggedDifficultyChoice} from './log-import/fight-label.js';
import {logRouteActions} from './log-import/route-actions.js';
import {movementTrailLines} from './log-import/movement-trail.js';
import {captureLogCallback,createLiveImport} from './log-import/live-import.js';
let logCallback;
try{logCallback=captureLogCallback(location,history,sessionStorage);}catch(error){logCallback={error};}
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
const pct=n=>n==null?'—':n.toFixed(2)+'%';
const hp=(value,heart=true)=>`<span class="health-value" title="${value==null?'Health unavailable':fmt(Math.round(value))+' HP'}">${heart?'<span class="health-heart" aria-hidden="true">♥</span> ':''}${formatHealth(value)}</span>`;
const showHealth=()=>route.difficulty!==undefined;
const showMapHealth=()=>showHealth()&&$('#show-hp').checked;
const routeArrows=$('#show-route-arrows');
const NS='http://www.w3.org/2000/svg';
const relicColors={portal:'#70d9ff',invis:'#bb86fc'};
const empoweredIcon='images/modifiers/empowered-minions.avif';
const chickenIcon='images/relics/ga-relicpower-polymorphtargetwithsharedcharges-relic-200.avif';
const priorityIcon='<svg class="tip-priority" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" role="img" aria-label="Priority target"><title>Priority target</title><circle cx="10" cy="10" r="6"/><circle cx="10" cy="10" r="2"/><path d="M10 1v4m0 10v4M1 10h4m10 0h4"/></svg>';
const relicIcons={portal:'images/hero-items/relic-b-crit-portal-hero-item-200.avif',invis:'images/hero-items/relic-b-expertise-groupinvisibility-hero-item-200.avif'};
const failedMobImages=new Set();
const svg=(tag,attrs={},text)=>{const e=document.createElementNS(NS,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,v);if(text!=null)e.textContent=text;return e;};
let data,dungeon,route,activePull,mapLayer,positions,enemies,packNumbers,view,baseView,tool='select',draft=[],inspected=null;
let drag=null,toastTimer,suppressClick=false;
let routeDocument,routeBinding,routeStorage,stopRoute,routeBusy=false,selectionQueue=Promise.resolve();
let startupReady=false,startupDraftId=null,startupPhase='Loading game data';
const startupEvents=[];
function recordStorageDiagnostic(event){startupEvents.push({at:new Date().toISOString(),...event});if(startupEvents.length>100)startupEvents.shift();}
async function startupStep(phase,action){
  if(!startupReady){startupPhase=phase;$('#map-loading').textContent=phase+'…';recordStorageDiagnostic({operation:phase,state:'started'});}
  return action();
}
let roomSession=null,roomUI,cursorUI,roomTransition=false,roomResume=null;
let hoveredPack=null;
let enemyMarkerCenters=new Map();
let enemyMarkerLayoutKey='';
let pullLabelAnchors=new Map();
let mapRenderDeferred=false,mapRenderTimer;
let markerScaleFrame,renderedMarkerRadius=0,markerScaleFactor=1,markerScaleTargets=[];
let markerGeometry=new Map();
let startMarker=null;
let logImportUI,logPreview=null,logHighlights=new Set(),logChickenPreview=new Set();
let focusedEnemies=new Set(),enemyFocusUntil=0,enemyFocusTimer,enemyHoverTimer;
let modifierHighlightKey='';
const enemyFocusDuration=1000;
const enemyHoverDelay=200;
let arrowColor='#ff0000',arrowWidth=3;
const dungeonDataMode='custom';
let store={drafts:{},saved:[],lastDungeon:null};
let copyLinks=new Map(),participantPrompts=Promise.resolve();
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4500);}
function canEdit(){return !logPreview&&!routeBusy&&!roomTransition&&(!roomSession||roomSession.document&&!roomSession.state().full&&!roomSession.state().kicked&&!roomSession.state().switching)&&routeDocument?.role==='player';}
const creatorOnly='Only the room creator can change the shared route.';
function canLoadRoute(){return !logPreview&&!routeBusy&&!roomTransition&&(roomSession?roomSession.state().canChangeDungeon:routeDocument?.role==='player');}
function storageStatus({state,error}){
  const label=$('#storage-status');
  const preview=roomSession?'Import preview · only visible to you':'Import preview · not saved yet';
  label.textContent=state==='error'?'Save failed · click to retry':logPreview?preview:state==='saving'?'Saving…':'';
  label.dataset.state=state;label.title=error?.message||'Route Together · browser storage';
}
async function persist(){try{await (roomSession?.binding??logPreview?.binding??routeBinding)?.flush();}catch(error){toast('Unable to save: '+error.message);throw error;}}
let lastWarpstone=null;
function refreshRoute(options){
  lastWarpstone=null;
  const next=routeDocument.snapshot();
  if(!next.pulls.some(p=>p.id===activePull)){
    const index=Math.max(0,route.pulls.findIndex(p=>p.id===activePull));
    activePull=next.pulls[index]?.id??next.pulls.at(-1)?.id??null;
  }
  route=next;
  render(options);
}
// These local edits can change the pull tint, but not mob positions, portraits
// or status badges. Imports, undo and modifier changes get a full render.
const pullEdits=new Set(['assign-mobs','add-pull','move-pull','update-pull','delete-pull','move-entry',
  'add-warpstone','delete-warpstone','add-drawing','delete-drawing','move-point']);
function change(commands,{selectPull}={}){
  if(!canEdit())return false;
  if(Array.isArray(commands)&&!commands.length)return true;
  try{
    if(Array.isArray(commands))routeDocument.executeBatch(commands);
    else routeDocument.execute(commands);
    if(selectPull)activePull=selectPull;
    refreshRoute({pullsOnly:[].concat(commands).every(c=>pullEdits.has(c.type))});
    return true;
  }catch(error){toast(error.message);return false;}
}
function undo(){if(canEdit()&&routeDocument.canUndo()){routeDocument.undo();refreshRoute();}}
function redo(){if(canEdit()&&routeDocument.canRedo()){routeDocument.redo();refreshRoute();}}
function run(action){return (...args)=>Promise.resolve().then(()=>action(...args)).catch(error=>toast(error.message));}
function active(){return route.pulls.find(p=>p.id===activePull)||route.pulls[0];}
const stoneLabel=(pair,end)=>pair+(Number(end)===0?'A':'B');
function warpstoneAt(marker){
  return {pair:Number(marker.dataset.warpstone),end:Number(marker.dataset.end)};
}
function showWarpstoneTip(marker,event){
  const {pair,end}=warpstoneAt(marker),tip=$('#tooltip');
  if(hoveredPack)hideHover();
  tip.dataset.placement='';
  tip.innerHTML=`<strong class="warpstone-tip">Warpstone ${stoneLabel(pair,end)}</strong>`;
  positionPopover(tip,event);
}
function addRouteAction(command){
  // The gap index is also the index of the pull immediately after the action.
  const next=route.pulls[command.at],selectPull=next?.id??uid();
  const commands=next?command:[command,{type:'add-pull',id:selectPull}];
  if(!change(commands,{selectPull}))return;
  if(command.type==='add-warpstone'&&next?.enemies.length)lastWarpstone=command;
  $('#pulls .pull-card.selected')?.scrollIntoView({block:'nearest'});
}
function toggleWarpstone(marker){
  if(!canEdit()||tool!=='select')return;
  const {pair,end}=warpstoneAt(marker);
  // Advancing to a populated pull changes its default gap. A repeat click
  // still toggles the entrance just inserted until the next edit or selection.
  const repeat=lastWarpstone?.pair===pair&&lastWarpstone.end===end&&route.pulls[lastWarpstone.at]?.id===activePull;
  const at=repeat?lastWarpstone.at:actionGap(route,activePull);
  const existing=routeActions(route).findLast(a=>a.kind==='warpstone'&&a.pair===pair&&a.end===end&&a.at===at);
  if(existing){change({type:'delete-warpstone',id:existing.id});return;}
  addRouteAction({type:'add-warpstone',id:uid(),pair,end,at});
}
function assigned(){return new Map(route.pulls.flatMap((p,i)=>p.enemies.map(id=>[id,{pull:p,index:i}])));}
function currentPositions(){return effectivePositions(route,dungeon).filter(e=>onMap(e,mapLayer));}
function refreshPositions(){
  positions=new Map(effectivePositions(route,dungeon).map(p=>[p.placementId,p]));
  const population=populationPositions(dungeon,activeDifficultyModifiers(route).includes('illusions'));
  packNumbers=new Map([...new Set(population.map(p=>p.packId))].map((id,i)=>[id,i+1]));
  packNumbers.set('modifier:ghorn','Ghorn');packNumbers.set('modifier:witch','Witch');
}
function pointScore(p){return placementScore(p,enemies.get(p.id),route);}
function positionsPercent(members){
  const scores=members.map(pointScore);
  return dungeon.requiredScore>0&&!scores.some(score=>score==null)?scores.reduce((sum,score)=>sum+score,0)/dungeon.requiredScore*100:null;
}
function isEmpowered(p){return route.modifiers.empowered.active&&route.modifiers.empowered.enemies.includes(p.placementId)&&!enemies.get(p.id)?.isBoss;}
const affixNames={
  warpstones:'Greater Warpstones',illusions:"Beguiler's Presence",
  stoneskin:'Stone Skin',ultimatum:'Ultimatum'
};
function renderDifficulty(choices,selected,active){
  const picker=$('#difficulty');
  const options=[new Option('Not selected','')];
  for(const choice of choices){
    if(!choice.variants){options.push(new Option(choice.label,choice.value));continue;}
    if(choice===selected&&route.difficultyVariant===undefined){
      const unresolved=new Option(choice.label+' · Choose variant',choice.value+'-unknown');
      unresolved.disabled=true;
      options.push(unresolved);
    }
    choice.variants.forEach((flags,index)=>{
      const code=choice.label+String.fromCharCode(65+index);
      const option=new Option(code,index?choice.value+'-'+index:choice.value);
      option.title=flags.map(kind=>affixNames[kind]).filter(Boolean).join(' · ');
      options.push(option);
    });
  }
  picker.replaceChildren(...options);
  if(selected?.variants&&route.difficultyVariant===undefined)picker.value=route.difficulty+'-unknown';
  else picker.value=route.difficultyVariant?route.difficulty+'-'+route.difficultyVariant:route.difficulty??'';
  picker.disabled=!canEdit();
  const labels=active.map(kind=>affixNames[kind]).filter(Boolean);
  if(!selected&&active.includes('illusions')){
    const preview=illusionTier(dungeon.id);
    labels.push(preview?preview.label+' target preview':'Select a difficulty to predict the four targets');
  }
  picker.title=labels.join(' · ');
}
function affixLevels(kind){
  const labels=[];
  for(const choice of affixDifficulties(dungeon.id,kind)){
    if(choice.modifiers.includes(kind))labels.push(choice.label);
    else choice.variants.forEach((flags,index)=>{
      if(flags.includes(kind))labels.push(choice.label+String.fromCharCode(65+index));
    });
  }
  return labels.join(', ');
}
function renderModifierButtons(selected,active){
  const defaults=defaultDifficultyModifiers(route);
  const editable=canEdit();
  const variant=route.difficultyVariant===undefined?'':String.fromCharCode(65+route.difficultyVariant);
  for(const button of $$('.modifiers button')){
    const kind=button.id;
    const available=modifierAvailable(dungeon.id,kind);
    const mod=route.modifiers[kind];
    let enabled=active.includes(kind),placed=true,detail='';
    if(kind==='shadow'){
      enabled=route.shadow;
      detail='Show estimated Shadow Orbs';
    }else if(kind==='empowered'){
      enabled=mod.active;
      const count=mod.enemies.length||data['modifier-placements'].dungeons[dungeon.id]?.empowered?.length||0;
      placed=count>0;
      detail=count+' marked enemies';
    }else if(kind==='ghorn'||kind==='witch'){
      enabled=mod.active;
      placed=Boolean(mod.packId);
      detail=packNumbers.has(mod.packId)?'G'+packNumbers.get(mod.packId):(mod.replacedEnemies?.length??0)+' replacement enemies';
    }else{
      detail=affixLevels(kind);
    }
    const expected=defaults.includes(kind);
    const overridden=Boolean(selected)&&enabled!==expected;
    button.setAttribute('aria-pressed',String(enabled));
    const badge=button.querySelector('.affix-override');
    badge.hidden=!overridden;
    badge.textContent=enabled?'+':'−';
    button.disabled=!editable||!available||!placed;
    button.hidden=!available||!placed;
    if(!available)detail='Unavailable in this dungeon';
    else if(!placed)detail='No recorded placements in this dungeon';
    else if(!editable)detail='Read-only route';
    else if(overridden)detail=`Manually ${enabled?'enabled':'disabled'}, normally ${expected?'on':'off'} at ${selected.label}${variant}`;
    button.setAttribute('aria-description',detail);
    button.title=button.getAttribute('aria-label')+' · '+detail;
  }
  $('.modifiers').hidden=$$('.modifiers button').every(button=>button.hidden);
}
function coordinates(e){return mapCoordinates(e,mapLayer);}
function markerCoordinates(e){return enemyMarkerCenters.get(e.placementId)||coordinates(e);}
function availableImage(e){return e?.images?.find(i=>i.size==='200')?.path||e?.images?.[0]?.path;}
function floorName(m,i){
  if(!m.sources)i=mapViews(dungeon).filter(view=>!view.sources).findIndex(view=>view.id===m.id);
  const names={Global:'Overview',Start:'Start',End:'End',Ending:'End','Lower floor':'Lower floor',Interior:'Interior',Chamber:'Chamber',Jungle:'Jungle','Start + village':'Start · village','Ship interior':'Ship interior','Upper island':'Upper island',Upper:'Upper level',Lower:'Lower level'};
  const title=names[m.name]||m.name||`Layer ${i+1}`;
  return dungeon.mapImages.filter(v=>v.name===m.name).length>1&&m.name?`${title} ${i+1}`:title;
}
async function createRoute(target=dungeon){const fresh=newRoute(target,data.manifest.buildId,await routeStorage.nextName(Math.max(0,...[...store.saved,route].filter(Boolean).map(r=>Number(/^Route (\d+)$/.exec(r.name)?.[1])||0))+1));applyModifierPresets(fresh,target,data['modifier-placements']);return fresh;}
function bookmarkFor(id){
  const key=copyLinks.get(id)??id;
  return store.saved.find(r=>r.id===key);
}
async function saveToLibrary(view){
  const saved={...view,id:copyLinks.get(view.id)??view.id};
  await routeStorage.saveBookmark(saved,view.id);
  const index=store.saved.findIndex(r=>r.id===saved.id);
  if(index<0)store.saved.push(saved);else store.saved[index]=saved;
  if(routeDocument)updateSaveButton();
}
function askToSave(view,{participant=false,background=false,error=''}={}){
  const dialog=$('#route-save-dialog');
  const saved=bookmarkFor(view.id);
  const mapName=data.dungeons.find(d=>d.id===view.dungeonId)?.name;
  $('#route-save-title').textContent=saved?`Save changes to “${saved.name}”?`:`Save “${view.name}”?`;
  $('#route-save-message').textContent=participant
    ?`The room switched routes. Save the previous ${mapName} route to your library in this browser?`
    :[background?`This will replace your draft for ${mapName}.`:roomSession?'Switching routes affects everyone in the room.':'',
      saved?'Choose Don’t Save to keep the last saved version in your library.':'Choose Don’t Save to discard this route without adding it to your library.'].filter(Boolean).join(' ');
  $('#route-save-error').textContent=error;
  $('#route-save-error').hidden=!error;
  $('#route-save-cancel').hidden=participant;
  cursorUI?.pause();
  dialog.returnValue='';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue),{once:true});
    dialog.showModal();
  });
}
function discardedDraft(view){
  return {dungeonId:view.dungeonId,routeId:view.id,bookmarkId:bookmarkFor(view.id)?.id};
}
function forgetDraft(discarded){
  if(!discarded||store.drafts[discarded.dungeonId]!==discarded.routeId)return;
  if(discarded.bookmarkId)store.drafts[discarded.dungeonId]={bookmarkId:discarded.bookmarkId};
  else delete store.drafts[discarded.dungeonId];
}
async function beforeRouteChange(document,{background=false}={}){
  if(!document)return {};
  const view=document.snapshot();
  if(!hasRouteChanges(view,bookmarkFor(view.id)))return {};
  const choice=await askToSave(view,{background});
  if(choice==='discard')return {discarded:discardedDraft(view)};
  if(choice!=='save')return null;
  await persist();
  // Other players can keep editing while the creator decides.
  await saveToLibrary(document.snapshot());
  return {};
}
async function beforeDraftReplacement(target,packet){
  if(!packet)return {};
  const draft=restoreRouteDocument(packet,{dungeon:target,enemies});
  try{return await beforeRouteChange(draft,{background:true});}finally{draft.dispose();}
}
async function beforeRouteLoad(current,target){
  if(!current||current.identity.dungeonId===target.id)return beforeRouteChange(current);
  // Loading a route directly can also replace a draft left on the destination map.
  const draftId=store.drafts[target.id];
  const packet=roomSession
    ?roomSession.hasDraft(target.id)&&await roomSession.savedRoute(target.id)
    :typeof draftId==='string'&&await routeStorage.load(draftId);
  const destination=await beforeDraftReplacement(target,packet);
  if(!destination)return null;
  const decision=await beforeRouteChange(current);
  return decision&&{...decision,discardedTarget:destination.discarded};
}
async function offerPreviousRoute(view){
  const saved=bookmarkFor(view.id);
  if(!hasRouteChanges(view,saved))return;
  // The creator may have restored a saved version with a new document ID.
  // A participant who already has that exact version needs no second copy.
  if(!saved&&store.saved.some(r=>r.dungeonId===view.dungeonId&&r.name===view.name&&!hasRouteChanges(view,r)))return;
  let error='';
  for(;;){
    const choice=await askToSave(view,{participant:true,error});
    if(choice!=='save')return discardRoomDraft(discardedDraft(view));
    try{await saveToLibrary(view);return;}catch(reason){error=reason.message;}
  }
}
async function discardRoomDraft(discarded){
  if(!discarded||store.drafts[discarded.dungeonId]!==discarded.routeId)return;
  await routeStorage.discardDraft(discarded);
  forgetDraft(discarded);
}
async function savedDocument(saved,options,packet){
  // Reuse a clean document for collaboration. A changed one would merge its
  // unwanted edits back into a restored snapshot, even after a refresh.
  packet??=await routeStorage.loadWorkingCopy(saved.id);
  if(packet){
    const existing=restoreRouteDocument(packet,options);
    if(!hasRouteChanges(existing.snapshot(),saved)){
      if(existing.identity.routeId!==saved.id)copyLinks.set(existing.identity.routeId,saved.id);
      return existing;
    }
    existing.dispose();
  }
  const copy=createRouteDocument({...saved,id:uid()},options);
  try{
    await routeStorage.linkCopy(copy.identity.routeId,saved.id);
    copyLinks.set(copy.identity.routeId,saved.id);
    return copy;
  }catch(error){copy.dispose();throw error;}
}
function selectDungeon(id,request={}){
  if(logPreview)return Promise.reject(new Error('Finish or cancel the log import first.'));
  if(roomTransition)return Promise.reject(new Error('Wait for the room to finish switching.'));
  closeRoutePicker();
  // Hash navigation can arrive before the name field fires its change event.
  if(document.activeElement===$('#route-name'))$('#route-name').blur();
  if(roomSession)return selectRoomRoute(id,request);
  const operation=selectionQueue.then(()=>loadDungeon(id,request));selectionQueue=operation.catch(()=>{});return operation;
}
async function soloDocument(target,{incoming,bookmarkId,resumeId,fresh}){
  const options={dungeon:target,enemies,role:'player'};
  const draft=resumeId??(incoming||bookmarkId||fresh?null:store.drafts[target.id]);
  // A discarded draft points to the bookmark. An ordinary reload resumes
  // the working document, including edits made since the last explicit save.
  const saved=bookmarkFor(bookmarkId??draft?.bookmarkId);
  if(bookmarkId&&!saved)throw new Error('Saved route data is missing.');
  if(saved)return savedDocument(saved,options);
  if(typeof draft==='string'){
    if(!startupReady)startupDraftId=draft;
    const packet=await startupStep('Reading last route',()=>routeStorage.load(draft));
    if(!packet)throw new Error('Saved route data is missing.');
    return startupStep('Restoring last route',()=>restoreRouteDocument(packet,options));
  }
  return startupStep('Creating route',async()=>createRouteDocument(incoming||await createRoute(target),options));
}
async function loadDungeon(id,request){
  routeBusy=true;
  try{
    const selected=data.dungeons.find(d=>d.id===id)||data.dungeons[0];
    const target=await startupStep('Loading dungeon',()=>data.loadDungeon(selected.id));
    const decision=request.browse?{}:await beforeRouteLoad(routeDocument,target);
    if(!decision)return false;
    drag=null;draft=[];
    await persist();
    const next=await soloDocument(target,request);
    if(!startupReady)startupPhase='Saving initial route';
    const binding=routeStorage.bind(next,storageStatus);
    try{await binding.flush();await routeStorage.setDraft(target.id,next.identity.routeId,decision.discarded);}catch(error){await binding.dispose().catch(()=>{});next.dispose();throw error;}
    forgetDraft(decision.discarded);
    await routeBinding?.dispose();stopRoute?.();routeDocument?.dispose();
    displayRouteDocument(next,binding);
    return true;
  }finally{routeBusy=false;if(dungeon){$('#dungeon').value=dungeon.id;if(routeDocument)updateSaveButton();}}
}
function displayRouteDocument(next,binding,{preserveMap=false}={}){
    lastWarpstone=null;
    const camera=preserveMap&&dungeon?.id===next.identity.dungeonId&&mapLayer?{id:mapLayer.id,path:mapLayer.path,view:{...view}}:null;
    routeDocument=next;routeBinding=binding;route=next.snapshot();dungeon=data.dungeons.find(d=>d.id===next.identity.dungeonId);
    if(!logPreview&&!roomSession){store.drafts[dungeon.id]=route.id;store.lastDungeon=dungeon.id;}
    $('#route-name').value=route.name;
    stopRoute=next.subscribe(event=>{if(event.origin==='import')queueMicrotask(()=>{if(routeDocument===next)refreshRoute();});});
    refreshPositions();
    routeBusy=false;
    activePull=route.pulls[0]?.id??null;inspected=null;$('#inspector').hidden=true;$('#dungeon').value=dungeon.id;$('#search').value='';$('#search-results').hidden=true;
    const views=mapViews(dungeon);
    if($('#floors'))$('#floors').innerHTML=views.map((m,i)=>`<button data-floor="${i}">${esc(floorName(m,i))}</button>`).join('');
    updateFloorPanel();
    const start=views.findIndex(m=>m.name?.startsWith('Start'));
    const global=views.findIndex(m=>m.name==='Global');
    const previousFloor=camera?views.findIndex(m=>m.id===camera.id&&m.path===camera.path):-1;
    chooseFloor(previousFloor>=0?previousFloor:views[0].sources?0:start>=0?start:global>=0?global:0);
    if(previousFloor>=0)view=camera.view;
    render();$('#pulls').scrollTop=0;
  if(roomSession)roomUI.update(roomSession.state());
}
async function startRoom({code,name,classId='',role='player',config={},create=false,resuming=false}){
  if(logPreview)throw new Error('Finish or cancel the log import first.');
  if(roomSession||roomTransition)throw new Error('Leave your current room first.');
  roomTransition=true;const previous={dungeonId:dungeon.id,routeId:route.id},packet=create?routeDocument.exportSnapshot():undefined;
  try{
    const decision=create||resuming?{}:await beforeRouteChange(routeDocument);
    if(!decision){roomTransition=false;return false;}
    await persist();await routeBinding.dispose();stopRoute?.();routeDocument.dispose();routeDocument=null;routeBinding=null;
    let session;
    session=await createRoomSession({code,role,name,classId,classes:data.heroes,initialPacket:packet,storage:routeStorage,connectionConfig:config,
      resolveOptions:identity=>{const target=data.dungeons.find(d=>d.id===identity.dungeonId);if(!target||identity.buildId!==data.manifest.buildId)throw new Error('This room uses an incompatible dungeon or game data build.');return {dungeon:target,enemies};},
      prepareOptions:identity=>data.loadDungeon(identity.dungeonId),
      onPreviousRoute:(view,{local,draft,browse})=>{
        if(local)return;
        // A slow decision must not stall synchronization or lose the next offer.
        if(!browse)participantPrompts=participantPrompts.then(()=>offerPreviousRoute(view)).catch(error=>toast(error.message));
        if(draft)participantPrompts=participantPrompts.then(async()=>{
          const packet=await routeStorage.load(draft.routeId);
          if(!packet)return;
          const previous=restoreRouteDocument(packet,{dungeon:await data.loadDungeon(draft.dungeonId),enemies});
          try{await offerPreviousRoute(previous.snapshot());}finally{previous.dispose();}
        }).catch(error=>toast(error.message));
      },
      onKicked:async()=>{if(roomSession===session){$('#dialog').close();await leaveRoom();toast('You were disconnected by the room creator.');}},
      onStorage:storageStatus,onPresence:cursors=>cursorUI?.setRemote(cursors),
      // The room keeps syncing its own document while the creator reviews a private log preview.
      onDocument:(doc,binding)=>{if(session&&roomSession===session&&!logPreview){stopRoute?.();cursorUI?.clear();displayRouteDocument(doc,binding);}},
      onState:state=>{if(session&&roomSession===session){roomUI.update(state);if(routeDocument)updateRoomControls();}},
    });
    roomSession=session;roomTransition=false;roomResume={code,role,name,classId};try{sessionStorage.setItem('rt-room',JSON.stringify(roomResume));}catch{}
    const url=new URL(location.href);url.hash='room='+code;window.history.replaceState(null,'',url);
    if(session.document)displayRouteDocument(session.document,session.binding);roomUI.update(session.state());updateRoomControls();await session.start();
    await discardRoomDraft(decision.discarded);
  }catch(error){
    if(roomSession){stopRoute?.();await roomSession.leave().catch(()=>{});routeDocument=null;routeBinding=null;}roomSession=null;roomTransition=false;roomResume=null;try{sessionStorage.removeItem('rt-room');}catch{}roomUI.update(null);cursorUI?.clear();
    if(!routeDocument)await selectDungeon(previous.dungeonId,{resumeId:previous.routeId});
    else updateSaveButton();
    throw error;
  }
}
async function roomRoutePacket(target,{incoming,saved,packet,resume}){
  if(packet&&resume)return packet;
  const options={dungeon:target,enemies,role:'player'};
  // Keep an untouched empty route. Edited room history without a bookmark
  // must not resurrect a draft the creator chose to discard.
  if(packet&&!saved){
    const old=restoreRouteDocument(packet,options);
    try{if(!hasRouteChanges(old.snapshot()))return packet;}finally{old.dispose();}
  }
  const next=saved?await savedDocument(saved,options,packet):createRouteDocument(incoming||await createRoute(target),options);
  try{return next.exportSnapshot();}finally{next.dispose();}
}
async function selectRoomRoute(id,{incoming,bookmarkId,preview,browse=false}){
  if(!preview&&!incoming&&!bookmarkId&&id===dungeon.id)return false;
  if(bookmarkId&&bookmarkId===bookmarkFor(route.id)?.id)return false;
  const session=roomSession;
  if(roomTransition||!session?.state().canChangeDungeon){$('#dungeon').value=dungeon.id;throw new Error(creatorOnly);}
  roomTransition=true;updateRoomControls();
  try{
    const target=await data.loadDungeon(id);
    const packet=preview||incoming?null:bookmarkId?await routeStorage.loadWorkingCopy(bookmarkId):await session.savedRoute(id);
    if(bookmarkId&&!bookmarkFor(bookmarkId))throw new Error('Saved route data is missing.');
    // Include edits received while loading the target. Allocate a name or
    // link a restored copy only after the creator confirms the switch.
    const decision=browse?{}:await beforeRouteLoad(session.document,target);
    if(!decision)return false;
    const saved=bookmarkFor(bookmarkId??packet?.identity.routeId);
    const replacement=preview?preview.exportSnapshot():await roomRoutePacket(target,{incoming,saved,packet,resume:browse&&session.hasDraft(id)});
    await session.switchDocument(replacement,{browse});
    try{await discardRoomDraft(decision.discarded);await discardRoomDraft(decision.discardedTarget);toast('Route changed for everyone.');}
    catch(error){toast('Route changed, but the previous draft could not be discarded. '+error.message);}
    return true;
  }finally{
    roomTransition=false;$('#dungeon').value=dungeon.id;
    if(routeDocument&&!logPreview)render();else updateRoomControls();
  }
}
function updateRoomControls(){
  const allowed=canLoadRoute();
  $('#dungeon').disabled=!allowed;
  $('#dungeon').title=roomSession?'Only the room creator can change the dungeon.':'';
  for(const el of $$('#library,#import,#import-log-button')){
    el.disabled=!allowed;
    el.dataset.defaultTitle??=el.title;
    el.title=roomSession&&!allowed&&!logPreview&&!roomTransition?creatorOnly:el.dataset.defaultTitle;
  }
  $('#new-route').disabled=Boolean(roomSession||!canEdit());
  $('#room-leave').disabled=roomTransition;
  for(const el of $$('#export,#share'))el.disabled=Boolean(logPreview||roomTransition||roomSession&&(!roomSession.document||roomSession.state().full));
  if(routeDocument){updateSaveButton();$('#route-name').disabled=!canEdit();$('#undo').disabled=!canEdit()||!routeDocument.canUndo();$('#redo').disabled=!canEdit()||!routeDocument.canRedo();}
}
async function leaveRoom(){
  if(!roomSession||roomTransition&&!roomSession.state().kicked)return;roomTransition=true;
  if(logPreview)await logImportUI.cancelReview();
  const session=roomSession,shared=session.document?.identity,soloId=store.drafts[shared?.dungeonId];
  const separate=shared&&typeof soloId==='string'&&soloId!==shared.routeId;
  try{
    // Leaving continues the shared route in solo mode. A different solo draft
    // may still be open on this map if the creator switched dungeons.
    if(separate&&!session.state().kicked){
      const decision=await beforeDraftReplacement(dungeon,await routeStorage.load(soloId));
      if(!decision){roomTransition=false;render();return;}
      if(session.document?.identity!==shared)throw new Error('The shared route changed. Try leaving again.');
    }
    await session.binding?.flush();
  }catch(error){if(!session.state().kicked){roomTransition=false;if(routeDocument)render();throw error;}}
  const resumeId=separate&&session.state().kicked?soloId:shared?.routeId;
  stopRoute?.();routeDocument=null;routeBinding=null;let leaveError;try{await session.leave();}catch(error){leaveError=error;}roomSession=null;roomTransition=false;roomResume=null;
  try{sessionStorage.removeItem('rt-room');}catch{}const url=new URL(location.href);url.hash='';window.history.replaceState(null,'',url);roomUI.update(null);
  if(resumeId)await selectDungeon(shared.dungeonId,{resumeId});else await selectDungeon(store.lastDungeon||dungeon.id);updateRoomControls();if(leaveError)throw leaveError;
}
function setupRooms(){
  cursorUI=createCursorOverlay({classes:data.heroes,map:$('#map'),getContext:()=>!logPreview&&mapLayer&&roomSession?.document&&!roomSession.state().full?{mapLayer,dungeon}:null,onCursor:cursor=>roomSession?.setCursor(cursor)});
  roomUI=createRoomUI({showDialog,copyText:copyRouteText,onError:toast,
    classes:data.heroes,onProfile:profile=>{roomSession.updateProfile(profile);roomResume={...roomResume,...profile};try{sessionStorage.setItem('rt-room',JSON.stringify(roomResume));}catch{}},
    onCreate:({name,classId,config})=>startRoom({code:newRoomCode(),name,classId,role:'player',config,create:true}),
    onJoin:args=>startRoom(args),onLeave:leaveRoom,onKick:id=>roomSession?.kick(id),onReconnect:config=>roomSession?.reconnect(config)});
  window.addEventListener('online',()=>{if(roomSession)roomSession.reconnect().catch(error=>toast(error.message));});
}
function openRoomHash(){if(!location.hash.startsWith('#room='))return;try{const code=roomCode(location.hash);if(roomSession){if(roomSession.state().roomId!==code)toast('Leave this room before joining another.');return;}roomUI.form(code);}catch(error){toast(error.message);}}
function updateFloorPanel(){
  const panel=$('#floor-panel'),option=$('#floor-panel-option');
  if(!panel)return;
  const available=mapViews(dungeon).length>1;
  option.hidden=!available;
  panel.hidden=!available||!$('#show-floor-panel').checked;
}
function setDisplayOptions(open){
  $('#layers-panel').hidden=!open;
  $('#layers').setAttribute('aria-expanded',String(open));
}
function setMapImage(layer){
  const previous=$('#map-image');
  if(previous.getAttribute('href')===layer.path)return;
  const map=$('#map'),loading=$('#map-loading');
  map.style.visibility='hidden';map.setAttribute('aria-busy','true');
  loading.textContent='Loading map…';loading.hidden=false;
  // A separate element keeps late events from an earlier selection isolated.
  const image=svg('image',{id:'map-image',width:layer.width,height:layer.height});
  image.addEventListener('load',()=>{
    if($('#map-image')!==image)return;
    map.style.visibility='';map.setAttribute('aria-busy','false');loading.hidden=true;
  },{once:true});
  image.addEventListener('error',()=>{
    if($('#map-image')!==image)return;
    map.setAttribute('aria-busy','false');
    loading.textContent='Unable to load map. Select another map or reload to retry.';
  },{once:true});
  previous.replaceWith(image);image.setAttribute('href',layer.path);
}
function chooseFloor(index){
  cursorUI?.pause();
  drag=null;
  clearTimeout(enemyHoverTimer);
  clearEnemyFocus();
  mapLayer=mapViews(dungeon)[index];draft=[];hideHover();
  setMapImage(mapLayer);
  let drawingClip=$('#drawing-map-clip');
  if(!drawingClip){drawingClip=svg('clipPath',{id:'drawing-map-clip',clipPathUnits:'userSpaceOnUse'});$('#map defs').append(drawingClip);}
  drawingClip.replaceChildren(svg('rect',{x:0,y:0,width:mapLayer.width,height:mapLayer.height}));
  $('#drawings').setAttribute('clip-path','url(#drawing-map-clip)');
  $$('[data-floor]').forEach((e,i)=>e.classList.toggle('active',i===index));fitMap();
}
function fitMap(){
  clearTimeout(mapRenderTimer);mapRenderDeferred=false;
  pullLabelAnchors.clear();
  baseView={x:0,y:0,w:mapLayer.width,h:mapLayer.height};view={...baseView};
  if(matchMedia('(max-width:760px)').matches){
    const start=mapStart(dungeon,mapLayer)||[view.w/2,view.h/2];
    view={x:start[0]-view.w/6,y:start[1]-view.h/6,w:view.w/3,h:view.h/3};
  }
  renderMap();
}
function scale(frame=view,bounds=$('#map').getBoundingClientRect()){
  return Math.max(frame.w/Math.max(bounds.width,1),frame.h/Math.max(bounds.height,1));
}
function mapMarkerMetrics(){
  const bounds=$('#map').getBoundingClientRect(),unit=scale(view,bounds),baseUnit=scale(baseView,bounds);
  // Measure the whole map at fit in CSS pixels, even when zoomed in.
  // A 2560px window with the 310px sidebar retains the original desktop size.
  const fitWidth=baseView.w/baseUnit;
  const size=Math.max(1/3,Math.min(1,fitWidth/2250));
  const radius=enemyMarkerRadius(Number($('#marker-size').value),baseUnit/unit,$('#show-mob-icons').checked)*unit*size;
  // As portraits shrink, leave more of each face visible and tighten the hull.
  // At half size, keep outlines legible and leave a pixel between portraits.
  const strokeScale=Math.max(.5,size),compact=2*(1-strokeScale);
  return {unit,radius,strokeScale,compact,padding:(9-5*compact)*unit};
}
function colorAtPull(index){
  return route.pulls[index]?.color??nextPullColor(route.pulls.length,route.pulls.map(p=>p.color));
}
function actionCard({kind,id,pair,end,at},activeAffixes){
  const beforeSelected=activePull&&route.pulls[at]?.id===activePull;
  const stone=kind==='warpstone',label=stone?'Warpstone '+stoneLabel(pair,end):'Shroud';
  const inactive=stone&&!activeAffixes.includes('warpstones');
  const tint=stone?dungeon.warpstones[pair-1][end].color:'shroud';
  const icon=stone?`<svg class="action-icon" viewBox="-12 -16 24 32" aria-hidden="true">
    <ellipse rx="9" ry="14" fill="#121121" stroke="currentColor" stroke-width="2.6"/>
    <text text-anchor="middle" y="5" font-size="15" font-weight="700" fill="#fff">${pair}</text>
  </svg>`:`<img class="action-icon" src="${relicIcons.invis}" alt="" draggable="false">`;
  return `<article class="route-action${beforeSelected?' before-selected':''}${inactive?' is-inactive':''}" data-route-action="${kind}" data-id="${esc(id)}" data-color="${tint}" style="--pull-color:${colorAtPull(at)}" draggable="${canEdit()}" tabindex="0" role="${inactive?'group':'button'}" aria-label="${inactive?label+', Greater Warpstones disabled':'Show '+label+' on map'}">
    ${icon}<span class="pull-name">${stone?'Warpstone <span class="stone-label">'+stoneLabel(pair,end)+'</span>':label}</span>
    ${inactive?'<span class="action-status" title="Enable Greater Warpstones to show this entrance on the map">Disabled</span>':''}
    <button class="pull-delete" data-action="delete" aria-label="Delete ${label}" title="Delete · can be undone">×</button>
  </article>`;
}
function cardAction(card){
  if(!card||card.classList.contains('is-inactive'))return;
  return routeActions(route).find(action=>action.id===card.dataset.id);
}
// Offset only the display geometry. The 15px icon radius can overlap the outer
// rim of a Warpstone while leaving the number and hit center clear.
function shroudHandles(points,stones,unit){
  return points.map(([x,y],index)=>{
    const [otherX,otherY]=points[1-index];
    for(const {point:[sx,sy],size} of stones){
      const gapX=15*unit+5*size-Math.abs(x-sx),gapY=15*unit+9*size-Math.abs(y-sy);
      if(gapX<=0||gapY<=0)continue;
      if(gapX<=gapY)x+=gapX*Math.sign(x-sx||otherX-sx||1);
      else y+=gapY*Math.sign(y-sy||otherY-sy||1);
    }
    return [x,y];
  });
}
function actionPoints(action,layer){
  if(action.kind==='shroud'){
    const drawing=route.drawings.find(d=>d.id===action.id);
    const points=drawing&&drawingOnMap(drawing,layer,dungeon)?.points;
    return layer===mapLayer&&points?shroudHandles(points,mapWarpstones(scale()),scale()):points;
  }
  const stone=dungeon.warpstones[action.pair-1][action.end];
  if(!onMap(stone,layer))return;
  // Overlapping entrances may be offset from their world coordinates.
  const marker=layer===mapLayer&&stoneMarker(action);
  const point=marker?.transform?.baseVal[0]?.matrix;
  return [point?[point.e,point.f]:mapCoordinates(stone,layer)];
}
function stoneMarker({pair,end}){
  return $(`#warpstone-markers [data-warpstone="${pair}"][data-end="${end}"]`);
}
function drawingGroup(id){
  return $$('#drawings [data-drawing]').find(el=>el.dataset.drawing===id);
}
function highlightAction(card){
  const overlay=$('#action-highlight');
  if(overlay.childElementCount){
    overlay.replaceChildren();
    $('#map .route-highlighted')?.classList.remove('route-highlighted');
    $('#warpstone-markers .arrow-active')?.classList.remove('arrow-active');
  }
  const action=cardAction(card);
  if(!action)return;
  const points=actionPoints(action,mapLayer);
  if(!points)return;
  const target=action.kind==='shroud'?drawingGroup(action.id):stoneMarker(action);
  if(!target)return;
  const unit=scale();
  target.classList.add('route-highlighted');
  if(action.kind==='warpstone'){
    const arrow=$$('#warpstone-markers .warpstone-route-arrow').find(el=>el.dataset.actionId===action.id);
    arrow?.classList.add('arrow-active');
  }
  // Fresh SVG nodes restart the pulse even when the same card stays hovered.
  for(const [cx,cy] of points)overlay.append(svg('circle',{cx,cy,r:19*unit,class:'action-focus-ring'}));
}
function focusAction(card){
  const action=cardAction(card);if(!action)return;
  let points=actionPoints(action,mapLayer);
  if(!points){
    const floor=mapViews(dungeon).findIndex(layer=>actionPoints(action,layer));
    if(floor<0)return;
    chooseFloor(floor);points=actionPoints(action,mapLayer);
  }
  const margin=28*scale();
  if(!points.every(([x,y])=>x>=view.x+margin&&x<=view.x+view.w-margin&&y>=view.y+margin&&y<=view.y+view.h-margin)){
    const [a,b=a]=points,w=Math.max(view.w,Math.abs(a[0]-b[0])*1.2),h=Math.max(view.h,Math.abs(a[1]-b[1])*1.2);
    view={x:(a[0]+b[0]-w)/2,y:(a[1]+b[1]-h)/2,w,h};renderMap();
  }
  highlightAction(card);
}
function render(options){
  hideChickenTooltip();
  hidePullTooltip();
  refreshPositions();
  if(document.activeElement!==$('#route-name'))$('#route-name').value=route.name;const totals=scoreRoute(route,dungeon,enemies);
  $('#total-percent').innerHTML=`${totals.percent==null?'—':totals.percent.toFixed(2)}<span>%</span>`;
  $('#total-score').textContent=`${fmt(totals.score)} / ${fmt(dungeon.requiredScore)} points`;
  $('#progress-fill').style.width=`${Math.min(100,totals.percent||0)}%`;
  $('#progress-fill').style.background=totals.percent>=100?'var(--green)':'var(--gold)';
  const blood=bloodTimeline(route,dungeon),hasBlood=dungeon.id===bloodRules.dungeonId;
  const timeline=shadowTimeline(route,dungeon,enemies),orbs=orbCount(totals.orbScore,dungeon);
  if(route.shadow){$('#total-percent').innerHTML=`${orbs}<span> / ${shadowTarget(dungeon)} orbs</span>`;$('#progress-fill').style.width=`${Math.min(100,orbs/shadowTarget(dungeon)*100)}%`;$('#progress-fill').style.background=orbs>=shadowTarget(dungeon)?'var(--green)':'var(--gold)';}
  const remaining=dungeon.requiredScore-totals.score;
  $('#score-remaining').textContent=totals.unknown?`(unknown: ${totals.unknown} enemies)` : remaining>0?`(${fmt(remaining)} left)`: `(${fmt(Math.max(0,-remaining))} extra)`;
  if(route.shadow){
    const orbsLeft=Math.max(0,shadowTarget(dungeon)-orbs);
    $('#total-score').textContent=`${fmt(totals.score)} KS · ${pct(totals.percent)}`;
    $('#score-remaining').textContent=orbsLeft>0?`${orbsLeft} orbs left`:'';
  }
  const selectedDifficulty=difficultyChoice(dungeon.id,route.difficulty);
  const activeAffixes=activeDifficultyModifiers(route);
  renderModifierButtons(selectedDifficulty,activeAffixes);
  renderDifficulty(difficultyOptions(dungeon.id),selectedDifficulty,activeAffixes);
  const health=route.difficulty===undefined?null:routeHealth(route,dungeon,enemies);
  $('#show-hp').disabled=!showHealth();$('#show-hp').parentElement.title=showHealth()?'Show HP on the map':'Select a difficulty to show HP on the map';
  $('#route-health').hidden=!health;
  $('#route-health').innerHTML=health?'<div>HP '+hp(health.total,false)+'</div><div title="Total route HP divided by the full dungeon timer; combined group DPS, without travel time."><strong>'+formatHealth(health.dps)+'</strong> DPS</div>':'';
  $('#pull-count').textContent=route.pulls.length;$('#undo').disabled=!canEdit()||!routeDocument.canUndo();$('#redo').disabled=!canEdit()||!routeDocument.canRedo();
  for(const el of $$('#together,#delete-route'))el.disabled=!!logPreview;
  for(const el of $$('#route-name,#add-pull,#clear-route,[data-tool]'))el.disabled=!canEdit()&&el.dataset.tool!=='select';
  const chickens=chickenPositions().length;
  $('#route-relics').innerHTML=relicSummary(chickens);
  const entries=routeEntries(route);
  $('#pulls').innerHTML=entries.map((entry,row)=>{
    if(entry.kind!=='pull')return actionCard(entry,activeAffixes);
    const i=entry.index,p=route.pulls[i];
    const score=scorePull(p,dungeon,enemies,route);
    const members=p.enemies.map(id=>positions.get(id)).filter(Boolean);
    const pending=logPreview?.pendingPullID===p.id;
    return `<article class="pull-card ${p.id===activePull?'selected':''}" style="--pull-color:${p.color}" data-pull="${esc(p.id)}" draggable="${canEdit()}" tabindex="0" role="button" aria-label="Select ${esc(p.name)}" aria-describedby="pull-tooltip"><div class="pull-top"><span class="pull-number">${String(i+1).padStart(2,'0')}${route.shadow&&timeline[i].spawns?`<img class="pull-shadow-icon" src="images/modifiers/shadow-lord.avif" alt="Shadow Lord" title="Shadow Lord ×${timeline[i].spawns}" draggable="false">`:""}</span><span class="pull-name">${esc(p.name)}</span><span class="pull-percent">${pct(score.percent)}</span></div><div class="pull-summary"><div class="pull-mob-count">${members.length} ${members.length===1?'mob':'mobs'}${showHealth()?' · '+hp(health.pulls[i].mobs):''}</div><button class="pull-delete" data-action="delete" aria-label="Delete pull" title="Delete · can be undone">×</button></div>${pending?'<div class="pull-import-status" title="Choose a pack above to finish this pull.">Pending import</div>':''}${route.shadow?`<div class="pull-detail">${timeline[i].orbs} orbs · ${timeline[i].total} total orbs${timeline[i].spawns?' · Emissary'+(timeline[i].spawns>1?' ×'+timeline[i].spawns:'')+(showHealth()?' '+hp(health.pulls[i].shadow):''):''}</div>`:''}${hasBlood?`<div class="pull-detail pull-blood" title="Blood from this pull / cumulative blood from selected kills. Three towers need 20 blood each.">${bloodValue(blood[i].blood)} · ${blood[i].total} total</div>`:''}${p.id===activePull?`<div class="pull-actions"><button data-action="rename" title="Name and color" aria-label="Edit pull">✎</button><button data-action="focus" aria-label="Show pull on map">⌖</button><button data-action="up" ${row===0?'disabled':''} aria-label="Move pull up">↑</button><button data-action="down" ${row===entries.length-1?'disabled':''} aria-label="Move pull down">↓</button></div>`:''}</article>`;
  }).join('');
  if(!canEdit())for(const button of $$('#pulls [data-action]:not([data-action=focus])'))button.disabled=true;
  updateRoomControls();updateSaveButton();renderMap(options);if(inspected)renderInspector(inspected);
}
function matchesSearch(pos){const q=$('#search').value.trim().toLowerCase();if(!q)return true;return placementName(pos,enemies.get(pos.id)).toLowerCase().includes(q)||`g${packNumbers.get(pos.packId)}`===q;}
function visiblePositions(){const owners=assigned();return currentPositions().filter(p=>logHighlights.has(p.placementId)||!$('#hide-unselected').checked||owners.has(p.placementId));}
function relicSummary(chickens){
  const limit=gameServiceRules.chickenLimitsByDungeon[dungeon.id],overLimit=limit!=null&&chickens>limit;
  return `<span class="route-relic ${chickens?'present':''} ${overLimit?'over-limit':''}" data-route-chicken tabindex="0" aria-describedby="chicken-tooltip"><img src="${chickenIcon}" alt=""><span>Chicken${overLimit?' — dungeon limit exceeded':''}</span><b>${chickens}${overLimit?`/${limit}`:''}</b></span>`;
}
function chickenPositions(){return route.excluded.map(id=>positions.get(id)).filter(p=>p&&!enemies.get(p.id)?.isBoss);}
let chickenTooltipTimer;
function hideChickenTooltip(){clearTimeout(chickenTooltipTimer);$('#chicken-tooltip').hidden=true;}
function deferHideChickenTooltip(){clearTimeout(chickenTooltipTimer);chickenTooltipTimer=setTimeout(hideChickenTooltip,120);}
function showChickenTooltip(anchor){
  clearTimeout(chickenTooltipTimer);hideHover();hidePullTooltip();
  const tip=$('#chicken-tooltip'),chickens=chickenPositions(),owners=assigned();
  const limit=gameServiceRules.chickenLimitsByDungeon[dungeon.id];
  const count=`<span${limit!=null&&chickens.length>limit?` class="chicken-limit-warning" title="Dungeon limit exceeded: ${chickens.length} / ${limit} Chicken uses."`:''}>${chickens.length}${limit==null?'':`/${limit}`}</span>`;
  const withoutChicken={...route,excluded:[]};
  const groups=[...route.pulls.map(p=>({name:p.name,id:p.id})),{name:'Not in a pull',id:null}];
  tip.innerHTML=`<strong>Chicken · ${count}</strong>${chickens.length?groups.map(group=>{
    const members=chickens.filter(p=>(owners.get(p.placementId)?.pull.id??null)===group.id);if(!members.length)return '';
    return `<div class="tip-pack-heading">${esc(group.name)}</div><ul class="tip-pack">${members.map(p=>{const enemy=enemies.get(p.id),icon=availableImage(enemy),score=placementScore(p,enemy,withoutChicken),percent=score!=null&&dungeon.requiredScore>0?score/dungeon.requiredScore*100:null;return `<li class="tip-focus-row"><button type="button" data-focus-enemies="${esc(JSON.stringify([p.placementId]))}">${icon?`<img src="${icon}" alt="">`:''}<span>${esc(enemy.name)}</span><span class="tip-pack-status">${route.priorityTargets.includes(p.placementId)?priorityIcon:''}<span class="tip-pack-percent" title="Contribution without Chicken">${bloodSummary([p],true)}${pct(percent)}</span></span></button></li>`;}).join('')}</ul>`;
  }).join(''):'<div class="muted">No Chicken mobs in this route.</div>'}`;
  positionSidebarTooltip(tip,anchor);
}
function positionSidebarTooltip(tip,anchor){
  tip.hidden=false;tip.style.maxHeight=Math.max(100,window.innerHeight-16)+'px';
  const rect=anchor.getBoundingClientRect(),width=tip.offsetWidth,height=tip.offsetHeight;
  tip.style.left=Math.max(8,Math.min(rect.left-width-8>=8?rect.left-width-8:rect.left,window.innerWidth-width-8))+'px';
  tip.style.top=Math.max(8,Math.min(rect.left-width-8>=8?rect.top:rect.bottom+8,window.innerHeight-height-8))+'px';
}
let pullTooltipTimer,pullTooltipTouch=false;
function hidePullTooltip(){clearTimeout(pullTooltipTimer);pullTooltipTouch=false;$('#pull-tooltip').hidden=true;}
function deferHidePullTooltip(){clearTimeout(pullTooltipTimer);if(!pullTooltipTouch)pullTooltipTimer=setTimeout(hidePullTooltip,120);}
function showPullTooltip(anchor,{touch=false}={}){
  if(!$('#route-picker-list').hidden)return;
  const pull=route.pulls.find(p=>p.id===anchor.dataset.pull);if(!pull)return;
  clearTimeout(pullTooltipTimer);pullTooltipTouch=touch;hideChickenTooltip();hideHover();
  const members=pull.enemies.map(id=>positions.get(id)).filter(Boolean),rows=[],ordinary=new Map();
  for(const p of members){
    const empowered=isEmpowered(p),chicken=route.excluded.includes(p.placementId),priority=route.priorityTargets.includes(p.placementId);
    if(!empowered&&!chicken&&!priority&&ordinary.has(p.id)){const row=ordinary.get(p.id);row.count++;row.ids.push(p.placementId);continue;}
    const row={p,count:1,ids:[p.placementId],empowered,chicken,priority};rows.push(row);
    if(!empowered&&!chicken&&!priority)ordinary.set(p.id,row);
  }
  const tip=$('#pull-tooltip'),score=scorePull(pull,dungeon,enemies,route),health=showHealth()?routeHealth(route,dungeon,enemies).pulls[route.pulls.indexOf(pull)]:null;
  tip.dataset.pull=pull.id;
  tip.innerHTML=`<strong>${esc(pull.name)}</strong><div class="tip-score">${pct(score.percent)}${bloodSummary(members)} · ${members.length} ${members.length===1?'mob':'mobs'}${showHealth()?' · '+hp(health.mobs):''}</div>${showHealth()&&health.shadow?'<div class="tip-shadow-health">Emissary '+hp(health.shadow)+'</div>':''}${rows.length?`<ul class="tip-pack">${rows.map(({p,count,ids,empowered,chicken,priority})=>{
    const enemy=enemies.get(p.id),icon=availableImage(enemy);
    return `<li class="tip-focus-row"><button type="button" data-focus-enemies="${esc(JSON.stringify(ids))}">${icon?`<img src="${icon}" alt="">`:''}<span>${esc(enemy.name)}${count>1?` ×${count}`:''}</span><span class="tip-pack-status">${empowered?`<img src="${empoweredIcon}" alt="Empowered" title="Empowered">`:''}${chicken?`<img src="${chickenIcon}" alt="Chicken" title="Chicken">`:''}${priority?priorityIcon:''}<span class="tip-pack-percent">${bloodSummary(ids.map(id=>positions.get(id)),true)}${pct(positionsPercent(ids.map(id=>positions.get(id))))}</span></span></button></li>`;
  }).join('')}</ul>`:'<div class="muted">No mobs in this pull.</div>'}`;
  positionSidebarTooltip(tip,anchor);
}
function focusListedEnemies(ids){
  hidePullTooltip();hideChickenTooltip();
  if(ids.some(id=>positions.get(id)?.mapPosition)){
    $('#search').value='';$('#search-results').hidden=true;
    const owners=assigned();if(ids.some(id=>!owners.has(id)))$('#hide-unselected').checked=false;
  }
  focusEnemies(ids,{preserveZoom:true});$('#map').focus({preventScroll:true});
}
function setHoveredPack(packId){
  hoveredPack=packId;
  for(const marker of $$('#markers > [data-placement]')){
    marker.classList.toggle('pack-hover',packId!=null&&positions.get(marker.dataset.placement)?.packId===packId);
  }
  for(const path of $$('#patrols [data-pack]')){
    const highlighted=$('#show-patrols').checked&&packId===path.dataset.pack;
    path.classList.toggle('highlighted',highlighted);
    path.style.display=$('#show-patrols').checked?'':'none';
  }
}
function hideHover(){hoveredPack=null;$('#tooltip').hidden=true;setHoveredPack(null);}
function positionPopover(element,event){
  const rect=$('#map-stage').getBoundingClientRect();
  element.hidden=false;element.style.maxHeight=Math.max(100,rect.height-10)+'px';
  element.style.left=Math.max(5,Math.min(event.clientX-rect.left+17,rect.width-element.offsetWidth-5))+'px';
  element.style.top=Math.max(5,Math.min(event.clientY-rect.top+15,rect.height-element.offsetHeight-5))+'px';
}
function toggleChicken(id){
  const p=positions.get(id);if(!p||enemies.get(p.id)?.isBoss)return;
  change({type:'set-excluded',mobId:id,excluded:!route.excluded.includes(id)});
}
function showEnemyMenu(id,event){
  const p=positions.get(id);if(!p)return;
  hideHover();const menu=$('#enemy-menu'),enemy=enemies.get(p.id);
  menu.setAttribute('aria-label','Enemy actions');
  const checkedAction=(action,label,checked)=>`<button role="menuitemcheckbox" aria-checked="${checked}" data-enemy-action="${action}"><span class="enemy-menu-check" aria-hidden="true">${checked?'✓':''}</span>${label}</button>`;
  const owner=assigned().get(id),editable=canEdit();
  const membership=editable?(owner?'<button role="menuitem" data-enemy-action="remove-single">Remove only this mob</button>':'<button role="menuitem" data-enemy-action="add-single">Add only this mob</button>'):'';
  menu.innerHTML=`<div class="enemy-menu-name">${esc(enemy.name)}</div>${!enemy.isBoss?checkedAction('chicken','Chicken',route.excluded.includes(id)):''}${checkedAction('priority','Priority target',route.priorityTargets.includes(id))}${membership}<button role="menuitem" data-enemy-action="info">Info</button>`;
  positionPopover(menu,event);
  menu.onclick=e=>{
    const action=e.target.closest('[data-enemy-action]')?.dataset.enemyAction;if(!action)return;menu.hidden=true;
    if(action==='add-single'){
      if(!canEdit())return;
      const commands=[],pullId=active()?.id??uid();
      if(!active())commands.push({type:'add-pull',id:pullId});
      commands.push({type:'assign-mobs',pullId,mobIds:[id],toggle:false});
      if(change(commands))activePull=pullId;
    }else if(action==='remove-single'){
      const current=assigned().get(id);
      if(current)change({type:'assign-mobs',pullId:current.pull.id,mobIds:[id],toggle:true});
    }else if(action==='chicken')toggleChicken(id);
    else if(action==='priority')change({type:'set-priority-target',mobId:id,priority:!route.priorityTargets.includes(id)});
    else renderInspector(id);
  };
  menu.querySelector('button').focus({preventScroll:true});
}
function showDrawingMenu(id,event,vertex){
  const drawing=annotation(id);if(!drawing||!canEdit())return;const endpoint=vertex??Number(event.target?.closest('[data-endpoint]')?.dataset.endpoint);
  hideHover();const menu=$('#enemy-menu'),name=['note','marker'].includes(drawing.kind)?(markerIcon(drawing)==='number'?'note':'marker'):{line:'arrow',portal:'portal',invis:'Shroud'}[drawing.kind];
  menu.setAttribute('aria-label','Drawing actions');
  menu.innerHTML=`${['note','marker'].includes(drawing.kind)?'<button role="menuitem" data-drawing-action="edit">Edit '+name+'</button>':''}${drawing.kind==='line'?'<button role="menuitem" data-drawing-action="insert">Add vertex after this point</button>':''}${drawing.kind==='line'&&drawing.points.length>2&&Number.isInteger(endpoint)?'<button role="menuitem" data-drawing-action="vertex">Remove vertex</button>':''}<button role="menuitem" data-drawing-action="delete">Delete ${name}</button>`;
  menu.onclick=e=>{const action=e.target.closest('[data-drawing-action]')?.dataset.drawingAction;if(!action)return;menu.hidden=true;if(action==='edit'){editMarker(drawing);}else if(action==='insert'){const index=Number.isInteger(endpoint)?Math.min(endpoint,drawing.points.length-2):0;change({type:'insert-point',drawingId:id,afterId:drawing.pointIds[index],position:drawing.points[index].map((n,i)=>(n+drawing.points[index+1][i])/2)});}else if(action==='vertex'){change({type:'delete-point',drawingId:id,pointId:drawing.pointIds[endpoint]});}else{change(drawing.kind==='marker'?{type:'delete-marker',markerId:id}:{type:'delete-drawing',drawingId:id});$('#map').focus();}};
  positionPopover(menu,event);menu.querySelector('button').focus({preventScroll:true});
}
function annotation(id){return route.drawings.find(d=>d.id===id)||markerAnnotation(route.markers.find(m=>m.id===id));}
function markerAnnotation(marker){return marker&&{...marker,kind:'marker',points:[marker.position],text:marker.label};}
function editMarker(marker,pos){
  if(!canEdit())return;
  const legacy=marker?.kind==='note',originalText=marker?(legacy?marker.text:marker.label):'',originalIcon=marker?markerIcon(marker):'number';
  let icon=originalIcon,color=marker?.color||'#ffffff',automaticColor=!marker;
  const palette=markerColors.some(([value])=>value===color)?markerColors:[...markerColors,[color,'Saved color']];
  const symbols=markerSymbol(icon)?markerSymbols:[...markerSymbols,{id:icon,label:'Saved symbol'}];
  const number=()=>{const notes=numberedAnnotations(route),index=notes.findIndex(n=>n.id===marker?.id);return index>=0?index+1:legacy?notes.filter(n=>n.kind==='note'&&route.drawings.indexOf(n)<route.drawings.findIndex(d=>d.id===marker.id)).length+1:notes.length+1;};
  const glyph=(value,tint)=>{const symbol=markerSymbol(value);return symbol?.path?`<svg viewBox="0 0 24 24" aria-hidden="true"${tint?` style="color:${tint}"`:""}><path d="${symbol.path}" fill="${symbol.stroke?'none':'currentColor'}" fill-rule="${symbol.fillRule||'nonzero'}"${symbol.stroke?' stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"':''}/></svg>`:`<span aria-hidden="true">${value==='number'?number():legacyMarkerGlyph(value)}</span>`;};
  showDialog(marker?'Edit marker / note':'Add marker / note',`<div class="marker-editor"><fieldset><legend>Symbol</legend><div class="marker-symbols" role="group" aria-label="Marker symbol">${symbols.map(s=>`<button type="button" data-marker-icon="${esc(s.id)}" aria-label="${esc(s.label)}" title="${esc(s.name?`${s.label} · ${s.name}`:s.label)}" aria-pressed="${icon===s.id}">${glyph(s.id,s.color)}<small>${esc(s.label)}</small></button>`).join('')}</div></fieldset><label for="marker-label">Text <span class="muted">· optional</span></label><textarea id="marker-label" aria-label="Marker text" placeholder="For example: stack here, then interrupt…" maxlength="${Math.max(4000,originalText.length)}">${esc(originalText)}</textarea><fieldset><legend>Color</legend><div class="marker-colors" role="group" aria-label="Marker color">${palette.map(([value,name])=>`<button type="button" data-marker-color="${value}" style="--swatch:${value}" aria-label="${name}" aria-pressed="${value===color}" title="${name}"></button>`).join('')}</div></fieldset><div class="marker-preview"><div id="marker-preview-symbol"></div><div><strong id="marker-preview-title"></strong><span id="marker-preview-text"></span></div></div><div class="marker-editor-footer"><button type="button" id="cancel-marker">Cancel</button><button type="button" id="place-marker" class="primary">${marker?'Save':'Add'}</button></div></div>`);
  const refresh=()=>{$$('.marker-symbols [data-marker-icon]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.markerIcon===icon)));$$('.marker-colors button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.markerColor===color)));$('#marker-preview-symbol').innerHTML=glyph(icon);$('#marker-preview-symbol').style.color=color;$('#marker-preview-symbol').style.backgroundColor=color==='#000000'?'#e4e7ea':'';$('#marker-preview-title').textContent=icon==='number'?`Note ${number()}`:markerSymbol(icon)?.label||'Marker';$('#marker-preview-text').textContent=$('#marker-label').value||'Text appears on hover';};
  $$('.marker-symbols button').forEach(b=>b.onclick=()=>{icon=b.dataset.markerIcon;if(automaticColor)color=markerSymbol(icon)?.color||'#ffffff';refresh();});
  $$('.marker-colors button').forEach(b=>b.onclick=()=>{color=b.dataset.markerColor;automaticColor=false;refresh();});
  $('#marker-label').oninput=refresh;$('#cancel-marker').onclick=()=>$('#dialog').close();refresh();
  const input=$('#marker-label');input.focus();input.setSelectionRange(input.value.length,input.value.length);input.scrollTop=input.scrollHeight;
  // Capture the document: a room transition must not save a draft into another route.
  const document=routeDocument,routeId=route.id;
  $('#place-marker').onclick=()=>{
    if(route.id!==routeId||routeDocument!==document){toast('The route changed. Reopen the editor.');return;}
    const label=$('#marker-label').value,commands=marker?[]:{type:'add-marker',mapId:mapLayer.id,position:pos,label,color,icon};
    if(marker){const current=(legacy?route.drawings:route.markers).find(m=>m.id===marker.id),patch={};if(!current){toast('This marker was deleted.');return;}
      if(label!==originalText){if(!unchangedText(legacy?current.text:current.label,originalText))return;commands.push({type:'set-text',group:legacy?'drawings':'markers',id:marker.id,text:label});}
      if(color!==marker.color)patch.color=color;if(icon!==originalIcon)patch.icon=icon;
      if(Object.keys(patch).length)commands.push(legacy?{type:'update-drawing',drawingId:marker.id,patch}:{type:'update-marker',markerId:marker.id,patch});
    }
    if(change(commands)){$('#dialog').close();setTool('select');}
  };
}
function unchangedText(current,original){if(current===original)return true;toast('This text changed in another tab. Copy your draft, then reopen the editor to see the latest version.');return false;}
function setArrowOptions(open){$('#arrow-options').hidden=!open;$('[data-tool="line"]').setAttribute('aria-expanded',String(open));}
function closeArrowOptions(){setArrowOptions(false);}
function bloodValue(value,title=`${value} blood`){
  return `<span class="blood-value" aria-label="${value} blood" title="${title}"><svg class="blood-drop" viewBox="0 0 12 16" aria-hidden="true" focusable="false"><path d="M6 0C4.5 3 1 6.5 1 10a5 5 0 0 0 10 0C11 6.5 7.5 3 6 0Z" fill="currentColor"/></svg>${value}</span>`;
}
function bloodSummary(members,separatorAfter=false){
  const blood=positionsBlood(members,route);if(!blood)return '';
  const orbs=members.reduce((sum,p)=>sum+(placementBloodDrop(p,route)?.orbs??0),0);
  const value=bloodValue(blood,`${orbs} blood ${orbs===1?'orb':'orbs'} · ${blood} blood`);
  return separatorAfter?`${value} · `:` · ${value}`;
}
function renderBloodTowers(){
  const root=$('#blood-towers');root.replaceChildren();
  const towers=mapBloodTowers(dungeon,mapLayer);if(!towers.length)return;
  const radius=mapLayer.width*6/1400,size=radius/10;
  // Like campfires, these belong to the map: fixed coordinates and map units.
  // The enemy layer is painted above them, so portraits can cover the POI.
  for(const {id,point:[x,y]} of towers){
    const label=`Blood tower · ${bloodRules.bloodPerTower} blood`;
    const g=svg('g',{'data-blood-tower':id,transform:`translate(${x} ${y}) scale(${size})`,role:'img','aria-label':label,'pointer-events':'all'});
    g.append(svg('title',{},label),
      svg('circle',{r:10,fill:'#351721',stroke:'#f05252','stroke-width':1.2}),
      svg('path',{d:'M 0 -7.5 C -2 -3.5 -5 -.5 -5 2.5 A 5 5 0 0 0 5 2.5 C 5 -.5 2 -3.5 0 -7.5 Z',fill:'#f05252'}));
    root.append(g);
  }
}
function mapWarpstones(unit){
  if(!activeDifficultyModifiers(route).includes('warpstones'))return [];
  const markers=[];
  // Fit the highlighted oval inside the original marker's 24-unit height.
  const size=.75*Math.min(mapLayer.width/1400,2*unit);
  for(const [index,pair] of (dungeon.warpstones??[]).entries()){
    for(const [end,stone] of pair.entries()){
      if(!onMap(stone,mapLayer))continue;
      markers.push({
        id:`warpstone:${index}:${end}`,number:index+1,end,color:stone.color,point:mapCoordinates(stone,mapLayer),
        size,radius:14*size+2*unit,maxDisplacement:0
      });
    }
  }
  // Separate overlapping portals first, then keep them fixed while laying out mobs.
  // Scaling each axis by the halo radius lets the circle solver handle ellipses.
  const rx=11*size,ry=16*size;
  const centers=separateMarkerCenters(markers.map(({id,point:[x,y]})=>({id,point:[x/rx,y/ry],radius:1})));
  for(const marker of markers){
    const [x,y]=centers.get(marker.id);
    marker.point=[x*rx,y*ry];
  }
  return markers;
}
function renderCampfires(){
  const root=$('#campfires');root.replaceChildren();
  // Fixed map units: both position and size follow the map's zoom and pan.
  const size=mapLayer.width*16/1400;
  for(const {id,point:[x,y]} of mapCampfires(dungeon,mapLayer)){
    const g=svg('g',{'data-campfire':id,transform:`translate(${x} ${y})`,role:'img','aria-label':'Campfire','pointer-events':'none'});
    g.append(svg('title',{},'Campfire'),svg('image',{href:'images/pois/bonfire.avif',x:-size/2,y:-size/2,width:size,height:size}));root.append(g);
  }
}
function routeArrowhead(x,y,angle,size,existing){
  const head=existing??svg('path',{class:'route-arrowhead',d:'M0 0 L-14 -6 L-10 0 L-14 6 Z','pointer-events':'none'});
  head.setAttribute('transform',`translate(${x} ${y}) rotate(${angle*180/Math.PI}) scale(${size/14})`);
  return head;
}
function drawWarpstoneArrows(root,ends,actions,unit,obstacles,stones,labelObstacles){
  const [{point:[ax,ay],size},{point:[bx,by]}]=ends;
  const length=Math.hypot(bx-ax,by-ay)/unit;
  if(!length)return;
  // Lay out paths in screen pixels along A → B, reversing only the direction
  // of individual arrows. Each trip keeps its own lane, even on a return.
  const angle=Math.atan2(by-ay,bx-ax),cos=Math.cos(angle),sin=Math.sin(angle);
  const group=svg('g',{class:'warpstone-arrows','pointer-events':'none',transform:`translate(${ax} ${ay}) rotate(${angle*180/Math.PI}) scale(${unit})`});
  const project=({point:[x,y],radius})=>({
    x:((x-ax)*cos+(y-ay)*sin)/unit,y:((y-ay)*cos-(x-ax)*sin)/unit,r:radius/unit
  });
  // Half-width of a highlighted entrance perpendicular to this route.
  const gateRadius=Math.hypot(12*sin,17*cos)*size;
  const gates=stones.filter(s=>s.number!==ends[0].number).map(s=>project({point:s.point,radius:gateRadius}));
  const markers=obstacles.map(project);
  markers.push(...gates);
  const gap=Math.min(16,Math.min(64,length*.35)/Math.max(1,actions.length-1));
  const padding=Math.min(length*.28,18*size/unit+9);
  const span=length-2*padding,head=Math.min(14,span*.48);
  for(const [i,action] of actions.entries()){
    const lane=(i-(actions.length-1)/2)*gap*(action.end?-1:1);
    const tip=warpstoneArrowTip(markers,{length,padding,exitPadding:17*size/unit+3,head,y:lane*.75,reverse:action.end});
    const path=warpstoneArrowPath(gates,{length,padding,head,lane,reverse:action.end,tip});
    const {start,sy,mid,cy,base,ey}=path;
    const toMap=action.end
      ?(x,y)=>[bx-(x*cos-y*sin)*unit,by-(x*sin+y*cos)*unit]
      :(x,y)=>[ax+(x*cos-y*sin)*unit,ay+(x*sin+y*cos)*unit];
    addWarpstoneLabelObstacles(labelObstacles,path,head,toMap,unit);
    const arrow=svg('g',{class:'warpstone-route-arrow','data-action-id':action.id,color:colorAtPull(action.at),
      transform:action.end?`translate(${length} 0) rotate(180)`:''});
    const shaft={d:`M ${start} ${sy} Q ${mid} ${cy} ${base} ${ey}`,fill:'none','stroke-dasharray':'7 6','stroke-linecap':'round'};
    arrow.append(svg('path',{...shaft,class:'route-arrow-shadow'}),
      svg('path',{...shaft,class:'warpstone-shaft',stroke:'currentColor','stroke-width':3}),
      routeArrowhead(tip,ey,path.angle,head));
    group.append(arrow);
  }
  // Keep the numbers readable where an arrow crosses a different pair.
  root.prepend(group);
}
function renderWarpstones(stones,unit,obstacles,labelObstacles){
  const root=$('#warpstone-markers');root.replaceChildren();
  if(!stones.length)return;
  const passages=routeArrows.checked?Map.groupBy(routeActions(route).filter(a=>a.kind==='warpstone'),a=>a.pair):new Map();
  for(const [number,ends] of Map.groupBy(stones,stone=>stone.number)){
    const color=ends[0].color;
    const pair=svg('g',{class:'warpstone-pair','data-color':color,'pointer-events':'none'});
    // Both ends share a soft halo without blurring the map on every pan.
    const glow=svg('radialGradient',{id:'warpstone-glow-'+number});
    for(const [offset,opacity] of [[.5,.9],[.7,.48],[.84,.14],[1,0]]){
      glow.append(svg('stop',{offset,'stop-color':'currentColor','stop-opacity':opacity}));
    }
    pair.append(glow);
    if(ends.length===2&&passages.has(number)){
      drawWarpstoneArrows(root,ends,passages.get(number),unit,obstacles,stones,labelObstacles);
    }else if(ends.length===2){
      const [{point:[x1,y1]},{point:[x2,y2]}]=ends;
      pair.append(svg('line',{class:'warpstone-link',x1,y1,x2,y2,'vector-effect':'non-scaling-stroke'}));
    }
    for(const {point:[x,y],size,end} of ends){
      const marker=svg('g',{'data-warpstone':number,'data-end':end,transform:`translate(${x} ${y}) scale(${size})`,
        role:'button',tabindex:0,'aria-disabled':String(!canEdit()),'aria-label':`Warpstone ${stoneLabel(number,end)}`});
      marker.append(
        svg('ellipse',{class:'warpstone-aura',rx:15,ry:21,fill:`url(#${glow.id})`}),
        svg('ellipse',{rx:8.5,ry:13.4,fill:'currentColor',stroke:'#090c16','stroke-width':3.4}),
        svg('ellipse',{class:'warpstone-highlight',rx:10.5,ry:15.5}),
        svg('ellipse',{class:'warpstone-rim',rx:7.5,ry:12.4,fill:'url(#warpstone-depth)',stroke:'currentColor','stroke-width':2.5}),
        svg('ellipse',{rx:7.5,ry:12.4,fill:'none',stroke:'url(#warpstone-light)','stroke-width':1.1}),
        svg('text',{'text-anchor':'middle',y:4.5,fill:'#fff','font-size':13,'font-weight':800},String(number)),
        svg('ellipse',{class:'warpstone-hit',rx:10,ry:14,fill:'transparent','pointer-events':'all'})
      );
      pair.append(marker);
    }
    root.append(pair);
  }
}
function renderMapStart(metrics){
  const root=$('#map-start');root.replaceChildren();startMarker=null;
  const point=mapStart(dungeon,mapLayer);if(!point)return;
  const [x,y]=point,marker=svg('g',{role:'img','aria-label':'Dungeon start'});
  marker.append(svg('title',{},'Dungeon start'),
    svg('circle',{r:14,fill:'#17231f',stroke:'#8dd7b5','stroke-width':2}),
    svg('path',{d:'M -4 8 V -8 M -4 -7 H 7 L 4 -3 L 7 1 H -4',fill:'none',stroke:'#c8f7df','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'}),
    svg('text',{x:0,y:28,'text-anchor':'middle','font-family':'Segoe UI,sans-serif','font-size':11,'font-weight':800,'letter-spacing':1,fill:'#e3fff0',stroke:'#12231b','stroke-width':3,'stroke-linejoin':'round','paint-order':'stroke'},'START'));
  root.append(marker);
  startMarker={group:marker,x,y};resizeMapStart(metrics);
}
function resizeMapStart({unit,radius,compact}){
  if(!startMarker)return;
  // On small maps cap the flag at 10px or half a boss, whichever is smaller.
  const size=(1-compact)*unit+compact*Math.min(10*unit,radius*1.5)/14;
  const {group,x,y}=startMarker;
  group.setAttribute('transform',`translate(${x} ${y}) scale(${size})`);
}
function resizeMapMarkers(){
  markerScaleFrame=null;
  if(!renderedMarkerRadius)return;
  const metrics=mapMarkerMetrics(),{unit,radius}=metrics;
  resizeMapStart(metrics);
  const factor=radius/renderedMarkerRadius;
  if(factor===markerScaleFactor)return;
  markerScaleFactor=factor;
  // Portraits scale around their map points. Pull labels keep the same
  // pixel size and offset from the pull center as in the full layout.
  for(const {group,x,y,label} of markerScaleTargets){
    const ratio=label?unit/label.lastUnit:factor;
    if(label)label.preview=[x+(label.last[0]-x)*ratio,y+(label.last[1]-y)*ratio];
    group.setAttribute('transform',`matrix(${ratio} 0 0 ${ratio} ${x*(1-ratio)} ${y*(1-ratio)})`);
  }
}
function updateMarkerGeometry(cached,x,y,r,unit){
  const {group,circles,images,badges}=cached;
  group.removeAttribute('transform');
  const moved=cached.x!==x||cached.y!==y;
  cached.x=x;cached.y=y;
  for(const {node,offset} of circles){
    if(moved){node.setAttribute('cx',x);node.setAttribute('cy',y);}
    node.setAttribute('r',r+offset*unit);
  }
  for(const image of images){
    image.setAttribute('x',x-r);image.setAttribute('y',y-r);image.setAttribute('width',r*2);image.setAttribute('height',r*2);
  }
  // Focus rings can be added/removed independently between map renders.
  for(const node of group.querySelectorAll('.mob-focus-ring,.log-choice-ring')){
    node.setAttribute('cx',x);node.setAttribute('cy',y);node.setAttribute('r',r+(node.classList.contains('mob-focus-ring')?7:6)*unit);
  }
  for(const {group:badge,circle,image,text,side} of badges){
    const bx=x+side*r*.85,by=y-r*.9,br=7*unit;
    badge.removeAttribute('transform');
    if(circle){circle.setAttribute('cx',bx);circle.setAttribute('cy',by);circle.setAttribute('r',br+2*unit);}
    if(image){image.setAttribute('x',bx-br);image.setAttribute('y',by-br);image.setAttribute('width',br*2);image.setAttribute('height',br*2);}
    if(text){text.setAttribute('x',bx);text.setAttribute('y',by);text.setAttribute('font-size',9*unit);}
    markerScaleTargets.push({group:badge,x,y});
  }
  markerScaleTargets.push({group,x,y});
}
function renderMap({zoomOnly=false,pullsOnly=false}={}){
  if(!mapLayer||!view)return;
  $('#enemy-menu').hidden=true;$('#tooltip').hidden=true;
  // Read the viewport before changing the viewBox so a wheel tick doesn't
  // force layout of the old SVG geometry at the new zoom.
  const metrics=mapRenderDeferred?null:mapMarkerMetrics();
  $('#map').setAttribute('viewBox',`${view.x} ${view.y} ${view.w} ${view.h}`);
  // Resize at most once per frame during a pinch; collision avoidance waits
  // until the gesture ends so marker centers never shuffle under fingers.
  if(mapRenderDeferred){
    if(markerScaleFrame==null)markerScaleFrame=requestAnimationFrame(resizeMapMarkers);
    cursorUI?.refresh();return;
  }
  cancelAnimationFrame(markerScaleFrame);markerScaleFrame=null;
  const {unit,radius,compact,padding}=metrics;
  const showIcons=$('#show-mob-icons').checked,owners=assigned();
  pullsOnly=pullsOnly&&!logPreview&&markerScaleFactor===1;
  renderedMarkerRadius=radius;markerScaleFactor=1;markerScaleTargets=[];
  // Lay out every placement, even when filtered, so selection and search do not
  // make neighbors jump. Recompute from source points at the current zoom.
  const layoutMarkers=currentPositions().map(p=>{
    const r=radius*enemyMarkerScale(enemies.get(p.id));
    return {id:p.placementId,point:markerAnchor(p,mapLayer)||coordinates(p),radius:r,maxDisplacement:Math.max(40*unit,r*2)};
  });
  const warpstones=mapWarpstones(unit);
  layoutMarkers.push(...warpstones);
  const layoutKey=JSON.stringify([unit,compact,layoutMarkers]);
  if(layoutKey!==enemyMarkerLayoutKey){
    pullsOnly=false;
    enemyMarkerCenters=separateMarkerCenters(layoutMarkers,compact*unit,.25*(1-compact),{tolerance:.02*unit});enemyMarkerLayoutKey=layoutKey;
  }
  const visible=visiblePositions(),sorted=[...visible].sort((a,b)=>Number(enemies.get(a.id)?.isBoss)-Number(enemies.get(b.id)?.isBoss));
  // "Hide unselected" can change the visible set even on a single click.
  const reuseMarkers=(zoomOnly||pullsOnly)&&sorted.length===markerGeometry.size&&sorted.every(p=>markerGeometry.has(p.placementId));
  zoomOnly=zoomOnly&&reuseMarkers;
  if(zoomOnly)resizeMapStart(metrics);
  else{renderMapStart(metrics);renderBloodTowers();}
  if(!zoomOnly)renderCampfires();
  const labelObstacles=[],labels=[];
  const discs=owners.size||warpstones.length?visible.map(p=>({point:markerCoordinates(p),radius:radius*enemyMarkerScale(enemies.get(p.id))})):[];
  if(!zoomOnly||warpstones.length)renderWarpstones(warpstones,unit,discs,labelObstacles);
  let trailRoot=$('#log-movement');
  if(!trailRoot){trailRoot=svg('g',{id:'log-movement','pointer-events':'none','aria-label':'Approximate party movement'});$('#markers').before(trailRoot);}
  if(!zoomOnly)trailRoot.replaceChildren();
  if(!zoomOnly&&logPreview?.movementVisible){
    for(const line of movementTrailLines(logPreview.movementTrail,logPreview.reviewState,mapLayer,dungeon,data.heroes)){
      const attrs={points:line.points.map(p=>p.join(',')).join(' '),fill:'none',opacity:line.inCombat?.65:1,
        'stroke-dasharray':line.estimated?'2 8':'8 5','stroke-linecap':'round','stroke-linejoin':'round','vector-effect':'non-scaling-stroke'};
      trailRoot.append(svg('polyline',{...attrs,stroke:'#10171b','stroke-width':line.inCombat?4:5}),svg('polyline',{...attrs,stroke:line.color,'stroke-width':line.inCombat?2:3}));

    }
  }
  const markerRoot=$('#markers');
  markerRoot.style.setProperty('--marker-stroke-scale',metrics.strokeScale);
  if(!reuseMarkers){markerRoot.replaceChildren();$('#patrols').replaceChildren();$('#status-badges').replaceChildren();markerGeometry=new Map();}
  $('#pack-labels').replaceChildren();$('#pack-efficiency').replaceChildren();$('#pack-health').replaceChildren();
  $('#pull-outlines').replaceChildren();$('#pull-labels').replaceChildren();
  const pullShadowTimeline=route.shadow?shadowTimeline(route,dungeon,enemies):[];
  for(const [i,pull] of route.pulls.entries()){
    const members=visible.filter(p=>owners.get(p.placementId)?.pull.id===pull.id);if(!members.length)continue;
    const points=members.map(markerCoordinates),largest=radius*Math.max(...members.map(p=>enemyMarkerScale(enemies.get(p.id))));
    const hull=pullOutline(points,largest+padding),selected=pull.id===activePull;
    const g=svg('g',{'data-pull-outline':pull.id,'pointer-events':'none'});
    g.append(svg('polygon',{points:hull.map(p=>p.join(',')).join(' '),fill:pull.color,'fill-opacity':selected?.28:.2,stroke:pull.color,'stroke-width':selected?3.5:2.5,'stroke-linejoin':'round','vector-effect':'non-scaling-stroke'}));
    $('#pull-outlines').append(g);
    labels.push({pull,area:pullLabelArea(hull),number:i+1,spawns:pullShadowTimeline[i]?.spawns});
  }
  const visiblePacks=new Set(visible.map(p=>p.packId));
  if(!reuseMarkers)for(const {packId,points} of mapPatrols(currentPositions().filter(p=>visiblePacks.has(p.packId)),mapLayer)){
    $('#patrols').append(svg('polyline',{'data-pack':packId,class:'patrol-path',points:points.map(xy=>xy.join(',')).join(' '),fill:'none',stroke:'#ded8cc','stroke-width':1.8,'stroke-dasharray':'5 4','vector-effect':'non-scaling-stroke',opacity:.65}));
  }
  for(const p of sorted){
    const enemy=enemies.get(p.id),own=owners.get(p.placementId),chicken=!enemy?.isBoss&&(route.excluded.includes(p.placementId)||logPreview&&logChickenPreview.has(p.placementId)),[x,y]=markerCoordinates(p),r=radius*enemyMarkerScale(enemy);
    const cached=reuseMarkers&&markerGeometry.get(p.placementId);
    if(zoomOnly){updateMarkerGeometry(cached,x,y,r,unit);continue;}
    if(cached&&cached.pullColor===own?.pull.color){
      for(const {group} of cached.badges)markerScaleTargets.push({group,x,y});
      markerScaleTargets.push({group:cached.group,x,y});
      continue;
    }
    const badges=[];
    const portrait=chicken?chickenIcon:showIcons&&availableImage(enemy),hasPortrait=portrait&&!failedMobImages.has(portrait);
    const empowered=isEmpowered(p);
    const color=own?.pull.color||(enemy?.isBoss?'#df858c':'#879eab');
    const group=svg('g',{'data-placement':p.placementId,role:'button',tabindex:0,'aria-label':`${placementName(p,enemy)}, ${p.modifier?enemies.get(p.id).name:'G'+packNumbers.get(p.packId)}, ${fmt(pointScore(p))} points`,opacity:matchesSearch(p)?1:.14});
    if(empowered){
      group.setAttribute('aria-label',group.getAttribute('aria-label')+', Empowered');
      group.append(svg('circle',{cx:x,cy:y,r:r+unit*3,fill:'none',stroke:'#171006','stroke-width':6,'vector-effect':'non-scaling-stroke'}),svg('circle',{cx:x,cy:y,r:r+unit*3,fill:'none',stroke:'#ffbb25','stroke-width':3,'vector-effect':'non-scaling-stroke'}));
    }
    if(chicken)group.setAttribute('aria-label',group.getAttribute('aria-label')+', Chicken');
    if(route.priorityTargets.includes(p.placementId)){
      group.setAttribute('aria-label',group.getAttribute('aria-label')+', Priority target');
      group.append(svg('circle',{cx:x,cy:y,r:r+unit*(empowered?7:4),class:'priority-target-ring','pointer-events':'none'}));
    }
    const illusion=!chicken&&isIllusionTarget(route,p.placementId);
    const candidate=!chicken&&p.illusionOnly&&!illusionTier(dungeon.id,route.difficulty);
    if(illusion)group.setAttribute('aria-label',group.getAttribute('aria-label')+", Beguiler's Presence");
    if(candidate)group.setAttribute('aria-label',group.getAttribute('aria-label')+', Possible Beguiler target');
    for(const status of [
      empowered&&{kind:'empowered',name:'Empowered',icon:empoweredIcon,side:-1,color:'#ffbb25',background:'#1a1005'},
      p.sleeping&&{kind:'sleeping',name:'Sleeping',side:1,color:'#d6d0ff',symbol:'Z'},
      illusion&&{kind:'illusion',name:affixNames.illusions,side:p.sleeping?0:1,color:'#dbabff',symbol:'◆'},
      candidate&&{kind:'illusion-candidate',name:'Possible Beguiler target',side:p.sleeping?0:1,color:'#dbabff',symbol:'◇'}
    ].filter(Boolean)){
      const bx=x+status.side*r*.85,by=y-r*.9,br=7*unit;
      const badge=svg('g',{['data-'+status.kind+'-badge']:p.placementId,'data-placement':p.placementId,opacity:matchesSearch(p)?1:.14,style:'cursor:pointer'});
      badge.append(svg('title',{},`${enemy.name} · ${status.name}`));
      if(status.icon)badge.append(svg('circle',{cx:bx,cy:by,r:br+2*unit,fill:status.background,stroke:status.color,'stroke-width':2,'vector-effect':'non-scaling-stroke'}),svg('image',{href:status.icon,x:bx-br,y:by-br,width:br*2,height:br*2,'clip-path':'url(#mob-portrait-clip)',preserveAspectRatio:'xMidYMid slice','pointer-events':'none'}));
      else badge.append(svg('text',{x:bx,y:by,'text-anchor':'middle','dominant-baseline':'central','font-size':9*unit,'font-weight':800,fill:status.color,stroke:'#25213c','stroke-width':2.5,'paint-order':'stroke','stroke-linejoin':'round','vector-effect':'non-scaling-stroke'},status.symbol));
      $('#status-badges').append(badge);
      badges.push({group:badge,circle:badge.querySelector('circle'),image:badge.querySelector('image'),text:badge.querySelector('text'),side:status.side});
      markerScaleTargets.push({group:badge,x,y});
    }
    group.append(svg('circle',{cx:x,cy:y,r:r+unit*(enemy?.isBoss?2:.75),fill:enemy?.isBoss?'#10161bcc':'#10161b99'}));
    group.append(svg('circle',{cx:x,cy:y,r,fill:own?color:'#263640'}));
    if(hasPortrait){
      const image=svg('image',{href:portrait,x:x-r,y:y-r,width:r*2,height:r*2,preserveAspectRatio:'xMidYMid slice','clip-path':'url(#mob-portrait-clip)','pointer-events':'none'});
      image.addEventListener('error',()=>{failedMobImages.add(portrait);renderMap();},{once:true});
      group.append(image);
      if(own)group.append(svg('circle',{cx:x,cy:y,r,fill:color,'fill-opacity':.18,'pointer-events':'none',class:'mob-pull-tint'}));
    }
    if(own)group.append(svg('circle',{cx:x,cy:y,r,fill:'none',class:'assigned-ring-outline','pointer-events':'none'}));
    group.append(svg('circle',{cx:x,cy:y,r,fill:'none',stroke:chicken?'#ffcd70':color,class:'mob-ring'+(enemy?.isBoss?' boss-ring':'')+(own?' assigned-ring':'')+(chicken?' chicken-ring':'')}));
    appendEnemyFocus(group,unit);
    if(cached){
      cached.group.replaceWith(group);
      for(const badge of cached.badges)badge.group.remove();
    }else markerRoot.append(group);
    markerGeometry.set(p.placementId,{group,badges,x,y,pullColor:own?.pull.color,
      circles:[...group.querySelectorAll('circle:not(.mob-focus-ring)')].map(node=>({node,offset:(Number(node.getAttribute('r'))-r)/unit})),
      images:[...group.querySelectorAll('image')]});
    markerScaleTargets.push({group,x,y});
  }
  if(!zoomOnly)setHoveredPack(hoveredPack);
  renderModifierHighlight();
  if(!zoomOnly)for(const group of $$('#markers > g'))if(logHighlights.has(group.dataset.placement)){
    const ring=group.querySelector('.mob-ring');if(!ring)continue;
    group.style.opacity='1';group.append(svg('circle',{cx:ring.getAttribute('cx'),cy:ring.getAttribute('cy'),r:Number(ring.getAttribute('r'))+6*scale(),class:'log-choice-ring','pointer-events':'none'}));
  }
  if($('#show-pack-efficiency').checked){
    const packs=new Map(),efficiency=dungeonPackEfficiencies(dungeon,enemies,route);
    for(const p of visible){
      if(!matchesSearch(p))continue;
      if(!packs.has(p.packId))packs.set(p.packId,[]);
      packs.get(p.packId).push(p);
    }
    for(const [id,ps] of packs){
      // Search and floor visibility affect placement, never the pack's value.
      const value=efficiency.values.get(id);
      if(value==null)continue;
      const points=ps.map(markerCoordinates),x=points.reduce((sum,p)=>sum+p[0],0)/points.length;
      const y=Math.max(...points.map((p,i)=>p[1]+radius*enemyMarkerScale(enemies.get(ps[i].id))))+11*unit;
      const label=value.toFixed(2),width=(label.length*6.2+6)*unit;
      const badge=svg('g',{'data-pack-efficiency':id,'aria-label':`Pack efficiency ${label}`});
      badge.append(svg('rect',{x:x-width/2,y:y-8*unit,width,height:16*unit,rx:2*unit,fill:packEfficiencyColor(value,efficiency.range)}),svg('text',{x,y,'text-anchor':'middle','dominant-baseline':'central','font-size':11*unit,'font-family':'Segoe UI,sans-serif','font-weight':700,fill:'#fff'},label));
      $('#pack-efficiency').append(badge);
    }
  }
  if(showMapHealth()){
    const packs=new Map();
    for(const p of visible){if(!matchesSearch(p))continue;if(!packs.has(p.packId))packs.set(p.packId,[]);packs.get(p.packId).push(p);}
    const healthLabels=[],ordered=[...packs].sort((a,b)=>Number(b[1].some(p=>owners.has(p.placementId)))-Number(a[1].some(p=>owners.has(p.placementId))));
    for(const [id,members] of ordered){
      const points=members.map(markerCoordinates),x=points.reduce((sum,p)=>sum+p[0],0)/points.length;
      const y=Math.max(...points.map((p,i)=>p[1]+radius*enemyMarkerScale(enemies.get(members[i].id))))+($('#show-pack-efficiency').checked?29:12)*unit;
      const allMembers=[...positions.values()].filter(p=>p.packId===id),label='♥ '+formatHealth(positionsHealth(allMembers,enemies,route));
      const width=(label.length*6+8)*unit,box={x:x-width/2,y:y-11*unit,w:width,h:17*unit};
      if(healthLabels.some(r=>box.x<r.x+r.w&&box.x+box.w>r.x&&box.y<r.y+r.h&&box.y+box.h>r.y))continue;
      healthLabels.push(box);
      $('#pack-health').append(svg('text',{x,y,'data-pack-health':id,'text-anchor':'middle','font-size':10*unit,'font-family':'Segoe UI,sans-serif',fill:'#ffc1cb',stroke:'#0a1119','stroke-width':3*unit,'paint-order':'stroke','stroke-linejoin':'round'},label));
    }
  }
  if($('#show-packs').checked){
    const packs=new Map();for(const p of visible){if(!matchesSearch(p))continue;if(!packs.has(p.packId))packs.set(p.packId,[]);packs.get(p.packId).push(p);}
    const placedLabels=[];
    const orderedPacks=[...packs].sort((a,b)=>Number(b[1].some(p=>owners.get(p.placementId)?.pull.id===activePull))-Number(a[1].some(p=>owners.get(p.placementId)?.pull.id===activePull)));
    for(const [id,ps]of orderedPacks){
      // Keep room for status badges without moving the label when a status changes.
      const points=ps.map(markerCoordinates),x=points.reduce((s,p)=>s+p[0],0)/ps.length,y=Math.min(...points.map((p,i)=>p[1]-radius*enemyMarkerScale(enemies.get(ps[i].id))))-30*unit;
      const score=ps.reduce((s,p)=>s+(pointScore(p)||0),0);
      const label=pct(score/dungeon.requiredScore*100);
      const width=label.length*5.7*unit,box={x:x-width/2,y:y-11*unit,w:width,h:15*unit};
      if(placedLabels.some(r=>box.x<r.x+r.w&&box.x+box.w>r.x&&box.y<r.y+r.h&&box.y+box.h>r.y))continue;
      placedLabels.push(box);
      $('#pack-labels').append(svg('text',{x,y,'text-anchor':'middle','font-size':10*unit,'font-family':'Segoe UI,sans-serif',fill:'#e6e4dc',stroke:'#0a1119','stroke-width':3*unit,'paint-order':'stroke','stroke-linejoin':'round'},label));
    }
  }
  const drawings=$('#drawings');
  drawings.classList.toggle('editable',canEdit()&&tool!=='split');
  drawings.replaceChildren();
  const shrouds=new Map();
  if(routeArrows.checked)for(const [index,action] of routeActions(route).entries()){
    if(action.kind==='shroud')shrouds.set(action.id,index);
  }
  for(const d of [...route.drawings,...route.markers.map(markerAnnotation)]){
    const projected=drawingOnMap(drag?.edit?.id===d.id?drag.edit:d,mapLayer,dungeon);
    if(projected)drawAnnotation(projected,drawings,unit,warpstones,shrouds.get(d.id),labelObstacles);
  }
  if(labels.length)renderPullLabels(labels,unit,discs,warpstones,labelObstacles);
  else pullLabelAnchors.clear();
  highlightAction($('#pulls .route-action:hover, #pulls .route-action:focus-visible'));
  renderDraft();cursorUI?.refresh();
}
function renderPullLabels(labels,unit,discs,warpstones,obstacles){
  const radius=(pullLabelRadius-1)*unit,clearance=(pullLabelRadius+2)*unit;
  for(const {point:[x1,y1],radius:r} of discs)obstacles.push({x1,y1,r:r+3*unit+clearance});
  for(const {point:[x1,y1],size} of warpstones)obstacles.push({x1,y1,r:12*size+clearance,ry:17*size+clearance});
  if(startMarker)obstacles.push({x1:startMarker.x,y1:startMarker.y,r:29*unit});
  for(const {point:[x1,y1]} of mapCampfires(dungeon,mapLayer))obstacles.push({x1,y1,r:mapLayer.width*8/1400+14*unit});
  const areas=labels.map(label=>label.area),nextAnchors=new Map();
  for(const {pull,area,number,spawns} of labels){
    const badge=spawns?[18*unit,-9*unit]:null;
    // Keep the offset from the center in screen pixels. As the contour
    // expands, a number on its rim can slide inside on the same side.
    const saved=pullLabelAnchors.get(pull.id),{cx,cy}=area;
    const reuse=saved&&saved.spawns===spawns&&
      saved.ids.length===pull.enemies.length&&saved.ids.every((id,i)=>id===pull.enemies[i]);
    const anchor=reuse?[cx+saved.home.dx*unit,cy+saved.home.dy*unit]:null;
    const previous=reuse?saved.last:null;
    const zoomStep=reuse?Math.abs(saved.lastUnit/unit-1):0;
    const [x,y]=pullLabelPosition(area,{unit,obstacles,badge,view,areas,anchor,previous,zoomStep});
    // A pull edited while zoomed in reaches its first overview gradually.
    // Carry the current spot out with it instead of searching on every tick.
    const home=reuse&&unit<=saved.home.unit*1.000001?saved.home:
      {unit,dx:(x-cx)/unit,dy:(y-cy)/unit};
    const state={home,spawns,ids:pull.enemies,last:[x,y],lastUnit:unit};
    nextAnchors.set(pull.id,state);
    obstacles.push({x1:x,y1:y,r:pullLabelRadius*unit+clearance});
    const label=svg('g',{'data-pull-label':pull.id});
    // In a packed overview the only open spot can be outside the ring.
    // Join the number to its own contour, under the circle.
    const dx=x-cx,dy=y-cy,t=area.ray(dx,dy);
    if(t<1&&(1-t)*Math.hypot(dx,dy)>radius){
      label.append(svg('line',{x1:cx+dx*t,y1:cy+dy*t,x2:x,y2:y,stroke:pull.color,'stroke-width':2.5,'vector-effect':'non-scaling-stroke'}));
    }
    label.append(svg('circle',{cx:x,cy:y,r:radius,fill:pull.color,stroke:'#111820','stroke-width':2,'vector-effect':'non-scaling-stroke'}),svg('text',{x,y,'text-anchor':'middle','dominant-baseline':'central','font-size':12*unit,'font-weight':700,fill:'#fff'},number));
    if(badge){
      const iconX=x+badge[0],iconY=y+badge[1],iconRadius=11*.9*unit;
      obstacles.push({x1:iconX,y1:iconY,r:25*unit});
      const icon=svg('image',{href:'images/modifiers/shadow-lord.avif',x:iconX-iconRadius,y:iconY-iconRadius,width:iconRadius*2,height:iconRadius*2,'clip-path':'url(#mob-portrait-clip)','aria-label':`Shadow Lord ×${spawns}`});
      icon.append(svg('title',{},`Shadow Lord ×${spawns}`));label.append(svg('circle',{cx:iconX,cy:iconY,r:iconRadius,fill:'#111820',stroke:'#111820','stroke-width':2,'vector-effect':'non-scaling-stroke'}),icon);
    }
    markerScaleTargets.push({group:label,x:cx,y:cy,label:state});
    $('#pull-labels').append(label);
    // The full collision pass runs once after a pinch. Ease from the live
    // preview to its corrected position without measuring the SVG again.
    if(reuse&&saved.preview&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const [px,py]=saved.preview;
      label.animate([{transform:`translate(${px-x}px,${py-y}px)`},{transform:'none'}],
        {duration:160,easing:'ease-out'});
    }
  }
  pullLabelAnchors=nextAnchors;
}
function positionRelicIcon(endpoint,x,y,unit){
  const frame=endpoint.querySelector('.relic-frame'),image=endpoint.querySelector('image');
  frame.setAttribute('cx',x);frame.setAttribute('cy',y);
  image.setAttribute('x',x-13*unit);image.setAttribute('y',y-13*unit);
}
function shroudGuide(index){
  const actions=routeActions(route),current=actions[index],at=current?.at??actionGap(route,activePull);
  const color=colorAtPull(at),next=current&&actions[index+1];
  // Only an entrance immediately after this Shroud takes precedence. An
  // intervening pull changes the gap, even if the next action is a Warpstone.
  if(next?.kind==='warpstone'&&next.at===at&&activeDifficultyModifiers(route).includes('warpstones')){
    const stone=dungeon.warpstones[next.pair-1][next.end];
    return {color,targets:onMap(stone,mapLayer)?[coordinates(stone)]:[]};
  }
  const members=route.pulls[at]?.enemies??[];
  return {color,targets:members.map(id=>positions.get(id)).filter(p=>p&&onMap(p,mapLayer)).map(coordinates)};
}
function positionShroudPath(group,handles,end,unit){
  // The destination is chosen in map space. Use the visible handles here,
  // since they can shift away from Warpstones as the map zooms.
  const head=group.querySelector('.route-arrowhead');
  let base;
  if(end!==null){
    const [x,y]=handles[end],[sx,sy]=handles[1-end];
    const dx=x-sx,dy=y-sy,length=Math.hypot(dx,dy);
    const radius=15*unit,inset=radius+unit;
    const size=Math.min(14*unit,length-radius-inset);
    if(size>=7*unit){
      const back=distance=>[x-dx*distance/length,y-dy*distance/length];
      const tip=routeArrowhead(...back(inset),Math.atan2(dy,dx),size,head);
      if(!head)group.append(tip);
      base=back(inset+size*.65);
    }
  }
  if(!base)head?.remove();
  // Start the dash pattern under the arrowhead, never past its point.
  const shaft=base?[base,handles[1-end]]:handles;
  const coords=shaft.map(p=>p.join(',')).join(' ');
  for(const line of group.querySelectorAll('polyline'))line.setAttribute('points',coords);
}
function previewDrawingDrag(drawing){
  if(!relicIcons[drawing.kind])return renderMap();
  const group=drawingGroup(drawing.id),projected=drawingOnMap(drawing,mapLayer,dungeon);
  if(!group||!projected)return renderMap();
  // Keep the captured icons and their white frames mounted while moving.
  group.classList.add('editing');
  const {points}=projected,unit=scale();
  const handles=drawing.kind==='invis'?shroudHandles(points,mapWarpstones(unit),unit):points;
  const path=group.querySelector('.shroud-path');
  if(path){
    const index=routeActions(route).findIndex(a=>a.id===drawing.id);
    positionShroudPath(path,handles,shroudDestination(points,shroudGuide(index).targets),unit);
  }else for(const line of group.querySelectorAll('polyline'))line.setAttribute('points',handles.map(p=>p.join(',')).join(' '));
  for(const handle of group.querySelectorAll('[data-endpoint]')){
    const [x,y]=handles[handle.dataset.endpoint];
    positionRelicIcon(handle,x,y,unit);
  }
}
function drawAnnotation(d,root,unit,warpstones,shroudIndex,labelObstacles){
  const color=relicColors[d.kind]||d.color;
  const isDraft=d.id==='draft',width=d.kind==='line'?(d.width||3):3;
  const g=svg('g',{'data-drawing':d.id,class:`annotation${drag?.edit?.id===d.id?' editing':''}`,...(!isDraft?{tabindex:0,role:'group','aria-label':d.kind==='line'?'Arrow':d.kind==='note'?'Note: '+d.text:d.kind==='invis'?'Shroud':d.kind}:{'pointer-events':'none'})});
  if(['marker','note'].includes(d.kind)){
    if(!isDraft){g.setAttribute('data-endpoint','0');g.classList.add('annotation-handle');}
    const icon=markerIcon(d),symbol=markerSymbol(icon),number=numberedAnnotations(route).findIndex(item=>item.id===d.id)+1;
    const [x,y]=d.points[0],radius=Math.max(12,5+String(number).length*3)*unit;
    labelObstacles?.push({x1:x,y1:y,r:radius+16*unit});
    g.append(svg('circle',{cx:x,cy:y,r:radius+unit,fill:'none',stroke:'#ffffff','stroke-opacity':.65,'stroke-width':1,'vector-effect':'non-scaling-stroke'}),svg('circle',{cx:x,cy:y,r:radius,fill:color==='#000000'?'#e4e7ea':'#11171b',stroke:color,'stroke-width':2,'vector-effect':'non-scaling-stroke'}));
    if(symbol?.path)g.append(svg('path',{d:symbol.path,transform:`translate(${x-8*unit} ${y-8*unit}) scale(${16*unit/24})`,fill:symbol.stroke?'none':color,'fill-rule':symbol.fillRule||'nonzero',...(symbol.stroke?{stroke:color,'stroke-width':2.5,'stroke-linecap':'round','stroke-linejoin':'round'}:{})}));
    else g.append(svg('text',{x,y:y+4*unit,'text-anchor':'middle','font-size':12*unit,'font-weight':700,fill:color},icon==='number'?number:legacyMarkerGlyph(icon)));
    const text=d.text||d.label||'';if(text.trim())g.append(svg('title',{},text));
  }else{
    const handles=d.kind==='invis'&&!isDraft?shroudHandles(d.points,warpstones,unit):d.points;
    if(labelObstacles&&relicIcons[d.kind]){
      for(const [x1,y1] of handles)labelObstacles.push({x1,y1,r:29*unit});
      const [[x1,y1],[x2,y2]]=handles;
      labelObstacles.push({x1,y1,x2,y2,r:18*unit,length:Math.hypot(x2-x1,y2-y1)});
    }
    const points=handles.map(p=>p.join(',')).join(' ');
    let arrowhead='none';
    if(d.kind==='line'&&d.points.length>=2){
      // Explicit fill also works in Safari versions without context-stroke.
      const id=`arrowhead-${root.id}-${root.childElementCount}`,defs=svg('defs'),marker=svg('marker',{id,viewBox:'0 0 10 10',refX:10,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'});
      marker.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z',fill:color}));defs.append(marker);g.append(defs);arrowhead=`url(#${id})`;
    }
    // Invisibility paths let pointer events reach mobs underneath; their endpoint icons remain interactive.
    if(!isDraft&&d.kind!=='invis')g.append(svg('polyline',{points,fill:'none',stroke:'transparent','stroke-width':Math.max(16,width*6),'vector-effect':'non-scaling-stroke','pointer-events':'stroke','stroke-linecap':'round'}));
    const line={points,fill:'none','vector-effect':'non-scaling-stroke','stroke-linecap':'round','stroke-linejoin':'round',
      'stroke-dasharray':d.kind==='invis'?'7 6':d.kind==='portal'?'3 7':'none','marker-end':arrowhead};
    const guide=d.kind==='invis'&&routeArrows.checked?shroudGuide(shroudIndex):null;
    if(d.kind==='invis')line['pointer-events']='none';
    const strokeLine=svg('polyline',{...line,class:'annotation-line',stroke:guide?'currentColor':color,'stroke-width':width});
    if(guide){
      const path=svg('g',{class:'shroud-path',color:guide.color,'pointer-events':'none'});
      path.append(svg('polyline',{...line,class:'route-arrow-shadow'}),strokeLine);
      positionShroudPath(path,handles,shroudDestination(d.points,guide.targets),unit);
      g.append(path);
    }else g.append(strokeLine);
    if(d.kind==='line'&&!isDraft)for(const [i,[x,y]]of d.points.entries())g.append(svg('circle',{class:'arrow-handle','data-endpoint':i,cx:x,cy:y,r:6*unit,fill:color,stroke:'#fff','stroke-width':1.5,'vector-effect':'non-scaling-stroke'}));
    if(relicIcons[d.kind])for(const [i,[x,y]] of handles.entries()){
      const endpoint=svg('g',isDraft?{}:{class:'annotation-handle','data-endpoint':i});
      endpoint.append(
        svg('circle',{class:'relic-frame',r:14*unit,fill:'#1a2330',stroke:color,'stroke-width':2,'vector-effect':'non-scaling-stroke'}),
        svg('image',{href:relicIcons[d.kind],width:26*unit,height:26*unit,
          preserveAspectRatio:'xMidYMid slice','clip-path':'url(#mob-portrait-clip)','pointer-events':'none'}));
      positionRelicIcon(endpoint,x,y,unit);
      g.append(endpoint);
    }
  }
  root.append(g);
}
function splitPlan(line){
  const {radius,padding}=mapMarkerMetrics();
  const visible=currentPositions();
  return planPullSplit({pulls:route.pulls,points:new Map(visible.map(p=>[p.placementId,markerCoordinates(p)])),padding:ids=>radius*Math.max(...ids.map(id=>enemyMarkerScale(enemies.get(positions.get(id)?.id))))+padding,start:mapStart(dungeon,mapLayer),bosses:visible.filter(p=>enemies.get(p.id)?.isBoss).map(p=>p.placementId)},line);
}
function renderSplitDraft(line){
  const root=$('#draft');root.replaceChildren();
  if(line.length!==2)return;
  const plan=splitPlan(line),unit=scale();
  if(plan){
    const moved=new Set(plan.move),kept=new Set(plan.keep),color=route.pulls[plan.index].color,nextColor=colorAtPull(plan.index+1);
    const rings=new Map($$('#markers .mob-ring').map(el=>[el.parentElement.dataset.placement,Number(el.getAttribute('r'))]));
    for(const p of currentPositions())if(moved.has(p.placementId)||kept.has(p.placementId)){
      const [cx,cy]=markerCoordinates(p);
      root.append(svg('circle',{cx,cy,r:(rings.get(p.placementId)||10*unit)+4*unit,fill:'none',stroke:moved.has(p.placementId)?nextColor:color,'stroke-width':2,'vector-effect':'non-scaling-stroke'}));
    }
    root.append(svg('text',{x:line[1][0]+12*unit,y:line[1][1]-12*unit,fill:'#fff',stroke:'#111820','stroke-width':3*unit,'paint-order':'stroke','font-size':12*unit},`${plan.keep.length} / ${plan.move.length} mobs`));
  }
  root.append(svg('polyline',{class:'split-line',points:line.map(p=>p.join(',')).join(' '),fill:'none',stroke:plan?'#70d9ff':'#ffb366','stroke-width':2,'stroke-dasharray':'6 4','vector-effect':'non-scaling-stroke'}));
}
function commitSplit(line){
  draft=[];
  if(!canEdit()){renderMap();return;}
  const plan=splitPlan(line);
  if(!plan){renderMap();toast('Draw through a pull with mobs on both sides.');return;}
  const id=uid();
  // Match adding a pull at the end and moving it: colors belong to list positions.
  if(change([{type:'add-pull',id},{type:'move-pull',pullId:id,afterId:plan.pullId},{type:'assign-mobs',pullId:id,mobIds:plan.move,toggle:false}])){
    activePull=plan.pullId;setTool('select');toast(`Pull split: ${plan.keep.length} + ${plan.move.length} mobs`);
  }
}
function renderDraft(preview){const root=$('#draft');root.replaceChildren();if(tool==='split'){renderSplitDraft(drag?.split&&drag.moved?[drag.start,drag.end||drag.start]:preview&&draft.length?[draft[0],preview]:draft);return;}if(draft.length)drawAnnotation({id:'draft',mapId:mapLayer.id,kind:tool,color:tool==='line'?arrowColor:(active()?.color||pullColor(0)),width:arrowWidth,points:preview?[draft[0],preview]:draft},root,scale());}
function point(event){const p=$('#map').createSVGPoint();p.x=event.clientX;p.y=event.clientY;const v=p.matrixTransform($('#map').getScreenCTM().inverse());return[v.x,v.y];}
function commitDrag(state){if(!state.edit||!state.moved)return;change(state.edit.kind==='marker'?{type:'update-marker',markerId:state.edit.id,patch:{position:state.edit.points[0]}}:{type:'move-point',drawingId:state.edit.id,pointId:state.edit.pointIds[state.endpoint],position:state.edit.points[state.endpoint]});}
function draggedDrawingPoint(event,state){const pos=point(event).map((v,i)=>v+state.offset[i]);return drawingPointFromMap(pos,state.edit,mapLayer,dungeon);}
function zoom(factor,at,pan=[0,0]){
  const anchor=at||[view.x+view.w/2,view.y+view.h/2],bounds=$('#map').getBoundingClientRect();
  // Use actual screen scale: auto-framing can change the viewBox aspect ratio.
  // Zoom out only as far as the whole-map fit, and in up to 24 times that scale.
  const fitUnit=scale(baseView,bounds),unit=scale(view,bounds);
  factor=Math.max(fitUnit/(24*unit),Math.min(fitUnit/unit,factor));
  if(factor===1&&!pan.some(Boolean))return;
  view={x:anchor[0]+(view.x-anchor[0]+pan[0])*factor,y:anchor[1]+(view.y-anchor[1]+pan[1])*factor,w:view.w*factor,h:view.h*factor};renderMap({zoomOnly:true});
}
function setTool(value,{cancel=false}={}){
  if(value!=='line')closeArrowOptions();
  if(value!==tool||cancel){
    draft=[];if(drag?.split)drag=null;
  }
  tool=value;$$('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===tool));$('#map').style.cursor=['select'].includes(tool)?'grab':'crosshair';$$('[data-configure]').forEach(b=>b.classList.toggle('active',b.dataset.configure===tool));renderMap();
}
function choosePacks(ids,options){
  if(!canEdit())return;
  const available=effectivePositions(route,dungeon),selected=new Set(ids);
  const packs=new Set(available.filter(p=>selected.has(p.placementId)).map(p=>p.packId));
  const members=available.filter(p=>packs.has(p.packId)).map(p=>p.placementId);
  if(options?.toggle!==false&&route.pulls.some(p=>p.enemies.some(id=>members.includes(id)))){
    change({type:'assign-mobs',pullId:null,mobIds:members});
    return;
  }
  if(options?.newPull&&active()?.enemies.length&&members.length&&!route.pulls.some(p=>p.enemies.some(id=>members.includes(id)))){
    const id=uid(),current=active(),commands=[{type:'add-pull',id}];
    if(current)commands.push({type:'move-pull',pullId:id,afterId:current.id});
    commands.push({type:'assign-mobs',pullId:id,mobIds:members,toggle:false});
    if(change(commands,{selectPull:id}))$('#pulls .pull-card.selected')?.scrollIntoView({block:'nearest'});
    return;
  }
  if(members.length){const commands=[];if(!active()){activePull=uid();commands.push({type:'add-pull',id:activePull});}commands.push({type:'assign-mobs',pullId:activePull,mobIds:members,toggle:options?.toggle??true});change(commands);}
}
function chooseEnemy(id,event){if(logPreview){logImportUI.choosePlacement(id);return;}choosePacks([id],{newPull:event?.shiftKey});}
function commitDrawing(){
  if(draft.length!==2)return;
  const drawing={type:'add-drawing',id:uid(),mapId:mapLayer.id,kind:tool,color:relicColors[tool]||arrowColor,
    ...(tool==='line'?{width:arrowWidth}:{}),points:draft.map(p=>[...p])};
  draft=[];
  if(tool==='invis')addRouteAction({...drawing,at:actionGap(route,activePull)});
  else change(drawing);
}
function showDialog(title,html){cursorUI?.pause();$('#dialog-title').textContent=title;$('#dialog-content').innerHTML=html;if(!$('#dialog').open)$('#dialog').showModal();}
function showScoreInfo(){
  showDialog('Scoring',`
    <p>Kill score rounds up per enemy after modifiers. Replaced enemies and Chicken targets contribute zero.</p>
    <p>Empowered multiplies kill score by ${gameServiceRules.empoweredScoreMultiplier}. Empowered and Stone Skin add health independently, with bonus scaling capped at difficulty ${gameServiceRules.modifierDifficultyCap}. Ultimatum increases boss health. The inspector, HP totals and pack efficiency use the selected difficulty.</p>
    <p>Choosing a difficulty or variant applies its affixes. Use the map toolbar to override them. A + marks a manually enabled affix and a − marks a disabled one. Choosing another difficulty resets these overrides.</p>
    <p>With Beguiler’s Presence, filled diamonds mark four predicted targets with reduced health. Hollow diamonds mark possible targets until you choose a difficulty. Mirror Images grant zero kill score.</p>
    <p>Each pair of Greater Warpstones shares a color and number. Hover over either portal to highlight both ends. Click the entrance to add a Warpstone to the route.</p>
    <p>Shadow Lord uses cumulative kill score and rounded percentage thresholds. Ghorn and Witch contribute to orb generation. Every ${gameServiceRules.shadowOrbsPerLord} collected orbs can summon an Emissary.</p>
    <p class="muted">Orb totals assume successful pickups and spawns. Total route HP includes selected bosses and summoned Emissaries. Chicken targets use their own health and affix eligibility. Minimum group DPS divides total HP by the full dungeon timer, with no allowance for travel. Shadow Lord completion also requires defeating the summoned Emissaries.</p>`);
}
function showHelp(){showDialog('Start your route with a pull',`<div class="help-grid"><kbd>Click</kbd><span>Add an unassigned pack to the active pull, or remove an assigned pack from its current pulls.</span><kbd>Shift + Click</kbd><span>Add an unassigned pack to the active pull if it is empty; otherwise create a new pull immediately after it.</span><kbd>Right-click enemy</kbd><span>Add or remove one mob, toggle Chicken or Priority target, or choose Info for stats and abilities.</span><kbd>B / V</kbd><span>Box selection of whole packs / pack selection.</span><kbd>N</kbd><span>Create and select the next pull.</span><kbd>S</kbd><span>Split a pull: drag a line or click two points. The pull with the longest intersection is split; mobs closer to the previous pull or entrance stay first. The other part is inserted immediately after it. Preview rings show both groups; Esc cancels.</span><kbd>D · Esc</kbd><span>Draw an arrow with two clicks · cancel. Choose color and thickness beside the arrow tool. Hover an arrow and drag either endpoint.</span><kbd>Shroud</kbd><span>Draw a path with two clicks. Shrouds and Warpstones go before an empty pull or after a pull with mobs. The next pull is selected automatically and created if needed.</span><kbd>Warpstone</kbd><span>Click an entrance to add it. Click it again in the same gap to remove it.</span><kbd>Right-click drawing</kbd><span>Delete an arrow, portal or Shroud path; edit or delete a note. Hover a numbered note to read its text.</span><kbd>Scroll / F</kbd><span>Zoom / fit the map.</span><kbd>Drag</kbd><span>Pan the map. With other tools, drag using the right mouse button.</span><kbd>Ctrl + Z / Y</kbd><span>Undo / redo a change.</span></div><p>Drag pulls, Shrouds and Warpstones to reorder them. Hover over a card to highlight its path or entrance. Clicking an assigned enemy removes its whole pack from the pulls it belongs to. Routes are stored in this browser; export a route string to keep a separate copy.</p><p>The counter uses the base kill scores of selected enemies. <button id="help-score" class="text-button">Shadow Lord calculations and limitations ↗</button></p>`);$('#help-score').onclick=showScoreInfo;}
function renderInspector(id){
  const p=positions.get(id);if(!p){inspected=null;$('#inspector').hidden=true;return;}inspected=id;const e=enemies.get(p.id),score=pointScore(p),abilities=enemyAbilities(data.abilities,p.id);
  $('#inspector').innerHTML=`<button class="close-inspector" aria-label="Close enemy details">×</button><div class="enemy-profile">${availableImage(e)?'<img src="'+availableImage(e)+'" alt="">':''}<div><h2>${esc(placementName(p,e))}</h2><small>${p.modifier?enemies.get(p.id).name:'G'+packNumbers.get(p.packId)} · ${e.isBoss?'Boss':e.canBeControlled?'Can be crowd-controlled':'Immune to crowd control'}</small></div></div><div class="enemy-facts"><div><span>Kill score</span>${fmt(score)} / ${pct(score/dungeon.requiredScore*100)}${bloodSummary([p])}</div>${route.difficulty===undefined?'':`<div><span>Health · ${esc(difficultyChoice(dungeon.id,route.difficulty)?.label??'')}</span>${hp(placementHealth(p,e,route),false)}</div>`}</div>${route.modifiers.empowered.active&&route.modifiers.empowered.enemies.includes(id)?'<small class="empowered-label">Empowered</small>':''}${!route.excluded.includes(id)&&isIllusionTarget(route,id)?'<small class="illusion-label">◆ Beguiler’s Presence</small>':''}<h3>ABILITIES · ${abilities.length}</h3>${abilities.length?abilities.map(a=>`<div class="ability"><strong>${esc(a.name)}</strong>${a.description?.replace(/<[^>]*>/g,'').trim()?'<p>'+esc(a.description.replace(/<[^>]*>/g,''))+'</p>':''}<small>${a.castInterruptibility==='always'?'Interruptible':a.castInterruptibility==='sometimes'?'Interruptibility depends on phase':a.castInterruptibility==='never'?'Not interruptible':''}${a.baseCooldownSeconds?' · CD '+fmt(a.baseCooldownSeconds)+' s':''}</small></div>`).join(''):'<p class="muted">No descriptions are available in the dataset.</p>'}`;
  $('#inspector').hidden=false;$('.close-inspector').onclick=()=>{$('#inspector').hidden=true;inspected=null;};
}
function renderModifierHighlight(){
  const button=$('.modifiers button:hover')||$('.modifiers button:focus-visible');
  const kind=button?.id,mod=route.modifiers[kind];
  if(!mod||button.disabled){modifierHighlightKey='';return;}
  const ids=new Set(kind==='empowered'
    ?[...mod.enemies,...(data['modifier-placements'].dungeons[dungeon.id]?.empowered??[])]
    :mod.active?currentPositions().filter(p=>p.modifier===kind).map(p=>p.placementId):replacementMembers(dungeon,mod.packId,mod.replacedEnemies));
  const key=JSON.stringify([dungeon.id,kind,mod.active,[...ids]]);
  if(key===modifierHighlightKey)return;
  modifierHighlightKey=key;
  highlightEnemies([...ids].filter(id=>positions.has(id)&&!enemies.get(positions.get(id).id)?.isBoss));
}
function clearEnemyFocus(){
  clearTimeout(enemyFocusTimer);focusedEnemies.clear();enemyFocusUntil=0;
  $$('.mob-focus-ring').forEach(ring=>ring.remove());
}
function appendEnemyFocus(group,unit){
  if(!focusedEnemies.has(group.dataset.placement)||performance.now()>=enemyFocusUntil)return;
  const ring=group.querySelector('.mob-ring');
  group.append(svg('circle',{cx:ring.getAttribute('cx'),cy:ring.getAttribute('cy'),r:Number(ring.getAttribute('r'))+7*unit,class:'mob-focus-ring','pointer-events':'none',style:`animation-duration:${enemyFocusDuration}ms;animation-delay:${Math.min(0,enemyFocusUntil-performance.now()-enemyFocusDuration)}ms`}));
}
function highlightEnemies(ids){
  clearTimeout(enemyHoverTimer);
  clearEnemyFocus();focusedEnemies=new Set(ids);enemyFocusUntil=performance.now()+enemyFocusDuration;
  const unit=scale();
  for(const group of $$('#markers > g'))appendEnemyFocus(group,unit);
  enemyFocusTimer=setTimeout(clearEnemyFocus,enemyFocusDuration);
}
function enemiesInViewport(ps){
  const bounds=$('#map').getBoundingClientRect(),margin=12;
  const markers=new Map($$('#markers > g').map(group=>[group.dataset.placement,group]));
  return ps.every(p=>{
    const ring=markers.get(p.placementId)?.querySelector('.mob-ring');if(!ring)return false;
    const rect=ring.getBoundingClientRect();
    return rect.left>=bounds.left+margin&&rect.right<=bounds.right-margin&&rect.top>=bounds.top+margin&&rect.bottom<=bounds.bottom-margin;
  });
}
function focusEnemies(ids,{preserveZoom=false,fit=false,highlight=true}={}){
  const ps=ids.map(id=>positions.get(id)).filter(Boolean),first=ps.find(p=>p.mapPosition);
  if(!first){toast('No map coordinates are available for these enemies.');return;}
  renderMap();
  if(!fit&&enemiesInViewport(ps.filter(p=>p.mapPosition))){if(highlight)highlightEnemies(ids);return;}
  const zoomRatio={w:view.w/baseView.w,h:view.h/baseView.h};
  const views=mapViews(dungeon),useFull=views[0].sources&&(mapLayer.sources||new Set(ps.filter(p=>p.mapPosition).map(p=>p.mapImageId)).size>1);
  const fullIndex=mapLayer.sources?views.findIndex(m=>m.id===mapLayer.id&&m.path===mapLayer.path):0;
  chooseFloor(useFull?fullIndex:views.findIndex(m=>m.id===first.mapImageId));
  const points=ps.filter(p=>onMap(p,mapLayer)).map(coordinates),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
  const w=preserveZoom?baseView.w*zoomRatio.w:Math.max(mapLayer.width*.12,Math.max(...xs)-Math.min(...xs)+mapLayer.width*.05),h=preserveZoom?baseView.h*zoomRatio.h:Math.max(mapLayer.height*.16,Math.max(...ys)-Math.min(...ys)+mapLayer.height*.05);
  view={x:cx-w/2,y:cy-h/2,w,h};renderMap();
  if(!preserveZoom){
    // Layout can displace portraits from their world positions. Fit the actual
    // circles, including boss radii, rather than clipping them at the edge.
    // Expanding the frame changes screen-space marker sizes, so refine it.
    for(let attempt=0;attempt<8;attempt++){
      const {unit,radius}=mapMarkerMetrics(),bounds=ps.filter(p=>onMap(p,mapLayer)).map(p=>{
        const [x,y]=markerCoordinates(p),r=radius*enemyMarkerScale(enemies.get(p.id))+16*unit;
        return {left:x-r,right:x+r,top:y-r,bottom:y+r};
      });
      const left=Math.min(...bounds.map(b=>b.left)),right=Math.max(...bounds.map(b=>b.right));
      const top=Math.min(...bounds.map(b=>b.top)),bottom=Math.max(...bounds.map(b=>b.bottom));
      if(left>=view.x&&right<=view.x+view.w&&top>=view.y&&bottom<=view.y+view.h)break;
      const w=Math.max(view.w,right-left),h=Math.max(view.h,bottom-top);
      view={x:(left+right-w)/2,y:(top+bottom-h)/2,w,h};renderMap();
    }
  }
  if(highlight)highlightEnemies(ids);
}
function updateSaveButton(){
  const saved=bookmarkFor(route.id);
  const changed=hasRouteChanges({...route,name:$('#route-name').value.trim()||route.name},saved);
  $('#save-route').disabled=!canEdit()||!changed;
  $('#delete-route').hidden=!saved;
  $('#save-route').title=changed?'Save changes to this browser’s library':saved?'No unsaved changes':'No changes to save';
  const picker=$('#route-picker');
  picker.hidden=!canLoadRoute()||!store.saved.some(r=>r.dungeonId===dungeon.id);
  if(picker.hidden)closeRoutePicker();
}
async function saveNamed(){
  if(!canEdit())return;
  const name=$('#route-name').value.trim()||route.name;if(name!==route.name)change({type:'set-meta',patch:{name}});
  const saved=structuredClone(route);await persist();await saveToLibrary(saved);
  toast('Route saved to this browser’s library.');
}
async function removeSavedRoute(id,libraryView){
  const removed=store.saved.find(r=>r.id===id);
  if(!removed||!canEdit())return;
  await routeStorage.removeBookmark(id);
  store.saved=store.saved.filter(r=>r.id!==id);updateSaveButton();
  showDialog('Route removed from the library',`<p>${esc(removed.name)}</p><button id="restore-saved" class="primary">Restore route</button>`);
  const restore=$('#restore-saved');
  restore.onclick=run(async()=>{
    restore.disabled=true;
    try{await routeStorage.saveBookmark(removed);}finally{restore.disabled=false;}
    store.saved.push(removed);updateSaveButton();
    if(canLoadRoute())showLibrary(libraryView);else $('#dialog').close();
  });
}
function showRouteDialog(title,html){
  const notice=roomSession?'<p>Opening a route changes it for everyone in the room. Each participant can choose whether to save the previous route in their own library.</p>':'';
  showDialog(title,notice+html);
}
const libraryOrder=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
function sortedBookmarks(dungeonId){
  return store.saved.filter(r=>r.dungeonId===dungeonId).sort((a,b)=>libraryOrder.compare(a.name,b.name)||a.id.localeCompare(b.id));
}
function bookmarkLabel(r){
  return `<span class="bookmark-label"><strong>${esc(r.name)}</strong><small>${r.pulls.length} ${r.pulls.length===1?'pull':'pulls'}${r.shadow?' · Shadow Lord':''}</small></span>`;
}
function openSavedRoute(id){
  const saved=store.saved.find(r=>r.id===id);
  if(!saved||!canLoadRoute())return false;
  return selectDungeon(saved.dungeonId,{bookmarkId:saved.id});
}
function showLibrary({query='',expanded}={}){
  if(!canLoadRoute())return;
  if(!store.saved.length){
    showRouteDialog('Saved routes','<p class="empty-library">Your saved routes will appear here.<br>Click “Save” below the pull list.</p>');
    return;
  }
  showRouteDialog('Saved routes',`
    <label class="library-search">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
      <input id="library-search" type="search" aria-label="Search routes or dungeons" placeholder="Search routes or dungeons…">
    </label>
    <p id="library-error" role="alert" hidden></p>
    <div id="library-list"></div>`);
  $('#dialog-title').insertAdjacentHTML('beforeend',' <small id="library-count" role="status"></small>');
  const search=$('#library-search'),list=$('#library-list'),error=$('#library-error');
  const expandedDungeons=()=>new Set($$('.library-group[open]').map(group=>group.dataset.dungeon));
  function item(r,current){
    const action=current?'Current':'Open';
    return `<div class="library-item">${bookmarkLabel(r)}
      <div><button data-load="${esc(r.id)}" ${current?'disabled':''} aria-label="${action} ${esc(r.name)}">${action}</button>
      <button data-remove="${esc(r.id)}" aria-label="Delete saved route ${esc(r.name)}" title="Delete saved route">×</button></div></div>`;
  }
  function renderGroups(openGroups){
    const terms=search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const current=roomSession&&bookmarkFor(route.id);
    const groups=[...new Set(store.saved.map(r=>r.dungeonId))].map(id=>({
      id,name:data.dungeons.find(d=>d.id===id)?.name??'Unknown dungeon',current:id===dungeon.id
    })).sort((a,b)=>Number(b.current)-Number(a.current)||libraryOrder.compare(a.name,b.name));
    let count=0;
    list.style.setProperty('--saved-count',store.saved.length);
    list.innerHTML=groups.map(group=>{
      const routes=sortedBookmarks(group.id).filter(r=>{
        const label=(group.name+' '+r.name).toLowerCase();
        return terms.every(term=>label.includes(term));
      });
      if(!routes.length)return '';
      count+=routes.length;
      const open=openGroups?.has(group.id)??(terms.length>0||group.current||groups.length===1);
      return `<details class="library-group" data-dungeon="${esc(group.id)}" ${open?'open':''}>
        <summary><span>${esc(group.name)}</span>${group.current?'<small>Current dungeon</small>':''}<span class="library-total">${routes.length}</span></summary>
        ${routes.map(r=>item(r,r===current)).join('')}</details>`;
    }).join('')||'<p class="empty-library">No matching routes</p>';
    $('#library-count').textContent=terms.length?`${count} / ${store.saved.length}`:store.saved.length;
    list.scrollTop=0;
  }
  search.value=query;
  renderGroups(expanded);
  search.oninput=()=>renderGroups();
  if(matchMedia('(pointer:fine)').matches)search.focus();
  list.onclick=async e=>{
    const button=e.target.closest('button');
    if(!button||!canLoadRoute())return;
    error.hidden=true;button.disabled=true;
    try{
      if(button.dataset.remove){
        await removeSavedRoute(button.dataset.remove,{query:search.value,expanded:expandedDungeons()});
      }else if(await openSavedRoute(button.dataset.load))$('#dialog').close();
    }catch(reason){error.textContent=reason.message;error.hidden=false;}
    finally{
      button.disabled=false;
      // The destination draft may have been saved before the second prompt was cancelled.
      if(button.dataset.load&&list.isConnected&&$('#dialog').open){
        const top=list.scrollTop;
        renderGroups(expandedDungeons());
        list.scrollTop=top;
      }
    }
  };
}
function closeRoutePicker(){
  const list=$('#route-picker-list');
  if(list.hidden)return;
  list.hidden=true;
  list.replaceChildren();
  $('#route-picker').setAttribute('aria-expanded','false');
}
function bindRoutePicker(){
  const toggle=$('#route-picker'),list=$('#route-picker-list');
  toggle.onclick=()=>{
    if(!list.hidden)return closeRoutePicker();
    if(!canLoadRoute())return;
    const routes=sortedBookmarks(dungeon.id),current=bookmarkFor(route.id);
    if(!routes.length)return;
    list.innerHTML=`<div class="picker-heading">${esc(dungeon.name)}<span>${routes.length} ${routes.length===1?'route':'routes'}</span></div>
      ${roomSession?'<small class="picker-notice">Opening a route changes it for everyone in the room.</small>':''}
      <div class="picker-options">${routes.map(r=>`<button data-pick="${esc(r.id)}" ${r===current?'aria-current="true"':''}>${bookmarkLabel(r)}${r===current?'<span aria-hidden="true">✓</span>':''}</button>`).join('')}</div>
      <button id="route-picker-all">All saved routes (${store.saved.length}) <span aria-hidden="true">›</span></button>`;
    hidePullTooltip();
    list.hidden=false;toggle.setAttribute('aria-expanded','true');
    list.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  };
  list.onclick=run(async e=>{
    const button=e.target.closest('button');
    if(!button)return;
    closeRoutePicker();toggle.focus({preventScroll:true});
    if(button.id==='route-picker-all')showLibrary();
    else if(!button.hasAttribute('aria-current')||!roomSession&&hasRouteChanges(route,bookmarkFor(route.id)))await openSavedRoute(button.dataset.pick);
  });
  for(const event of ['pointerdown','focusin'])document.addEventListener(event,e=>{
    if(!list.hidden&&!e.target.closest('#route-picker,#route-picker-list'))closeRoutePicker();
  });
  $('.route-title').onkeydown=e=>{
    if(list.hidden)return;
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();closeRoutePicker();toggle.focus();}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const buttons=$$('#route-picker-list button'),index=buttons.indexOf(document.activeElement);
      const next=e.key==='ArrowDown'?index+1:index-1;
      buttons[next<0?buttons.length-1:next%buttons.length].focus();
    }
  };
}
async function copyRouteText(text,title,message){
  try{await navigator.clipboard.writeText(text);toast(message);return;}catch{}
  // Local files and browsers without clipboard permission can still copy selected text.
  showDialog(title,'<p>Copy the selected text below.</p><textarea id="copy-route-text" aria-label="Text to copy" readonly spellcheck="false"></textarea><button id="copy-route-button" class="primary">Copy</button>');
  const field=$('#copy-route-text');field.value=text;field.focus();field.select();
  const copy=()=>{field.focus();field.select();try{if(document.execCommand('copy')){$('#dialog').close();toast(message);return true;}}catch{}return false;};
  $('#copy-route-button').onclick=copy;copy();
}
async function exportRoute(){
  try{return await copyRouteText(await encodeRoute(route,dungeon),'Export route','Route copied to clipboard.');}
  catch(err){toast('Export: '+err.message);}
}
async function shareRoute(){
  try{
    const url=new URL(location.href);url.hash=routeShareHash(await encodeRoute(route,dungeon));
    return await copyRouteText(url.href,'Share route','Route link copied to clipboard.');
  }catch(err){toast('Share: '+err.message);}
}
async function importRouteText(text){
  const session=roomSession,previous=routeDocument;
  if(logPreview)throw new Error('Finish or cancel the log import first.');
  if(!canLoadRoute())throw new Error(session?creatorOnly:'Finish the current operation before importing a route.');
  const incoming=await decodeRoute(text,data.dungeons,enemies,data.loadDungeon);incoming.id=uid();
  if(previous!==routeDocument||session!==roomSession||!canLoadRoute())throw new Error('The active route changed. Try importing again.');
  if(!await selectDungeon(incoming.dungeonId,{incoming}))return false;
  if(!session)toast('Route imported.');
  return true;
}
function logPreviewRoute(fixture,state){
  if(fixture.dungeonData!==dungeonDataMode)throw new Error('Dungeon data changed. Reopen Import from log.');
  const target=data.dungeons.find(d=>d.id===fixture.dungeonID);
  if(!target)throw new Error('The log dungeon is not available in this game data.');
  const known=new Set(target.enemies.map(p=>p.placementId));
  if(Object.values(fixture.groups).some(g=>g.enemies.some(id=>!id.startsWith('modifier:')&&!known.has(id))))throw new Error('The imported route no longer matches this dungeon data. Import the log again.');
  // Going back after a failed archive can leave a snapshot of the previous choice in storage.
  const next=newRoute(target,data.manifest.buildId,`${fixture.title} · #${fixture.fightID}`);
  applyModifierPresets(next,target,data['modifier-placements']);next.shadow=fixture.shadow;
  const groups=state.pulls.flatMap(p=>p.groups.map(id=>fixture.groups[id]));
  next.modifiers.empowered={active:fixture.empowered,enemies:[...new Set([...next.modifiers.empowered.enemies,...groups.flatMap(g=>g.empowered)])]};
  for(const kind of ['ghorn','witch'])next.modifiers[kind].active=fixture.replacement[kind].active;
  // Use the exact level recorded by Fellowship Logs; affixes cannot identify a level.
  const importedDifficulty=loggedDifficultyChoice(target.id,fixture.difficulty);
  if(importedDifficulty){
    next.difficulty=importedDifficulty.value;
    if(fixture.difficultyVariant!==undefined)next.difficultyVariant=fixture.difficultyVariant;
    applyDifficulty(next);
  }
  next.pulls=state.pulls.filter(p=>p.groups.length||!state.complete&&p===state.pulls.at(-1)).map((p,i)=>{
    const members=p.groups.flatMap(id=>fixture.groups[id].enemies);
    return {...newPull(i),id:`log-pull-${i}`,enemies:members};
  });
  next.excluded=groups.flatMap(g=>g.excluded);
  next.priorityTargets=[];
  Object.assign(next,logRouteActions(fixture,state,target));
  if(next.actions.some(a=>a.kind==='warpstone')&&manualAffixAvailable(target.id,'warpstones'))setManualAffix(next,'warpstones',true);
  return {next,target};
}
async function previewLogRoute(fixture,state){
  await data.loadDungeon(fixture.dungeonID);
  if(!logPreview&&!canLoadRoute())throw new Error(roomSession?creatorOnly:'Finish the current operation before importing a log.');
  const {next,target}=logPreviewRoute(fixture,state);
  const document=createRouteDocument(next,{dungeon:target,enemies,role:'player'});
  if(!logPreview){
    try{await persist();}catch(error){document.dispose();throw error;}
    logPreview={document:routeDocument,binding:routeBinding};
    cursorUI?.clear();drag=null;draft=[];setTool('select',{cancel:true});
  }
  stopRoute?.();
  if(routeDocument!==logPreview.document)routeDocument.dispose();
  logPreview.pendingPullID=state.complete?null:next.pulls.at(-1)?.id;
  logPreview.movementTrail=fixture.movementTrail;logPreview.reviewState=state;
  logPreview.movementVisible??=true;
  displayRouteDocument(document,null,{preserveMap:true});
  activePull=route.pulls.at(-1)?.id;render();
  storageStatus({state:'saved'});
}
function closeLogPreview(){
  if(!logPreview)return;
  const previous=logPreview;stopRoute?.();routeDocument.dispose();logPreview=null;
  logHighlights.clear();logChickenPreview.clear();
  // On cancel, show the live route including edits made during review. On commit,
  // the session already owns the replacement document and its storage binding.
  displayRouteDocument(roomSession?.document??previous.document,roomSession?.binding??previous.binding);
  storageStatus({state:routeBinding?.pending?'saving':'saved'});
}
async function commitLogImport(){
  if(!logPreview)return;
  if(roomSession){
    await selectRoomRoute(dungeon.id,{preview:routeDocument});
    closeLogPreview();
    return;
  }
  const previous=logPreview,decision=await beforeRouteLoad(previous.document,dungeon);
  if(!decision){closeLogPreview();return;}
  const binding=routeStorage.bind(routeDocument,storageStatus);
  try{
    await binding.flush();
    await routeStorage.setDraft(dungeon.id,route.id,decision.discarded);
    forgetDraft(decision.discarded);
    store.drafts[dungeon.id]=route.id;store.lastDungeon=dungeon.id;
  }catch(error){await binding.dispose().catch(()=>{});throw error;}
  await previous.binding?.dispose();previous.document.dispose();routeBinding=binding;logPreview=null;
  storageStatus({state:'saved'});logHighlights.clear();logChickenPreview.clear();chooseFloor(0);render();
}
function setupLogImport(){
  logImportUI=createLogImportUI({panel:$('#log-review'),showDialog:showRouteDialog,closeDialog:()=>$('#dialog').close(),
    live:createLiveImport({data,dungeonData:()=>dungeonDataMode,persist,callback:logCallback}),
    dungeonData:()=>dungeonDataMode,
    preview:previewLogRoute,commit:commitLogImport,cancel:closeLogPreview,
    frame:ids=>{if(ids.length)focusEnemies(ids,{fit:true,highlight:false});},
    heroes:data.heroes,movement:visible=>{if(logPreview){logPreview.movementVisible=visible;renderMap();}},
    highlight:(ids,{excluded=[]}={})=>{logHighlights=new Set(ids);logChickenPreview=new Set(excluded);renderMap();},
    focus:(ids,{excluded=[]}={})=>{logHighlights=new Set(ids);logChickenPreview=new Set(excluded);focusEnemies(ids);renderMap();},
    describe:ids=>[...Map.groupBy(ids,id=>{const p=positions.get(id);return p?placementName(p,enemies.get(p.id)):id;})].map(([name,members])=>`${name} ×${members.length}`).join(', '),
    onError:message=>toast('Log import: '+message)});
}
function showImport(){
  showRouteDialog('Import route','<label for="import-route-text">Paste a route string or Share link</label><textarea id="import-route-text" spellcheck="false" placeholder="Route string or Share link"></textarea><p id="import-error" role="alert" hidden></p><button id="import-route-button" class="primary">Import</button>');
  $('#import-route-text').focus();
  $('#import-route-button').onclick=async()=>{
    const button=$('#import-route-button');button.disabled=true;
    try{if(await importRouteText($('#import-route-text').value))$('#dialog').close();}
    catch(err){$('#import-error').textContent='Import: '+err.message;$('#import-error').hidden=false;}
    finally{button.disabled=false;}
  };
}
async function importRouteHash(){
  const hash=location.hash;
  if(!isRouteHash(hash))return;
  // Keep the room URL even when the import fails or this participant cannot replace the route.
  if(roomSession){
    const url=new URL(location.href);url.hash='room='+roomSession.state().roomId;
    window.history.replaceState(window.history.state,'',url);
  }
  try{await importRouteText(hash);clearImportedRouteHash(hash);}catch(err){toast('Import: '+err.message);}
}
function clearImportedRouteHash(hash){
  // Consume an accepted or cancelled link so a reload cannot retry it.
  // Do not remove a different link opened while the import was loading.
  if(location.hash!==hash||!isRouteHash(hash))return;
  const url=new URL(location.href);url.hash='';
  window.history.replaceState(window.history.state,'',url);
}
function search(){
  renderMap();const q=$('#search').value.trim();$('#search-results').hidden=!q;if(!q)return;
  const result=effectivePositions(route,dungeon).filter(matchesSearch);const groups=new Map();result.forEach(p=>{const key=p.id+':'+p.packId+':'+!!p.sleeping;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);});
  $('#search-results').innerHTML=[...groups.values()].slice(0,35).map(ps=>`<button data-search-id="${ps[0].placementId}">${esc(placementName(ps[0],enemies.get(ps[0].id)))} <span class="muted">× ${ps.length} · G${packNumbers.get(ps[0].packId)}</span></button>`).join('')||'<p class="muted" style="padding:12px">No results found</p>';
}
function addPull(){const id=uid();if(change({type:'add-pull',id},{selectPull:id}))$('#pulls').scrollTop=$('#pulls').scrollHeight;}
function moveRouteCard(card,to){
  if(!card?.isConnected||!canEdit())return;
  const list=$('#pulls'),from=Array.prototype.indexOf.call(list.children,card);
  if(from<0||from===to||to<0||to>=list.children.length)return;
  const kind=card.dataset.routeAction||'pull',id=card.dataset.id??card.dataset.pull;
  if(change({type:'move-entry',kind,id,to})){
    const target=list.children[to];
    target.scrollIntoView({block:'nearest'});
    return target;
  }
}
function toggleRouteModifier(kind){
  if(!modifierAvailable(dungeon.id,kind))return;
  const mod=route.modifiers[kind],patch={active:!mod.active};
  // Restore fixed map markers even for routes saved by older log imports.
  if(kind==='empowered')patch.enemies=[...new Set([...mod.enemies,...(data['modifier-placements'].dungeons[dungeon.id]?.empowered??[])])];
  const commands=[{type:'set-modifier',kind,patch}];
  if(kind!=='empowered'&&patch.active){
    const other=kind==='ghorn'?'witch':'ghorn';
    if(route.modifiers[other].active)commands.push({type:'set-modifier',kind:other,patch:{active:false}});
  }
  change(commands);
}
function bind(){
  for(const event of ['contextmenu','dragstart'])$('.map-controls').addEventListener(event,e=>e.preventDefault());
  const pullList=$('#pulls'),pullTip=$('#pull-tooltip');
  let pullTouch=null,pullHoldTimer=null,pullTouchInput=false,suppressPullClick=false;
  const cancelPullHold=()=>{clearTimeout(pullHoldTimer);pullHoldTimer=null;};
  pullList.addEventListener('pointerdown',e=>{
    cancelPullHold();pullTouch=null;suppressPullClick=false;pullTouchInput=e.pointerType==='touch';
    if(!pullTouchInput)return;
    hidePullTooltip();
    const card=e.target.closest('[data-pull]');if(!card||e.target.closest('button,input,textarea'))return;
    pullTouch={id:e.pointerId,x:e.clientX,y:e.clientY,card};
    pullHoldTimer=setTimeout(()=>{
      pullHoldTimer=null;
      if(!pullTouch||!card.isConnected)return;
      suppressPullClick=true;showPullTooltip(card,{touch:true});
    },500);
  });
  pullList.addEventListener('pointermove',e=>{
    if(!suppressPullClick&&pullTouch?.id===e.pointerId&&Math.hypot(e.clientX-pullTouch.x,e.clientY-pullTouch.y)>8){cancelPullHold();pullTouch=null;hidePullTooltip();}
  });
  const endPullTouch=e=>{if(pullTouch?.id===e.pointerId){cancelPullHold();pullTouch=null;}};
  document.addEventListener('pointerup',endPullTouch);
  document.addEventListener('pointercancel',endPullTouch);
  document.addEventListener('keydown',()=>{pullTouchInput=false;});
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.pull-card,#pull-tooltip')){cancelPullHold();pullTouch=null;hidePullTooltip();}});
  for(const list of [pullTip,$('#chicken-tooltip'),$('#search-results')]){
    const highlightRow=e=>{
      const button=e.target.closest('[data-focus-enemies],[data-search-id]');
      if(!button||button.contains(e.relatedTarget))return;
      clearTimeout(enemyHoverTimer);
      const ids=button.dataset.focusEnemies?JSON.parse(button.dataset.focusEnemies):[button.dataset.searchId];
      if(e.type==='focusin'){highlightEnemies(ids);return;}
      enemyHoverTimer=setTimeout(()=>{
        if(button.isConnected&&button.getClientRects().length&&button.matches(':hover'))highlightEnemies(ids);
      },enemyHoverDelay);
    };
    list.addEventListener('pointerover',highlightRow);
    list.addEventListener('pointerout',e=>{
      const button=e.target.closest('[data-focus-enemies],[data-search-id]');
      if(button&&!button.contains(e.relatedTarget))clearTimeout(enemyHoverTimer);
    });
    list.addEventListener('focusin',highlightRow);
  }
  pullList.addEventListener('pointerover',e=>{if(e.pointerType==='touch'||pullTooltipTouch)return;const card=e.target.closest('[data-pull]');if(e.target.closest('button')){hidePullTooltip();return;}if(card&&(pullTip.hidden||pullTip.dataset.pull!==card.dataset.pull))showPullTooltip(card);});
  pullList.addEventListener('pointerout',e=>{if(e.pointerType==='touch')return;const card=e.target.closest('[data-pull]');if(card&&!card.contains(e.relatedTarget))deferHidePullTooltip();});
  for(const name of ['pointerover','focusin'])pullList.addEventListener(name,e=>{
    const card=e.target.closest('.route-action');
    if(card&&!card.contains(e.relatedTarget)){hidePullTooltip();highlightAction(card);}
  });
  for(const name of ['pointerout','focusout'])pullList.addEventListener(name,e=>{
    const card=e.target.closest('.route-action');
    if(card&&!card.contains(e.relatedTarget))highlightAction(null);
  });
  pullList.addEventListener('focusin',e=>{if(!pullTouchInput&&e.target.matches('.pull-card'))showPullTooltip(e.target);});
  pullList.addEventListener('focusout',deferHidePullTooltip);
  pullList.addEventListener('scroll',()=>{cancelPullHold();pullTouch=null;hidePullTooltip();});
  pullList.addEventListener('contextmenu',e=>{if(!e.target.closest('input,textarea'))e.preventDefault();});
  pullTip.addEventListener('pointerenter',()=>clearTimeout(pullTooltipTimer));
  pullTip.addEventListener('pointerleave',deferHidePullTooltip);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hidePullTooltip();});
  window.addEventListener('resize',hidePullTooltip);
  const relics=$('#route-relics'),chickenTip=$('#chicken-tooltip');
  relics.addEventListener('pointerover',e=>{const anchor=e.target.closest('[data-route-chicken]');if(anchor&&!anchor.contains(e.relatedTarget))showChickenTooltip(anchor);});
  relics.addEventListener('pointerout',e=>{const anchor=e.target.closest('[data-route-chicken]');if(anchor&&!anchor.contains(e.relatedTarget))deferHideChickenTooltip();});
  relics.addEventListener('focusin',e=>{const anchor=e.target.closest('[data-route-chicken]');if(anchor)showChickenTooltip(anchor);});
  relics.addEventListener('focusout',deferHideChickenTooltip);
  chickenTip.addEventListener('pointerenter',()=>clearTimeout(chickenTooltipTimer));
  chickenTip.addEventListener('pointerleave',deferHideChickenTooltip);
  for(const [tip,anchorRoot,cancelHide,deferHide] of [
    [pullTip,pullList,()=>clearTimeout(pullTooltipTimer),deferHidePullTooltip],
    [chickenTip,relics,()=>clearTimeout(chickenTooltipTimer),deferHideChickenTooltip]
  ]){
    tip.addEventListener('click',e=>{const button=e.target.closest('[data-focus-enemies]');if(button)focusListedEnemies(JSON.parse(button.dataset.focusEnemies));});
    tip.addEventListener('focusin',cancelHide);
    tip.addEventListener('focusout',e=>{if(!tip.contains(e.relatedTarget))deferHide();});
    anchorRoot.addEventListener('keydown',e=>{if(e.key==='ArrowDown'&&!tip.hidden&&e.target.matches('.pull-card,[data-route-chicken]')){const first=tip.querySelector('button');if(first){e.preventDefault();first.focus();}}});
  }
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hideChickenTooltip();});
  window.addEventListener('resize',hideChickenTooltip);
  $('#dungeon').onchange=run(e=>selectDungeon(e.target.value,{browse:true}));if($('#floors'))$('#floors').onclick=e=>{const b=e.target.closest('[data-floor]');if(b)chooseFloor(Number(b.dataset.floor));};
  $('#difficulty').onchange=e=>{
    hideHover();hidePullTooltip();hideChickenTooltip();
    const [level,variant]=e.target.value.split('-');
    const value=level===''?null:Number(level);
    const choice=difficultyChoice(dungeon.id,value);
    change({type:'set-difficulty',value,...(choice?.variants?{variant:Number(variant??0)}:{})});
  };
  try{$('#show-hp').checked=localStorage.getItem('fellowship-show-hp')==='true';}catch{}
  $('#show-hp').onchange=()=>{try{localStorage.setItem('fellowship-show-hp',String($('#show-hp').checked));}catch{}renderMap();};
  bindRoutePicker();
  $('#route-name').oninput=updateSaveButton;
  $('#route-name').onchange=e=>change({type:'set-meta',patch:{name:e.target.value.trim()||route.name}});
  $('#shadow').onclick=()=>change({type:'set-meta',patch:{shadow:!route.shadow}});
  for(const kind of manualAffixKinds){
    $('#'+kind).onclick=()=>change({type:'set-affix',kind,active:!activeDifficultyModifiers(route).includes(kind)});
  }
  for(const kind of ['empowered','ghorn','witch']){
    const button=$('#'+kind);
    button.onclick=()=>toggleRouteModifier(kind);
    for(const event of ['pointerenter','pointerleave','focus','blur'])button.addEventListener(event,renderModifierHighlight);
  }
  $('#help').onclick=showHelp;$('#close-dialog').onclick=()=>$('#dialog').close();
  $('#add-pull').onclick=addPull;$('#undo').onclick=undo;$('#redo').onclick=redo;$('#save-route').onclick=run(saveNamed);$('#library').onclick=()=>showLibrary();$('#export').onclick=exportRoute;
  $('#import').onclick=showImport;$('#share').onclick=shareRoute;
  $('#import-log-button').onclick=()=>logImportUI.open();
  window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#room='))openRoomHash();else importRouteHash();});
  $('#delete-route').onclick=run(()=>removeSavedRoute(bookmarkFor(route.id)?.id));
  $('#clear-route').onclick=()=>{drag=null;draft=[];hideHover();$('#enemy-menu').hidden=true;$('#inspector').hidden=true;inspected=null;$('#map').classList.remove('dragging');closeArrowOptions();const commands=[{type:'clear-route'}];if(route.difficulty===undefined){const preset=newRoute(dungeon,data.manifest.buildId);applyModifierPresets(preset,dungeon,data['modifier-placements']);commands.push(...['empowered','ghorn','witch'].map(kind=>({type:'set-modifier',kind,patch:preset.modifiers[kind]})));}change(commands);setTool('select',{cancel:true});toast('Route cleared. Undo to restore it.');};
  $('#new-route').onclick=run(async()=>{if(canEdit()&&!roomSession&&await selectDungeon(dungeon.id,{fresh:true}))toast('New route created.');});
  $('#layers').onclick=()=>setDisplayOptions($('#layers-panel').hidden);
  try{routeArrows.checked=localStorage.getItem('fellowship-show-route-arrows')!=='false';}catch{}
  routeArrows.onchange=()=>{
    try{localStorage.setItem('fellowship-show-route-arrows',String(routeArrows.checked));}catch{}
    renderMap();
  };
  if($('#show-floor-panel')){
    $('#show-floor-panel').checked=true;
    try{$('#show-floor-panel').checked=localStorage.getItem('fellowship-map-layer-panel')!=='false';}catch{}
    $('#show-floor-panel').onchange=()=>{updateFloorPanel();try{localStorage.setItem('fellowship-map-layer-panel',String($('#show-floor-panel').checked));}catch{}};
  }
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#layers, #layers-panel'))setDisplayOptions(false);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#layers-panel').hidden){setDisplayOptions(false);$('#layers').focus();}});
  ['show-packs','show-pack-efficiency','show-patrols','show-mob-icons','hide-unselected','marker-size'].forEach(id=>$('#'+id).oninput=renderMap);
  $$('[data-tool]').forEach(b=>b.onclick=()=>{const open=$('#arrow-options').hidden;setTool(b.dataset.tool);if(b.dataset.tool==='line')setArrowOptions(open);});
  const arrowColors=[['#ff0000','Red'],['#5146ff','Blue'],['#ffa500','Orange'],['#ffff00','Yellow'],['#22e628','Green'],['#9000ff','Purple'],['#ffffff','White'],['#000000','Black']];
  $('.arrow-colors').innerHTML=arrowColors.map(([color,name])=>`<button data-arrow-color="${color}" style="--swatch:${color}" aria-label="${name}" title="${name}" aria-pressed="${color===arrowColor}"></button>`).join('');
  $('.arrow-widths').innerHTML=[2,3,5].map((width,i)=>`<button data-arrow-width="${width}" aria-label="${['Thin','Medium','Thick'][i]}" title="${['Thin','Medium','Thick'][i]}" aria-pressed="${width===arrowWidth}"><i style="--dot:${6+i*4}px"></i></button>`).join('');
  $('#arrow-options').onclick=e=>{
    const color=e.target.closest('[data-arrow-color]')?.dataset.arrowColor,width=e.target.closest('[data-arrow-width]')?.dataset.arrowWidth;
    if(color)arrowColor=color;if(width)arrowWidth=Number(width);
    $$('[data-arrow-color]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.arrowColor===arrowColor)));
    $$('[data-arrow-width]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.arrowWidth)===arrowWidth)));
    if(color||width)setTool('line');
  };
  $('#search').oninput=search;$('#clear-search').onclick=()=>{$('#search').value='';search();};
  $('#search-results').onclick=e=>{const b=e.target.closest('[data-search-id]');if(b){focusEnemies([b.dataset.searchId]);renderInspector(b.dataset.searchId);$('#search-results').hidden=true;}};
  $('#pulls').onclick=e=>{
    if(suppressPullClick){suppressPullClick=false;e.preventDefault();return;}
    if(e.target.closest('textarea'))return;
    const card=e.target.closest('.pull-card,.route-action');if(!card)return;
    const action=e.target.closest('[data-action]')?.dataset.action;
    if(card.dataset.routeAction){
      const {id,routeAction}=card.dataset;
      if(action==='delete')change(routeAction==='shroud'?{type:'delete-drawing',drawingId:id}:{type:'delete-warpstone',id});
      else focusAction(card);
      return;
    }
    const id=card.dataset.pull;
    if(!action){lastWarpstone=null;activePull=id;render({pullsOnly:true});return;}
    const i=route.pulls.findIndex(p=>p.id===id),p=route.pulls[i];
    if(action==='focus'){focusEnemies(p.enemies);return;}
    if(action==='rename'){
      showDialog('Pull settings',`<label>Name<input id="edit-pull-name" value="${esc(p.name)}" maxlength="200"></label><label>Color<input id="edit-pull-color" type="color" value="${p.color}"></label><label>Note<textarea id="edit-pull-note" maxlength="4000">${esc(p.note)}</textarea></label><button id="apply-pull" class="primary">Done</button>`);
      $('#apply-pull').onclick=()=>{
        const name=$('#edit-pull-name').value.trim(),color=$('#edit-pull-color').value,text=$('#edit-pull-note').value,commands=[],patch={};
        const current=route.pulls.find(p=>p.id===id);if(!current){toast('This pull was deleted.');return;}
        if(name!==p.name)patch.name=name;if(color!==p.color)patch.color=color;
        if(text!==p.note){if(!unchangedText(current.note,p.note))return;commands.push({type:'set-text',group:'pulls',id,text});}
        if(Object.keys(patch).length)commands.push({type:'update-pull',pullId:id,patch});
        if(change(commands))$('#dialog').close();
      };return;
    }
    if(action==='delete')change({type:'delete-pull',pullId:id});
    else moveRouteCard(card,cardIndex(card)+(action==='up'?-1:1));
  };

  const cardIndex=card=>Array.prototype.indexOf.call(pullList.children,card);
  pullList.onkeydown=e=>{
    if(!e.target.matches('.pull-card,.route-action'))return;
    if(e.key==='Enter'||e.key===' '){e.preventDefault();e.target.click();}
    else if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();moveRouteCard(e.target,cardIndex(e.target)+(e.key==='ArrowUp'?-1:1))?.focus();
    }
  };
  let draggedCard;
  const clearDrop=()=>pullList.querySelector('.drop-before,.drop-after')?.classList.remove('drop-before','drop-after');
  pullList.ondragstart=e=>{
    if(!canEdit()||pullTouchInput||e.target.closest('textarea,input,button')){e.preventDefault();return;}
    hidePullTooltip();highlightAction(null);
    draggedCard=e.target.closest('.pull-card,.route-action');e.dataTransfer.effectAllowed='move';
  };
  pullList.ondragover=e=>{
    if(!draggedCard?.isConnected)return;
    e.preventDefault();clearDrop();
    const target=e.target.closest('.pull-card,.route-action');
    if(target&&target!==draggedCard)target.classList.add(cardIndex(target)<cardIndex(draggedCard)?'drop-before':'drop-after');
  };
  pullList.ondrop=e=>{
    e.preventDefault();clearDrop();
    const target=e.target.closest('.pull-card,.route-action');
    if(target)moveRouteCard(draggedCard,cardIndex(target));
    draggedCard=null;
  };
  pullList.ondragend=()=>{clearDrop();draggedCard=null;};
  pullList.ondragleave=e=>{if(!pullList.contains(e.relatedTarget))clearDrop();};
  const map=$('#map');
  const touches=new Map();
  let touchGesture=false,touchFrame=null,longPressTimer=null;
  const cancelLongPress=()=>{clearTimeout(longPressTimer);longPressTimer=null;};
  const gestureFrame=()=>{
    const [a,b=a]=[...touches.values()];
    return a?{clientX:(a.clientX+b.clientX)/2,clientY:(a.clientY+b.clientY)/2,distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)}:null;
  };
  const endTouch=e=>{
    if(!touches.delete(e.pointerId))return false;
    cancelLongPress();
    const handled=touchGesture;
    touchFrame=gestureFrame();
    if(!touches.size){
      touchGesture=false;map.classList.remove('dragging');
      if(mapRenderDeferred){
        clearTimeout(mapRenderTimer);
        mapRenderTimer=setTimeout(()=>{mapRenderDeferred=false;renderMap();},180);
      }
    }
    if(handled)suppressClick=true;
    if(map.hasPointerCapture(e.pointerId))map.releasePointerCapture(e.pointerId);
    return handled;
  };
  // Tune wheel zoom independently of pinch zoom. A typical 100px wheel
  // tick grows the map by 16%, regardless of how quickly ticks arrive.
  const wheelStep=1.16,wheelTickPixels=100;
  map.addEventListener('wheel',e=>{
    e.preventDefault();
    // Three lines are a conventional wheel tick; page deltas use the viewport.
    const unit=e.deltaMode===1?wheelTickPixels/3:e.deltaMode===2?map.getBoundingClientRect().height:1;
    const delta=e.deltaY*unit;
    if(!Number.isFinite(delta)||!delta||drag||touches.size)return;
    zoom(wheelStep**(delta/wheelTickPixels),point(e));
  },{passive:false});
  map.addEventListener('pointerdown',e=>{
    if(e.button!==0&&e.button!==2)return;
    cancelLongPress();
    $('#enemy-menu').hidden=true;hideHover();
    if(e.pointerType==='touch'){
      clearTimeout(mapRenderTimer);
      touches.set(e.pointerId,{clientX:e.clientX,clientY:e.clientY});
      map.setPointerCapture(e.pointerId);
      if(touches.size>1){
        // A second finger cancels any pending selection/drawing edit.
        touchGesture=true;drag=null;draft=[];suppressClick=true;
        touchFrame=gestureFrame();map.classList.add('dragging');renderMap();
        mapRenderDeferred=true;return;
      }
    }
    suppressClick=false;
    const pan=e.button===2||tool==='select';
    drag={start:point(e),client:[e.clientX,e.clientY],view:{...view},pan,moved:false,box:tool==='box'&&e.button===0,target:e.target.closest('[data-placement]')?.dataset.placement,drawing:e.target.closest('[data-drawing]')?.dataset.drawing};
    if(tool==='select'&&e.button===0)drag.stone=e.target.closest('[data-warpstone]');
    const endpoint=e.target.closest('[data-endpoint]'),drawing=annotation(drag.drawing);drag.vertex=endpoint?Number(endpoint.dataset.endpoint):undefined;
    drag.split=tool==='split'&&e.button===0&&canEdit();
    if(canEdit()&&tool!=='split'&&e.button===0&&endpoint&&drawing){
      drag.edit=structuredClone(drawing);drag.endpoint=Number(endpoint.dataset.endpoint);drag.pan=false;drag.box=false;
      const points=drawingOnMap(drawing,mapLayer,dungeon).points;
      const handles=drawing.kind==='invis'?shroudHandles(points,mapWarpstones(scale()),scale()):points;
      drag.offset=handles[drag.endpoint].map((v,i)=>v-drag.start[i]);
    }
    map.setPointerCapture(e.pointerId);if(drag.pan)map.classList.add('dragging');
    if(e.pointerType==='touch'&&(drag.target||drag.drawing)){
      const state=drag,anchor={clientX:e.clientX,clientY:e.clientY};
      longPressTimer=setTimeout(()=>{
        longPressTimer=null;
        if(drag!==state||state.moved||touches.size!==1)return;
        drag=null;suppressClick=true;map.classList.remove('dragging');hideHover();
        if(state.drawing)showDrawingMenu(state.drawing,anchor,state.vertex);else showEnemyMenu(state.target,anchor);
      },500);
    }
  });
  map.addEventListener('pointermove',e=>{
    if(touches.has(e.pointerId)){
      touches.set(e.pointerId,{clientX:e.clientX,clientY:e.clientY});
      if(touchGesture){
        const next=gestureFrame(),anchor=point(touchFrame),destination=point(next);
        const factor=touchFrame.distance>0&&next.distance>0?touchFrame.distance/next.distance:1;
        zoom(factor,anchor,anchor.map((v,i)=>v-destination[i]));
        touchFrame=next;return;
      }
      if(!drag)return;
    }
    if(drag){
      if(Math.hypot(e.clientX-drag.client[0],e.clientY-drag.client[1])>4){drag.moved=true;cancelLongPress();}
      if(drag.split&&drag.moved){drag.end=point(e);renderSplitDraft([drag.start,drag.end]);}
      else if(drag.edit&&drag.moved){const pos=draggedDrawingPoint(e,drag);if(pos){drag.edit.points[drag.endpoint]=pos;previewDrawingDrag(drag.edit);}}
      else if(drag.pan&&drag.moved){const now=point(e);view.x+=drag.start[0]-now[0];view.y+=drag.start[1]-now[1];$('#map').setAttribute('viewBox',`${view.x} ${view.y} ${view.w} ${view.h}`);cursorUI?.refresh();$('#tooltip').hidden=true;}
      else if(drag.box&&drag.moved){const now=point(e);$('#draft').replaceChildren(svg('rect',{x:Math.min(drag.start[0],now[0]),y:Math.min(drag.start[1],now[1]),width:Math.abs(now[0]-drag.start[0]),height:Math.abs(now[1]-drag.start[1]),fill:'#e4b76b22',stroke:'#e4b76b','stroke-width':1,'vector-effect':'non-scaling-stroke'}));}
      return;
    }
    if(!$('#enemy-menu').hidden)return;
    if(draft.length===1&&['line','portal','invis','split'].includes(tool))renderDraft(point(e));
    if(tool==='split')return;
    const entrance=e.target.closest('[data-warpstone]');
    if(entrance){showWarpstoneTip(entrance,e);return;}
    const candidate=annotation(e.target.closest('[data-drawing]')?.dataset.drawing),note=['note','marker'].includes(candidate?.kind)?candidate:null;
    if(note){hideHover();if(!note.text?.trim())return;const tip=$('#tooltip');tip.dataset.placement='';tip.innerHTML=`<div class="note-tooltip-text">${esc(note.text)}</div>`;positionPopover(tip,e);return;}
    if(e.target.closest('[data-blood-tower]')){hideHover();const tip=$('#tooltip');tip.dataset.placement='';tip.innerHTML=`<strong>Blood tower</strong><span class="blood-value">${bloodRules.bloodPerTower} blood</span>`;positionPopover(tip,e);return;}
    const id=e.target.closest('[data-placement]')?.dataset.placement;if(!id){hideHover();return;}
    const p=positions.get(id),enemy=enemies.get(p.id),score=pointScore(p),pack=effectivePositions(route,dungeon).filter(v=>v.packId===p.packId);
    setHoveredPack(p.packId);
    const tip=$('#tooltip');
    if(tip.hidden||tip.dataset.placement!==id){
      tip.dataset.placement=id;
      const packPercent=positionsPercent(pack);
      tip.innerHTML=`<strong>${esc(placementName(p,enemy))}</strong>${isEmpowered(p)?`<div class="tip-empowered"><img src="${empoweredIcon}" alt="">Empowered</div>`:''}<span class="tip-score">${fmt(score)} points · ${pct(positionsPercent([p]))}${bloodSummary([p])}${showHealth()?' · '+hp(placementHealth(p,enemy,route)):''}</span>${!enemy.isBoss&&route.excluded.includes(id)?'<div>Chicken</div>':''}<div class="tip-pack-heading">${p.modifier?esc(enemy.name):'G'+packNumbers.get(p.packId)} · ${pack.length} enemies in pack · ${pct(packPercent)}${bloodSummary(pack)}${showHealth()?' · '+hp(positionsHealth(pack,enemies,route)):''}</div><ul class="tip-pack">${pack.map(member=>{const mob=enemies.get(member.id),icon=availableImage(mob);return `<li class="${member.placementId===id?'current':''}" ${member.placementId===id?'aria-current="true"':''}>${icon?`<img src="${icon}" alt="">`:''}<span>${esc(placementName(member,mob))}</span><span class="tip-pack-status">${isEmpowered(member)?`<img src="${empoweredIcon}" alt="Empowered" title="Empowered">`:''}${route.excluded.includes(member.placementId)?`<img class="tip-chicken" src="${chickenIcon}" alt="Chicken">`:''}${route.priorityTargets.includes(member.placementId)?priorityIcon:''}<span class="tip-pack-percent">${bloodSummary([member],true)}${pct(positionsPercent([member]))}</span></span></li>`;}).join('')}</ul>`;
    }
    positionPopover(tip,e);
  });
  map.addEventListener('pointerup',e=>{
    if(endTouch(e))return;
    if(!drag)return;const state=drag;drag=null;map.classList.remove('dragging');if(map.hasPointerCapture(e.pointerId))map.releasePointerCapture(e.pointerId);suppressClick=state.moved;
    if(state.split){
      // Click events round coordinates. Use the same subpixel points for
      // both gestures so a line beside a marker splits it consistently.
      suppressClick=true;
      if(state.moved)commitSplit([state.start,point(e)]);
      else if(draft.length)commitSplit([draft[0],point(e)]);
      else{draft.push(point(e));renderDraft();}
      return;
    }
    if(state.stone&&!state.moved&&e.button===0){suppressClick=true;toggleWarpstone(state.stone);return;}
    if(state.edit){
      suppressClick=true;
      if(state.moved){const pos=draggedDrawingPoint(e,state);if(pos)state.edit.points[state.endpoint]=pos;commitDrag(state);}
      else renderMap();
      return;
    }
    if(state.box&&state.moved){const end=point(e),minX=Math.min(state.start[0],end[0]),maxX=Math.max(state.start[0],end[0]),minY=Math.min(state.start[1],end[1]),maxY=Math.max(state.start[1],end[1]);const ids=visiblePositions().filter(p=>{const[x,y]=markerCoordinates(p);return matchesSearch(p)&&x>=minX&&x<=maxX&&y>=minY&&y<=maxY;}).map(p=>p.placementId);choosePacks(ids,{toggle:false});$('#draft').replaceChildren();}
    if(e.button===0&&!state.moved&&tool==='select'&&state.target){chooseEnemy(state.target,e);suppressClick=true;}
    if(e.button===2&&!state.moved){if(state.drawing)showDrawingMenu(state.drawing,e,state.vertex);else if(state.target)showEnemyMenu(state.target,e);}
  });
  const cancelPointer=e=>{if(endTouch(e))return;const state=drag;drag=null;if(state?.split)draft=[];if(state?.edit&&state.moved)commitDrag(state);suppressClick=true;map.classList.remove('dragging');renderMap();};
  map.addEventListener('pointercancel',cancelPointer);
  map.addEventListener('lostpointercapture',e=>{if(touches.has(e.pointerId))cancelPointer(e);});
  map.addEventListener('contextmenu',e=>e.preventDefault());
  map.addEventListener('pointerleave',e=>{if(!$('#tooltip').contains(e.relatedTarget))hideHover();});
  $('#tooltip').addEventListener('pointerleave',hideHover);
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#enemy-menu'))$('#enemy-menu').hidden=true;if(!e.target.closest('.arrow-tool'))closeArrowOptions();});
  $('#enemy-menu').onkeydown=e=>{
    const buttons=[...e.currentTarget.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();buttons[(i+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length].focus();}
    if(e.key==='Escape'||e.key==='Tab'){$('#enemy-menu').hidden=true;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();map.focus();}}
  };
  map.addEventListener('click',e=>{
    if(suppressClick){suppressClick=false;return;}
    const entrance=e.target.closest('[data-warpstone]');
    if(entrance&&tool==='select'){toggleWarpstone(entrance);return;}
    const mob=e.target.closest('[data-placement]')?.dataset.placement;
    if(tool==='select'){if(mob)chooseEnemy(mob,e);return;}
    if(['box','split','empowered','ghorn','witch'].includes(tool))return;
    const pos=point(e);
    if(!canEdit())return;
    if(tool==='marker'){editMarker(null,pos);return;}
    draft.push(pos);if(['line','portal','invis'].includes(tool)&&draft.length===2){if(Math.hypot(pos[0]-draft[0][0],pos[1]-draft[0][1])<4*scale()){draft.pop();return;}commitDrawing();setTool('select');}else renderDraft();
  });
  map.addEventListener('keydown',e=>{
    const entry=e.target.closest('[data-warpstone]');
    if(entry&&(e.key==='Enter'||e.key===' ')){
      e.preventDefault();
      const {pair,end}=warpstoneAt(entry);
      if(!e.repeat)toggleWarpstone(entry);
      stoneMarker({pair,end})?.focus({preventScroll:true});
      return;
    }
    const id=e.target.closest('[data-placement]')?.dataset.placement,drawing=e.target.closest('[data-drawing]')?.dataset.drawing;
    if(!id&&!drawing)return;
    if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){
      e.preventDefault();const rect=e.target.getBoundingClientRect();(drawing?showDrawingMenu:showEnemyMenu)(drawing||id,{clientX:rect.right,clientY:rect.top});
    }else if(id&&(e.key==='Enter'||e.key===' ')){e.preventDefault();if(tool==='select')chooseEnemy(id);}
  });
  document.addEventListener('keydown',e=>{
    if(e.target.closest('input,textarea,select')||$('#dialog').open||$('#route-save-dialog').open||roomSession&&!roomSession.document||roomTransition)return;
    // Physical letter keys keep shortcuts independent of the active keyboard layout.
    const key=/^Key[A-Z]$/.test(e.code)?e.code.slice(3).toLowerCase():e.key.toLowerCase();
    if((e.ctrlKey||e.metaKey)&&key==='z'){e.preventDefault();e.shiftKey?redo():undo();return;}
    if((e.ctrlKey||e.metaKey)&&key==='y'){e.preventDefault();redo();return;}
    if((e.ctrlKey||e.metaKey)&&key==='f'){e.preventDefault();$('#search').focus();return;}
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(key==='n')addPull();if(key==='f')fitMap();if(key==='b')setTool('box');if(key==='v')setTool('select');if(key==='d')setTool('line');if(key==='s'&&canEdit())setTool('split');if(key==='escape'){if(drag?.split)suppressClick=true;drag=null;map.classList.remove('dragging');closeArrowOptions();setTool('select',{cancel:true});$('#inspector').hidden=true;inspected=null;$('#layers-panel').hidden=true;$('#search-results').hidden=true;}
  });
  new ResizeObserver(()=>{if(route)renderMap();}).observe($('#map-stage'));
  $('#storage-status').onclick=run(persist);
  window.addEventListener('blur',()=>{const state=drag;drag=null;if(state?.split){draft=[];suppressClick=true;renderMap();}if(state?.edit&&state.moved)commitDrag(state);map.classList.remove('dragging');});
  window.addEventListener('beforeunload',e=>{if((roomSession?.binding??routeBinding)?.pending){e.preventDefault();e.returnValue='';}});
}
async function init(){
  data=await loadData();enemies=new Map(data.enemies.map(e=>[e.id,e]));for(const [kind,name]of [['ghorn','Ghorn'],['witch','Witch']])enemies.set('modifier:'+kind,{...enemies.get(modifierStats[kind].sourceId),...modifierStats[kind],id:'modifier:'+kind,name,isBoss:false});
  if(data['modifier-placements'].buildId!==data.manifest.buildId)throw new Error('Modifier placements need updating for this game data build. Run node scripts/prepare-modifiers.mjs.');
  if(fullMapBuildId!==data.manifest.buildId)throw new Error('Full map coordinates need updating for this game data build. Run node scripts/prepare-full-maps.mjs.');
  if(combinedBuildId!==data.manifest.buildId)throw new Error('Combined maps need updating for this game data build. Run npm run maps.');
  data.loadDungeon=createDungeonLoader(data.dungeons,d=>correctDungeon(d,dungeonDataMode));
  $('#dungeon').innerHTML=[...data.dungeons].sort((a,b)=>a.name.localeCompare(b.name)).map(d=>`<option value="${d.id}">${esc(d.name)}</option>`).join('');
  routeStorage=await startupStep('Opening browser storage',()=>openRouteStorage({name:'fellowship-route-together-'+data.manifest.buildId,onDiagnostic:recordStorageDiagnostic}));
  store=await startupStep('Reading saved routes',()=>routeStorage.library());
  copyLinks=await startupStep('Reading saved route links',()=>routeStorage.copyLinks());
  let incoming;const initialRouteHash=location.hash;
  if(isRouteHash(initialRouteHash)){
    try{incoming=await decodeRoute(initialRouteHash,data.dungeons,enemies,data.loadDungeon);incoming.id=uid();}
    catch(error){toast('Import: '+error.message);}
  }
  bind();setupRooms();setupLogImport();
  const initialDungeon=incoming?.dungeonId||store.lastDungeon||'Level.ID.FrozenKingdom';
  // A shared link can replace the only pointer to a same-dungeon draft.
  if(incoming&&typeof store.drafts[initialDungeon]==='string')await selectDungeon(initialDungeon);
  if(!routeDocument||hasRouteChanges(route,incoming))await selectDungeon(initialDungeon,{incoming});
  if(incoming)clearImportedRouteHash(initialRouteHash);
  await finishStartup();
}
async function finishStartup({resumeRoom=true}={}){
  startupReady=true;
  let resume;try{resume=JSON.parse(sessionStorage.getItem('rt-room'));}catch{}
  if(resumeRoom&&location.hash.startsWith('#room=')){const code=roomCode(location.hash);if(resume?.code===code)await startRoom({...resume,code,resuming:true});else openRoomHash();}
  setTool('select');
  if(canLoadRoute())await logImportUI.resume();
}
function downloadRecoveryFile(filename,text){
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),link=document.createElement('a');
  link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function showStartupFailure(err){
  const failedPhase=startupPhase,failedRouteId=startupDraftId;
  const loading=$('#map-loading'),message=document.createElement('p'),retry=document.createElement('button'),panel=document.createElement('div');
  panel.className='startup-error';
  message.textContent=err.message||String(err);retry.textContent='Reload planner';retry.onclick=()=>location.reload();
  panel.append(message,retry);loading.replaceChildren(panel);loading.hidden=false;loading.classList.add('fatal');
  const details=document.createElement('details'),summary=document.createElement('summary'),description=document.createElement('p'),report=document.createElement('button');
  summary.textContent='Startup diagnostics';description.textContent=`Failed while: ${failedPhase}. Database: fellowship-route-together-${data?.manifest.buildId??'unknown'}.`;
  report.textContent='Download diagnostic report';report.onclick=()=>downloadRecoveryFile('planner-startup-diagnostics.json',JSON.stringify({createdAt:new Date().toISOString(),buildId:data?.manifest.buildId,browser:navigator.userAgent,phase:failedPhase,routeId:failedRouteId,error:{name:err.name,message:err.message||String(err)},events:startupEvents},null,2));
  details.append(summary,description,report);panel.append(details);
  if(routeStorage){
    const backup=document.createElement('button');backup.textContent='Download storage backup';
    backup.onclick=async()=>{
      backup.disabled=true;
      try{downloadRecoveryFile('planner-storage-backup.json',serializeStorageBackup(await routeStorage.backup()));}
      catch(error){message.textContent='Backup could not be read: '+(error.message||String(error));}
      finally{backup.disabled=false;}
    };
    panel.append(backup);
  }
  const saved=!routeDocument&&['Reading last route','Restoring last route'].includes(failedPhase)?bookmarkFor(failedRouteId):null;
  if(saved){
    const explanation=document.createElement('p'),recover=document.createElement('button');
    explanation.textContent='Open a separate copy from the last time you clicked Save. Later edits may be missing. The original route and its history will remain in storage; download a backup to keep them for recovery.';
    recover.textContent='Open last saved copy';recover.onclick=async()=>{
      recover.disabled=true;
      try{
        const copy=structuredClone(saved);copy.id=uid();copy.name=String(copy.name).slice(0,180)+' (recovered)';
        await selectDungeon(copy.dungeonId,{incoming:copy});await finishStartup({resumeRoom:false});
        $('#storage-status').onclick=run(persist);loading.classList.remove('fatal');
        toast('Opened a copy of your last save. The original route is still stored.');
      }catch(error){showStartupFailure(error);}
    };
    panel.append(explanation,recover);
  }
  const status=$('#storage-status');status.textContent='Unable to start · click to reload';status.dataset.state='error';status.title=err.message;status.onclick=()=>location.reload();
  console.error(err);
}
init().catch(showStartupFailure);
