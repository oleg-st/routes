import {distanceToSegment,placementDistance} from './placement-geometry.js';
import {requiresPlayerContact} from './activation.js';
import {engagementSegmentIndex} from './intended-pulls.js';

const openingWindowMs=1000;
// Review tolerances in world units, independent of the aggro radius.
const nearPlacement=250,competingPack=500;

// Logs may put a synthetic cast immediately before the real begincast.
// Only substitute an actual event at the same time and coordinates.
function openingSample(row){
  const first=row?.firstPosition;
  if(!first||!(first.t>=row.firstTime&&first.t-row.firstTime<=250))return null;
  return first.passive?row.positions?.find(p=>!p.passive&&p.t===first.t&&p.x===first.x&&p.y===first.y):first;
}
const fullHealth=p=>p?.hp>0&&p.hp===p.maxHP;
const onPatrol=(point,p)=>p.patrolPath?.some((end,i,path)=>i>0&&distanceToSegment(point,path[i-1],end)<=2);

// A tiny spawn discrepancy must not lose an otherwise observed ranged pull.
// This evidence applies only to the opening cast, never to hard placement
// identity, neighbor recovery, or a wider player/chain aggro radius.
export function withOpeningPackEvidence(attacks,{packs,rows,catalog,pullSegments}){
  const byKey=new Map(rows.map(r=>[r.key,r]));
  const byType=Map.groupBy(packs.flatMap(pack=>pack.placements.map(p=>({pack,p}))),entry=>catalog.get(entry.p.id).gameId);
  function isolatedMatch(row,patrolOnly=false){
    const point={x:row.firstPosition.y,y:row.firstPosition.x},placements=byType.get(row.gameID)??[];
    const match=placements.find(({p})=>!requiresPlayerContact(p)&&!catalog.get(p.id).isBoss&&
      (p.patrolPath?.length?onPatrol(point,p):!patrolOnly&&Math.hypot(point.x-p.worldPosition.x,point.y-p.worldPosition.y)<=10));
    // A nearby same-type spawn or crossing patrol makes this pack ambiguous.
    if(!match||placements.some(entry=>entry.pack.id!==match.pack.id&&placementDistance(point,entry.p).distance<=100))return null;
    return match;
  }
  return attacks.map(attack=>{
    const row=byKey.get(attack.targetKey);
    // Use the original NPC's immediate, full-health debuff sample. Delayed
    // combat positions and Chicken replacement coordinates cannot identify it.
    if(attack.type!=='cast'||attack.fake||attack.abilityGameID===1478||attack.t!==row?.firstTime)return attack;
    const sample=openingSample(row);
    if(sample?.eventType!=='applydebuff'||(sample.side&&sample.side!=='target')||!fullHealth(sample))return attack;
    const match=isolatedMatch(row);if(!match)return attack;
    if(match.p.patrolPath?.length){
      // A single point on a long patrol may be a coincidence. Require a
      // different type in this pack to open combat on its own path as well.
      if(!(Math.hypot(attack.x-sample.y,attack.y-sample.x)<=attack.range))return attack;
      const corroborated=rows.some(other=>{
        if(other.gameID===row.gameID||other.firstTime<attack.t||other.firstTime>attack.t+openingWindowMs)return false;
        if(pullSegments&&engagementSegmentIndex(pullSegments,other.firstTime)!==engagementSegmentIndex(pullSegments,attack.t))return false;
        const cast=openingSample(other);
        return fullHealth(cast)&&cast.t-attack.t<=openingWindowMs&&(!cast.side||cast.side==='source')&&
          ['cast','begincast'].includes(cast.eventType)&&isolatedMatch(other,true)?.pack.id===match.pack.id;
      });
      if(!corroborated)return attack;
    }
    return {...attack,confirmedPackId:match.pack.id};
  });
}

// Soft review evidence only. Check the actual one-to-one assignment, not the
// closest member of each pack independently. A patrol can cross another route.
export function createPackOpeningCheck({rows,byType,pair,pullSegments}){
  const openings=new Map();
  for(const row of rows){
    const p=openingSample(row);
    if(!p)continue;
    // The first hit can already have reduced the recorded HP.
    if(!(p.maxHP>0&&p.hp<=p.maxHP&&p.hp>=p.maxHP*0.95))continue;
    if(!(p.eventType==='damage'||p.eventType==='applydebuff'&&p.side==='target'||
      ['cast','begincast'].includes(p.eventType)&&p.side==='source'))continue;
    const placements=byType.get(row.gameID)??[];
    const distance=m=>pair.get(`${row.key}|${m.placementId}`)?.distance;
    // Even an otherwise infeasible rival spawn/path makes the location weak.
    const nearby=placements.filter(m=>distance(m)<=competingPack);
    if(new Set(nearby.map(m=>m.packId)).size!==1)continue;
    const ids=nearby.filter(m=>distance(m)<=nearPlacement).map(m=>m.placementId);
    if(ids.length)openings.set(row.key,{ids,time:p.t,segment:engagementSegmentIndex(pullSegments,row.firstTime)});
  }
  return (pack,assignments,segment)=>{
    // Do not recommend incomplete packs, including survivors of failed pulls.
    if(assignments.length<2||assignments.length!==pack.placements.length)return false;
    let start=Infinity,end=-Infinity;
    for(const a of assignments){
      const opening=openings.get(a.key);
      if(!opening||a.gap||a.neighbor||a.inferred||opening.segment!==segment||!opening.ids.includes(a.placementId))return false;
      start=Math.min(start,opening.time);end=Math.max(end,opening.time);
    }
    return end-start<=openingWindowMs;
  };
}
