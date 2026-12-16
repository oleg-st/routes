import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deflateRawSync} from 'node:zlib';
import {routeDictionary} from '../data/route-dictionary.js';
import {binaryIO,encodeBinaryRoute} from '../route-binary.js';
import {denseRouteCandidates,decodeDenseRoute} from '../route-dense.js';
import {newRoute,newPull,clearRoute,hasRouteChanges,validateRoute,compactRoutePayload,encodeRoute,decodeRoute,routeShareHash} from '../route-model.js';

const dungeon=JSON.parse(readFileSync(new URL('../data/dungeons.json',import.meta.url))).find(d=>d.id==='Level.ID.MythicForest');
const dictionary=routeDictionary(dungeon.id);
const json=(payload,prefix='R3.')=>prefix+deflateRawSync(JSON.stringify(payload)).toString('base64url');
const binary=(bytes,mode)=>'R5.'+Buffer.concat([Buffer.from([mode]),bytes]).toString('base64url');
function example(){
  const route=newRoute(dungeon,dungeon.routeBuildId);
  route.pulls.push(newPull(1));
  route.drawings=['invis','line','invis'].map((kind,i)=>({
    id:'drawing-'+i,kind,mapId:dungeon.mapImages[0].id,color:'#bb86fc',text:'',points:[[20+i,40],[70,80]],
  }));
  route.actions=[
    {kind:'shroud',id:'drawing-2',at:0},
    {kind:'warpstone',id:'out',pair:1,end:0,at:0},
    {kind:'warpstone',id:'back',pair:1,end:1,at:1},
    {kind:'shroud',id:'drawing-0',at:2},
  ];
  return route;
}

test('JSON keeps action IDs. Change tracking compares order, gaps, drawings and Warpstone direction',()=>{
  const route=example(),saved=validateRoute(JSON.parse(JSON.stringify(route)),[dungeon]);
  assert.deepEqual(saved.actions,route.actions);
  assert.equal(hasRouteChanges(route,saved),false);
  for(const edit of [
    actions=>actions.splice(0,2,actions[1],actions[0]),
    actions=>actions[2].at=0,
    actions=>actions[2].pair=2,
    actions=>actions[2].end=0,
    actions=>[actions[0].id,actions[3].id]=[actions[3].id,actions[0].id],
  ]){
    const changed=structuredClone(saved);
    edit(changed.actions);
    assert.ok(hasRouteChanges(changed,saved));
  }
  clearRoute(route);
  assert.equal(hasRouteChanges(route),false);
  assert.ok(!validateRoute(route,[dungeon]).actions);
});

test('Legacy invisibility paths get one Shroud each before the first pull in drawing order',async()=>{
  const route=example();
  delete route.actions;
  for(const d of route.drawings)delete d.id;
  const payload=compactRoutePayload(route,dungeon);
  assert.equal(payload[12],undefined);
  for(const copy of [validateRoute(route,[dungeon]),await decodeRoute(json(payload),[dungeon])]){
    assert.deepEqual(copy.actions,[0,2].map(i=>({kind:'shroud',id:copy.drawings[i].id,at:0})));
    assert.equal(hasRouteChanges(route,copy),false);
    assert.deepEqual(compactRoutePayload(copy,dungeon),payload);
    copy.actions.reverse();
    assert.ok(hasRouteChanges(route,copy));
    assert.deepEqual(compactRoutePayload(copy,dungeon)[12],[[0,2],[0,0]]);
  }
});

test('R3, R4, generic R5 and dense R5 preserve Shroud bindings, both Warpstone trips and priority targets',async()=>{
  for(const options of [{},{difficulty:20,priorityTargets:[dungeon.enemies[0].placementId]}]){
    const route=Object.assign(example(),options),before=structuredClone(route);
    const payload=compactRoutePayload(route,dungeon);
    assert.deepEqual(payload[12],[[0,2],[0,1,0],[1,1,1],[2,0]]);
    const code=await encodeRoute(route,dungeon),generic=encodeBinaryRoute(payload,dictionary);
    const dense=denseRouteCandidates(payload,dictionary);
    assert.equal(dense.length,5);
    // At most one member token per list, so R4 deltas equal the R3 tokens.
    for(const text of [code,routeShareHash(code),json(payload),json(payload,'R4.'),binary(generic,2),
      binary(deflateRawSync(generic),3),...dense.flatMap(bytes=>[binary(bytes,0),binary(deflateRawSync(bytes),1)])]){
      const copy=await decodeRoute(text,[dungeon]);
      assert.equal(copy.actions[0].id,copy.drawings[2].id);
      assert.equal(copy.actions[3].id,copy.drawings[0].id);
      assert.ok(copy.actions.every((a,i)=>a.id!==route.actions[i].id));
      assert.equal(hasRouteChanges(copy,route),false);
      assert.deepEqual(compactRoutePayload(copy,dungeon),payload);
    }
    assert.deepEqual(route,before);
  }
});

test('Everdawn #40 preserves the original R5 action list, variant and exact Shroud coordinates in 83 characters',async()=>{
  const original='R5.AEYBQbpEsnmIL6uU5UNIipXum3gMgAL4FakVQJEUTS9TEt_W1wVPNE8iWKbQ-aWRBU8xnuWlU-z_6WQm1ZB2dE1mdIZZ0hZZdZKXSEpKdITll0hElnWRJKA';
  const plain='R5.AEYBQbpEsnmIL6uU5UNIipXum3gMgAL4bSbVkHZg';
  const packed='R5.AEYBQbpEsnmIL6uU5UNIipXum3gMgAL4Ia7jxFGS9V_mV0_WJ5dinOfxsxVM9zpVQ9XG77NzuZEZlZwA';
  const decode=code=>decodeRoute(code,[dungeon]);
  const route=await decode(original),before=structuredClone(route);
  assert.equal(await encodeRoute(await decode(plain),dungeon),plain);
  assert.equal(await encodeRoute(route,dungeon),packed);
  assert.equal(packed.length,83);
  assert.deepEqual(route,before);
  assert.deepEqual(compactRoutePayload(route,dungeon)[12],[[0,0],[0,1,0],[1,1,1],[2,1],[2,2,0],[3,1,1],[4,1,0],[4,2]]);
  const bytes=Buffer.from(packed.slice(3),'base64url').subarray(1);
  for(const code of [packed,routeShareHash(packed),binary(deflateRawSync(bytes),1)]){
    const copy=await decode(code);
    assert.equal(hasRouteChanges(copy,route),false);
    assert.deepEqual(compactRoutePayload(copy,dungeon),compactRoutePayload(route,dungeon));
    assert.equal(await encodeRoute(copy,dungeon),packed);
  }
  const trips={...route,drawings:[],actions:route.actions.filter(a=>a.kind==='warpstone')};
  const code=await encodeRoute(trips,dungeon);
  assert.equal(code.length,46);
  assert.equal(hasRouteChanges(await decode(code),trips),false);
  for(let n=0;n<bytes.length;n++)assert.throws(()=>decodeDenseRoute(bytes.subarray(0,n)));
  assert.throws(()=>decodeDenseRoute(Buffer.concat([bytes,Buffer.from([0])])));
});

test('All eight Warpstone entrances survive repeated trips, skipped pulls and a disabled affix',async()=>{
  const ice=JSON.parse(readFileSync(new URL('../data/dungeons.json',import.meta.url))).find(d=>d.id==='Level.ID.IceCave');
  const route=newRoute(ice,ice.routeBuildId);
  route.pulls=Array.from({length:10},(_,i)=>newPull(i));
  route.affixOverrides={warpstones:false};
  route.actions=Array.from({length:16},(_,i)=>({
    kind:'warpstone',id:'w'+i,pair:(i>>1)%4+1,end:i%2,at:i<8?0:10,
  }));
  const tuple=compactRoutePayload(route,ice);
  for(const bytes of denseRouteCandidates(tuple,routeDictionary(ice.id))){
    const copy=await decodeRoute(binary(bytes,0),[ice]);
    assert.deepEqual(compactRoutePayload(copy,ice),tuple);
    assert.deepEqual(copy.affixOverrides,{warpstones:false});
  }
  // A future fifth pair must not wrap around to pair 1.
  tuple[12][0][1]=5;
  const [fallback]=denseRouteCandidates(tuple,routeDictionary(ice.id));
  assert.deepEqual(decodeDenseRoute(fallback)[12],tuple[12]);
});

test('Implicit Shrouds, reordered drawings and irregular coordinates preserve every point and binding',async()=>{
  const route=example();
  route.drawings.splice(1,1);
  delete route.actions;
  const roundTrip=async()=>{
    const tuple=compactRoutePayload(route,dungeon);
    for(const bytes of denseRouteCandidates(tuple,dictionary)){
      const copy=await decodeRoute(binary(bytes,0),[dungeon]);
      assert.deepEqual(compactRoutePayload(copy,dungeon),tuple);
    }
  };
  await roundTrip();
  route.actions=route.drawings.toReversed().map(d=>({kind:'shroud',id:d.id,at:1}));
  await roundTrip();
  route.drawings[0].points=[[0,0],[99999.99,1.08]];
  await roundTrip();
  route.drawings[1].points=[[-99999.999,0],[.01,-.01]];
  route.drawings[1].text='Переход';
  await roundTrip();
});

test('Packed tails reject excessive counts, impossible draw widths and actions past the last pull',()=>{
  const frame=(mask,write)=>{
    const w=new binaryIO.Writer();
    w.golomb(0);w.golomb(0);w.uint(2,2);w.uint(0,1); // First book and dungeon, default name.
    w.golomb(0);w.uint(0,2);w.uint(0,4); // No pulls or pull metadata.
    w.uint(2,3);w.uint(0,2);w.uint(mask,7);
    write(w);
    assert.throws(()=>decodeDenseRoute(w.bytes()));
  };
  frame(0,w=>w.golomb(10001));
  frame(0,w=>{w.golomb(1);w.uint(1,1);w.uint(1,1);w.uint(0,3);});
  for(const width of [0,25])frame(1,w=>{
    w.uint(1,1);w.golomb(0);w.golomb(0);w.uint(width,5);w.uint(0,width*4);
    w.golomb(0);w.uint(1,1);w.uint(0,1);
  });
});

test('A standalone Warpstone can be shared without drawings, difficulty or pulls',async()=>{
  const route=newRoute(dungeon,dungeon.routeBuildId);
  route.pulls=[];
  route.actions=[{kind:'warpstone',id:'trip',pair:1,end:1,at:0}];
  const copy=await decodeRoute(await encodeRoute(route,dungeon),[dungeon]);
  assert.equal(hasRouteChanges(copy,route),false);
  assert.deepEqual(copy.drawings,[]);
  assert.deepEqual(copy.pulls,[]);
});

test('Invalid actions cannot be saved or imported as broken map references',async()=>{
  const route=example(),[shroud,out,back,last]=route.actions;
  for(const actions of [null,[],[shroud,shroud,last],[shroud,{...out,id:shroud.id},last],[shroud,back,out,last],
    [shroud,{...out,end:2},last],[shroud,{...out,pair:99},last],[shroud,{...out,at:3},last]]){
    assert.throws(()=>validateRoute({...route,actions},[dungeon]));
    assert.throws(()=>compactRoutePayload({...route,actions},dungeon));
  }
  const payload=compactRoutePayload(route,dungeon);
  for(const invalid of [[],[0],[0,1],[0,3],[0,'2'],[0,2,3],[0,2,0,1],[-1,2],[1,2]]){
    payload[12][0]=invalid;
    await assert.rejects(decodeRoute(json(payload),[dungeon]));
  }
});
