// Choices always filter whole-run candidates, never independent per-pull guesses.
import {combineProximity} from './path-proximity.js';
import {combineAggroEvidence} from './aggro-evidence.js';

const matchesChoice=(groups,id,commonCount)=>id==='finish-pull'?groups.length===commonCount:groups.includes(id);

// Use whole routes to explain the current choice. Only a manual choice can
// narrow the session, even if the positions point to one complete route.
function markSuggestions(options,candidates,index,commonCount){
  const supported=[...new Set(candidates.flatMap(v=>v.openingGroups??[]))];
  if(!supported.length)return;
  const compatible=candidates.filter(v=>supported.every(id=>v.openingGroups?.includes(id)));
  if(!compatible.length||compatible.length===candidates.length)return;
  for(const option of options){
    if(compatible.every(v=>matchesChoice(v.pulls[index].groups,option.id,commonCount)))
      option.suggestion=supported.includes(option.id)?'opening':'composition';
  }
}

export function createReviewSession(fixture){
  if(!fixture.variants?.length)throw new Error('No complete route candidates.');
  let candidates=[...fixture.variants],history=[];
  function state(){
    const pulls=[];
    for(let index=0;index<candidates[0].pulls.length;index++){
      const source=candidates[0].pulls[index];
      const common=source.groups.filter(id=>candidates.every(v=>v.pulls[index].groups.includes(id)));
      pulls.push({...source,groups:common});
      const alternatives=[...new Set(candidates.flatMap(v=>v.pulls[index].groups))].filter(id=>!common.includes(id));
      if(alternatives.length){
        const options=alternatives.map(id=>({id,groups:[id],label:fixture.groups[id].label,
          passage:combineAggroEvidence(candidates.filter(v=>v.pulls[index].groups.includes(id)).map(v=>v.passage?.[id])),
          aggro:combineAggroEvidence(candidates.filter(v=>v.pulls[index].groups.includes(id)).map(v=>v.aggro?.[id])),
          proximity:combineProximity(candidates.filter(v=>v.pulls[index].groups.includes(id)).map(v=>v.proximity?.[id]))}));
        // Rank conservatively if the same pack has different engagement times
        // across compatible routes. Never remove a candidate on this soft score.
        const evidenceTier=o=>o.passage?-2:o.aggro?-1:!o.proximity?2:o.proximity.estimated?1:0;
        options.sort((a,b)=>evidenceTier(a)-evidenceTier(b)||(a.proximity?.maxDistance??Infinity)-(b.proximity?.maxDistance??Infinity));
        if(options[0]?.proximity&&options.slice(1).every(o=>o.proximity&&o.proximity.minDistance>options[0].proximity.maxDistance))options[0].closestToPath=true;
        if(candidates.some(v=>v.pulls[index].groups.length===common.length))options.push({id:'finish-pull',groups:[],label:'No more packs in this pull'});
        markSuggestions(options,candidates,index,common.length);
        return {pulls,pullIndex:index,options,complete:false,remaining:candidates.length,canBack:history.length>0};
      }
    }
    return {pulls,pullIndex:pulls.length-1,options:[],complete:true,remaining:candidates.length,canBack:history.length>0};
  }
  return {state,choose(id){
    const s=state(),choice=s.options.find(o=>o.id===id);
    if(!choice)throw new Error('This option is no longer available.');
    const filtered=candidates.filter(v=>matchesChoice(v.pulls[s.pullIndex].groups,id,s.pulls.at(-1).groups.length));
    if(!filtered.length)throw new Error('Choice has no compatible route.');
    history.push(candidates);candidates=filtered;return state();
  },back(){if(history.length)candidates=history.pop();return state();}};
}
