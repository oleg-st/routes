// Convex envelope around marker discs. Handles one mob, lines and coincident points.
export function pullOutline(points,padding){
  if(!points.length)return [];
  const cloud=points.flatMap(([x,y])=>Array.from({length:20},(_,i)=>[x+Math.cos(i*Math.PI/10)*padding,y+Math.sin(i*Math.PI/10)*padding]));
  const sorted=[...new Map(cloud.map(p=>[p.join(','),p])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const half=ps=>{const h=[];for(const p of ps){while(h.length>1&&cross(h.at(-2),h.at(-1),p)<=0)h.pop();h.push(p);}return h;};
  return [...half(sorted).slice(0,-1),...half([...sorted].reverse()).slice(0,-1)];
}

// Includes the 1px outer stroke. All search distances scale with the label.
export const pullLabelRadius=12;

// Break ties consistently, starting at the upper left.
const labelDirections=Array.from({length:32},(_,i)=>{
  const step=i%2?(i+1)/2:-i/2;
  const angle=(step-12)*Math.PI/16;
  return {dx:Math.cos(angle),dy:Math.sin(angle)};
});

// Radii already include the label and its gap. Cap the score so distant
// objects don't influence which side wins. Arrow segments are capsules.
function labelClearance(x,y,obstacles,cap){
  let room=cap;
  for(const item of obstacles){
    let dx=x-item.x1,dy=y-item.y1;
    const r=item.r;
    if(item.length){
      const vx=item.x2-item.x1,vy=item.y2-item.y1;
      const t=Math.max(0,Math.min(1,(dx*vx+dy*vy)/(item.length*item.length)));
      dx-=vx*t;dy-=vy*t;
    }
    if(Math.abs(dx)>=r+room)continue;
    if(item.ry)dy*=r/item.ry;
    if(Math.abs(dy)>=r+room)continue;
    room=Math.min(room,Math.sqrt(dx*dx+dy*dy)-r);
  }
  return room;
}

// Build the outward normals once per contour, for its own label and for
// checking whether a nearby label would look attached to the wrong pull.
export function pullLabelArea(hull){
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const [x,y] of hull){
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  const cx=(left+right)/2,cy=(top+bottom)/2;
  const edges=hull.map(([x,y],i)=>{
    const [ex,ey]=hull[(i+1)%hull.length],dx=ey-y,dy=x-ex;
    const len=Math.hypot(dx,dy),nx=dx/len,ny=dy/len;
    return {nx,ny,dist:(x-cx)*nx+(y-cy)*ny};
  });
  // Intersection of center + t * (dx,dy) with the offset contour. A badge
  // extends the footprint only along the edges facing it.
  function ray(dx,dy,inset=0,bx=0,by=0){
    let t=Infinity;
    for(const e of edges){
      const dot=dx*e.nx+dy*e.ny;
      if(dot>0)t=Math.min(t,(e.dist-inset-Math.max(0,bx*e.nx+by*e.ny))/dot);
    }
    return t;
  }
  return {cx,cy,left,right,top,bottom,edges,ray};
}

export function pullLabelPosition(area,{unit,obstacles,badge,view,areas=[],anchor,previous,zoomStep=0}){
  const {left,right,top,bottom,cx,cy,edges}=area,[bx,by]=badge??[0,0];
  const radius=pullLabelRadius*unit,inset=radius+unit;
  const gap=radius/4,attached=radius-gap,stride=radius*2/3;
  const range=4*stride,reach=attached+range;
  const margin=reach+Math.max(Math.abs(bx),Math.abs(by))+inset;
  const neighbors=areas.filter(a=>a!==area&&a.left<=right+margin&&a.right>=left-margin&&
    a.top<=bottom+margin&&a.bottom>=top-margin);
  const nearby=obstacles.filter(({x1,y1,x2=x1,y2=y1,r,ry=r})=>
    Math.max(x1,x2)+r>=left-margin&&Math.min(x1,x2)-r<=right+margin&&
    Math.max(y1,y2)+ry>=top-margin&&Math.min(y1,y2)-ry<=bottom+margin);
  function room(x,y){
    const space=labelClearance(x,y,nearby,radius);
    return badge?Math.min(space,labelClearance(x+bx,y+by,nearby,radius)):space;
  }
  function nearOtherPull(x,y){
    for(const a of neighbors){
      if(x<a.left-inset||x>a.right+inset||y<a.top-inset||y>a.bottom+inset)continue;
      const dx=x-a.cx,dy=y-a.cy;
      if(!a.edges.some(e=>dx*e.nx+dy*e.ny>e.dist+inset))return true;
    }
    return false;
  }
  const crowded=(x,y)=>nearOtherPull(x,y)||!!badge&&nearOtherPull(x+bx,y+by);
  const fits=(x,y,pad)=>edges.every(e=>
    (x-cx)*e.nx+(y-cy)*e.ny+Math.max(0,bx*e.nx+by*e.ny)<=e.dist-pad);
  // At first placement search from the center. On zoom search from the
  // saved spot. Crossing another outline is preferable to obscuring an icon.
  if(anchor){
    const ax=anchor[0]-cx,ay=anchor[1]-cy,t=Math.min(1,area.ray(ax,ay,-attached));
    let x=cx+ax*t,y=cy+ay*t;
    // Limit drift to the scale change of this pull. Portraits can switch
    // sides during layout, but the number need not follow that movement.
    if(previous){
      const dx=x-previous[0],dy=y-previous[1],distance=Math.hypot(dx,dy);
      const step=Math.max(right-cx,bottom-cy)*zoomStep;
      if(distance>step){
        x=previous[0]+dx*step/distance;
        y=previous[1]+dy*step/distance;
      }
    }
    if(room(x,y)>=-unit&&fits(x,y,-reach))return [x,y];
    // Prefer a small local adjustment over moving to a different corner.
    // Other contours and the need for a connector only break distance ties.
    for(let d=gap;d<=2*reach;d+=gap){
      let closest,penalty=Infinity;
      for(const {dx,dy} of labelDirections){
        const px=x+d*dx,py=y+d*dy;
        if(room(px,py)<0||!fits(px,py,-reach))continue;
        const cost=Number(!fits(px,py,-attached))+Number(crowded(px,py));
        if(!cost)return [px,py];
        if(cost<penalty){closest=[px,py];penalty=cost;}
      }
      if(closest)return closest;
    }
  }

  if(fits(cx,cy,inset)&&room(cx,cy)>=0&&!crowded(cx,cy))return [cx,cy];
  const rays=labelDirections.map(({dx,dy})=>({dx,dy,inner:area.ray(dx,dy,inset,bx,by)}));
  let position,bestRank=Infinity,bestSpace=-Infinity;
  function consider(ray,distance,inside){
    const {dx,dy}=ray;
    const x=cx+distance*dx,y=cy+distance*dy,space=room(x,y);
    if(inside&&(space<0||!fits(x,y,inset-.001*unit)))return;
    const clipped=view&&(x-inset<view.x||x+bx+inset>view.x+view.w||y+by-inset<view.y||y+inset>view.y+view.h);
    // Keep an imperfect position only if the entire search is crowded.
    // Favor the upper left when several gaps offer comparable clearance.
    const rank=(space<0?2:0)+Number(crowded(x,y));
    const clearance=space-(dx+dy)*2*unit-(clipped?2*radius:0);
    if(rank<bestRank||rank===bestRank&&clearance>bestSpace){
      bestRank=rank;bestSpace=clearance;position=[x,y];
    }
  }
  // Prefer a nearby interior gap, then the inside edge. Limit the search
  // independently of the size of the polygon at high zoom.
  for(let d=stride;d<=range;d+=stride){
    for(const ray of rays)if(d<ray.inner)consider(ray,d,true);
    if(bestRank===0)return position;
  }
  for(const ray of rays)if(ray.inner>0)consider(ray,ray.inner,true);
  if(bestRank===0)return position;
  for(const ray of rays)consider(ray,area.ray(ray.dx,ray.dy),false);
  if(bestRank===0)return position;
  for(const ray of rays)ray.outer=area.ray(ray.dx,ray.dy,-attached);
  for(let extra=0;bestRank>0&&extra<=range;extra+=stride){
    for(const ray of rays)consider(ray,ray.outer+extra,false);
  }
  return position;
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
// arrowhead back past any portraits or other gates, starting nearest the exit.
export function warpstoneArrowTip(markers,{length,padding,head,y,reverse,exitPadding=padding}){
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
  const limit=length/2+head/2;
  // When the whole exit side is crowded, try the gap right next to the
  // exit before falling back to the middle of the arrow.
  const near=length-exitPadding;
  if(tip<limit&&exitPadding<padding&&blocked.every(([a,b])=>near<=a||near>=b))return near;
  return Math.max(tip,limit);
}

// Keep a single quadratic per lane. Split the offset between the near end
// and the control point, leaving the far end aimed at its portal.
export function warpstoneArrowPath(gates,{length,padding,head,lane,reverse,tip}){
  let start=padding,sy=lane*.75,cy=lane*1.25,ey=sy;
  const base=tip-head*.65;
  for(const gate of gates){
    const x=reverse?length-gate.x:gate.x,y=reverse?-gate.y:gate.y;
    // At a crowded exit the tip may already be as far back as allowed.
    // Reserve room for its wings as well as the narrower dashed shaft.
    const clearance=gate.r+(Math.abs(x-base)<gate.r+head?head*.5+3:5);
    if(x+clearance<=start||x-clearance>=base)continue;
    const tail=x<start+clearance?Math.min(start,gate.r+3):start;
    const t=Math.min(1,Math.max(0,(x-tail)/(base-tail)));
    const dy=(1-t)**2*sy+2*t*(1-t)*cy+t*t*ey-y;
    // Keep repeated trips on separate lanes around the same obstacle.
    const side=dy<0?-1:1,r=clearance+Math.max(0,side*lane)*.5;
    if(Math.abs(dy)>=r)continue;
    // At a crowded entrance, put the first dash nearer its own portal.
    start=tail;
    const offset=side*r-dy;
    if(t<.5){
      // Taper quickly after the entrance, keeping the far end straight.
      sy+=offset*(1-4*t*t)/(1-t)**2;
      cy+=offset*2*t/(1-t);
    }else{
      // Peak at the obstacle so the head points forward, even on short trips.
      cy+=offset/t;
      ey+=offset*(2*t-1)/(t*t);
    }
  }
  const mid=(start+base)/2;
  return {start,sy,mid,cy,base,ey,tip,angle:Math.atan2(ey-cy,tip-mid)};
}

// Reuse the SVG geometry in map coordinates. A straight arrow needs just
// one segment plus its head. Four chords suffice for a bent shaft at any zoom.
export function addWarpstoneLabelObstacles(out,path,head,toMap,unit){
  const {start,sy,cy,base,ey,tip,angle}=path;
  const count=sy===cy&&cy===ey?1:4;
  let [x1,y1]=toMap(start,sy);
  for(let i=1;i<=count;i++){
    const t=i/count;
    const [x2,y2]=toMap(start+(base-start)*t,(1-t)**2*sy+2*t*(1-t)*cy+t*t*ey);
    out.push({x1,y1,x2,y2,r:18*unit,length:Math.hypot(x2-x1,y2-y1)});
    x1=x2;y1=y2;
  }
  // The tip and both rear corners fit inside this disk, including on bends.
  const [x,y]=toMap(tip-head*.6*Math.cos(angle),ey-head*.6*Math.sin(angle));
  out.push({x1:x,y1:y,r:(15+head*.6)*unit});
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
