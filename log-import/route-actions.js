// Greater Warpstones apply a different effect from a placed Portal relic
// (1002176). Only the application, not the later removal, records the exit.
export const isWarpstoneUse=e=>e.type==='applydebuff'&&e.abilityGameID===1003371;

export function extractWarpstones({fight,actors,events},dungeon){
  if(!dungeon.warpstones?.length)return [];
  const players=new Set(actors.filter(a=>a.type==='Player'&&(!fight.friendlyPlayers||fight.friendlyPlayers.includes(a.id))).map(a=>a.id));
  const exits=dungeon.warpstones.flatMap((pair,index)=>pair.map((stone,exit)=>({
    position:stone.worldPosition,pair:index+1,end:1-exit,
  })));
  const uses=[];
  for(const event of events.filter(e=>e.fight===fight.id&&!e.fake&&isWarpstoneUse(e)&&players.has(e.targetID)).toSorted((a,b)=>a.timestamp-b.timestamp)){
    const p=event.targetResources;
    if(!Number.isFinite(p?.x)||!Number.isFinite(p?.y))continue;
    // FL swaps the world axes and reports integer coordinates. The debuff
    // lands at the destination itself, not at a sample along the approach.
    const matches=exits.filter(({position})=>position&&Math.hypot(position.x-p.y,position.y-p.x)<=2);
    if(matches.length!==1)continue;
    const {pair,end}=matches[0],usedAt=(event.timestamp-fight.startTime)/1000;
    // One party crossing may straddle the start of the next pull. Keep its
    // earliest arrival; a return trip uses the other end of the same pair.
    const previous=uses.findLast(u=>u.pair===pair);
    if(previous?.end===end&&usedAt-previous.usedAt<=20)continue;
    uses.push({id:`log-warpstone-${uses.length}`,pair,end,usedAt});
  }
  return uses;
}

// Review choices can remove entire pulls. Derive positions from the retained
// timeline each time, including the approach to the current pending pull.
export function logRouteActions(fixture,state,dungeon){
  const pulls=state.pulls.filter(p=>p.groups.length);
  const until=state.complete?Infinity:state.pulls.at(-1)?.start??-Infinity;
  const completedUntil=state.complete?Infinity:state.pulls.at(-2)?.end??-Infinity;
  const drawings=[],steps=[];
  for(const {afterTime,usedAt=afterTime,...drawing} of fixture.drawings){
    if(drawing.kind==='invis'){
      if(usedAt>until)continue;
      steps.push({kind:'shroud',id:drawing.id,usedAt});
    }else if(afterTime>completedUntil)continue;
    drawings.push(drawing);
  }
  for(const use of fixture.warpstoneUsages??[]){
    if(use.usedAt<=until&&dungeon.warpstones?.[use.pair-1]?.[use.end])steps.push({kind:'warpstone',...use});
  }
  const actions=[];
  for(const {usedAt,...step} of steps.sort((a,b)=>a.usedAt-b.usedAt)){
    const at=pulls.findLastIndex(p=>p.start<usedAt)+1;
    const previous=actions.at(-1);
    if(step.kind==='warpstone'&&previous?.at===at&&previous.pair===step.pair&&previous.end===step.end)continue;
    actions.push({...step,at});
  }
  return {drawings,actions};
}
