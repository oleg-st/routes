import {difficultyChoice} from '../difficulty.js';

// Level 1 is shared by Casual and Eternal. Unknown or historical dungeon/level
// pairs keep their raw number so they cannot be mistaken for a current tier.
export function loggedDifficultyChoice(dungeonId,level){
  if(level===1)return undefined;
  return difficultyChoice(dungeonId,level);
}
export function fightDifficulty(level,dungeonId){
  if(!Number.isInteger(level)||level<=0)return null;
  const choice=loggedDifficultyChoice(dungeonId,level);
  if(!choice)return `Difficulty ${level}`;
  return choice.label.replace(/^E(\d+)$/,'Eternal $1');
}
export function fightLabel(fight){
  const duration=fight.kill===true&&fight.completionTime>0?fight.completionTime:fight.endTime-fight.startTime;
  const seconds=Math.max(0,Math.floor(duration/1000));
  const status=fight.inProgress?'In progress':fight.kill===false?'Wipe':null;
  return [fight.name,`#${fight.id}`,fightDifficulty(fight.difficultyLevel,fight.dungeonId),status,`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`].filter(Boolean).join(' · ');
}
