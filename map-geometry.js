// Convex envelope around marker discs. Handles one mob, lines and coincident points.
export function pullOutline(points,padding){
  if(!points.length)return [];
  const cloud=points.flatMap(([x,y])=>Array.from({length:20},(_,i)=>[x+Math.cos(i*Math.PI/10)*padding,y+Math.sin(i*Math.PI/10)*padding]));
  const sorted=[...new Map(cloud.map(p=>[p.join(','),p])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const half=ps=>{const h=[];for(const p of ps){while(h.length>1&&cross(h.at(-2),h.at(-1),p)<=0)h.pop();h.push(p);}return h;};
  return [...half(sorted).slice(0,-1),...half([...sorted].reverse()).slice(0,-1)];
}

// Only the label moves. Use the already positioned entrance ovals, padded
// by the number's radius, its stroke and a small gap in screen pixels.
export function pullLabelPosition(x,y,stones,unit,badge){
  if(!stones.length)return [x,y];
  const rx=12*stones[0].size+14*unit,ry=17*stones[0].size+14*unit;
  const covers=(dx,dy)=>(dx/rx)**2+(dy/ry)**2<1;
  if(!stones.some(({point:[sx,sy]})=>covers(x-sx,y-sy)||badge&&covers(x+badge[0]-sx,y+badge[1]-sy)))return [x,y];

  // Only for a collision, find the shortest clear shift along either axis.
  // Merge overlapping intervals so the shift can't cover a second entrance.
  const xs=[],ys=[];
  function block(dx,dy){
    if(Math.abs(dy)<ry){
      const span=rx*Math.sqrt(1-(dy/ry)**2);
      xs.push([dx-span,dx+span]);
    }
    if(Math.abs(dx)<rx){
      const span=ry*Math.sqrt(1-(dx/rx)**2);
      ys.push([dy-span,dy+span]);
    }
  }
  for(const {point:[sx,sy]} of stones){
    block(sx-x,sy-y);
    if(badge)block(sx-x-badge[0],sy-y-badge[1]);
  }
  function shift(ranges){
    let left=0,right=-Infinity;
    for(const [a,b] of ranges.sort((a,b)=>a[0]-b[0])){
      if(a>right){
        if(right>=0)break;
        left=a;
      }
      right=Math.max(right,b);
    }
    return -left<right?left:right;
  }
  const dx=shift(xs),dy=shift(ys);
  return Math.abs(dx)<Math.abs(dy)?[x+dx,y]:[x,y+dy];
}

// Use the original map positions so zoom and portrait separation cannot
// reverse a Shroud. Targets are either one entrance or the next pull's mobs.
export function shroudDestination(points,targets){
  if(points.length!==2||!targets.length)return null;
  const [a,b]=points.map(([x,y])=>targets.reduce((nearest,[mx,my])=>
    Math.min(nearest,(mx-x)**2+(my-y)**2),Infinity));
  return a===b?null:a<b?0:1;
}

// Marker coordinates are in pixels along the A → B axis. Move the entire
// arrowhead back past any portraits covering it, starting nearest the exit.
export function warpstoneArrowTip(markers,{length,padding,head,y,reverse}){
  const blocked=[];
  for(const marker of markers){
    const x=reverse?length-marker.x:marker.x,dy=(reverse?-marker.y:marker.y)-y;
    const r=marker.r+head*.42+2;
    if(Math.abs(dy)>=r||x+r+head<length/2)continue;
    const reach=Math.sqrt(r*r-dy*dy);
    blocked.push([x-reach,x+reach+head]);
  }
  let tip=length-padding;
  for(const [start,end] of blocked.sort((a,b)=>b[1]-a[1])){
    if(end<tip)break;
    tip=Math.min(tip,start);
  }
  return Math.max(tip,length/2+head/2);
}

// Resolve collisions in display space, starting from the source on every zoom.
// A displacement limit keeps dense groups near their real positions. Crowded
// overviews may retain some overlap rather than pushing icons across the map.
export function separateMarkerCenters(markers,gap=0,overlap=0,{tolerance=.001,maxChecks=1200000}={}){
  const placed=markers.map(({id,point,radius,maxDisplacement=Infinity})=>({id,x:point[0],y:point[1],ox:point[0],oy:point[1],radius,maxDisplacement})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if(!placed.length)return new Map();
  const cellSize=placed.reduce((size,p)=>Math.max(size,p.radius*2+gap),1),epsilonSquared=tolerance*tolerance;
  // Count candidate visits, including rejected pairs, to bound even coincident
  // crowds. A local cap distributes work instead of spending it on one mob.
  let checks=0;
  const neighborLimit=Math.max(64,Math.floor(maxChecks/placed.length/4));
  const move=(marker,dx,dy)=>{
    let x=marker.x+dx-marker.ox,y=marker.y+dy-marker.oy;
    const squared=x*x+y*y;
    if(squared>marker.maxDisplacement*marker.maxDisplacement){const ratio=marker.maxDisplacement/Math.sqrt(squared);x*=ratio;y*=ratio;}
    x+=marker.ox;y+=marker.oy;
    const mx=x-marker.x,my=y-marker.y;marker.x=x;marker.y=y;
    return mx*mx+my*my>epsilonSquared;
  };
  passes:for(let pass=0;pass<80;pass++){
    // Only nearby cells can collide; avoid comparing every mob on the map.
    // Numeric keys avoid allocating a string for every neighbor lookup.
    const cells=new Map();
    for(let i=0;i<placed.length;i++){
      const marker=placed[i],cx=Math.floor(marker.x/cellSize),cy=Math.floor(marker.y/cellSize);
      let column=cells.get(cx);if(!column)cells.set(cx,column=new Map());
      let bucket=column.get(cy);if(!bucket)column.set(cy,bucket=[]);bucket.push(i);
    }
    let moved=false,truncated=false;
    for(let i=0;i<placed.length;i++){
      const a=placed[i],cx=Math.floor(a.x/cellSize),cy=Math.floor(a.y/cellSize);
      let neighbors=0;
      nearby:for(let gx=cx-1;gx<=cx+1;gx++){
        const column=cells.get(gx);if(!column)continue;
        for(let gy=cy-1;gy<=cy+1;gy++){
          const bucket=column.get(gy);if(!bucket)continue;
          const offset=bucket.length>neighborLimit?(pass*31+i*17)%bucket.length:0;
          for(let k=0;k<bucket.length;k++){
            if(checks++>=maxChecks)break passes;
            if(neighbors++>=neighborLimit){truncated=true;break nearby;}
            const j=bucket[(k+offset)%bucket.length];if(j<=i)continue;
            const b=placed[j],dx=b.x-a.x,dy=b.y-a.y;
            // Portraits can overlap each other slightly. Fixed map symbols need
            // their full footprint, so only the movable neighbor yields space.
            const fixedA=a.maxDisplacement===0,fixedB=b.maxDisplacement===0;
            if(fixedA&&fixedB)continue;
            const allowance=fixedA||fixedB?0:2*Math.min(a.radius,b.radius)*overlap;
            const squared=dx*dx+dy*dy,minimum=a.radius+b.radius+gap-allowance;
            if(squared>=(minimum-tolerance)**2)continue;
            const distance=Math.sqrt(squared);
            const angle=(i*137.508+j*99.492)*Math.PI/180;
            const ux=distance?dx/distance:Math.cos(angle),uy=distance?dy/distance:Math.sin(angle);
            const shift=(minimum-distance)/(fixedA||fixedB?1:2);
            const da=!fixedA&&move(a,-ux*shift,-uy*shift),db=!fixedB&&move(b,ux*shift,uy*shift);
            if(da||db)moved=true;
          }
        }
      }
    }
    if(!moved&&!truncated)break;
  }
  return new Map(placed.map(({id,x,y})=>[id,[x,y]]));
}
