import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {binaryIO,encodeBinaryRoute} from '../route-binary.js';
import {denseRouteCandidates,decodeDenseRoute} from '../route-dense.js';
import {routeCodebooks} from '../data/route-codebooks.js';
import {routeDictionary} from '../data/route-dictionary.js';
import {compactRoutePayload,decodeRoute,encodeRoute,newRoute} from '../route-model.js';
import {correctDungeon} from '../data/placement-corrections.js';
const read=name=>JSON.parse(fs.readFileSync(new URL(`../data/${name}.json`,import.meta.url)));
const dungeons=read('dungeons').map(correctDungeon),enemies=new Map(read('enemies').map(e=>[e.id,e]));
const currentBook=routeCodebooks.find(book=>book.build===read('manifest').buildId);
const frame=(bytes,mode=0)=>'R5.'+Buffer.concat([Buffer.from([mode]),bytes]).toString('base64url');
const json=payload=>'R3.'+deflateRawSync(JSON.stringify(payload)).toString('base64url');
const content=r=>JSON.parse(JSON.stringify(r,(k,v)=>k==='id'?undefined:v));

test('Affix flags preserve level, variant zero and priority targets across R3, R4 and both R5 profiles',async()=>{
  const dungeon=dungeons.find(d=>d.id==='Level.ID.UrrakMarkets'),dictionary=routeDictionary(dungeon.id);
  const priorityTargets=[dungeon.enemies[0].placementId];
  for(const [options,slot] of [
    [{priorityTargets},null],
    [{difficulty:9,difficultyVariant:0},[9,0]],
    [{affixOverrides:{illusions:true}},[null,[null,1]]],
    [{priorityTargets,affixOverrides:{warpstones:true}},[null,[1]]],
    [{difficulty:9,affixOverrides:{illusions:false}},[9,[null,0]]],
    [{difficulty:9,difficultyVariant:0,priorityTargets,affixOverrides:{warpstones:true,illusions:false}},[[9,0],[1,0]]],
  ]){
    const route=Object.assign(newRoute(dungeon,dungeon.routeBuildId),options);
    const original=structuredClone(route),payload=compactRoutePayload(route,dungeon);
    assert.deepEqual(payload[10],slot);
    const encoded=await encodeRoute(route,dungeon);
    // A single priority token has the same value and delta in R3 and R4.
    const generic=encodeBinaryRoute(payload,dictionary);
    const dense=denseRouteCandidates(payload,dictionary);
    assert.equal(dense.length,5);
    for(const text of [encoded,json(payload),json(payload).replace(/^R3\./,'R4.'),frame(generic,2),frame(deflateRawSync(generic),3),...dense.map(bytes=>frame(bytes))]){
      assert.deepEqual(content(await decodeRoute(text,dungeons,enemies)),content(original));
    }
    assert.deepEqual(route,original);
    assert.equal(await encodeRoute(await decodeRoute(encoded,dungeons,enemies),dungeon),encoded);
  }
});

test('Legacy three-flag links validate and discard the retired switch on import',async()=>{
  const dungeon=dungeons.find(d=>d.id==='Level.ID.UrrakMarkets'),dictionary=routeDictionary(dungeon.id);
  const route={...newRoute(dungeon,dungeon.routeBuildId),difficulty:9,difficultyVariant:0};
  const payload=compactRoutePayload(route,dungeon);
  for(const retired of [0,1]){
    payload[10]=[[9,0],[1,0,retired]];
    const binary=encodeBinaryRoute(payload,dictionary);
    const [dense]=denseRouteCandidates(payload,dictionary);
    for(const text of [json(payload),json(payload).replace(/^R3\./,'R4.'),frame(binary,2),frame(dense)]){
      const copy=await decodeRoute(text,dungeons,enemies);
      assert.deepEqual(copy.affixOverrides,{warpstones:true,illusions:false});
      assert.deepEqual(compactRoutePayload(copy,dungeon)[10],[[9,0],[1,0]]);
    }
    payload[10]=[null,[null,null,retired]];
    const copy=await decodeRoute(json(payload),dungeons,enemies);
    assert.ok(!Object.hasOwn(copy,'affixOverrides'));
    assert.equal(compactRoutePayload(copy,dungeon)[10],undefined);
  }
  for(const invalid of [null,2,-1,true,'1']){
    payload[10]=[[9,0],[1,0,invalid]];
    await assert.rejects(decodeRoute(json(payload),dungeons,enemies),/Invalid compact route/);
  }
});

test('Compact overrides reject invalid flags and ambiguous difficulty tuples',async()=>{
  const dungeon=dungeons.find(d=>d.id==='Level.ID.UrrakMarkets');
  const route=newRoute(dungeon,dungeon.routeBuildId);
  await assert.rejects(encodeRoute({...route,affixOverrides:{illusions:1}},dungeon),/Invalid affix/);
  const payload=compactRoutePayload({...route,difficulty:9,difficultyVariant:0},dungeon);
  for(const invalid of [[9,null],[9,true],[9,-1],[9,2],[9,0,1],[[9], [1]],[[9,2],[1]],[[9,0],[1],0],
    [null,[]],[null,[null]],[null,[0,null]],[null,[0,0,0,1]],[9,[true]],[9,['1']],[9,[2]],[9,[-1]],[9,[0.5]],[9,[[1]]]]){
    payload[10]=invalid;
    await assert.rejects(decodeRoute(json(payload),dungeons,enemies),/difficulty|compact route/i);
  }
  const pinnacle=dungeons.find(d=>d.id==='Level.ID.SandTomb');
  const plain=newRoute(pinnacle,pinnacle.routeBuildId);
  assert.equal(await encodeRoute({...plain,affixOverrides:{illusions:true}},pinnacle),await encodeRoute(plain,pinnacle));
});

test('Frozen codebook IDs, names, groups and modifier defaults never change',()=>{
  assert.equal(createHash('sha256').update(JSON.stringify(routeCodebooks[0])).digest('hex'),
    '10ddad2a4938379c83f7e19620f5e6038094bf5dd2b23db41a9092db6df7058c');
  assert.equal(createHash('sha256').update(JSON.stringify(routeCodebooks[1])).digest('hex'),
    '908587b5f3a25dd7ef788b7758c487705a66bb8a06b875b6ddff187823c2576d');
});

test('Every R5 membership mode preserves seeded partial packs, permutations, empty pulls and arbitrary metadata',async()=>{
  let seed=52719;const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(const dungeon of dungeons){
    const dictionary=routeDictionary(dungeon.id),book=currentBook.dungeons.find(d=>d.id===dungeon.id.slice(9));
    for(let trial=0;trial<8;trial++){
      const count=trial+1,pulls=Array.from({length:count},()=>[[]]);
      const members=dungeon.enemies.map(e=>dictionary.placements.indexOf(e.placementId));
      for(let i=members.length-1;i>0;i--){const j=random(i+1);[members[i],members[j]]=[members[j],members[i]];}
      for(const id of members)if(random(3))pulls[random(count)][0].push(-id-1);
      pulls[0].push('\u041d\u0435 \u043f\u043e \u0448\u0430\u0431\u043b\u043e\u043d\u0443 🐉','#ABCDEF','Log segment-01.',1);
      if(count>1)pulls[1].push(null,null,'Log segment-99.');
      const drawings=[
        [book.maps[0],2,[[1.25,-3.5],[99999.999,-99999.999]],'#abc123','\u0442\u0435\u043a\u0441\u0442',null],
        [book.maps.at(-1),0,[[100,20],[-12.75,13.01],[0,0]],null,'',5],
      ];
      const payload=[book.id,currentBook.build,'m1','\u041b\u044e\u0431\u043e\u0435 \u0438\u043c\u044f · #007',pulls,drawings,null,book.mods,null,[]];
      const expected=await decodeRoute(json(payload),dungeons,enemies);
      const variants=denseRouteCandidates(payload,dictionary);assert.equal(variants.length,5);
      for(const bytes of variants){
        assert.deepEqual(content(await decodeRoute(frame(bytes),dungeons,enemies)),content(expected));
        assert.deepEqual(content(await decodeRoute(frame(deflateRawSync(bytes),1),dungeons,enemies)),content(expected));
      }
      const shortest=await encodeRoute(expected,dungeon);
      assert.ok(shortest.length<=json(payload).length);
      assert.equal(await encodeRoute(await decodeRoute(shortest,dungeons,enemies),dungeon),shortest);
    }
  }
});

test('R5 rejects every byte truncation, trailing bytes, unknown flags/books, allocation counts and inflate bombs',async()=>{
  const fixture=fs.readFileSync(new URL('fixtures/compact-route-current-r5.txt',import.meta.url),'utf8').trim();
  const payload=decodeDenseRoute(Buffer.from(fixture.slice(3),'base64url').subarray(1));
  for(const bytes of denseRouteCandidates(payload,routeDictionary('Level.ID.'+payload[0]))){
    for(let length=0;length<bytes.length;length++)await assert.rejects(decodeRoute(frame(bytes.subarray(0,length)),dungeons,enemies));
    await assert.rejects(decodeRoute(frame(Buffer.concat([bytes,Buffer.from([0])])),dungeons,enemies));
    await assert.rejects(decodeRoute(frame(bytes,4),dungeons,enemies));
  }
  const unknown=new binaryIO.Writer();unknown.golomb(1000);unknown.golomb(0);
  await assert.rejects(decodeRoute(frame(unknown.bytes()),dungeons,enemies),/Unknown route codebook/);
  const excessive=new binaryIO.Writer();excessive.golomb(0);excessive.golomb(0);excessive.uint(1,2);excessive.golomb(0);excessive.golomb(10001);excessive.uint(2,2);
  await assert.rejects(decodeRoute(frame(excessive.bytes()),dungeons,enemies));
  await assert.rejects(decodeRoute(frame(deflateRawSync(Buffer.alloc(3_000_001)),1),dungeons,enemies),/too large/);
});

test('Frozen books cannot reinterpret future builds, while newly appended placements retain fallbacks',async()=>{
  const fixture=fs.readFileSync(new URL('fixtures/compact-route-current-r5.txt',import.meta.url),'utf8').trim();
  const payload=decodeDenseRoute(Buffer.from(fixture.slice(3),'base64url').subarray(1));
  const dictionary=routeDictionary('Level.ID.'+payload[0]);
  const futureBuild=structuredClone(payload);futureBuild[1]='future';
  assert.deepEqual(denseRouteCandidates(futureBuild,dictionary),[]);
  const d=dungeons.find(d=>d.id==='Level.ID.'+payload[0]);
  await assert.rejects(decodeRoute(fixture,[{...d,routeBuildId:'future'}],enemies),/another game build/);
  const future=structuredClone(payload);future[4][0][0].push(-10001);
  assert.equal(denseRouteCandidates(future,dictionary).length,2);
});
