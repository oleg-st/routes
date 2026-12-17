import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pullOutline,pullLabelArea,pullLabelPosition,separateMarkerCenters,warpstoneArrowTip,warpstoneArrowPath,addWarpstoneLabelObstacles,shroudDestination} from '../map-geometry.js';
import {enemyMarkerRadius} from '../data/enemy-marker-sizes.js';
import {markerAnchor} from '../data/marker-anchors.js';
import {mapViews,mapCoordinates} from '../map-views.js';

test('Sinnari no longer needs a portrait override after native texture registration',()=>{
  const boss={placementId:'placement-2f08a0644a58616a92aee8c52e26e64e6160054dba296541b472deed07cee715',worldPosition:{x:17150.752,y:18276.22,z:3470.7163}};
  const original=structuredClone(boss),full={id:'Level.ID.DesertDunes:Full'};
  const point=markerAnchor(boss,full);
  assert.equal(point,null);
  assert.deepEqual(markerAnchor(boss,{id:'Level.ID.DesertDunes:Combined-v4',referenceId:'Level.ID.DesertDunes'}),point);
  assert.equal(markerAnchor(boss,{id:'Level.ID.DesertDunes:T_Map_DesertDunes_End'}),null);
  assert.equal(markerAnchor(boss,{id:'Level.ID.UrrakMarkets:Full'}),null);
  assert.equal(markerAnchor({placementId:'other'},full),null);
  assert.deepEqual(boss,original);
});

test('Game Vexira keeps her portrait inside the lair on both overviews without moving game coordinates',()=>{
  const dungeon=JSON.parse(fs.readFileSync(new URL('../data/dungeons.json',import.meta.url))).find(d=>d.id==='Level.ID.SpiderForest');
  const boss=dungeon.enemies.find(p=>p.placementId==='placement-custom-silken-vexira');
  assert.ok(boss.gameGuid);
  const original=structuredClone(boss),views=mapViews(dungeon);
  for(const view of views.filter(v=>v.sources)){
    const worldPoint=mapCoordinates(boss,view),point=markerAnchor(boss,view);
    assert.deepEqual(point,[3257.1428571428573,271.2365388960006]);
    assert.ok(worldPoint[1]<0,'The native spawn lies in the north section cropped from the overview');
    assert.deepEqual(mapCoordinates(boss,view),worldPoint,'Display anchors must not alter log/world projection');
    for(const mob of dungeon.enemies.filter(p=>p!==boss))assert.equal(markerAnchor(mob,view),null);
  }
  for(const view of dungeon.mapImages)assert.equal(markerAnchor(boss,view),null);
  assert.equal(markerAnchor(boss,{id:'Level.ID.DesertDunes:Full'}),null);
  assert.deepEqual(boss,original);
});

test('Pull numbers use the center, then a free spot along the inside edge',()=>{
  const area=pullLabelArea(pullOutline([[0,0]],60));
  assert.deepEqual(pullLabelPosition(area,{unit:1,obstacles:[]}),[0,0]);
  const gate={x1:0,y1:0,r:37,ry:44};
  const [x,y]=pullLabelPosition(area,{unit:1,obstacles:[gate]});
  assert.ok((x/gate.r)**2+(y/gate.ry)**2>=1);
  assert.ok(area.edges.every(e=>x*e.nx+y*e.ny<=e.dist-12));
});

test('A single portrait with no interior space gets a number attached to its contour',()=>{
  const area=pullLabelArea(pullOutline([[0,0]],20));
  const [x,y]=pullLabelPosition(area,{unit:1,obstacles:[{x1:0,y1:0,r:28}]});
  assert.ok(Math.hypot(x,y)>=28&&Math.hypot(x,y)<32);
});

test('Zoom keeps the original pull anchor even when the center or another side becomes free',()=>{
  const area=pullLabelArea(pullOutline([[0,0]],70));
  const anchor=[30,15],options={unit:.5,anchor,obstacles:[]};
  assert.deepEqual(pullLabelPosition(area,options),anchor);
  const gate={x1:23,y1:14,r:13,ry:16};
  const [x,y]=pullLabelPosition(area,{...options,obstacles:[gate]});
  assert.ok(((x-gate.x1)/gate.r)**2+((y-gate.y1)/gate.ry)**2>=1);
  assert.ok(Math.hypot(x-anchor[0],y-anchor[1])<=10);
  assert.deepEqual(pullLabelPosition(area,{...options,previous:[x,y]}),[x,y]);
  assert.deepEqual(pullLabelPosition(area,{...options,previous:[x,y],zoomStep:.2}),anchor);
});

test('A nearby outline cannot send the number to the other end of a long pull on zoom',()=>{
  const area=pullLabelArea(pullOutline([[-100,0],[100,0]],40));
  for(const side of [-1,1]){
    const anchor=[side*100,0],neighbor=pullLabelArea(pullOutline([anchor],30));
    const obstacles=[{x1:anchor[0],y1:10,r:20}];
    const [x,y]=pullLabelPosition(area,{unit:1,anchor,obstacles,areas:[area,neighbor]});
    assert.ok(Math.hypot(x-anchor[0],y-10)>=20);
    assert.ok(Math.hypot(x-anchor[0],y)<22);
  }
});

test('A pull label clears clustered entrance ovals, other labels and adjacent contours',()=>{
  const area=pullLabelArea(pullOutline([[0,0]],22));
  const neighbor=pullLabelArea(pullOutline([[40,0]],24));
  const obstacles=[-60,-30,0,30].map(x1=>({x1,y1:-30,r:26,ry:31}));
  obstacles.push({x1:-33,y1:16,r:26,ry:26});
  const place=()=>pullLabelPosition(area,{unit:1,obstacles,areas:[area,neighbor]});
  const [x,y]=place();
  for(const gate of obstacles)assert.ok(((x-gate.x1)/gate.r)**2+((y-gate.y1)/gate.ry)**2>=1);
  assert.ok(Math.hypot(x-40,y)>=24+12);
  obstacles.reverse();
  assert.deepEqual(place(),[x,y]);
});

test('A crowded perimeter can use the clear interior, including at the viewport edge',()=>{
  const area=pullLabelArea(pullOutline([[-45,-45],[45,45],[45,-45],[-45,45]],15));
  const obstacles=[];
  for(let d=-80;d<=80;d+=20)for(const edge of [-78,78]){
    obstacles.push({x1:d,y1:edge,r:24},{x1:edge,y1:d,r:24});
  }
  assert.deepEqual(pullLabelPosition(area,{unit:1,obstacles}),[0,0]);
  const view={x:-50,y:-50,w:100,h:100};
  assert.deepEqual(pullLabelPosition(area,{unit:1,obstacles:[],view}),[0,0]);
  const [x,y]=pullLabelPosition(area,{unit:1,obstacles:[...obstacles,{x1:0,y1:0,r:23}]});
  assert.ok(Math.hypot(x,y)>=23&&Math.max(Math.abs(x),Math.abs(y))<45);
});

test('small overlaps stay in place and deeper overlaps stop at 25% of the smaller diameter',()=>{
  const slight=[{id:'a',point:[0,0],radius:10},{id:'b',point:[16,0],radius:10}];
  const unchanged=separateMarkerCenters(slight,0,.25);
  for(const marker of slight)assert.deepEqual(unchanged.get(marker.id),marker.point);
  for(const radii of [[10,10],[10,30]]){
    const markers=[{id:'a',point:[0,0],radius:radii[0]},{id:'b',point:[5,0],radius:radii[1]}];
    const result=separateMarkerCenters(markers,0,.25),a=result.get('a'),b=result.get('b');
    const depth=radii[0]+radii[1]-Math.hypot(a[0]-b[0],a[1]-b[1]);
    assert.ok(Math.abs(depth/(2*Math.min(...radii))-.25)<1e-8);
  }
});

test('Fixed service markers keep their full radius and exact position next to a crowded pack',()=>{
  const stone={id:'warpstone:1:0',point:[50,45],radius:16,maxDisplacement:0};
  const pack=Array.from({length:4},(_,i)=>({id:'mob-'+i,point:[43+i,45+i],radius:8,maxDisplacement:40}));
  const layout=separateMarkerCenters([...pack,stone],0,.25);
  assert.deepEqual(layout.get(stone.id),stone.point);
  for(const mob of pack){
    const [x,y]=layout.get(mob.id);
    assert.ok(Math.hypot(x-50,y-45)>=stone.radius+mob.radius-.01);
  }
});

test('Shroud points to the end nearest the next pull regardless of drawing order',()=>{
  const points=[[10,20],[100,20]],targets=[[12,22],[85,20]];
  assert.equal(shroudDestination(points,targets),0);
  assert.equal(shroudDestination([...points].reverse(),targets),1);
  assert.equal(shroudDestination(points,[[101,19]]),1);
  assert.equal(shroudDestination(points,[[55,10]]),null);
  assert.equal(shroudDestination(points,[]),null);
  assert.equal(shroudDestination([points[0]],targets),null);
});

test('Warpstone arrowheads clear crowded exits in either direction and stay on the exit side',()=>{
  const arrow={length:200,padding:20,head:14,y:10,reverse:false};
  const pack=[{x:151,y:10,r:8},{x:177,y:10,r:8}];
  const tip=warpstoneArrowTip(pack,arrow);
  assert.ok(tip>100&&tip<143);
  assert.equal(warpstoneArrowTip(pack,{...arrow,y:-10}),180);
  assert.equal(warpstoneArrowTip(pack,{...arrow,reverse:true}),180);
  const mirrored=pack.map(({x,y,r})=>({x:200-x,y:-y,r}));
  assert.equal(warpstoneArrowTip(mirrored,{...arrow,reverse:true}),tip);
  assert.ok(warpstoneArrowTip([{x:145,y:10,r:55}],arrow)>100);
});

test('A crowded exit can use the free space just outside the portal rim',()=>{
  const arrow={length:110,padding:20,exitPadding:13,head:14,y:0};
  const pack=[{x:50,y:0,r:9},{x:65,y:8,r:9}];
  assert.equal(warpstoneArrowTip(pack,arrow),97);
  assert.equal(warpstoneArrowTip([...pack,{x:91,y:0,r:8}],arrow),62);
});

test('Warpstone lanes bend only at nearby gates in both directions',()=>{
  const options={length:200,padding:29,head:14,lane:0,tip:171};
  const straight=warpstoneArrowPath([],options);
  assert.deepEqual(warpstoneArrowPath([{x:32,y:-40,r:17}],options),straight);
  const gate={x:32,y:-10,r:17};
  const bend=warpstoneArrowPath([gate],options);
  assert.ok(bend.sy>0&&bend.start<straight.start);
  assert.equal(bend.ey,straight.ey);
  assert.deepEqual(warpstoneArrowPath([{x:168,y:10,r:17}],{...options,reverse:true}),bend);
  const atGate=lane=>{
    const {start,base,sy,cy,ey}=warpstoneArrowPath([gate],{...options,lane});
    const t=(gate.x-start)/(base-start);
    return (1-t)**2*sy+2*t*(1-t)*cy+t*t*ey;
  };
  assert.ok(atGate(-8)>gate.y+gate.r);
  assert.ok(atGate(8)-atGate(-8)>3);
});

test('A short Warpstone arrow keeps its full head clear of a gate near the tip',()=>{
  const gate={x:34,y:-8,r:6};
  const path=warpstoneArrowPath([gate],{length:70,padding:16,head:14,lane:0,tip:42});
  assert.ok(path.ey-6>gate.y+gate.r);
  assert.equal(path.angle,0);
});

test('A pull label and its badge clear the shaft, the head and nearby portals together',()=>{
  const obstacles=[{x1:120,y1:126,r:26,ry:31}];
  const path=warpstoneArrowPath([],{length:240,padding:20,head:14,lane:0,tip:220});
  addWarpstoneLabelObstacles(obstacles,path,14,(x,y)=>[x,y+100],1);
  for(const cx of [80,120,210]){
    const area=pullLabelArea(pullOutline([[cx,130]],19));
    const [x,y]=pullLabelPosition(area,{unit:1,obstacles,badge:[18,-9]});
    for(const [px,py] of [[x,y],[x+18,y-9]]){
      assert.ok(((px-120)/26)**2+((py-126)/31)**2>=1);
      assert.ok(Math.hypot(px-Math.max(20,Math.min(path.base,px)),py-100)>=18);
      assert.ok(Math.hypot(px-211.6,py-100)>=23.4);
    }
  }
});

test('marker radius grows continuously across zoom levels, including the former 1.5 threshold',()=>{
  for(const portraits of [true,false])for(const size of [4,6,12]){
    const base=enemyMarkerRadius(size,1,portraits);
    assert.equal(base,size+(portraits?3:0));
    const zooms=[.4,.7,1,1.4999,1.5,1.5001,2,4,8,12,16,24];
    const radii=zooms.map(zoom=>enemyMarkerRadius(size,zoom,portraits));
    for(let i=1;i<radii.length;i++){
      assert.ok(radii[i]>radii[i-1]);
      assert.ok(radii[i]/radii[i-1]<zooms[i]/zooms[i-1],'icons grow more slowly than map geometry');
    }
    assert.ok(radii.at(-1)/radii[9]>1.4,'icons keep growing between zoom 12 and 24');
    assert.ok(Math.abs(radii[5]-radii[3])/base<.001,'no sudden size jump at zoom 1.5');
  }
});

test('adjacent boss portraits separate without moving their encounter center or source placements',()=>{
  const markers=[{id:'a',point:[0,0],radius:40},{id:'b',point:[10,0],radius:40}];
  const original=structuredClone(markers),result=separateMarkerCenters(markers,6);
  assert.deepEqual(result.get('a'),[-38,0]);
  assert.deepEqual(result.get('b'),[48,0]);
  assert.deepEqual(markers,original);
});

test('coincident bosses remain finite and isolated bosses stay at their source position',()=>{
  const result=separateMarkerCenters([
    {id:'a',point:[0,0],radius:40},{id:'b',point:[0,0],radius:40},
    {id:'c',point:[0,0],radius:40},{id:'isolated',point:[1000,1000],radius:40},
  ],6);
  assert.deepEqual(result.get('isolated'),[1000,1000]);
  const near=['a','b','c'].map(id=>result.get(id));
  for(let i=0;i<near.length;i++)for(let j=i+1;j<near.length;j++)
    assert.ok(Math.hypot(near[i][0]-near[j][0],near[i][1]-near[j][1])>=85.999);
  assert.ok(Math.abs(near.reduce((sum,p)=>sum+p[0],0))<1e-8);
});

test('mixed-size packs separate consistently regardless of input order',()=>{
  const markers=Array.from({length:12},(_,i)=>({id:`mob-${i}`,point:[i%4*14,Math.floor(i/4)*14],radius:[9,12,15][i%3]}));
  const original=structuredClone(markers),result=separateMarkerCenters(markers,5);
  assert.deepEqual(result,separateMarkerCenters([...markers].reverse(),5));
  assert.deepEqual(markers,original);
  for(let i=0;i<markers.length;i++)for(let j=i+1;j<markers.length;j++){
    const a=result.get(markers[i].id),b=result.get(markers[j].id);
    assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])>=markers[i].radius+markers[j].radius+5-.01);
  }
});

test('dense overviews respect displacement limits and zooming in restores source positions',()=>{
  const markers=Array.from({length:25},(_,i)=>({id:`mob-${i}`,point:[i%5*4,Math.floor(i/5)*4],radius:10,maxDisplacement:20}));
  const result=separateMarkerCenters(markers,5);
  for(const marker of markers){
    const point=result.get(marker.id);
    assert.ok(Math.hypot(point[0]-marker.point[0],point[1]-marker.point[1])<=20.00001);
  }
  const zoomed=markers.map(marker=>({...marker,radius:1}));
  const detail=separateMarkerCenters(zoomed,.5);
  for(const marker of zoomed)assert.deepEqual(detail.get(marker.id),marker.point);
  assert.deepEqual(result,separateMarkerCenters(markers,5),'returning to the same zoom restores the same layout');
});

test('a bounded solve returns every dense marker deterministically without changing source positions',()=>{
  const markers=Array.from({length:1000},(_,i)=>({id:`mob-${i}`,point:[i%20,Math.floor(i/20)],radius:10,maxDisplacement:40}));
  const original=structuredClone(markers),options={maxChecks:5000,tolerance:.02};
  const result=separateMarkerCenters(markers,0,.25,options);
  assert.equal(result.size,markers.length);
  assert.deepEqual(result,separateMarkerCenters([...markers].reverse(),0,.25,options));
  assert.deepEqual(markers,original);
  for(const marker of markers){
    const [x,y]=result.get(marker.id);
    assert.ok(Number.isFinite(x)&&Number.isFinite(y));
    assert.ok(Math.hypot(x-marker.point[0],y-marker.point[1])<=40.00001);
  }
  const untouched=separateMarkerCenters(markers,0,.25,{maxChecks:0});
  for(const marker of markers)assert.deepEqual(untouched.get(marker.id),marker.point);
});
