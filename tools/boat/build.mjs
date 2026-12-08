/**
 * Boat asset pipeline — `npm run boat`
 * Reads public/models/source/Mirissa_Jetliner_59ft.glb and produces zone-preserving
 * web models + regenerates public/data/boat-hotspots.json. Keeps animated parts as
 * separate, named nodes (spec 2.2); merges the rest per (zone, material); quantize+meshopt.
 * Env overrides: RF=<ratio> simplify full, RE=<ratio> simplify exterior (default: full fidelity).
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, prune, meshopt, simplify, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;

const SRC = 'public/models/source/Mirissa_Jetliner_59ft.glb';
const OUT_DIR = 'public/models/web';
const HOTSPOTS = 'public/data/boat-hotspots.json';
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(path.dirname(HOTSPOTS), { recursive: true });

const ANIM = [/^Salon_SlidingDoor_Glass/,/^Salon_SlidingDoor_Frame/,/^EngineHatch_Panel_/,/^Propeller_.*(Blades|Hub)/,/^Rudder_.*Blade/,/^Radar_Dome/,/^FB_Helm_Wheel/,/^LowerHelm_Wheel/,/^Engine_.*Pulley/,/^Engine_.*DriveBelt/,/^Galley_Fridge/,/^Head_.*Door_Panel/,/^Foredeck_Hatch_Lid/,/^Windshield_Wiper/,/^Canopy_Canvas_Cloth/,/^Hull_Shell/,/_Chartplotter/,/^Salon_TV/];
const isAnim = (n) => ANIM.some((r) => r.test(n));
const ZONE_RULES = [
  ['Z_EngineRoom',['Engine_Port','Engine_Stbd','Generator','Battery','FuelTank','FuelLine','FreshWater_Tank','FireSuppression','EngineRoom','EngineHatch','BilgePump','Seacock','SeaStrainer','Exhaust','EngineBed','Bulkhead_EngineRoom']],
  ['Z_RunningGear',['Propeller','Shaft','ShaftCoupling','ShaftLog','StuffingBox','Strut','Rudder','TrimTab','Steering','Keel','Spray_Strake','Anode']],
  ['Z_Bow',['Anchor','Windlass','BowRoller','Stem_Bar']],
  ['Z_Foredeck',['Foredeck_Cushion','Foredeck_BackCushion','Foredeck_Teak','Foredeck_Hatch']],
  ['Z_Stairs',['Foredeck_To_Flybridge_Stairs']],
  ['Z_FBSeats',['FB_Seat']],['Z_FBHelm',['FB_Helm','FB_CaptainChair']],['Z_Canopy',['Canopy']],
  ['Z_Mast',['Mast','Radar','Searchlight','GPS_Puck','VHF_Antenna','Horn_Trumpet','NavLight','Stern_Light']],
  ['Z_LifeRings',['LifeRing']],['Z_Rails',['Flybridge','DeckRail','SternRail','Cleat','RubRail']],
  ['Z_Salon',['Salon']],['Z_Galley',['Galley']],['Z_LowerHelm',['LowerHelm','Windshield']],
  ['Z_HeadP',['Head_P']],['Z_HeadS',['Head_S']],['Z_Head',['Head']],['Z_Cabin',['FwdCabin','Companionway']],
  ['Z_AftDeck',['AftDeck','AftLadder','LifeJacket','FireExtinguisher','Loose','LadderWell']],
  ['Z_Boarding',['TransomLadder','JetlinerSign','Banner_Stern']],
  ['Z_Hull',['HullName','HullLength','JetlinerSign_WhaleTail','Banner','Hull','Keel','Deck_','Fascia']],
];
const zoneOf = (n) => { for (const [z,ps] of ZONE_RULES) if (ps.some(p=>n.startsWith(p))) return z; return 'Z_Structure'; };
const INTERIOR = new Set(['Z_Salon','Z_Galley','Z_LowerHelm','Z_HeadP','Z_HeadS','Z_Head','Z_Cabin','Z_EngineRoom']);

const tP=(m,x,y,z)=>[m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]];
function normalMat(m){const a=m[0],b=m[1],c=m[2],d=m[4],e=m[5],f=m[6],g=m[8],h=m[9],i=m[10];const A=e*i-f*h,B=f*g-d*i,C=d*h-e*g,det=a*A+b*B+c*C||1e-9,id=1/det;return [A*id,(c*h-b*i)*id,(b*f-c*e)*id,B*id,(a*i-c*g)*id,(c*d-a*f)*id,C*id,(b*g-a*h)*id,(a*e-b*d)*id];}
const tN=(nm,x,y,z)=>{let X=nm[0]*x+nm[3]*y+nm[6]*z,Y=nm[1]*x+nm[4]*y+nm[7]*z,Z=nm[2]*x+nm[5]*y+nm[8]*z;const l=Math.hypot(X,Y,Z)||1;return [X/l,Y/l,Z/l];};
const collect=(doc)=>{const out=[];const walk=(n)=>{if(n.getMesh())out.push(n);n.listChildren().forEach(walk);};doc.getRoot().listScenes()[0].listChildren().forEach(walk);return out;};
const worldMatrix=(n)=> typeof n.getWorldMatrix==='function'?n.getWorldMatrix():n.getMatrix();

function buildZoned(doc,{dropInterior=false}={}){
  const root=doc.getRoot(); const nodes=collect(doc); const zoneNode={}; const newScene=doc.createScene('Boat');
  const getZone=(z)=>{if(!zoneNode[z]){const zn=doc.createNode(z);newScene.addChild(zn);zoneNode[z]=zn;}return zoneNode[z];};
  const buckets=new Map(); const mats=root.listMaterials(); const mi=(m)=>m?mats.indexOf(m):-1; let animCount=0;
  for(const node of nodes){ const name=node.getName()||''; const z=zoneOf(name); if(dropInterior&&INTERIOR.has(z))continue;
    const M=worldMatrix(node),NM=normalMat(M);
    for(const prim of node.getMesh().listPrimitives()){ const pos=prim.getAttribute('POSITION'); if(!pos)continue; const nrm=prim.getAttribute('NORMAL'); const idxA=prim.getIndices();
      const pa=pos.getArray(),na=nrm?nrm.getArray():null,count=pos.getCount();
      const wp=new Float32Array(count*3),wn=na?new Float32Array(count*3):null;
      for(let i=0;i<count;i++){const [x,y,z2]=tP(M,pa[i*3],pa[i*3+1],pa[i*3+2]);wp[i*3]=x;wp[i*3+1]=y;wp[i*3+2]=z2;if(na){const[nx,ny,nz]=tN(NM,na[i*3],na[i*3+1],na[i*3+2]);wn[i*3]=nx;wn[i*3+1]=ny;wn[i*3+2]=nz;}}
      const idx=idxA?Array.from(idxA.getArray()):[...Array(count).keys()]; const mat=prim.getMaterial();
      if(isAnim(name)){ const np=doc.createPrimitive().setMaterial(mat);
        np.setAttribute('POSITION',doc.createAccessor().setType('VEC3').setArray(wp));
        if(wn)np.setAttribute('NORMAL',doc.createAccessor().setType('VEC3').setArray(wn));
        np.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)));
        getZone(z).addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(np))); animCount++;
      } else { const key=z+'|'+mi(mat)+'|'+(wn?'N':'n'); let b=buckets.get(key); if(!b){b={z,mat,nrm:wn?[]:null,pos:[],idx:[],base:0};buckets.set(key,b);}
        for(let i=0;i<wp.length;i++)b.pos.push(wp[i]); if(b.nrm&&wn)for(let i=0;i<wn.length;i++)b.nrm.push(wn[i]); for(const ii of idx)b.idx.push(ii+b.base); b.base+=count; }
    }
  }
  let merged=0;
  for(const [,b] of buckets){ const np=doc.createPrimitive().setMaterial(b.mat);
    np.setAttribute('POSITION',doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.pos)));
    if(b.nrm)np.setAttribute('NORMAL',doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.nrm)));
    np.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(b.idx)));
    getZone(b.z).addChild(doc.createNode(b.z+'_m'+mi(b.mat)).setMesh(doc.createMesh(b.z+'_static').addPrimitive(np))); merged++;
  }
  root.setDefaultScene(newScene); for(const s of root.listScenes())if(s!==newScene)s.dispose();
  return {animCount,merged,zones:Object.keys(zoneNode)};
}
function stats(doc){ const scene=doc.getRoot().listScenes()[0]; let tris=0,dc=0; const perZone={};
  for(const zn of scene.listChildren()){ const z=zn.getName(); perZone[z]={tris:0,dc:0};
    const walk=(n)=>{const me=n.getMesh();if(me)for(const p of me.listPrimitives()){dc++;perZone[z].dc++;const idx=p.getIndices();const t=idx?idx.getCount()/3:p.getAttribute('POSITION').getCount()/3;tris+=t;perZone[z].tris+=t;}n.listChildren().forEach(walk);};
    walk(zn);
  } return {tris,dc,perZone};
}
async function make(label,outfile,{dropInterior=false,simplifyRatio=null}={}){
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
  const doc=await io.read(SRC); const info=buildZoned(doc,{dropInterior});
  await doc.transform(weld({toleranceNormal:0.5}),dedup(),prune());
  if(simplifyRatio)await doc.transform(simplify({simplifier:MeshoptSimplifier,ratio:simplifyRatio,error:0.001}));
  await doc.transform(quantize({quantizePosition:14,quantizeNormal:10}),meshopt({encoder:MeshoptEncoder,level:'high'}));
  await io.write(outfile,doc); return {label,outfile,sz:fs.statSync(outfile).size,...stats(doc),...info};
}

// ---------- hotspots ----------
const FEATURES=[
 ['bow','Bow: anchor, windlass, bow roller',['Anchor','Windlass','BowRoller','Stem_Bar']],
 ['foredeck','Foredeck lounge',['Foredeck_Cushion','Foredeck_BackCushion','Foredeck_Teak','Foredeck_Hatch']],
 ['stairs','Stairs to upper deck',['Foredeck_To_Flybridge_Stairs']],
 ['fb_seats','Upper deck seating',['FB_Seat']],['fb_helm','Upper helm & captain chair',['FB_Helm','FB_CaptainChair']],
 ['canopy','Canopy',['Canopy']],['mast','Mast, radar, lights',['Mast','Radar','Searchlight','GPS_Puck','VHF_Antenna','Horn_Trumpet','NavLight','Stern_Light']],
 ['life_rings','Life rings',['LifeRing']],['rails','Upper rails',['Flybridge_Rail','Flybridge_Stanchion','DeckRail','SternRail']],
 ['salon','Salon',['Salon']],['galley','Galley',['Galley']],['lower_helm','Lower helm',['LowerHelm','Windshield']],
 ['head_p','Washroom (port)',['Head_P']],['head_s','Washroom (starboard)',['Head_S']],['cabin','Forward cabin',['FwdCabin','Companionway']],
 ['aft_deck','Aft deck',['AftDeck','AftLadder','LifeJacket','FireExtinguisher','Loose']],
 ['boarding','Boarding: transom ladder & sign',['TransomLadder','JetlinerSign','Banner_Stern']],
 ['engine_room','Engine room',['Engine_Port','Engine_Stbd','Generator','Battery','FuelTank','FreshWater_Tank','FireSuppression','EngineRoom','EngineHatch','BilgePump','Seacock','SeaStrainer']],
 ['running_gear','Running gear: props, rudders',['Propeller','Shaft','Strut','Rudder','TrimTab','Steering','Keel','Spray_Strake']],
 ['hull','Hull graphics',['HullName','HullLength','JetlinerSign_WhaleTail']],
];
function genHotspots(){
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS); const doc=io.readSync?io.readSync(SRC):null;
}
async function genHotspotsAsync(){
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS); const doc=await io.read(SRC);
  const nodes=collect(doc); const out={generatedFrom:path.basename(SRC),units:'metres',note:'Regenerated by tools/boat/build.mjs from node prefixes. x=stern->bow, y=up, z=beam(+stbd).',features:{}};
  let seats=0;
  for(const [id,title,prefixes] of FEATURES){ let mn=[Infinity,Infinity,Infinity],mx=[-Infinity,-Infinity,-Infinity],nn=0;
    for(const node of nodes){ const name=node.getName()||''; if(!prefixes.some(p=>name.startsWith(p)))continue; nn++; const M=worldMatrix(node);
      for(const prim of node.getMesh().listPrimitives()){ const pa=prim.getAttribute('POSITION'); if(!pa)continue; const a=pa.getArray(),c=pa.getCount(),step=Math.max(1,Math.floor(c/400));
        for(let i=0;i<c;i+=step){const [x,y,z]=tP(M,a[i*3],a[i*3+1],a[i*3+2]);if(x<mn[0])mn[0]=x;if(y<mn[1])mn[1]=y;if(z<mn[2])mn[2]=z;if(x>mx[0])mx[0]=x;if(y>mx[1])mx[1]=y;if(z>mx[2])mx[2]=z;}
      }
    }
    if(id==='fb_seats') seats=nn;
    if(!nn){out.features[id]={title,nodes:0};continue;}
    const ctr=[(mn[0]+mx[0])/2,(mn[1]+mx[1])/2,(mn[2]+mx[2])/2].map(v=>+v.toFixed(3));
    out.features[id]={title,nodes:nn,center:ctr,size:[mx[0]-mn[0],mx[1]-mn[1],mx[2]-mn[2]].map(v=>+v.toFixed(3)),anchor:[ctr[0],+mx[1].toFixed(3),ctr[2]]};
  }
  fs.writeFileSync(HOTSPOTS,JSON.stringify(out,null,2));
  return {features:Object.keys(out.features).length, seats};
}

const RF=process.env.RF?+process.env.RF:null, RE=process.env.RE?+process.env.RE:null;
const hs=await genHotspotsAsync();
const full=await make('FULL',path.join(OUT_DIR,'jetliner-59ft.glb'),{simplifyRatio:RF});
const ext=await make('EXTERIOR',path.join(OUT_DIR,'jetliner-59ft-exterior.glb'),{dropInterior:true,simplifyRatio:RE});
const mb=(b)=>(b/1048576).toFixed(2)+' MB';
console.log('\n================ BOAT PIPELINE REPORT ================');
console.log('hotspots:',hs.features,'features ->',HOTSPOTS,'| upper-deck seat nodes:',hs.seats);
for(const r of [full,ext]){
  console.log(`\n${r.label}  ${r.outfile}`);
  console.log('  size',mb(r.sz),'| draw calls',r.dc,'| triangles',Math.round(r.tris).toLocaleString(),'| anim nodes',r.animCount,'| merged',r.merged,'| zones',r.zones.length);
}
console.log('\nper-zone (FULL)  tris / drawcalls');
Object.entries(full.perZone).sort((a,b)=>b[1].tris-a[1].tris).forEach(([z,v])=>console.log('  '+z.padEnd(14),String(Math.round(v.tris)).padStart(7),'/',v.dc));
