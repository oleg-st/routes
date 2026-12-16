import {engagementSegmentIndex} from './intended-pulls.js';

// Keep observations for pack matching, but never award a kill for an aggro
// event. Boss encounters can include a retreat or a friendly actor. Chicken
// targets stay on the map with their existing zero-score exclusion marker.
export function unconfirmedPullEnemies(log,rows,{chickenKeys=new Set(),skippedKeys=new Set()}={}){
  if(!log.complete)return [];
  const pulls=log.fight.dungeonPulls;
  return rows.filter(r=>!r.killed&&!r.nonScoringBoss&&!chickenKeys.has(r.key)&&!skippedKeys.has(r.key)).map(r=>{
    const hp=r.positions.findLast(p=>p.hp>0&&p.hp<=p.maxHP);
    return {key:r.key,pullID:pulls[engagementSegmentIndex(pulls,r.firstTime)]?.id,reason:'no-confirmed-kill',
      ...(hp?{lastHealth:hp.hp,lastHealthTime:hp.t}:{})};
  });
}
