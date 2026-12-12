import * as T from './three.module.min.js';
import { GLTFLoader } from './addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './addons/libs/meshopt_decoder.module.js';
import { clone as skClone } from './addons/utils/SkeletonUtils.js';
import { createSoundscape } from './soundscape/soundscape-engine.js';
import soundProgram from './soundscape/soundscape-program.js';
const $=s=>document.querySelector(s), canvas=$('#desert');
// Layered haze: far air pools in the hollows and thins over crests, so ridges separate into pale planes.
{const C=T.ShaderChunk;
C.fog_pars_vertex=C.fog_pars_vertex+'\n#ifdef USE_FOG\nvarying vec3 vFogWP;\n#endif';
C.fog_vertex=C.fog_vertex+'\n#ifdef USE_FOG\n{vec4 fw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nfw=instanceMatrix*fw;\n#endif\nvFogWP=(modelMatrix*fw).xyz;}\n#endif';
C.fog_pars_fragment=C.fog_pars_fragment+'\n#ifdef USE_FOG\nvarying vec3 vFogWP;\n#endif';
C.fog_fragment=C.fog_fragment.replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );','float hz=exp(-max(vFogWP.y-1.,0.)*.09);fogFactor=clamp(fogFactor+.6*smoothstep(8.,110.,vFogDepth)*(.35+.65*hz),0.,.92);\ngl_FragColor.rgb = mix( gl_FragColor.rgb, mix(fogColor, vec3(.80,.62,.60), .55*hz), fogFactor );');}
let renderer;try{renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});}catch(e){$('#fallback').style.display='block';throw e;}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.setSize(innerWidth,innerHeight);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
// Camera floor for the caravan animals. eb78's Camel reads as a living animal from
// 5 m out; at 4 m the muzzle and the hooves read as geometry, at 3 m it is plainly a
// game asset. Measured 12 Dec 2026 by rendering the model at 3,4,5,6,8,10,12,15 and
// 20 m in this scene's backlight and in side light. The floor is set one metre inside
// the measured edge on purpose: a floor set at the edge is a floor that a camera ease
// or a viewport resize will cross. Re-shoot that series before changing this number.
const CAMEL_MIN_DIST=6;
// The caravan encounter view is anchored to the caravan CENTRE at a fixed world
// bearing, not to the lead camel's heading. Heading-relative framing swept the
// camera a full turn with the walk cycle, so for roughly a quarter of it a dune
// sat between camera and animals and the button showed empty sand. A fixed
// bearing on the sun's side keeps the four of them front-lit and in view at
// every phase; because the camera no longer moves with the animals there is
// nothing to snap between frames. Distance and height are the shipped ones.
const CARAVAN_VIEW_BEARING=2.61;  // rad, world bearing from the caravan centre, sun side
const CARAVAN_VIEW_DIST=24;       // m from the caravan centre
const CARAVAN_VIEW_LIFT=9;        // m above the caravan centre's ground
const scene=new T.Scene(), camera=new T.PerspectiveCamera(62,innerWidth/innerHeight,.12,1600);scene.background=new T.Color('#e9b98c');scene.fog=new T.FogExp2('#ecc39a',.0016);
const hemi=new T.HemisphereLight(0xffe2c4,0x7a5238,1.7);scene.add(hemi);
const sunlight=new T.DirectionalLight(0xffc08a,2.6);sunlight.castShadow=true;sunlight.shadow.mapSize.set(2048,2048);Object.assign(sunlight.shadow.camera,{left:-46,right:46,top:46,bottom:-46,near:1,far:500});sunlight.shadow.bias=-.00035;sunlight.shadow.normalBias=.06;sunlight.shadow.camera.updateProjectionMatrix();
scene.add(sunlight);scene.add(sunlight.target);
let seed=311;const rand=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646},range=(a,b)=>a+(b-a)*rand();
const mat=(color,roughness=.92,flat=true)=>new T.MeshStandardMaterial({color,roughness,flatShading:flat});
// Sky dome: vertical gradient plus a sun-side glow, lerped per chapter.
const skyU={top:{value:new T.Color('#8fb4d6')},zen:{value:new T.Color('#8fb4d6')},hor:{value:new T.Color('#f7c489')},sunDir:{value:new T.Vector3(.92,.14,.22)},glow:{value:new T.Color('#ffb36b')},glowAmt:{value:1.1},sunLang:{value:1},night:{value:0}};
const skyDome=new T.Mesh(new T.SphereGeometry(980,32,16),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,fog:false,uniforms:skyU,vertexShader:`varying vec3 vd;void main(){vd=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec3 vd;uniform vec3 top,hor,glow,sunDir,zen;uniform float glowAmt,sunLang,night;
void main(){
  vec3 d=normalize(vd);
  vec3 sd=normalize(sunDir);
  vec3 col=mix(hor,top,pow(max(d.y,0.),.55));
  col=mix(col,zen,smoothstep(.10,.42,d.y)*sunLang);
  col=mix(col,hor*1.04+glow*.05,exp(-abs(d.y)*7.)*.6);
  float cs=clamp(dot(d,sd),-1.,1.);
  float s=max(cs,0.);
  float ang=acos(cs);
  float hz=exp(-abs(d.y)*3.0);
  // chapters other than first light keep the glow they were tuned with
  col+=glow*(pow(s,18.)*.9+pow(s,3.)*.22)*glowAmt*(1.-sunLang);
  // first light: warmth that hugs the horizon, a hot core, a wide soft bloom
  vec3 hot=mix(glow,vec3(1.,.93,.82),.40);
  float tint=clamp((.26*pow(s,3.4)+.26*pow(s,16.)+.24*pow(s,90.))*(.18+.82*hz)+.34*pow(s,1.6)*hz*hz*hz,0.,.95);
  col=mix(col,hot,tint*sunLang);
  col+=vec3(1.,.88,.70)*(pow(s,700.)*.40+pow(s,120.)*.26+pow(s,25.)*.10)*(.55+.45*hz)*sunLang;
  // the disc: soft limb, warm core, warm rim
  float R=.024;
  float disc=1.-smoothstep(R*.72,R*1.06,ang);
  float mu=sqrt(max(0.,1.-pow(min(ang/R,1.),2.)));
  vec3 sc=mix(vec3(1.,.68,.34),vec3(1.,.98,.94),pow(mu,.50));
  col=mix(col,sc,disc*(1.-night));
  gl_FragColor=vec4(col,1.);
}`}));
skyDome.frustumCulled=false;const skyRig=new T.Group();skyRig.add(skyDome);scene.add(skyRig);
// Dune field: sinuous sharp-crested ridge families over a broad swell, with an oasis basin.
function ridge(t){t=t-Math.floor(t);return Math.pow(Math.sin(Math.PI*Math.pow(t,.72)),1.15);}
function wadiD(x,z){const a=x-38,b=z+30;const f=a*.675-b*.737,u=a*.737+b*.675;return [u-4*Math.sin(f*.09),f];}
function dune(x,z){
const u1=(x*.94+z*.34)*.016+.55*Math.sin(z*.006+1.3)+.3*Math.sin(x*.004);
const u2=(x*.5-z*.86)*.011+.5*Math.sin(x*.005+4.0);
const dx0=x-58,dz0=z-42,of=1-.8*Math.exp(-(dx0*dx0+dz0*dz0)/(2*30*30));let h=(11*ridge(u1)+6.5*ridge(u2))*of;
h+=7*Math.sin(x*.0042+1.0)*Math.sin(z*.0037+2.0);
h+=.35*Math.sin(x*.35+Math.sin(z*.3))*Math.sin(z*.31);
h+=16*Math.exp(-((z+128)*(z+128))/(2*45*45))*(.75+.25*Math.sin(x*.012));
const dx=dx0,dz=dz0;h-=6*Math.exp(-(dx*dx+dz*dz)/(2*20*20));
{const [wd,wu]=wadiD(x,z);h-=0*Math.exp(-(wd*wd)/(2*5*5))*Math.exp(-Math.pow(wu/40,4));}
{const _r=Math.hypot(dx0,dz0);if(_r<34){const _m=Math.min(1,Math.max(0,(_r-5)/9))*(1-Math.min(1,Math.max(0,(_r-20)/14)));h+=_m*(0.62*Math.sin(dx0*0.26+1.7)*Math.sin(dz0*0.23-0.5)+0.34*Math.sin(dx0*0.15-1.1)*Math.cos(dz0*0.19+0.8));}}
return h;}
function meshHeight(x,z){
const CS=760/320,gx=(x+380)/CS,gz=(z+380)/CS;
const ix=Math.max(0,Math.min(319,Math.floor(gx))),iz=Math.max(0,Math.min(319,Math.floor(gz)));
const fx=gx-ix,fz=gz-iz,x0=-380+ix*CS,z0=-380+iz*CS;
const h00=dune(x0,z0),h10=dune(x0+CS,z0),h01=dune(x0,z0+CS),h11=dune(x0+CS,z0+CS);
return fx>=fz?h00+(h10-h00)*fx+(h11-h10)*fz:h00+(h11-h01)*fx+(h01-h00)*fz;}
const geo=new T.PlaneGeometry(760,760,320,320);geo.rotateX(-Math.PI/2);
{const p=geo.attributes.position;let hmin=1e9,hmax=-1e9;const hs=new Float32Array(p.count);
for(let i=0;i<p.count;i++){const h=dune(p.getX(i),p.getZ(i));hs[i]=h;p.setY(i,h);if(h<hmin)hmin=h;if(h>hmax)hmax=h;}
geo.computeVertexNormals();const n=geo.attributes.normal,colors=new Float32Array(p.count*3);
const base=new T.Color('#e2a869'),dark=new T.Color('#9c6a38'),light=new T.Color('#f7e0ae'),crestC=new T.Color('#ffeec4'),troughC=new T.Color('#b97a45'),c=new T.Color();
for(let i=0;i<p.count;i++){const t=(hs[i]-hmin)/(hmax-hmin),ny=n.getY(i);
c.copy(base).lerp(dark,Math.min(.52,Math.max(0,(1-ny)*2.0)));{const ix=i%321,iz=(i/321)|0;if(ix>4&&ix<316&&iz>4&&iz<316){const R=4,lap=(4*hs[i]-hs[i-R]-hs[i+R]-hs[i-321*R]-hs[i+321*R])/R;c.lerp(crestC,Math.max(0,Math.min(1,lap*.35))*.28);c.lerp(troughC,Math.max(0,Math.min(1,-lap*.3))*.08);}}
c.lerp(light,Math.max(0,Math.min(1,(t-.55)*2.2))*.7);
const v2=1+.05*Math.sin(p.getX(i)*.02)*Math.sin(p.getZ(i)*.017);
colors[i*3]=c.r*v2;colors[i*3+1]=c.g*v2;colors[i*3+2]=c.b*v2;}
geo.setAttribute('color',new T.BufferAttribute(colors,3));}
const rippleTex = (() => {
  const N = 1024, cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const x = cv.getContext("2d"), d = x.createImageData(N, N);
  const hsh = (i, j, per) => {
    i = ((i % per) + per) % per; j = ((j % per) + per) % per;
    const s = Math.sin(i * 127.1 + j * 311.7 + per * 7.13) * 43758.5453;
    return s - Math.floor(s);
  };
  const vn = (u, w, per) => {
    const i = Math.floor(u), j = Math.floor(w), fu = u - i, fw = w - j;
    const su = fu * fu * (3 - 2 * fu), sw = fw * fw * (3 - 2 * fw);
    const a = hsh(i, j, per), b = hsh(i + 1, j, per), c = hsh(i, j + 1, per), e = hsh(i + 1, j + 1, per);
    const top = a + (b - a) * su, bot = c + (e - c) * su;
    return top + (bot - top) * sw;
  };
  const fbm = (u, w, per, o) => {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let k = 0; k < o; k++) { s += a * vn(u * f, w * f, per * f); n += a; a *= 0.5; f *= 2; }
    return s / n;
  };
  const P = 6, CYC = 9, TAU = 6.28318;
  const cl = (v, a, b) => Math.min(b, Math.max(a, v));
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = i / N, w = j / N;
      const drift = fbm(u, w, P, 3);
      const rot = 0.62 + (fbm(u + 0.31, w + 0.77, P, 2) - 0.5) * 1.25;
      // two ripple families at different wavelengths and headings; a slow mask
      // decides which one owns the ground, so crests meet and split instead of
      // running as one sheet
      const mixB = cl((fbm(u * 0.55 + 0.71, w * 0.55 + 0.19, P, 2) - 0.40) / 0.22, 0, 1);
      // warp the along-crest coordinate so the local wavelength compresses and
      // stretches across the field instead of holding one even spacing
      const warp = (fbm(u * 1.9 + 0.11, w * 1.9 + 0.53, P, 2) - 0.5) * 0.55;
      const cuA = (u * Math.cos(rot) + w * Math.sin(rot)) * (1 + warp * 0.6) + warp;
      const rotB = rot + 0.55;
      const cuB = (u * Math.cos(rotB) + w * Math.sin(rotB)) * (1 - warp * 0.4);
      const phA = TAU * (cuA * CYC + (drift - 0.5) * 1.9);
      const phB = TAU * (cuB * CYC * 1.35 + (drift - 0.5) * 1.1);
      // amplitude fades along each crest, so ridges emerge and die out
      const ampA = 0.42 + 0.58 * fbm(u * 2.7 + 0.05, w * 2.7 + 0.44, P, 2);
      const ampB = 0.30 + 0.70 * fbm(u * 3.1 + 0.62, w * 3.1 + 0.08, P, 2);
      const crest = Math.pow(0.5 + 0.5 * Math.sin(phA), 1.7) * ampA * (1 - mixB)
                  + Math.pow(0.5 + 0.5 * Math.sin(phB), 1.7) * ampB * mixB;
      const fine1 = Math.sin(phA * 3.0 + drift * 9.0) * 0.10 * ampA;
      const fine2 = Math.sin(phB * 7.0 - drift * 15.0) * 0.05 * ampB;
      const patch = cl((fbm(u * 0.7 + 0.13, w * 0.7 + 0.61, P, 2) - 0.24) / 0.24, 0, 1);
      const grain = vn(u * 430, w * 430, 430) * 0.4 + vn(u * 220, w * 220, 220) * 0.35 + vn(u * 90, w * 90, 90) * 0.25;
      let val = 0.40 + patch * (0.52 * crest - 0.18 + fine1 + fine2) + (grain - 0.5) * 0.40 + (drift - 0.5) * 0.10;
      val = Math.max(0, Math.min(1, val));
      const k = (j * N + i) * 4;
      d.data[k] = d.data[k + 1] = d.data[k + 2] = Math.floor(val * 255);
      d.data[k + 3] = 255;
    }
  x.putImageData(d, 0, 0);
  const t = new T.CanvasTexture(cv);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(20, 20);
  t.anisotropy = 8;
  return t;
})();
const sandMat=new T.MeshStandardMaterial({vertexColors:true,roughness:.96,bumpMap:rippleTex,bumpScale:2.0});sandMat.onBeforeCompile=sh=>{sh.uniforms.uSun=skyU.sunDir;sh.uniforms.uGl=skyU.glowAmt;sh.uniforms.uNew=skyU.sunLang;sh.uniforms.uPool={value:new T.Vector2(oasisC.x,oasisC.z)};sh.uniforms.uWaterY={value:waterY};sh.vertexShader=sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvWPos=(modelMatrix*vec4(transformed,1.0)).xyz;vSlope=normalize(objectNormal).y;').replace('void main() {','varying vec3 vWPos;varying float vSlope;\nvoid main() {');sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>','{vec3 sv=normalize((viewMatrix*vec4(uSun,0.)).xyz);vec3 vd=normalize(vViewPosition);float nv=clamp(dot(normal,vd),0.,1.);float rim=pow(1.-nv,2.2)*smoothstep(-.05,.55,dot(normal,sv));float ld=smoothstep(-.12,.38,dot(normal,sv));outgoingLight*=mix(mix(.80,1.,ld),1.,uNew)*mix(1.,vec3(.96,.93,1.04).x,0.)*1.0;outgoingLight=mix(outgoingLight,outgoingLight*vec3(.93,.95,1.08),(1.-ld)*(.6*(1.-uNew)+.30*uNew));outgoingLight+=vec3(1.,.6,.28)*rim*.26*clamp(uGl,0.,1.2)*(1.-smoothstep(40.,260.,length(vViewPosition))*.5)*(1.-uNew);float _wd=length(vWPos.xz-uPool);float _wh=vWPos.y-uWaterY;float _wet=clamp((1.0-smoothstep(0.05,0.85,_wh))*smoothstep(-0.60,0.02,_wh)*(1.0-smoothstep(6.0,17.0,_wd)),0.0,1.0);outgoingLight*=mix(1.0,0.52,_wet);outgoingLight=mix(outgoingLight,outgoingLight*vec3(.86,.87,.88),_wet);}\n#include <opaque_fragment>').replace('void main() {','uniform vec3 uSun;uniform float uGl,uNew;uniform vec2 uPool;uniform float uWaterY;varying vec3 vWPos;\nvoid main() {');sh.fragmentShader=sh.fragmentShader.replace('#include <bumpmap_pars_fragment>',T.ShaderChunk.bumpmap_pars_fragment.replace('uniform float bumpScale;','uniform float bumpScale;varying float vSlope;float bumpFade(){return (1.-smoothstep(12.,72.,length(vViewPosition)))*smoothstep(0.34,0.82,vSlope);}').replace(/\bbumpScale\s*\*/g,'bumpScale*bumpFade()*'));};
const floor=new T.Mesh(geo,sandMat);floor.receiveShadow=true;scene.add(floor);
const dummy=new T.Object3D(),v=(x,y,z)=>new T.Vector3(x,y,z),up=v(0,1,0);
const batches={};function inst(key,geoI,color,max=3000){if(!batches[key]){const isRock=/^rock/.test(key);const mesh=new T.InstancedMesh(geoI,mat(isRock?'#ffffff':color,.92,!/^(rock|shrub)/.test(key)),max);mesh.count=0;mesh.frustumCulled=false;mesh.castShadow=true;
if(isRock){const m=mesh.material;m.vertexColors=true;
 // Baked contact shading: a stone is darker where it meets the ground, so the
 // scatter stops reading as pale discs hovering over the sand. Per-instance
 // colour below supplies the variation; this supplies the anchor.
 if(!geoI.getAttribute('color')){const pos=geoI.getAttribute('position');const col=new Float32Array(pos.count*3);let mn=1e9,mx=-1e9;
  for(let i=0;i<pos.count;i++){const y=pos.getY(i);if(y<mn)mn=y;if(y>mx)mx=y;}
  const rng=(mx-mn)||1;for(let i=0;i<pos.count;i++){const t=(pos.getY(i)-mn)/rng;const k=.60+.40*t;col[i*3]=col[i*3+1]=col[i*3+2]=k;}
  geoI.setAttribute('color',new T.BufferAttribute(col,3));}}
if(/^rock(2|3|Soft)?$/.test(key)){const m=mesh.material;m.onBeforeCompile=sh=>{sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vOP;').replace('#include <begin_vertex>','#include <begin_vertex>\nvOP=position;');
sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vOP;float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}').replace('#include <color_fragment>','#include <color_fragment>\n{float st=.5+.5*sin(vOP.y*22.+n3(vOP*3.)*3.);float bd=n3(vec3(vOP.x*9.,vOP.y*55.,vOP.z*9.));float gr=n3(vOP*46.);float lo=n3(vOP*5.);diffuseColor.rgb*=.78+.22*st*(.6+.4*bd);diffuseColor.rgb*=.86+.28*gr;diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.12,1.0,.86),lo);diffuseColor.rgb*=1.-.18*smoothstep(.55,.0,vOP.y+.15)*(1.-lo);}');};}
scene.add(mesh);batches[key]=mesh;}return batches[key];}
function stamp(key,geoI,color,p,s,rot){const b=inst(key,geoI,color);dummy.position.copy(p);dummy.scale.copy(s);dummy.quaternion.copy(rot||new T.Quaternion());dummy.updateMatrix();const _i=b.count++;b.setMatrixAt(_i,dummy.matrix);
 if(/^rock/.test(key)){const c=new T.Color(color);const r=((_i*97)%31)/31;c.multiplyScalar(.76+r*.36);b.setColorAt(_i,c);if(b.instanceColor)b.instanceColor.needsUpdate=true;}}
// Scattered stone and dry shrubs on the regs between dunes.
const makeRock=(seed,np,flat,mixF,brk)=>{let q=seed;const R=()=>{q=(q*16807)%2147483647;return q/2147483647;};
const g0=new T.IcosahedronGeometry(1,5),p=g0.attributes.position;
const planes=[];for(let k=0;k<np;k++){const a=R()*6.28,e=(R()-.3)*1.3;planes.push([Math.cos(a)*Math.cos(e),Math.sin(e)*flat,Math.sin(a)*Math.cos(e),.6+R()*.32]);}
for(let k=0;k<np*.8;k++){const a=R()*6.28,e=(R()-.2)*1.4;planes.push([Math.cos(a)*Math.cos(e),Math.sin(e)*flat,Math.sin(a)*Math.cos(e),.86+R()*.1]);}
if(brk){planes.push([.93,.22,.2,.46],[.7,-.5,-.5,.52]);}
const o1=R()*9,o2=R()*9;
for(let i=0;i<p.count;i++){let x=p.getX(i),y=p.getY(i),z=p.getZ(i);const n=1+.12*Math.sin(x*3.1+z*2.3+o1)+.07*Math.sin(y*5.3+x*4.1+o2);x*=n;y*=n;z*=n;
for(const[nx,ny,nz,d]of planes){const t=x*nx+y*ny+z*nz-d;if(t>0){const k=t-.05*Math.tanh(t*9);x-=nx*k;y-=ny*k;z-=nz*k;}}
y+=.03*Math.sin(y*26+x*1.5+o1);
const gr=.011*Math.sin(x*61+o1)*Math.sin(z*53+o2)+.007*Math.sin(y*83+x*71)+.02*Math.sin(x*17+y*13+o2)*Math.sin(z*19+o1)+.012*Math.sin(x*37+z*31+y*29)*Math.sin(y*41+o1);x+=gr*.7;y+=gr;z+=gr*.7;
p.setXYZ(i,x,Math.max(y,-.4),z);}
g0.computeVertexNormals();const sm=g0.attributes.normal.array.slice();
const g=g0.toNonIndexed();g.computeVertexNormals();const fl=g.attributes.normal,sg=g0.toNonIndexed().attributes.normal;
for(let i=0;i<fl.count;i++){const a=fl.getX(i)*mixF+sg.getX(i)*(1-mixF),b=fl.getY(i)*mixF+sg.getY(i)*(1-mixF),c=fl.getZ(i)*mixF+sg.getZ(i)*(1-mixF),l=Math.hypot(a,b,c)||1;fl.setXYZ(i,a/l,b/l,c/l);}
return g;};
const rockGeo=makeRock(77,9,1,.55),rockGeo2=makeRock(5,7,.6,.5),rockGeo3=makeRock(19,10,.8,.55,1),shrubGeo=(()=>{const g=new T.IcosahedronGeometry(.55,4),p=g.attributes.position,N=new Float32Array(p.count*3);for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),l=Math.hypot(x,y,z)||1,n=1+.22*Math.sin(x*9+z*7)+.12*Math.sin(y*11+x*5);N[i*3]=x/l;N[i*3+1]=y/l;N[i*3+2]=z/l;p.setXYZ(i,x*n*1.15,Math.max(y*n*.7,-.1)+.18,z*n*1.15);}g.setAttribute('normal',new T.BufferAttribute(N,3));return g;})();
// Round 6: weathered outcrops. Rocks come in clusters of one big slab with smaller blocks fallen downwind, flattened, bedded, half buried.
for(let k=0;k<16;k++){const a=range(0,6.28),r0=range(20,145),cx=Math.sin(a)*r0,cz=Math.cos(a)*r0,n=3+Math.floor(range(0,5)),big=range(.45,1.1),yaw0=range(0,3.14);
for(let j=0;j<n;j++){const sc=j===0?big:big*range(.18,.5),off=j===0?0:range(1.2,3.6)*big,ang=yaw0+range(-.6,.6),x=cx+Math.cos(ang)*off,z=cz+Math.sin(ang)*off;
if(Math.hypot(x-58,z-42)<12.5)continue;/* never drop an outcrop into the pool (oasis at 58,42, rim 10.4) */
{let _mn=1e9;for(let _a=0;_a<8;_a++){_mn=Math.min(_mn,dune(x+Math.cos(_a*.785)*10,z+Math.sin(_a*.785)*10));}if(dune(x,z)-_mn>1.4)continue;}stamp(['rock','rock2','rock3'][(j+k)%3],[rockGeo,rockGeo2,rockGeo3][(j+k)%3],(j+k)%3?'#9a7753':'#7d5d41',v(x,dune(x,z)-sc*.30,z),v(sc*range(1.3,2.0),sc*range(.45,.8),sc*range(.9,1.4)),new T.Quaternion().setFromEuler(new T.Euler(range(-.12,.12),yaw0+range(-.3,.3),range(-.14,.14))));}}
for(let i=0;i<90;i++){const a=range(0,6.28),r=range(24,150),x=Math.sin(a)*r,z=Math.cos(a)*r,s=range(.35,.8);if(Math.hypot(x-58,z-42)<11.5)continue;for(let k=0;k<3;k++){stamp('shrub',shrubGeo,k?'#7d6b3f':'#6b5c33',v(x+range(-.4,.4),dune(x,z)+.3*s,z+range(-.4,.4)),v(s,s*range(.8,1.3),s),new T.Quaternion().setFromEuler(new T.Euler(range(-.3,.3),range(0,6),range(-.3,.3))));}}
// The oasis: a pool, a ring of true date palms, tall grass.
const oasisC=v(58,0,42);oasisC.y=dune(oasisC.x,oasisC.z);
/* ---- pool: organic shoreline, wet rim, depth gradient, ripple-following light ---- */
const _s0=seed;
let _ps=987654321;const rr=(a,b)=>{_ps=(_ps*16807)%2147483647;return a+(_ps/2147483647)*(b-a);};
const waterY=oasisC.y+0.44;
/* shoreline is where the ground crosses the water level, not a disc radius */
function shoreR(a){
  const ca=Math.cos(a),sa=Math.sin(a),w=waterY+0.10;
  let h0=dune(oasisC.x,oasisC.z)-w;
  for(let r=0.5;r<30;r+=0.35){
    const h=dune(oasisC.x+ca*r,oasisC.z+sa*r)-w;
    if(h>0){const f=(0-h0)/(h-h0);return (r-0.35)+0.35*f;}
    h0=h;
  }
  return 8.5;
}
function poolDisc(rings,seg,RS){
  const P=[],A=[],R=[],I=[],D=[];
  const dep=(x,z)=>Math.max(0,Math.min(1,(waterY-dune(x,z))*0.30));
  P.push(0,0,0);A.push(0);R.push(0);D.push(dep(oasisC.x,oasisC.z));
  for(let r=1;r<=rings;r++){const f=1-Math.pow(1-r/rings,2.4);/* pack rings at the shoreline */
    for(let k=0;k<seg;k++){const a=k/seg*Math.PI*2,rad=RS[k]*f;
      P.push(Math.cos(a)*rad,0,Math.sin(a)*rad);A.push(a);R.push(f);
      D.push(dep(oasisC.x+Math.cos(a)*rad,oasisC.z+Math.sin(a)*rad));}}
  for(let k=0;k<seg;k++)I.push(0,1+(k+1)%seg,1+k);
  for(let r=1;r<rings;r++){const b0=1+(r-1)*seg,b1=1+r*seg;
    for(let k=0;k<seg;k++){const k2=(k+1)%seg;I.push(b0+k,b1+k2,b0+k2,b0+k,b1+k,b1+k2);}}
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(P,3));
  g.setAttribute('aA',new T.Float32BufferAttribute(A,1));
  g.setAttribute('aR',new T.Float32BufferAttribute(R,1));
  g.setAttribute('aD',new T.Float32BufferAttribute(D,1));
  g.setIndex(I);g.computeVertexNormals();return g;
}
const _NT=384,_TBL=(()=>{const t=[];for(let k=0;k<_NT;k++)t.push(shoreR(k/_NT*6.28319));return t;})();
const _TMAX=_TBL.reduce((m,v2)=>Math.max(m,v2),0);
const _PSEG=Math.min(480,Math.max(192,Math.ceil(6.28319*_TMAX*1.05/0.22)));
const _PRS=(()=>{const A2=[];for(let k=0;k<_PSEG;k++){const u=k/_PSEG*_NT,i0=Math.floor(u),f=u-i0;A2.push((_TBL[i0%_NT]*(1-f)+_TBL[(i0+1)%_NT]*f)*1.05);}return A2;})();
const pool=new T.Mesh(poolDisc(24,_PSEG,_PRS),new T.ShaderMaterial({
  side:T.DoubleSide,transparent:true,
  uniforms:{time:{value:0},night:{value:0},ctr:{value:oasisC.clone()},uSun:skyU.sunDir,uSky:skyU.hor,uTop:skyU.top},
  vertexShader:'varying vec3 w;varying float vR;varying float vD;attribute float aR;attribute float aD;void main(){vR=aR;vD=aD;w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 w;varying float vR;varying float vD;
    uniform float time,night;uniform vec3 uSun,uSky,uTop,ctr;
    float h(vec2 p){return sin(dot(p,vec2(0.9272,0.3746))*1.7)+0.50*sin(dot(p,vec2(-0.7071,0.7071))*2.6+1.3)+0.25*sin(dot(p,vec2(0.6428,-0.7660))*4.7+4.1);}
    void main(){
      vec2 p=w.xz;float t=time;
      float dist=length(cameraPosition-w);
      vec2 q=p*1.25;
      q+=0.55*vec2(sin(q.y*0.63+t*0.15),cos(q.x*0.57-t*0.18));
      float e=0.09;
      float n0=h(q+t*0.05);
      float nx=h(q+vec2(e,0.0)+t*0.05)-n0;
      float nz=h(q+vec2(0.0,e)+t*0.05)-n0;
      float _edge=1.0-smoothstep(0.88,1.0,vR);
      float amp=0.72*_edge*mix(1.0,0.40,smoothstep(15.0,46.0,dist));
      vec3 N=normalize(vec3(-nx*amp,1.0,-nz*amp));
      vec3 V=normalize(cameraPosition-w);
      float fres=pow(1.0-max(dot(N,V),0.0),5.0);
      float flatF=pow(1.0-max(V.y,0.0),4.0);
      vec3 Rv=reflect(-V,N);float up=clamp(Rv.y,0.0,1.0);
      vec3 skyC=mix(uSky,uTop,pow(up,0.55));
      vec3 shallow=vec3(.23,.44,.39),deep=vec3(.032,.110,.135);
      float dep=vD*3.3333;/* aD is depth*0.30; deepest point in this pool is 0.94 */
      vec3 body=mix(shallow,deep,pow(clamp(dep/0.70,0.0,1.0),0.55));
      float far=smoothstep(0.20,1.0,vR);
      float big=0.5+0.5*sin(dot(p,vec2(0.313,0.221))*0.85+t*0.06);
      float graze=pow(1.0-max(V.y,0.0),2.2);
      vec2 vdir=normalize(cameraPosition.xz-ctr.xz);
      float side=dot(normalize(p-ctr.xz+vec2(1e-4)),vdir);
      float farK=smoothstep(0.30,-0.85,side);
      float refl=clamp(0.08+0.30*farK+0.20*graze+0.03*big*far,0.0,0.42);
      vec3 col=mix(body,skyC*1.05,refl);
      vec3 Hv=normalize(normalize(uSun)+V);
      float spec=pow(max(dot(N,Hv),0.0),180.0);
      float glint=pow(max(dot(N,Hv),0.0),26.0)*0.30;
      col+=vec3(1.0,.97,.88)*(spec*2.2+glint*0.8);
      vec3 nit=mix(vec3(.015,.045,.105),vec3(.16,.24,.40),fres*0.6+0.22);
      nit+=vec3(.65,.78,1.0)*spec*0.6;
      float alpha=mix(0.22,1.0,smoothstep(0.0,0.20,dep));
      alpha=mix(alpha,1.0,night);
      gl_FragColor=vec4(mix(col,nit,night),alpha);
    }`
}));
pool.position.set(oasisC.x,waterY,oasisC.z);
scene.add(pool);
/* ---- wet shore: a damp band on the sand itself, following the waterline ---- */
{
  const SEG=_PSEG,P2=[],A2=[],I2=[],OFF=[-2.20,-1.20,-0.50,0.0,0.35,0.90,1.70,2.90],AL=[0.26,0.40,0.58,0.80,0.86,0.60,0.28,0.0];
  for(let k=0;k<=SEG;k++){
    const kk=k%SEG,a=kk/SEG*Math.PI*2,R=_PRS[kk];
    for(let j=0;j<8;j++){
      const wL=Math.max(0,Math.cos(a-2.05)),sh=1-0.50*wL,off=OFF[j]*(OFF[j]>0?sh:1),r=R+off,x=oasisC.x+Math.cos(a)*r,z=oasisC.z+Math.sin(a)*r;
      P2.push(x,meshHeight(x,z)+0.05+0.010*j,z);A2.push(AL[j]*(j>=6?1-0.45*wL:1));
    }
  }
  for(let k=0;k<SEG;k++){const b=k*8,b2=((k+1)%SEG)*8;
    for(let j=0;j<7;j++)I2.push(b+j,b2+j,b2+j+1,b+j,b2+j+1,b+j+1);}
  const g2=new T.BufferGeometry();
  g2.setAttribute('position',new T.Float32BufferAttribute(P2,3));
  g2.setAttribute('aA',new T.Float32BufferAttribute(A2,1));
  g2.setIndex(I2);g2.computeVertexNormals();
  const shore=new T.Mesh(g2,new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-3,
    uniforms:{night:{value:0}},
    vertexShader:'attribute float aA;varying float vA;void main(){vA=aA;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying float vA;uniform float night;void main(){vec3 c=mix(vec3(0.44,0.26,0.11),vec3(0.10,0.09,0.10),night);gl_FragColor=vec4(c,vA*0.86);}'}));
  shore.renderOrder=1;scene.add(shore);
}
/* ---- palms: a crowd, not a chorus line ---- */
{
  const P=[],Cc=[],I=[];let vi=0;
  const tc=new T.Color(),tc2=new T.Color();
  const pushV=(p,c)=>{P.push(p.x,p.y,p.z);Cc.push(c.r,c.g,c.b);return vi++;};
  function addGeo(g,m4,color){const pa=g.attributes.position,nv=pa.count,base=vi,ve=new T.Vector3();
    tc.set(color);for(let i=0;i<nv;i++){ve.fromBufferAttribute(pa,i).applyMatrix4(m4);pushV(ve,tc);}
    const ia=g.index;if(ia)for(let i=0;i<ia.count;i++)I.push(base+ia.getX(i));else for(let i=0;i<nv;i++)I.push(base+i);}
  const FP=[],FC=[],FU=[],FI=[];let fvi=0;const tc3=new T.Color(),tc4=new T.Color();
  const pushF=(x,y,z,c,u,v2)=>{FP.push(x,y,z);FC.push(c.r,c.g,c.b);FU.push(u,v2);return fvi++;};
  const frondTex=(()=>{
    const W=256,H=1024,cv=document.createElement('canvas');cv.width=W;cv.height=H;
    const g2=cv.getContext('2d');g2.clearRect(0,0,W,H);
    g2.fillStyle='#ffffff';g2.strokeStyle='#ffffff';g2.lineJoin='round';g2.lineCap='round';
    const N=26,env=t=>Math.sin(Math.PI*Math.pow(t,0.58));
    g2.beginPath();g2.moveTo(W/2,H*0.005);
    for(let k=0;k<=N*2;k++){const t=k/(N*2),hh=W*0.485*env(t),tooth=(k%2)?0.82:1.0;
      g2.lineTo(W/2-hh*tooth,H*(0.005+t*0.985));}
    for(let k=N*2;k>=0;k--){const t=k/(N*2),hh=W*0.485*env(t),tooth=(k%2)?0.82:1.0;
      g2.lineTo(W/2+hh*tooth,H*(0.005+t*0.985));}
    g2.closePath();g2.fill();
    g2.globalCompositeOperation='destination-out';g2.lineWidth=4.5;g2.beginPath();
    for(let k=1;k<N*2;k++){const t=k/(N*2),hh=W*0.485*env(t)*0.96,y=H*(0.005+t*0.985);
      g2.moveTo(W/2-hh*0.20,y+7);g2.lineTo(W/2-hh*1.02,y-7);
      g2.moveTo(W/2+hh*0.20,y+7);g2.lineTo(W/2+hh*1.02,y-7);}
    g2.stroke();g2.globalCompositeOperation='source-over';
    g2.lineWidth=6;g2.beginPath();g2.moveTo(W/2,8);g2.lineTo(W/2,H-10);g2.stroke();
    const tx=new T.CanvasTexture(cv);tx.anisotropy=8;tx.generateMipmaps=false;tx.minFilter=T.LinearFilter;tx.magFilter=T.LinearFilter;return tx;
  })();
  function frond(bx,by,bz,yaw,e0,e1,L,c0,c1,twist){
    const S=10,dx=Math.cos(yaw),dz=Math.sin(yaw),px=-dz,pz=dx,wmax=L*0.055;
    let cx=bx,cy=by,cz=bz,prev=-1;
    for(let s=0;s<=S;s++){
      const t=s/S,w=wmax*(0.26+0.74*Math.sin(Math.PI*Math.min(1,t*1.12)))*(1-0.22*t),up=w*0.55;
      tc.copy(c0).lerp(c1,Math.min(1,t*1.1));
      tc2.copy(tc).multiplyScalar(0.98);
      const a=pushF(cx+px*w,cy+up,cz+pz*w,tc2,0,t);
      const b=pushF(cx,cy+w*0.12,cz,tc,0.5,t);
      const c=pushF(cx-px*w,cy+up,cz-pz*w,tc2,1,t);
      if(prev>=0){FI.push(prev,prev+1,a,a,prev+1,b);FI.push(prev+1,prev+2,b,b,prev+2,c);}
      prev=a;
      const tt=t*t*(3-2*t),ang=e0+(e1-e0)*tt,ds=L/S;
      cx+=dx*Math.cos(ang)*ds;cy+=Math.sin(ang)*ds;cz+=dz*Math.cos(ang)*ds;
    }
  }
  function palm(x,z,h,leanA,leanAmt,sd){
    const rings=11,sides=7,rsc=0.82+0.42*((sd*13.7)%1),bend=0.5+((sd*7.3)%1);
    let prev=null;
    for(let r=0;r<=rings;r++){
      const t=r/rings;
      const cx=x+Math.cos(leanA)*leanAmt*t*t*h+Math.cos(leanA+1.57)*Math.sin(t*3.14)*0.12*bend*h*0.06;
      const cz=z+Math.sin(leanA)*leanAmt*t*t*h+Math.sin(leanA+1.57)*Math.sin(t*3.14)*0.12*bend*h*0.06;
      const y=t*h;
      const rad=(0.31-0.155*t)*rsc*(1+0.11*Math.sin(t*rings*2.6+sd*7))*(1+0.06*Math.sin(t*rings*0.9+sd*3));
      const ring=[];
      for(let s=0;s<sides;s++){
        const a=(s/sides)*Math.PI*2;
        const shade=0.20+0.09*Math.sin(t*rings*2.6+sd*7)+0.05*Math.sin(a*3+sd);
        tc.setHSL(0.075,0.26,shade);
        ring.push(pushV(v(cx+Math.cos(a)*rad,y,cz+Math.sin(a)*rad),tc));
      }
      if(prev)for(let s=0;s<sides;s++){const s2=(s+1)%sides;
        I.push(prev[s],prev[s2],ring[s],prev[s2],ring[s2],ring[s]);}
      prev=ring;
    }
    const tx=x+Math.cos(leanA)*leanAmt*h,tz=z+Math.sin(leanA)*leanAmt*h;
    const top=v(tx,h,tz);
    const dry=((sd*5.1)%1)<0.28;
    const hue=dry?0.115:0.262+0.048*((sd*3.7)%1);
    const sat=dry?0.40:0.46+0.20*((sd*9.1)%1);
    const lig=0.048+0.052*((sd*2.3)%1);
    const g0=new T.Color().setHSL(hue,sat*1.20,lig),g1=new T.Color().setHSL(hue+0.015,sat*1.05,lig+0.062);
    const b0=new T.Color('#7d5c31'),b1=new T.Color('#4c351a');
    const NF=112+Math.floor(((sd*17.3)%1)*24);
    const Lc=0.46*h*(0.90+0.20*((sd*11.9)%1));
    const crownH=0.30*h;
    for(let j=0;j<NF;j++){
      const yaw=(j/NF)*6.28+sd,tier=j%3;
      const yb=top.y+(tier===0?crownH*0.26:0);
      const jit=0.10*Math.sin(sd*3.1+j*1.7);
      const fs2=0.80+0.40*((sd+j*2.93)%1);
      const f0=tc3.copy(g0).multiplyScalar(fs2),f1=tc4.copy(g1).multiplyScalar(fs2);
      if(tier===0)frond(top.x,yb,top.z,yaw,1.35+jit,0.55+jit,Lc*0.92,f0,f1,sd+j);
      else if(tier===1)frond(top.x,yb,top.z,yaw,0.95+jit,-0.22+jit,Lc,f0,f1,sd+j);
      else frond(top.x,yb,top.z,yaw,0.45+jit,-0.80+jit,Lc*0.96,f0,f1,sd+j);
    }
    const SK=9+Math.floor(((sd*4.4)%1)*5);
    for(let j=0;j<SK;j++){
      const yaw=(j/SK)*6.28+sd+0.4;
      const back=0.5+0.5*Math.cos(yaw-(leanA+Math.PI));
      const Ls=Lc*(0.62+0.30*back)*(0.85+0.30*((sd+j*0.7)%1));
      frond(top.x,top.y-0.02,top.z,yaw,-0.24-0.12*back,-1.85-0.30*back,Ls,b0,b1,sd+j);
    }
    if(((sd*7.7)%1)<0.45){
      const m=new T.Matrix4();
      for(let d=0;d<7;d++){const a=rr(0,6.28),r2=rr(0.1,0.3);
        m.makeTranslation(top.x+Math.cos(a)*r2,top.y-rr(0.1,0.55),top.z+Math.sin(a)*r2);
        addGeo(new T.OctahedronGeometry(0.09,0),m,'#c8781e');}
    }
  }
  const spots=[];
  for(let i=0;i<12;i++){
    const a=(i/12)*6.28+rr(-0.22,0.22),r=rr(9.6,15.2);
    spots.push([oasisC.x+Math.sin(a)*r,oasisC.z+Math.cos(a)*r,a]);
  }
  spots.push([52,38,0],[64,47,0.4]);
  /* placement pass: the two crowns that stood between the camera and the water are
     moved out to the flanks; the left palm sits 17.9 units out, crown small and whole. */
  spots[7][0]=44.0;spots[7][1]=49.0;
  spots[8][0]=69.0;spots[8][1]=38.0;
  spots[9][0]=46.0;spots[9][1]=41.7;
  /* a palm needs a stride of dry ground between trunk and water, so a spot
     whose ground sits at or below the waterline is pushed outward until it clears */
  for(const sp of spots){
    const a=sp[2],dx=sp[0]-oasisC.x,dz=sp[1]-oasisC.z,d0=Math.hypot(dx,dz)||1;
    for(let k=0;k<24&&dune(sp[0],sp[1])<waterY+0.9;k++){
      const r=d0+0.45*(k+1);sp[0]=oasisC.x+dx/d0*r;sp[1]=oasisC.z+dz/d0*r;
    }
    const h=rr(4.2,7.6),leanA=a+rr(-0.9,0.9),leanAmt=rr(0.03,0.30),sd=rr(0,6.28);
    palm(sp[0],sp[1],h,leanA,leanAmt,sd);
  }
  const pg=new T.BufferGeometry();
  pg.setAttribute('position',new T.BufferAttribute(new Float32Array(P),3));
  pg.setAttribute('color',new T.BufferAttribute(new Float32Array(Cc),3));
  pg.setIndex(I);pg.computeVertexNormals();
  const palms=new T.Mesh(pg,new T.MeshStandardMaterial({vertexColors:true,roughness:0.88,side:T.DoubleSide}));
  palms.castShadow=true;palms.receiveShadow=true;scene.add(palms);
  const fg=new T.BufferGeometry();
  fg.setAttribute('position',new T.BufferAttribute(new Float32Array(FP),3));
  fg.setAttribute('color',new T.BufferAttribute(new Float32Array(FC),3));
  fg.setAttribute('uv',new T.BufferAttribute(new Float32Array(FU),2));
  fg.setIndex(FI);fg.computeVertexNormals();
  const fronds=new T.Mesh(fg,new T.MeshStandardMaterial({map:frondTex,alphaTest:0.42,vertexColors:true,roughness:0.86,side:T.DoubleSide}));
  fronds.castShadow=true;fronds.receiveShadow=true;scene.add(fronds);
  /* contact shadow: soft dark patch where each trunk meets the sand */
  {
    const CP=[],CA=[],CI=[];let cv=0;
    for(const [x,z] of spots){
      const R=1.05+0.6*(((x*7.1+z*3.3)%1)+1)%1,seg=18,gy=dune(x,z)+0.05;
      CP.push(x,gy,z);CA.push(0.30);
      for(let k=0;k<=seg;k++){
        const a=(k/seg)*Math.PI*2;
        CP.push(x+Math.cos(a)*R,gy,z+Math.sin(a)*R);CA.push(0.0);
      }
      for(let k=0;k<seg;k++)CI.push(0,1+(k+1)%(seg+1),1+k);
      cv+=seg+2;
    }
    const cg=new T.BufferGeometry();
    cg.setAttribute('position',new T.Float32BufferAttribute(CP,3));
    cg.setAttribute('aA',new T.Float32BufferAttribute(CA,1));
    cg.setIndex(CI);cg.computeVertexNormals();
    const cs=new T.Mesh(cg,new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,
      vertexShader:'attribute float aA;varying float vA;void main(){vA=aA;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying float vA;void main(){gl_FragColor=vec4(0.30,0.19,0.10,vA);}'}));
    cs.renderOrder=1;scene.add(cs);
  }
}
  /* Stones: clustered, angular, three-colour palette, kept off the dune faces. */
  {
    const rockGeo4=makeRock(53,7,0.55,1.0,1),rockGeo5=makeRock(97,4,0.5,1.0,1);
    const slope=(x,z)=>{const e=1.3;const gx=(dune(x+e,z)-dune(x-e,z))/(2*e),gz=(dune(x,z+e)-dune(x,z-e))/(2*e);return Math.hypot(gx,gz);};
    const ok=(x,z)=>slope(x,z)<0.17&&dune(x,z)<oasisC.y+1.4&&dune(x,z)>waterY+0.45;
    const K=["rockLime","rockGrey","rockIron"],C=["#c9b899","#9d9d95","#6a4a30"];
    const cl=[[14,0.9],[19,2.5],[26,4.1],[31,5.4],[16,3.5],[23,0.15],[29,2.8],[21,5.7],[34,1.7]];
    let placed=0;
    for(const [cr,ca] of cl){
      const ccx=oasisC.x+Math.sin(ca)*cr, ccz=oasisC.z+Math.cos(ca)*cr;
      const n=4+Math.floor(rr(0,5));
      for(let k=0;k<n;k++){
        const x=ccx+rr(-2.6,2.6), z=ccz+rr(-2.6,2.6);
        if(!ok(x,z)) continue;
        const t=Math.floor(rr(0,3)), s=0.12+Math.pow(rr(0,1),2.0)*1.1;
        stamp(K[t],rockGeo4,C[t],v(x,dune(x,z)-s*0.36,z),
          v(s*rr(1.2,2.0),s*rr(0.42,0.8),s*rr(0.9,1.4)),
          new T.Quaternion().setFromEuler(new T.Euler(rr(-0.18,0.18),rr(0,3.14),rr(-0.22,0.22))));
        placed++;
      }
    }
    /* desktop's near slab, and the phone's own stone, placed for the phone camera */
    stamp("rockIron",rockGeo5,"#6a4a30",v(44.6,dune(44.6,33.4)-0.38,33.4),v(2.05,1.05,1.6),
      new T.Quaternion().setFromEuler(new T.Euler(0.09,0.72,-0.07)));
    stamp("rockLime",rockGeo4,"#c9b899",v(46.4,dune(46.4,35.4)-0.2,35.4),v(0.78,0.44,0.62),
      new T.Quaternion().setFromEuler(new T.Euler(0.22,1.9,0.12)));
    stamp("rockGrey",rockGeo5,"#9d9d95",v(49.0,dune(49.0,40.4)-0.5,40.4),v(2.2,1.25,1.85),
      new T.Quaternion().setFromEuler(new T.Euler(0.12,0.42,-0.05)));
    stamp("rockLime",rockGeo4,"#c9b899",v(47.6,dune(47.6,42.2)-0.14,42.2),v(0.5,0.28,0.42),
      new T.Quaternion().setFromEuler(new T.Euler(0.3,2.3,0.1)));
  }
  seed=_s0;
const grassTufts=new T.InstancedMesh(new T.ConeGeometry(.09,1.1,3),new T.MeshStandardMaterial({color:'#ffffff',roughness:.8,emissive:'#33471e',emissiveIntensity:.5,flatShading:true}),700);grassTufts.count=700;
{const gc=new T.Color(),gdry=new T.Color('#a8a452'),gwet=new T.Color('#5d8a38');
for(let i=0;i<700;i++){let a=range(0,6.28),r=8.7+Math.pow(rand(),1.35)*6.4,x=oasisC.x+Math.sin(a)*r,z=oasisC.z+Math.cos(a)*r;for(let _k=0;_k<16&&dune(x,z)<oasisC.y+0.56;_k++){r+=0.4;x=oasisC.x+Math.sin(a)*r;z=oasisC.z+Math.cos(a)*r;}dummy.position.set(x,dune(x,z)+.3,z);dummy.scale.set(range(.5,1.1),range(.6,1.5),range(.5,1.1));dummy.rotation.set(range(-.2,.2),range(0,6.28),range(-.2,.2));dummy.updateMatrix();grassTufts.setMatrixAt(i,dummy.matrix);gc.copy(gwet).lerp(gdry,T.MathUtils.clamp((r-9.5)/5,0,1)*range(.3,1));grassTufts.setColorAt(i,gc);}}
scene.add(grassTufts);
// Sun, halo, moon, stars, and the Milky Way band.
const radTex=(inner,mid)=>{const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');const g=x.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,'rgba(255,255,255,'+inner+')');g.addColorStop(.55,'rgba(255,255,255,'+mid+')');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.fillRect(0,0,128,128);return new T.CanvasTexture(c);};
const sunMat=new T.MeshBasicMaterial({color:0xfff2d0,fog:false,transparent:true,alphaMap:radTex(1,.7)});const sun=new T.Mesh(new T.CircleGeometry(30,32),sunMat);skyRig.add(sun);sun.visible=false;
const halo=new T.Mesh(new T.CircleGeometry(110,32),new T.MeshBasicMaterial({color:0xffe2b0,fog:false,transparent:true,opacity:.22,depthWrite:false,alphaMap:radTex(.9,.4)}));skyRig.add(halo);halo.visible=false;
const moon=new T.Mesh(new T.CircleGeometry(30,32),new T.MeshBasicMaterial({color:0xe8ecff,fog:false,transparent:true,opacity:0,alphaMap:radTex(1,.85)}));skyRig.add(moon);
const starGeo=new T.BufferGeometry(),starPos=new Float32Array(1700*3);for(let i=0;i<1700;i++){const a=range(0,6.28),e=range(.08,1.5),r=900;starPos[i*3]=Math.cos(a)*Math.cos(e)*r;starPos[i*3+1]=Math.sin(e)*r;starPos[i*3+2]=Math.sin(a)*Math.cos(e)*r;}starGeo.setAttribute('position',new T.BufferAttribute(starPos,3));const stars=new T.Points(starGeo,new T.PointsMaterial({color:0xdfe8ff,size:2.0,transparent:true,opacity:0,fog:false,depthWrite:false,sizeAttenuation:false}));skyRig.add(stars);
{const mn=v(-.716,.494,-.494).normalize(),b1=v(0,0,0).crossVectors(mn,v(0,0,1)).normalize(),b2=v(0,0,0).crossVectors(mn,b1).normalize();
// Dust haze: wide soft additive sprites hugging the spine so the band reads as a river.
const hzC=document.createElement('canvas');hzC.width=hzC.height=128;const hzX=hzC.getContext('2d');
const hzG=hzX.createRadialGradient(64,64,0,64,64,64);hzG.addColorStop(0,'rgba(255,255,255,.65)');hzG.addColorStop(.45,'rgba(255,255,255,.16)');hzG.addColorStop(1,'rgba(255,255,255,0)');hzX.fillStyle=hzG;hzX.fillRect(0,0,128,128);
const hzT=new T.CanvasTexture(hzC),hzCols=['#a4b6ea','#bcc6f0','#cec2e2'];
for(let i=0;i<26;i++){const u=i/26*6.283+range(-.05,.05),g=(rand()+rand()-1)*.045;
const p=v(0,0,0).copy(b1).multiplyScalar(Math.cos(u)).addScaledVector(b2,Math.sin(u)).addScaledVector(mn,g).normalize().multiplyScalar(925);
if(p.y<60)continue;
const hm=new T.SpriteMaterial({map:hzT,color:hzCols[i%3],transparent:true,opacity:0,blending:T.AdditiveBlending,depthWrite:false,fog:false,rotation:range(0,3.14)});
const hs=new T.Sprite(hm);hs.position.copy(p);const sc=range(400,580);hs.scale.set(sc,sc*range(.55,.75),1);hs.userData.isMilky=true;hs.userData.hazeOp=range(.18,.3);skyRig.add(hs);}
// Spine-graded stars: dense and bright on the arc, sparse and dim away from it.
const mwN=2200,mwPos=new Float32Array(mwN*3),mwCol=new Float32Array(mwN*3),mwSz=new Float32Array(mwN),ca=new T.Color(),cb=new T.Color('#cfd8f8'),cc=new T.Color('#f8e8d0');
for(let i=0;i<mwN;i++){let u,g,p;do{u=range(0,6.283);g=(rand()+rand()+rand()-1.5)*.085;p=v(0,0,0).copy(b1).multiplyScalar(Math.cos(u)).addScaledVector(b2,Math.sin(u)).addScaledVector(mn,g).normalize().multiplyScalar(940);}while(p.y<-60);const band=.55+.45*Math.sin(u*1.7+.8);
mwPos[i*3]=p.x;mwPos[i*3+1]=p.y;mwPos[i*3+2]=p.z;
const t=Math.min(1.4,Math.abs(g)/.085),gr=Math.max(.45,1.5-t*.75);
ca.copy(cb).lerp(cc,rand()).multiplyScalar(range(.7,1.3)*gr*band);mwCol[i*3]=ca.r;mwCol[i*3+1]=ca.g;mwCol[i*3+2]=ca.b;mwSz[i]=range(.9,3.2)*Math.max(.35,1.1-t*.6)*(.7+.5*band);}
const mwGeo=new T.BufferGeometry();mwGeo.setAttribute('position',new T.BufferAttribute(mwPos,3));mwGeo.setAttribute('color',new T.BufferAttribute(mwCol,3));mwGeo.setAttribute('psize',new T.BufferAttribute(mwSz,1));
const mwMat=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,vertexColors:true,uniforms:{uOpacity:{value:0}},
vertexShader:'attribute float psize;varying vec3 vC;void main(){vC=color;gl_PointSize=psize;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
fragmentShader:'varying vec3 vC;uniform float uOpacity;void main(){float d=length(gl_PointCoord-vec2(.5));float a=smoothstep(.5,.1,d)*uOpacity;gl_FragColor=vec4(vC,a);}'});
const milky=new T.Points(mwGeo,mwMat);milky.userData.isMilky=true;skyRig.add(milky);}
// Heat mirage for the white hour.
const mirage=new T.Mesh(new T.PlaneGeometry(320,10),new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{time:{value:0},amt:{value:0}},vertexShader:`varying vec2 uv2;void main(){uv2=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec2 uv2;uniform float time;uniform float amt;void main(){float w=sin(uv2.x*90.+time*2.2)*.5+sin(uv2.x*31.-time*1.3)*.5;float a=(.3+.16*w)*(1.-abs(uv2.y-.5)*1.7)*amt;gl_FragColor=vec4(.82,.9,.95,max(0.,a));}`}));mirage.position.set(0,5,-150);scene.add(mirage);
// Wind-blown sand streaks.
const streakGeo=new T.BufferGeometry(),streakPos=new Float32Array(240*3),streakBase=new Float32Array(240);for(let i=0;i<240;i++){streakBase[i]=range(-70,70);streakPos[i*3]=streakBase[i];streakPos[i*3+1]=range(.2,3.2);streakPos[i*3+2]=range(-70,70);}streakGeo.setAttribute('position',new T.BufferAttribute(streakPos,3));const streaks=new T.Points(streakGeo,new T.PointsMaterial({color:0xf2d9a8,size:.5,transparent:true,opacity:.35,depthWrite:false}));scene.add(streaks);
function mesh(g,material,pos,scale,parent){const o=new T.Mesh(g,material);o.position.copy(pos);o.scale.copy(scale);o.castShadow=true;parent.add(o);return o;}
const eyeMat=mat('#241505');
const animals=[];
// Living creatures, rebuilt part by part against field references (see verification/README.md).
function paint(geo,fn){const p=geo.attributes.position,n=p.count,col=new Float32Array(n*3),c=new T.Color(),q=new T.Vector3();for(let i=0;i<n;i++){q.fromBufferAttribute(p,i);fn(q,c,i);col[i*3]=c.r;col[i*3+1]=c.g;col[i*3+2]=c.b;}geo.setAttribute('color',new T.BufferAttribute(col,3));return geo;}
function mergeParts(parts){const Ps=[],Ns=[],Cs=[],UVs=[],vs=new T.Vector3(),ns=new T.Vector3(),nm=new T.Matrix3(),cc=new T.Color();
for(const part of parts){const g=part.geo.index?part.geo.toNonIndexed():part.geo.clone();const p=g.attributes.position,n2=g.attributes.normal;nm.getNormalMatrix(part.m);
for(let i=0;i<p.count;i++){vs.fromBufferAttribute(p,i).applyMatrix4(part.m);Ps.push(vs.x,vs.y,vs.z);ns.fromBufferAttribute(n2,i).applyMatrix3(nm).normalize();Ns.push(ns.x,ns.y,ns.z);const uv=g.attributes.uv;UVs.push(uv?uv.getX(i):0,uv?uv.getY(i):0);
if(typeof part.c==='function')part.c(vs,cc,i);else if(part.c!=null)cc.set(part.c);else if(g.attributes.color)cc.setRGB(g.attributes.color.getX(i),g.attributes.color.getY(i),g.attributes.color.getZ(i));else cc.set('#ffffff');Cs.push(cc.r,cc.g,cc.b);}}
const out=new T.BufferGeometry();out.setAttribute('position',new T.BufferAttribute(new Float32Array(Ps),3));out.setAttribute('normal',new T.BufferAttribute(new Float32Array(Ns),3));out.setAttribute('color',new T.BufferAttribute(new Float32Array(Cs),3));out.setAttribute('uv',new T.BufferAttribute(new Float32Array(UVs),2));return out;}
const M4=(x,y,z,sx=1,sy=1,sz=1,rx=0,ry=0,rz=0)=>new T.Matrix4().compose(v(x,y,z),new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz)),v(sx,sy,sz));
function taperTube(pts,rFn,sides=9,opts={}){const curve=new T.CatmullRomCurve3(pts);const segs=Math.max(10,pts.length*5);const frames=curve.computeFrenetFrames(segs,false);const P=[],N=[],I=[];
const UV=[];const up=new T.Vector3(0,1,0),tan=new T.Vector3();
for(let i=0;i<=segs;i++){const t=i/segs,c=curve.getPoint(t),r=rFn(t);let nrm,bin;
if(opts.flat){curve.getTangent(t,tan);nrm=new T.Vector3().crossVectors(up,tan);if(nrm.lengthSq()<.01)nrm.set(1,0,0);nrm.normalize();bin=new T.Vector3().crossVectors(tan,nrm).normalize();}
else{nrm=frames.normals[i];bin=frames.binormals[i];}
for(let s=0;s<sides;s++){const a=s/sides*Math.PI*2,nx=Math.cos(a),ny=Math.sin(a);
P.push(c.x+(nrm.x*nx+bin.x*ny)*r,c.y+(nrm.y*nx+bin.y*ny)*r,c.z+(nrm.z*nx+bin.z*ny)*r);
N.push(nrm.x*nx+bin.x*ny,nrm.y*nx+bin.y*ny,nrm.z*nx+bin.z*ny);UV.push(t*8,s/sides);}}
for(let i=0;i<segs;i++)for(let s=0;s<sides;s++){const a=i*sides+s,b=i*sides+(s+1)%sides,c2=(i+1)*sides+s,d=(i+1)*sides+(s+1)%sides;I.push(a,c2,b,b,c2,d);}
if(opts.caps){const c0=curve.getPoint(0),c1=curve.getPoint(1);const t0=curve.getTangent(0,new T.Vector3()),t1=curve.getTangent(1,new T.Vector3());
let base=P.length/3;P.push(c0.x,c0.y,c0.z);N.push(-t0.x,-t0.y,-t0.z);UV.push(0,.5);
for(let s=0;s<sides;s++)I.push(base,(s+1)%sides,s);
base=P.length/3;P.push(c1.x,c1.y,c1.z);N.push(t1.x,t1.y,t1.z);UV.push(8,.5);
const ring=segs*sides;for(let s=0;s<sides;s++)I.push(base,ring+s,ring+(s+1)%sides);}
const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(new Float32Array(P),3));g.setAttribute('normal',new T.BufferAttribute(new Float32Array(N),3));g.setAttribute('uv',new T.BufferAttribute(new Float32Array(UV),2));g.setIndex(I);return g;}
function furTex(streak,alpha=.12,strokes=1100){const cv=document.createElement('canvas');cv.width=cv.height=128;const x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,128,128);x.strokeStyle=streak;x.lineWidth=.8;for(let i=0;i<strokes;i++){x.globalAlpha=alpha*(.4+Math.random());const px=Math.random()*128,py=Math.random()*128,l=2+Math.random()*4,a=Math.PI/2+(Math.random()-.5)*.8;x.beginPath();x.moveTo(px,py);x.lineTo(px+Math.cos(a)*l,py+Math.sin(a)*l);x.stroke();}const t=new T.CanvasTexture(cv);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;return t;}
function featherGeo(len,wid){const s=new T.Shape();s.moveTo(len*.08,-wid*.30);s.quadraticCurveTo(-len*.30,-wid*.62,-len*.70,-wid*.46);s.quadraticCurveTo(-len*.96,-wid*.28,-len,0);s.quadraticCurveTo(-len*.96,wid*.28,-len*.70,wid*.46);s.quadraticCurveTo(-len*.30,wid*.62,len*.08,wid*.30);s.quadraticCurveTo(len*.16,0,len*.08,-wid*.30);const g=new T.ExtrudeGeometry(s,{depth:.004,bevelEnabled:false});g.rotateX(-Math.PI/2);return g;}
function strandTex(streak,alpha=.5,strokes=1500){const cv=document.createElement('canvas');cv.width=cv.height=128;const x=cv.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,128,128);x.strokeStyle=streak;x.lineWidth=.9;for(let i=0;i<strokes;i++){x.globalAlpha=alpha*(.4+Math.random());const px=Math.random()*128,py=Math.random()*128,l=2.5+Math.random()*5,a=Math.PI/2+(Math.random()-.5)*.9;x.beginPath();x.moveTo(px,py);x.lineTo(px+Math.cos(a)*l,py+Math.sin(a)*l);x.stroke();}const t=new T.CanvasTexture(cv);t.wrapS=t.wrapT=T.RepeatWrapping;return t;}
// Cheap warm rim (view-dependent fresnel into emissive) suggests dawn
// backlight and thin-tissue translucency without a second light or real SSS.
const creatureMat=(rough=.9,map=null,extra={})=>{
const{rim,rimColor,...rest}=extra;const m=new T.MeshStandardMaterial(Object.assign({vertexColors:true,map,roughness:rough},rest));
if(rim){m.onBeforeCompile=sh=>{sh.uniforms.uRimC={value:new T.Color(rimColor||'#ffdcae')};sh.uniforms.uRimI={value:rim};
sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform vec3 uRimC;uniform float uRimI;').replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n{float rimF=pow(1.0-saturate(dot(normal,normalize(vViewPosition))),3.0);totalEmissiveRadiance+=uRimC*(rimF*uRimI);}');};
m.customProgramCacheKey=()=>'rim'+(rimColor||'')+rim;}
return m;}
// Keeled-scale relief for snakes, fine barb grain for feathers: grayscale
// canvas bump maps, so close-ups stop reading as smooth plastic.
function scaleBumpTex(){const cv=document.createElement('canvas');cv.width=cv.height=128;const x=cv.getContext('2d');x.fillStyle='#808080';x.fillRect(0,0,128,128);
for(let r=0;r<10;r++)for(let i=0;i<9;i++){const cx=i*16+(r%2?8:0),cy=r*13+6;x.strokeStyle='rgba(40,40,40,.85)';x.lineWidth=1.6;x.beginPath();x.arc(cx,cy,7,Math.PI*.15,Math.PI*.85);x.stroke();x.strokeStyle='rgba(210,210,210,.6)';x.lineWidth=1;x.beginPath();x.arc(cx,cy-1.5,5,Math.PI*.25,Math.PI*.75);x.stroke();}
const t=new T.CanvasTexture(cv);t.wrapS=t.wrapT=T.RepeatWrapping;return t;}
function barbBumpTex(){const cv=document.createElement('canvas');cv.width=cv.height=128;const x=cv.getContext('2d');x.fillStyle='#808080';x.fillRect(0,0,128,128);
for(let i=-16;i<144;i+=4){x.strokeStyle=i%8?'rgba(60,60,60,.5)':'rgba(200,200,200,.45)';x.lineWidth=1.1;x.beginPath();x.moveTo(i,0);x.lineTo(i+26,128);x.stroke();}
const t=new T.CanvasTexture(cv);t.wrapS=t.wrapT=T.RepeatWrapping;return t;}
// Coat references: wild dromedary - tawny flank, darker woolly hump crest, pale legs and belly.
const C_BACK='#9a6b3f',C_FLANK='#b08254',C_BELLY='#cfa773',C_LEG='#c19b6b',C_WOOL='#6e4a2a',C_MUZZLE='#6e4a2e',C_EYE='#241505',C_HI='#ffffff';
function headCoat(q,c){c.set(C_FLANK);c.lerp(new T.Color(C_WOOL),T.MathUtils.clamp((q.y-.02)/.16,0,.8));c.lerp(new T.Color(C_MUZZLE),T.MathUtils.clamp((q.x-.18)/.15,0,1)*T.MathUtils.clamp((-q.y)/.1,0,1)*.6);}
function coat(q,c){c.set(C_BELLY).lerp(new T.Color(C_FLANK),T.MathUtils.clamp((q.y-1.0)/.7,0,1));c.lerp(new T.Color(C_BACK),T.MathUtils.clamp((q.y-1.55)/.5,0,1));
const hx=(q.x+.08)/.34;if(q.y>1.85)c.lerp(new T.Color(C_WOOL),Math.min(1,(q.y-1.85)*3)*Math.exp(-hx*hx));}
function camelBodyGeo(){const geo=new T.SphereGeometry(1,30,22);const p=geo.attributes.position;
for(let i=0;i<p.count;i++){let x=p.getX(i),y=p.getY(i),z=p.getZ(i);x*=1.30;y*=.42;z*=.40;
y+=Math.exp(-(((x+.18)/.5)**2))*Math.max(0,y)*1.5;
y+=Math.exp(-(((x-.78)/.3)**2))*Math.max(0,y)*.16;
y-=Math.exp(-(((x+1.1)/.28)**2))*Math.max(0,y)*.20;
y-=Math.exp(-(((x-.9)/.22)**2))*Math.max(0,-y)*.30;
y-=Math.exp(-(((x-.62)/.30)**2))*Math.max(0,-y)*.26;
y+=Math.exp(-(((x+.72)/.34)**2))*Math.max(0,-y)*.30;
y-=Math.exp(-(((x+1.28)/.18)**2))*Math.max(0,y+.2)*.28;
y-=.10*Math.exp(-(((x+.25)/.6)**2))*Math.max(0,-y+.2);
z*=1-.17*Math.exp(-(((x+1.0)/.35)**2));
p.setXYZ(i,x,y+1.55,z);}
geo.computeVertexNormals();return paint(geo,coat);}
function weaveTex(){const N=256,cv=document.createElement('canvas');cv.width=cv.height=N;const x=cv.getContext('2d');
x.fillStyle='#808080';x.fillRect(0,0,N,N);
for(let i=0;i<N;i+=4){const v=Math.sin(i*.7)*12;x.strokeStyle='rgba('+(128+v|0)+','+(128+v|0)+','+(128+v|0)+',.55)';x.lineWidth=2;x.beginPath();x.moveTo(i,0);x.lineTo(i,N);x.stroke();}
for(let j=0;j<N;j+=4){const v=Math.cos(j*.9)*12;x.strokeStyle='rgba('+(128+v|0)+','+(128+v|0)+','+(128+v|0)+',.38)';x.lineWidth=1.5;x.beginPath();x.moveTo(0,j);x.lineTo(N,j);x.stroke();}
for(let k=0;k<2600;k++){const g2=128+(rand()-.5)*80|0;x.fillStyle='rgba('+g2+','+g2+','+g2+',.5)';x.fillRect(rand()*N,rand()*N,2,2);}
const t=new T.CanvasTexture(cv);t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(5,3);return t;}
function makeCamel(blanket){const g=new T.Group();
const neck=paint(taperTube([v(.55,1.46,0),v(.92,1.58,0),v(1.06,1.92,0),v(1.22,2.18,0),v(1.42,2.34,0)],t=>.03+.30*(1-t)+.02*Math.sin(t*9),9),coat);
const mane=paint(taperTube([v(.86,1.82,0),v(1.06,2.00,0),v(1.20,2.34,0),v(1.50,2.56,0)],t=>.03*(1-t*.6),7),function(q,c){c.set(C_WOOL);});
mane.scale(.55,1,1);
const beard=paint(taperTube([v(.98,1.70,0),v(1.20,1.90,0),v(1.46,2.46,0)],t=>.038*(1-t*.5),7),function(q,c){c.set(C_WOOL);});
beard.scale(.6,1,1);
const tuftParts=[];for(let k=0;k<22;k++){const hx=-.18+range(-.3,.3),hy=2.3+range(-.1,.18)-Math.abs(hx+.18)*.5;tuftParts.push({geo:new T.ConeGeometry(.045,.17,5),m:M4(hx,hy,range(-.12,.12),1,1,1,range(-.5,.5),0,range(-.6,.6)),c:C_WOOL});}for(let k=0;k<10;k++){const t=range(.1,.9);tuftParts.push({geo:new T.ConeGeometry(.035,.14,5),m:M4(.62+t*.7,1.50+t*.8-.12,range(-.04,.04),1,1,1,0,0,Math.PI+range(-.4,.4)),c:C_WOOL});}
const body=mergeParts([...tuftParts,{geo:new T.SphereGeometry(1,8,6),m:M4(-.04,2.50,0,.30,.05,.08),c:C_WOOL},{geo:camelBodyGeo(),m:M4(0,0,0),c:null},{geo:neck,m:M4(0,0,0),c:null},]);
const bodyMesh=new T.Mesh(body,camelMatGlobal);bodyMesh.castShadow=true;g.add(bodyMesh);
// Head: cranium, long downturned muzzle, split-lip shading, nostrils, lashed eyes, small ears, forelock.
const headG=new T.Group();headG.position.set(1.44,2.32,0);headG.scale.setScalar(1.45);headG.rotation.z=-.45;
const headGeo=mergeParts([
{geo:new T.SphereGeometry(1,20,15),m:M4(.02,.01,0,.17,.135,.11),c:headCoat},
{geo:new T.SphereGeometry(1,12,9),m:M4(-.08,-.07,0,.12,.11,.09),c:C_FLANK},
{geo:paint(taperTube([v(.08,.02,0),v(.24,.00,0),v(.38,-.05,0),v(.48,-.10,0)],t=>.11-.036*t,10),(q,c)=>{c.set(C_FLANK).lerp(new T.Color(C_MUZZLE),T.MathUtils.clamp((q.x-.15)/.2,0,1)*.8);}),m:M4(0,0,0),c:null},
{geo:new T.SphereGeometry(1,10,8),m:M4(.47,-.10,0,.09,.07,.085),c:C_MUZZLE},
{geo:new T.SphereGeometry(1,10,8),m:M4(.42,-.17,0,.085,.04,.06),c:'#a87a66'},
{geo:new T.SphereGeometry(1,6,5),m:M4(.54,-.07,.035,.016,.013,.013),c:'#1a0f06'},
{geo:new T.SphereGeometry(1,6,5),m:M4(.54,-.07,-.035,.016,.013,.013),c:'#1a0f06'},
{geo:new T.SphereGeometry(1,8,6),m:M4(.06,.10,0,.10,.05,.10),c:C_WOOL},
{geo:new T.SphereGeometry(1,7,5),m:M4(-.05,.115,.085,.04,.075,.028,.3,.2,.4),c:C_FLANK},
{geo:new T.SphereGeometry(1,7,5),m:M4(-.05,.115,-.085,.04,.075,.028,-.3,-.2,.4),c:C_FLANK}]);
const headMesh=new T.Mesh(headGeo,camelMatGlobal);headMesh.castShadow=true;headG.add(headMesh);
for(const s of[-1,1]){const eye=mesh(new T.SphereGeometry(.033,8,6),eyeMat,v(.08,.04,s*.10),v(1,1,1),headG);paint(eye.geometry,(q,c)=>c.set(C_EYE));const hi=mesh(new T.SphereGeometry(.011,5,4),new T.MeshBasicMaterial({color:0xffffff}),v(.095,.056,s*.109),v(1,1,1),headG);hi.castShadow=false;}
g.add(headG);
// Legs: thigh, knee/hock callus, cannon, two-toed pad.
function leg(front,side){const hipX=front?.62:-.66,hipY=front?1.40:1.44,z=side*(front?.30:.28);
const legG=new T.Group();legG.position.set(hipX,hipY,z);
const upLen=hipY-(front?.64:.62);
const up=mergeParts([
{geo:new T.CylinderGeometry(front?.15:.19,front?.085:.10,upLen,9),m:M4(0,-upLen/2,0),c:function(q,c){c.set(front?C_FLANK:C_BACK).lerp(new T.Color(C_BELLY),.3);}},
front?{geo:new T.SphereGeometry(1,8,7),m:M4(0,-.10,0,.14,.26,.12),c:C_FLANK}:{geo:new T.SphereGeometry(1,9,7),m:M4(-.03,-.12,0,.20,.32,.16),c:C_BACK}]);
const upMesh=new T.Mesh(up,camelMatGlobal);upMesh.castShadow=true;legG.add(upMesh);
const kneeG=new T.Group();kneeG.position.set(front?.02:-.05,-upLen,0);
const low=mergeParts([
{geo:new T.SphereGeometry(front?.14:.15,10,8),m:M4(0,0,0,1,1,.9),c:'#8a5f3a'},{geo:new T.CylinderGeometry(.026,.022,.50,6),m:M4(front?-.04:-.06,-.30,0),c:'#9a7448'},{geo:new T.SphereGeometry(1,8,6),m:M4(front?.02:.03,-.52,0,.09,.07,.075),c:'#a98354'},
{geo:new T.CylinderGeometry(.098,.068,.60,10),m:M4(front?.02:.02,-.31,0),c:C_LEG},
{geo:new T.SphereGeometry(1,8,6),m:M4(front?.05:.03,-.57,0,.095,.085,.09),c:'#b08c5c'},{geo:new T.SphereGeometry(1,8,6),m:M4(front?.07:.05,-.625,0,.20,.06,.15),c:C_LEG},
{geo:new T.SphereGeometry(1,6,5),m:M4(front?.13:.11,-.63,.034,.05,.034,.034),c:'#a8855c'},
{geo:new T.SphereGeometry(1,6,5),m:M4(front?.13:.11,-.63,-.034,.05,.034,.034),c:'#a8855c'}]);
const lowMesh=new T.Mesh(low,camelMatGlobal);lowMesh.castShadow=true;kneeG.add(lowMesh);legG.add(kneeG);g.add(legG);const foot=new T.Object3D();foot.position.set(front?.13:.11,-.635,0);kneeG.add(foot);return{legG,kneeG,foot};}
const chestPad=mesh(new T.SphereGeometry(1,10,8),creatureMat(.95),v(.50,1.12,0),v(.20,.10,.17),g);paint(chestPad.geometry,(q,c)=>c.set('#8a6444'));
const legs=[leg(true,1),leg(true,-1),leg(false,1),leg(false,-1)];
// Tail with dark tuft.
const tailG=new T.Group();tailG.position.set(-1.28,1.86,0);
const tailGeo=mergeParts([
{geo:paint(taperTube([v(0,0,0),v(-.07,-.38,.01),v(-.03,-.70,0)],t=>.028*(1-t*.6),6),(q,c)=>c.set(C_BACK)),m:M4(0,0,0),c:null},
{geo:new T.ConeGeometry(.045,.20,6),m:M4(-.03,-.80,0,1,1,1,Math.PI),c:'#5e3f22'}]);
const tailMesh=new T.Mesh(tailGeo,camelMatGlobal);tailMesh.castShadow=true;tailG.add(tailMesh);g.add(tailG);
// Woven blanket with tassel hem, girth rope and saddle roll.
const bcol=new T.Color(blanket);
const shell=new T.CylinderGeometry(.72,.88,.78,30,3,true,-Math.PI*.36,Math.PI*.72);shell.rotateZ(Math.PI/2);
const blanketParts=[{geo:paint(shell,(q,c)=>{c.copy(bcol);if(Math.abs(q.z)>.30)c.multiplyScalar(.8);const stripe=Math.floor((q.x+.5)*9);if(stripe%3===0)c.multiplyScalar(.82);if(stripe%3===1)c.lerp(new T.Color('#e8d9b0'),.30);}),m:M4(-.50,1.80,0,1,.55,1.02,0,0,-.10),c:null},
{geo:new T.TorusGeometry(.60,.016,5,20),m:M4(-.48,1.52,0,1,.9,1,0,0,0),c:'#4a3018'},
{geo:new T.CylinderGeometry(.06,.06,.44,7),m:M4(-.50,2.12,0,1,1,1,Math.PI/2,0,0),c:new T.Color(blanket).multiplyScalar(.7).getStyle()}];
for(let k=0;k<7;k++){const bx=-.50-.33+k*.11;for(const s of[-1,1])blanketParts.push({geo:new T.ConeGeometry(.02,.075,4),m:M4(bx,1.14,s*.60,1,1,1,Math.PI),c:'#d9c49a'});}
const blanketMesh=new T.Mesh(mergeParts(blanketParts),new T.MeshStandardMaterial({vertexColors:true,roughness:.93,side:T.DoubleSide,bumpMap:weaveTex(),bumpScale:.45}));blanketMesh.castShadow=true;blanketMesh.userData.isBlanket=true;g.add(blanketMesh);
g.scale.setScalar(.9);g.userData.kind='caravan';g.userData.legs=legs;g.userData.feet=legs.map(l=>l.foot);g.userData.head=headG;g.userData.tail=tailG;return g;}
const camelMatGlobal=creatureMat(.9,furTex('#7a5636',.16,2600));
const camels=[];const blankets=['#33406b','#8a3a2e','#a5762c','#ab9a7d'];
for(let i=0;i<4;i++){const c=makeCamel(blankets[i]);c.scale.multiplyScalar(range(1.0,1.15));scene.add(c);camels.push(c);animals.push(c);}
// --- caravan animals -------------------------------------------------------
// Camel by eb78 (https://sketchfab.com/E.A.Cornell), CC BY 4.0, via AiZity.
// 25,913 triangles, 109-joint skinned rig, Idle_01 / Idle_02 / WalkCycle.
// The procedural camel stays on screen until the GLB arrives, so a slow
// connection sees a caravan rather than an empty road; it is swapped out
// group by group as soon as the rig is ready.
const camelMixers=[];
const camelLoader=new GLTFLoader();camelLoader.setMeshoptDecoder(MeshoptDecoder);camelLoader.load('./models/camel-eb78.glb',gltf=>{
  const src=gltf.scene;
  src.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;}});
  const srcClip=gltf.animations.find(a=>/walk/i.test(a.name))||gltf.animations[0];
  // The clip carries position tracks on the armature itself, which lift the whole animal
  // off the sand at parts of the cycle. Bones keep their rotations; root translation goes.
  const clip=srcClip?srcClip.clone():null;if(clip)clip.tracks=clip.tracks.filter(t=>!/\.position$/.test(t.name));
  const bb=new T.Box3().setFromObject(src),sz=new T.Vector3();bb.getSize(sz);
  const k=2.05/sz.y;
  for(let i=0;i<camels.length;i++){
    const g=camels[i];
    while(g.children.length)g.remove(g.children[0]);
    const m=skClone(src);
    m.scale.setScalar(k*(.94+i*.035));
    m.rotation.y=Math.PI/2;            // the rig faces +Z; the caravan walks along +X
    m.position.y=-bb.min.y*k*(.94+i*.035);   // rig origin sits above the hooves: drop it onto the sand
    g.add(m);
    const head=new T.Object3D();head.position.set(.98*k*2.05/2.2,1.62*k*2.05/2.2,0);
    const tail=new T.Object3D();tail.position.set(-1.02*k*2.05/2.2,1.35*k*2.05/2.2,0);
    g.add(head);g.add(tail);
    g.userData.head=head;g.userData.tail=tail;g.userData.legs=null;g.userData.feet=[];
    if(clip){const mx=new T.AnimationMixer(m);const act=mx.clipAction(clip);act.play();act.time=i*.35;mx.setTime(i*.35);camelMixers.push(mx);}
  }
  for(const c of contacts){if(c.foot){c.m.visible=false;c.foot=null;}}
},undefined,()=>{});

const contactTex=radTex(1,.30),contactGeo=new T.PlaneGeometry(1,1);contactGeo.rotateX(-Math.PI/2);
const contacts=[];
for(const g of camels){
  for(let f=0;f<4;f++){const m=new T.Mesh(contactGeo,new T.MeshBasicMaterial({color:0x241708,transparent:true,opacity:.5,depthWrite:false,alphaMap:contactTex}));m.renderOrder=2;m.userData.s=.40;scene.add(m);contacts.push({m,g,foot:g.userData.feet[f]});}
  const bm=new T.Mesh(contactGeo,new T.MeshBasicMaterial({color:0x241708,transparent:true,opacity:.26,depthWrite:false,alphaMap:contactTex,polygonOffset:true,polygonOffsetFactor:-6,polygonOffsetUnits:-6}));bm.renderOrder=2;bm.userData.s=1.0;scene.add(bm);contacts.push({m:bm,g,foot:null});
}
const _up=new T.Vector3(0,1,0),_n=new T.Vector3(),_fp=new T.Vector3(),_gy=meshHeight;
function contactAt(m,x,z,near){const e=.7;const hx=(_gy(x+e,z)-_gy(x-e,z))/(2*e),hz=(_gy(x,z+e)-_gy(x,z-e))/(2*e);_n.set(-hx,1,-hz).normalize();m.quaternion.setFromUnitVectors(_up,_n);m.position.set(x,_gy(x,z)+.035,z);}
const caraC=v(20,0,-30),caraR=14;
// Lead ropes between consecutive camels, recomputed each frame with a natural sag.
const ROPES=3,ROPE_RINGS=9,ROPE_SIDES=5,ropes=[];
for(let i=0;i<ROPES;i++){const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(new Float32Array((ROPE_RINGS+1)*ROPE_SIDES*3),3));const idx=[];for(let r2=0;r2<ROPE_RINGS;r2++)for(let s=0;s<ROPE_SIDES;s++){const a=r2*ROPE_SIDES+s,b=r2*ROPE_SIDES+(s+1)%ROPE_SIDES,c2=(r2+1)*ROPE_SIDES+s,d=(r2+1)*ROPE_SIDES+(s+1)%ROPE_SIDES;idx.push(a,c2,b,b,c2,d);}geo.setIndex(idx);const rm=new T.Mesh(geo,mat('#7a5a38',.9,false));rm.frustumCulled=false;scene.add(rm);ropes.push(rm);}
const _ra=v(0,0,0),_rb=v(0,0,0),_rm=v(0,0,0),_rt=v(0,0,0),_rs=v(0,0,0),_ru=v(0,0,0);
function ropeUpdate(rm,a,b,sag){const pos=rm.geometry.attributes.position;
for(let r2=0;r2<=ROPE_RINGS;r2++){const t=r2/ROPE_RINGS;_rm.lerpVectors(a,b,t);_rm.y-=sag*4*t*(1-t);
_rt.subVectors(b,a).normalize();_rs.crossVectors(up,_rt).normalize();if(_rs.lengthSq()<.01)_rs.set(1,0,0);_ru.crossVectors(_rt,_rs).normalize();
for(let s=0;s<ROPE_SIDES;s++){const an=s/ROPE_SIDES*Math.PI*2;pos.setXYZ(r2*ROPE_SIDES+s,_rm.x+(_rs.x*Math.cos(an)+_ru.x*Math.sin(an))*.014,_rm.y+(_rs.y*Math.cos(an)+_ru.y*Math.sin(an))*.014,_rm.z+(_rs.z*Math.cos(an)+_ru.z*Math.sin(an))*.014);}}
pos.needsUpdate=true;rm.geometry.computeVertexNormals();}



// Mid-field anchors for the two quiet headings (360 rule: every heading carries one focal point).
// A distant caravan walks the north-west ridge line; a half-buried rock arch stands on the south-west flats.
// Deterministic placement, zero seed draws; static (no anim-loop registration).
{const softRock=makeRock(31,4,.5,.35);
const train=new T.Group();
const stops=[[-19.3,2.6],[-16.6,.6],[-13.8,-1.5],[-11,-3.7],[-8.2,-5.8]];const silMat=new T.MeshStandardMaterial({color:'#8d6447',roughness:1});
for(const [tx,tz] of stops){const c=makeCamel(blankets[0]);c.traverse(o=>{if(o.isMesh)o.material=silMat;});c.scale.multiplyScalar(.45);
c.position.set(tx,meshHeight(tx,tz),tz);c.rotation.y=3.80;train.add(c);}
scene.add(train);

// Landform: a wind-cut stone plateau (hamada mesa) on the far horizon, layered strata, talus apron.
{const SEG=64,RING=34,H=16;const pos=[],col=[],idx=[];const bands=['#c79a6c','#cfa377','#bf9266','#d3a87e','#c59870','#b98c63'];const cc=new T.Color();
const nz=(a,y)=>Math.sin(a*3+y*.5)*.5+Math.sin(a*7-y*.9)*.3+Math.sin(a*13+y*1.7)*.12;
for(let r=0;r<=RING;r++){const u=r/RING,y=u*H;for(let k=0;k<=SEG;k++){const a=k/SEG*Math.PI*2;
const talus=Math.exp(-u*4.2)*13,rad=(30+talus-9.*Math.pow(u,.55)-5.5*u*u)*(1+.15*nz(a,y)+.07*Math.sin(a*2.0)+.05*nz(a*2.3,y*1.7))*(0.96+0.04*Math.cos(u*3.1));
const top=u>.985?rad*(.9+.1*Math.sin(a*5)):rad;
const x=Math.cos(a)*top,z=Math.sin(a)*top*.55;pos.push(x,y,z);
const bf=u*H*.4+nz(a,y)*.1,b=Math.floor(bf),bt=Math.min(1,Math.max(0,(bf-b-.3)/.4)),b2=((b+1)%6+6)%6;cc.set(bands[((b%6)+6)%6]);cc.lerp(new T.Color(bands[b2]),bt*.9);cc.lerp(new T.Color('#e0b27e'),Math.exp(-u*5)*.55);cc.multiplyScalar(.95+.05*Math.sin(a*9+u*30));if(u>.99)cc.lerp(new T.Color('#c9a070'),.6);col.push(cc.r,cc.g,cc.b);}}
for(let r=0;r<RING;r++)for(let k=0;k<SEG;k++){const i=r*(SEG+1)+k,j=i+SEG+1;idx.push(i,j,i+1,i+1,j,j+1);}
const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();
{const n=g.attributes.normal;for(let i=0;i<n.count;i++){const x=n.getX(i)*.5,y=n.getY(i)*.5+.6,z=n.getZ(i)*.5,l=Math.hypot(x,y,z);n.setXYZ(i,x/l,y/l,z/l);}}
const mesa=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.97}));const mx=92,mz=-100;mesa.position.set(mx,dune(mx,mz)-3,mz);mesa.rotation.y=.5;mesa.castShadow=true;mesa.receiveShadow=true;scene.add(mesa);}
const archMat=mat('#8a6a4c',.95);
const archG=new T.TorusGeometry(4.2,1.15,28,64,Math.PI*.8);{const P=archG.attributes.position;for(let k=0;k<P.count;k++){const x=P.getX(k),y=P.getY(k),z=P.getZ(k),n=Math.sin(x*1.7+z*2.3)*.22+Math.sin(y*2.9-x*1.3)*.16+Math.sin(z*5.1+y*3.7)*.07;const L=Math.hypot(x,y)||1;P.setXYZ(k,x+x/L*n,y+y/L*n,z+n*.8);}archG.computeVertexNormals();}
const arch=new T.Mesh(archG,archMat);
arch.position.set(-26.7,dune(-26.7,28.5)+.3,28.5);arch.rotation.z=Math.PI*.1;arch.castShadow=true;scene.add(arch);
stamp('rock',rockGeo,'#6e5238',v(-30.0,dune(-30.0,26.4)-.2,26.4),v(1.8,1.0,1.5),new T.Quaternion().setFromEuler(new T.Euler(.4,1.1,.2)));
stamp('rock',rockGeo,'#8a6a4c',v(-23.6,dune(-23.6,30.9)-.3,30.9),v(1.3,.8,1.1),new T.Quaternion().setFromEuler(new T.Euler(1.2,.5,.9)));
stamp('rockSoft',softRock,'#6e5238',v(-8.3,dune(-8.3,3.6)-.3,3.6),v(.46,.25,.4),new T.Quaternion().setFromEuler(new T.Euler(.7,2.1,.3)));
stamp('shrubSoft',softRock,'#6a5a34',v(-6.7,dune(-6.7,5.2)+.08,5.2),v(.58,.26,.52),new T.Quaternion().setFromEuler(new T.Euler(.06,.8,-.05)));
stamp('rockSoft',softRock,'#6e5238',v(-8.8,dune(-8.8,14.5)-.25,14.5),v(.48,.28,.42),new T.Quaternion().setFromEuler(new T.Euler(2.4,1.2,.8)));
stamp('shrubSoft',softRock,'#6a5a34',v(-6.6,dune(-6.6,14.6)+.07,14.6),v(.6,.27,.55),new T.Quaternion().setFromEuler(new T.Euler(-.04,2.2,.07)));
// Lee-side wind-ripple shadow bands: thin soft strips hugging the sand, one per quiet heading.
const bandCv=document.createElement('canvas');bandCv.width=64;bandCv.height=16;const bx=bandCv.getContext('2d');
bx.fillStyle='#000';bx.fillRect(0,0,64,16);
const lg=bx.createLinearGradient(0,0,64,0);lg.addColorStop(0,'rgba(255,255,255,0)');lg.addColorStop(.3,'rgba(255,255,255,1)');lg.addColorStop(.7,'rgba(255,255,255,1)');lg.addColorStop(1,'rgba(255,255,255,0)');bx.fillStyle=lg;bx.fillRect(0,0,64,16);
const vg=bx.createLinearGradient(0,0,0,16);vg.addColorStop(0,'rgba(0,0,0,1)');vg.addColorStop(.35,'rgba(0,0,0,0)');vg.addColorStop(.65,'rgba(0,0,0,0)');vg.addColorStop(1,'rgba(0,0,0,1)');bx.fillStyle=vg;bx.fillRect(0,0,64,16);
const ripMat=new T.MeshBasicMaterial({color:'#3a240c',transparent:true,opacity:.12,depthWrite:false,alphaMap:new T.CanvasTexture(bandCv)});
for(const [rx,rz,rw,rl,ra] of [[-7.5,4.5,5.5,.85,.5],[-9,2.5,5,.8,.55],[-8.2,14.8,5.5,.85,-.4],[-9.6,15.6,5,.75,-.35]]){
const rip=new T.Mesh(new T.PlaneGeometry(rw,rl),ripMat);
rip.rotation.x=-Math.PI/2;rip.rotation.z=ra;rip.position.set(rx,dune(rx,rz)+.04,rz);scene.add(rip);}}
// The sandfish: a banded, glossy skink that swims beneath the loose sand.
const skink=new T.Group();
const skinkBody=paint(taperTube([v(.58,.01,0),v(.34,.03,.025),v(0,.045,-.02),v(-.30,.02,.02),v(-.52,0,0),v(-.68,-.01,0)],t=>.004+.095*Math.pow(Math.sin(Math.PI*Math.min(1,.06+t*1.02)),.8),10),(q,c)=>{
if(q.y<-.01){c.set('#ecdfc4');return;}
if(q.x>.40){c.set('#6a5138');return;}
const band=Math.floor((q.x+.7)/.15);c.set(band%2?'#d8a83c':'#463018');c.lerp(new T.Color('#ecdfc4'),T.MathUtils.clamp((-q.y)*8,0,.8));});
const skinkMesh=new T.Mesh(skinkBody,creatureMat(.28,null,{rim:.22}));skinkMesh.castShadow=true;skink.add(skinkMesh);
const skinkLegs=mergeParts([...[[.30,1],[.30,-1],[-.22,1],[-.22,-1]].flatMap(([lx,s])=>[
{geo:new T.CylinderGeometry(.016,.012,.085,5),m:M4(lx,-.02,s*.12,1,1,1,0,0,.5),c:'#e0d0ae'},
{geo:new T.ConeGeometry(.006,.05,4),m:M4(lx+.045,-.045,s*.16,1,1,1,0,0,1.9),c:'#e0d0ae'},
{geo:new T.ConeGeometry(.006,.05,4),m:M4(lx+.02,-.05,s*.175,1,1,1,.5,0,2.4),c:'#e0d0ae'}])]);
const skinkLegMesh=new T.Mesh(skinkLegs,creatureMat(.5));skinkLegMesh.castShadow=true;skink.add(skinkLegMesh);
for(const s of[-1,1]){const e=mesh(new T.SphereGeometry(.014,6,5),eyeMat,v(.47,.035,s*.05),v(1,1,1),skink);paint(e.geometry,(q,c)=>c.set('#1a0f05'));}
skink.userData.kind='sandfish';scene.add(skink);animals.push(skink);
const skinkC=v(44,0,55);
// Sand bulge and collapsing trail left by its swimming.
const wakeMat=new T.MeshStandardMaterial({color:'#e8b57a',roughness:1});
const wake=new T.Mesh(new T.SphereGeometry(1,12,8),wakeMat);wake.scale.set(1.4,.14,.4);wake.castShadow=false;scene.add(wake);
const trail=[];for(let i=0;i<4;i++){const t=new T.Mesh(new T.SphereGeometry(1,8,6),wakeMat);t.castShadow=false;scene.add(t);trail.push(t);}
// The fennec, out only after dark. Cream coat, russet back, enormous pink-lined ears.
const fennec=new T.Group();
const F_BACK='#dcae72',F_CREAM='#f2e2c4',F_WHITE='#f8f0e0',F_PINK='#e8a58e',F_DARK='#2a1a10';
const fenMat=creatureMat(.94,furTex('#b08248',.08,1300),{rim:.18,emissive:'#3a2410',emissiveIntensity:.85});
const fenBody=mergeParts([
{geo:new T.SphereGeometry(1,24,18),m:M4(-.10,.25,0,.255,.21,.205),c:function(q,c){c.set(F_BACK).lerp(new T.Color(F_CREAM),T.MathUtils.clamp((.26-q.y)*2.4,0,1));}},
{geo:paint(taperTube([v(-.20,.33,0),v(.04,.40,0),v(.24,.50,0)],t=>.175-.035*t,10),(q,c)=>c.set(F_BACK).lerp(new T.Color(F_CREAM),T.MathUtils.clamp((.44-q.y)*3,0,.9))),m:M4(0,0,0),c:null},
{geo:new T.SphereGeometry(1,12,9),m:M4(.22,.42,0,.17,.19,.15),c:F_CREAM},
{geo:new T.SphereGeometry(1,10,7),m:M4(-.04,.045,.14,.13,.04,.055),c:F_CREAM},
{geo:new T.SphereGeometry(1,10,7),m:M4(-.04,.045,-.14,.13,.04,.055),c:F_CREAM},
{geo:new T.CylinderGeometry(.034,.027,.26,6),m:M4(.26,.20,.085),c:'#ecd9b8'},
{geo:new T.CylinderGeometry(.034,.027,.26,6),m:M4(.26,.20,-.085),c:'#ecd9b8'},
{geo:new T.SphereGeometry(1,7,5),m:M4(.27,.06,.088,.05,.03,.042),c:F_WHITE},
{geo:new T.SphereGeometry(1,7,5),m:M4(.27,.06,-.088,.05,.03,.042),c:F_WHITE}]);
const fenBodyMesh=new T.Mesh(fenBody,fenMat);fenBodyMesh.castShadow=true;fennec.add(fenBodyMesh);
const fenShellMat=new T.MeshStandardMaterial({color:'#dfc290',roughness:1,alphaMap:strandTex('#c8c8c8',.5,1700),transparent:true,alphaTest:.42,depthWrite:false,emissive:'#2a1a0c',emissiveIntensity:.7});
const fenShell=new T.Mesh(fenBody,fenShellMat);fenShell.scale.setScalar(1.035);fenShell.castShadow=false;fennec.add(fenShell);
// Bushy curled tail with dark tip.
const fenTail=mergeParts([
{geo:paint(taperTube([v(-.26,.14,0),v(-.42,.08,.12),v(-.30,.06,.28),v(-.02,.07,.32)],t=>.05+.035*Math.sin(Math.PI*t),9),(q,c)=>c.set(F_BACK).lerp(new T.Color(F_CREAM),.35)),m:M4(0,0,0),c:null},
{geo:paint(taperTube([v(-.02,.07,.32),v(.08,.09,.30)],t=>.055*(1-t*.4),8),(q,c)=>c.set('#6a4a34')),m:M4(0,0,0),c:null}]);
const fenTailMesh=new T.Mesh(fenTail,fenMat);fenTailMesh.castShadow=true;fennec.add(fenTailMesh);
const fenTailShell=new T.Mesh(fenTail,fenShellMat);fenTailShell.scale.setScalar(1.05);fenTailShell.castShadow=false;fennec.add(fenTailShell);
const fenHead=new T.Group();fenHead.position.set(.30,.64,0);
const fenHeadGeo=mergeParts([
{geo:new T.SphereGeometry(1,20,15),m:M4(0,0,0,.115,.105,.095),c:function(q,c){c.set(F_BACK).lerp(new T.Color(F_CREAM),T.MathUtils.clamp((-q.y+.02)*6,0,.8));}},
{geo:new T.SphereGeometry(1,10,7),m:M4(.10,-.032,0,.068,.045,.045),c:F_WHITE},
{geo:new T.SphereGeometry(.013,6,5),m:M4(.152,-.018,0),c:'#120a06'},
{geo:new T.SphereGeometry(1,8,6),m:M4(.085,-.05,.042,.035,.026,.03),c:F_WHITE},
{geo:new T.SphereGeometry(1,8,6),m:M4(.085,-.05,-.042,.035,.026,.03),c:F_WHITE}]);
const fenHeadMesh=new T.Mesh(fenHeadGeo,fenMat);fenHeadMesh.castShadow=true;fenHead.add(fenHeadMesh);
const fenEyes=[];for(const s of[-1,1]){const e=mesh(new T.SphereGeometry(.025,8,6),eyeMat,v(.072,.035,s*.076),v(1,1,1),fenHead);paint(e.geometry,(q,c)=>c.set(F_DARK));const hi=mesh(new T.SphereGeometry(.008,5,4),new T.MeshBasicMaterial({color:0xfff4e0}),v(.083,.045,s*.085),v(1,1,1),fenHead);hi.castShadow=false;fenEyes.push(e);}
function fenEar(side){const earG=new T.Group();earG.position.set(-.04,.10,side*.052);
const outer=mesh(new T.ConeGeometry(.078,.42,10),fenMat,v(0,.18,0),v(1,1,.52),earG);paint(outer.geometry,(q,c)=>c.set(F_BACK).lerp(new T.Color(F_CREAM),T.MathUtils.clamp((.12-q.y)*1.4,0,.7)));
const inner=mesh(new T.ConeGeometry(.058,.34,8),creatureMat(.55,null,{emissive:'#b04a34',emissiveIntensity:.22}),v(.034,.15,0),v(1,1,.42),earG);paint(inner.geometry,(q,c)=>c.set(F_PINK).lerp(new T.Color(F_WHITE),T.MathUtils.clamp((q.y)*2,0,.5)));
earG.rotation.x=side*.40;earG.rotation.z=-.30;fenHead.add(earG);return earG;}
const earL=fenEar(1),earR=fenEar(-1);
fennec.add(fenHead);
fennec.userData.kind='fennec';fennec.userData.head=fenHead;fennec.userData.earL=earL;fennec.userData.earR=earR;fennec.userData.eyes=fenEyes;
const denC=v(-27,0,50);denC.y=meshHeight(denC.x,denC.z);fennec.scale.setScalar(1.5);fennec.position.copy(denC).add(v(2.6,.02,1.8));scene.add(fennec);animals.push(fennec);
const denMound=mesh(new T.SphereGeometry(1,10,6),mat('#c99a5f'),denC.clone().add(v(0,-.6,0)),v(1.7,.85,1.6),scene);denMound.castShadow=false;
// Laughing doves: pink-fawn breast, speckled copper foreneck, blue-grey wings, white-tipped tail fan.
const doveMat=creatureMat(.85,null,{side:T.DoubleSide,bumpMap:barbBumpTex(),bumpScale:.22,rim:.22});
const D_PINK='#d9a58e',D_BELLY='#eed3b8',D_WING='#8b99b6',D_WINGD='#5a657f',D_SPECK='#7a4a28',D_TAIL='#9a8472';
function doveBody(perched){const parts=[
{geo:new T.SphereGeometry(1,20,14),m:M4(0,0,0,.30,.135,.112),c:function(q,c){c.set(D_PINK).lerp(new T.Color(D_BELLY),T.MathUtils.clamp((-q.y)*6,0,1));if(q.y>.04)c.lerp(new T.Color(D_TAIL),T.MathUtils.clamp((-q.x)*2.2,0,.85));}},
{geo:paint(taperTube([v(.22,.03,0),v(.28,.10,0)],t=>.055-.012*t,8),(q,c)=>c.set(D_PINK)),m:M4(0,0,0),c:null},
{geo:paint(new T.SphereGeometry(1,12,9),(q,c)=>{c.set(D_PINK);if(q.y>.03)c.lerp(new T.Color('#9aa8bc'),T.MathUtils.clamp((q.y-.03)*9,0,.7));}),m:M4(.285,.135,0,.088,.085,.08),c:null},
{geo:paint(new T.SphereGeometry(1,10,8),(q,c)=>{c.set('#b0764a');const d=Math.sin(q.x*34+q.z*21)*Math.sin(q.y*42-q.z*29);if(d>.05)c.lerp(new T.Color('#3c2210'),.9);}),m:M4(.25,.085,0,.068,.055,.065),c:null},
{geo:new T.ConeGeometry(.016,.055,6),m:M4(.375,.125,0,1,1,1,0,0,-1.65),c:'#1c1210'},
{geo:new T.SphereGeometry(.02,6,5),m:M4(.305,.165,.055),c:'#1c1210'},
{geo:new T.SphereGeometry(.02,6,5),m:M4(.305,.165,-.055),c:'#1c1210'}];
if(perched){
 // Short dark-red legs with real toes, set under the breast.
 for(const sw of[-1,1]){parts.push({geo:new T.CylinderGeometry(.009,.007,.075,5),m:M4(.05,-.165,sw*.032),c:'#8a3a2c'});
 for(let toe=-1;toe<=1;toe++)parts.push({geo:new T.CylinderGeometry(.0026,.002,.034,4),m:M4(.064,-.2,sw*.032+toe*.008,1,1,1,0,toe*.3,1.45),c:'#8a3a2c'});}
 // Graduated tail fan: five feathers, dark subterminal band, white-tipped outer pair.
 for(let k=-2;k<=2;k++)parts.push({geo:paint(featherGeo(.25-Math.abs(k)*.02,.044),(q,c)=>{c.set(D_TAIL);if(Math.abs(k)===2&&q.x<-.205)c.set('#e8e0d0');else if(q.x<-.18)c.lerp(new T.Color('#463b2e'),.55);}),m:M4(-.14,.005,k*.017,1,1,1,0,k*.14,.06),c:null});
 for(const sw of[-1,1]){
 // Folded flight feathers along the flank, dark-tipped like a real closed wing.
 for(let k=0;k<4;k++)parts.push({geo:paint(featherGeo(.26-k*.012,.058),(q,c)=>{c.set(k>1?D_WINGD:(k?'#8fa0bb':D_WING));if(q.x<-.20)c.lerp(new T.Color('#39425a'),.7);}),m:M4(.10-k*.045,.042+k*.004,sw*(.045+k*.024),1,1,1,sw*(.08+k*.04),-sw*(.16+k*.05),-.05),c:null});
 // Two rows of scapular and covert feathers overlapping on top, pale with dark edges.
 for(let row=0;row<2;row++)for(let j=0;j<5;j++)parts.push({geo:paint(featherGeo(.13-row*.02,.036),(q,c)=>{c.set(j%2?'#a8b6cc':'#8fa0bb');if(Math.abs(q.z)>.013)c.lerp(new T.Color('#3c465e'),.55);}),m:M4(.10-j*.05-row*.01,.058+row*.012,sw*(.052+row*.022),1,1,1,sw*.10,-sw*(.10+row*.06),-.04),c:null});
 // Tertials stepping down over the rump.
 for(let k=0;k<3;k++)parts.push({geo:featherGeo(.17-k*.014,.030),m:M4(-.13-k*.03,.036,sw*(.045-k*.012),1,1,1,sw*.05,-sw*(.20+k*.06),-.03),c:k>1?'#43506a':'#5d6a86'});
 }}
else{for(let k=-2;k<=2;k++)parts.push({geo:featherGeo(.24,.048),m:M4(-.36,.012,k*.024,1,1,1,0,k*.13,0),c:(q2,c)=>{c.set(D_TAIL);if(q2.x<-.44)c.set('#463b2e');if(Math.abs(k)===2&&q2.x<-.50)c.set('#e8e0d0');}});}
return mergeParts(parts);}
function doveWing(side){const root=new T.Group();root.position.set(.03,.055,side*.10);
const innerParts=[{geo:featherGeo(.24,.20),m:M4(.03,0,side*.03,1,1,1,0,-side*.10,0),c:(q,c)=>c.set(D_WING).lerp(new T.Color(D_WINGD),T.MathUtils.clamp(Math.abs(q.z)*1.2,0,.55))}];
for(let k=0;k<5;k++)innerParts.push({geo:featherGeo(.19-k*.008,.042),m:M4(-.06-k*.014,.002,side*(.035+k*.030),1,1,1,0,-side*(.10+k*.05),0),c:k%2?D_WING:'#a8b6cc'});
const inner=new T.Mesh(mergeParts(innerParts),doveMat);inner.castShadow=true;root.add(inner);
const outerG=new T.Group();outerG.position.set(-.12,0,side*.155);root.add(outerG);
const outerParts=[];
for(let k=0;k<7;k++)outerParts.push({geo:featherGeo(.235-k*.014,.040),m:M4(-k*.018,0,side*(.004+k*.023),1,1,1,0,-side*(.14+k*.085),0),c:k>3?'#43506a':k>1?'#5d6a86':D_WING});
const outer=new T.Mesh(mergeParts(outerParts),doveMat);outer.castShadow=true;outerG.add(outer);
root.userData.outer=outerG;return root;}
const doves=[];for(let i=0;i<5;i++){const d=new T.Group();const body=new T.Mesh(doveBody(false),doveMat);body.castShadow=true;d.add(body);
const wl=doveWing(1),wr=doveWing(-1);d.add(wl);d.add(wr);d.userData.kind='dove';d.userData.wingL=wl;d.userData.wingR=wr;scene.add(d);doves.push(d);animals.push(d);}
// A resident pair feeding and drinking at the pool edge.
const perchedDoves=[];for(let i=0;i<2;i++){const d=new T.Group();const body=new T.Mesh(doveBody(true),doveMat);body.castShadow=true;d.add(body);
d.userData.kind='dove';const a=1.1+i*1.9;d.position.set(oasisC.x+Math.sin(a)*10.4,0,oasisC.z+Math.cos(a)*10.4);d.position.y=Math.max(meshHeight(d.position.x,d.position.z)+.215,oasisC.y+.5);d.rotation.y=a+Math.PI/2+i*.8;scene.add(d);perchedDoves.push(d);animals.push(d);}
// --- Round 2c: more Sahara wildlife, each built against reference photos ---
// Horned viper: ambush coil in the white-hour dunes, horns over the eyes.
const V_SAND='#d4b47c',V_BAND='#96703c',V_BELLY='#ecd9ac';
const viper=new T.Group();
const viperCoil=mergeParts([
{geo:paint(taperTube([v(-.19,.035,.03),v(-.03,.035,.15),v(.16,.035,.08),v(.13,.035,-.07),v(-.04,.035,-.12),v(-.15,.035,-.03)],t=>.045-.012*t,9,{flat:true}),(q,c)=>{c.set(V_SAND);const bl=Math.sin(q.x*55+.7)*Math.sin(q.z*48-.3)+.35*Math.sin(q.x*97+q.z*83);if(bl>.02)c.lerp(new T.Color(V_BAND),T.MathUtils.clamp(bl*.95,0,.92));c.lerp(new T.Color(V_BELLY),T.MathUtils.clamp((.03-q.y)*12,0,.35));}),m:M4(0,0,0),c:null},
{geo:paint(taperTube([v(.14,.045,.08),v(.28,.10,.13),v(.38,.20,.16)],t=>.048-.012*t,9),(q,c)=>c.set(V_SAND).lerp(new T.Color(V_BAND),.12)),m:M4(0,0,0),c:null}]);
const viperMat=creatureMat(.72,null,{bumpMap:scaleBumpTex(),bumpScale:.6,rim:.04,rimColor:'#ffe8c4'});
const viperCoilMesh=new T.Mesh(viperCoil,viperMat);viperCoilMesh.castShadow=true;viper.add(viperCoilMesh);
const viperHead=new T.Group();viperHead.position.set(.38,.20,.16);
const viperHeadGeo=mergeParts([
{geo:new T.SphereGeometry(1,10,7),m:M4(.04,.02,0,.070,.040,.055),c:V_SAND},
{geo:new T.ConeGeometry(.008,.032,5),m:M4(.015,.062,.026),c:V_BAND},
{geo:new T.ConeGeometry(.008,.032,5),m:M4(.015,.062,-.026),c:V_BAND},
{geo:new T.SphereGeometry(.009,6,5),m:M4(.065,.038,.033),c:'#160d04'},
{geo:new T.SphereGeometry(.009,6,5),m:M4(.065,.038,-.033),c:'#160d04'}]);
const viperHeadMesh=new T.Mesh(viperHeadGeo,viperMat);viperHeadMesh.castShadow=true;viperHead.add(viperHeadMesh);
const viperTongue=new T.Group();viperTongue.position.set(.105,.005,0);
for(const s of[-1,1]){const tn=mesh(new T.ConeGeometry(.003,.05,4),creatureMat(.6),v(.022,0,s*.007),v(1,1,1),viperTongue);paint(tn.geometry,(q,c)=>c.set('#3a1c14'));tn.rotation.z=-Math.PI/2;tn.rotation.y=-s*.3;}
viperTongue.scale.setScalar(.01);viperHead.add(viperTongue);viper.add(viperHead);
viper.userData.kind='viper';viper.userData.head=viperHead;viper.userData.tongue=viperTongue;
const viperC=v(-6,0,42);viperC.y=meshHeight(viperC.x,viperC.z);viper.scale.setScalar(1.18);viper.position.copy(viperC).add(v(0,-.015,0));viper.rotation.y=1.35;scene.add(viper);animals.push(viper);
// Sandgrouse: a dawn pair at the pool edge, plump and small-headed.
const G_BACK='#c8a878',G_BELLY='#e8d8b4',G_CHEST='#8a4a28',G_HEAD='#dcc9a0';
function makeGrouse(){const g=new T.Group();
const geo=mergeParts([
{geo:new T.SphereGeometry(1,64,48),m:M4(-.025,.19,0,.245,.125,.115),c:function(q,c){c.set(G_BACK);if(q.y>.15){const stripe=Math.sin(q.x*165+Math.cos(q.y*135)*1.9+Math.cos(q.z*100)*.6);c.lerp(new T.Color('#32291b'),T.MathUtils.smoothstep(stripe,.1,.7)*.84);if(Math.sin(q.x*310+q.z*290)*Math.sin(q.y*330-q.z*140)>.72)c.lerp(new T.Color('#e8d9b8'),.5);}c.lerp(new T.Color(G_BELLY),T.MathUtils.clamp((.13-q.y)*6,0,1));if(q.x>-.05)c.lerp(new T.Color(G_CHEST),T.MathUtils.clamp((.08-q.y)*8,0,.8));}},
{geo:paint(taperTube([v(.12,.25,0),v(.18,.31,0)],t=>.045-.012*t,8),(q,c)=>{c.set(G_HEAD);if(Math.sin(q.y*230+Math.sin(q.x*150))>.25)c.lerp(new T.Color('#33291b'),.5);}),m:M4(0,0,0),c:null},
{geo:new T.SphereGeometry(1,12,9),m:M4(.205,.335,0,.065,.052,.049),c:function(q,c){c.set(G_HEAD);if(Math.sin(q.y*240+Math.sin(q.z*160))>.3)c.lerp(new T.Color('#33291b'),.45);}},
{geo:new T.SphereGeometry(.008,6,5),m:M4(.233,.351,.038),c:'#1a0f05'},
{geo:new T.SphereGeometry(.008,6,5),m:M4(.233,.351,-.038),c:'#1a0f05'},
{geo:new T.ConeGeometry(.010,.030,6),m:M4(.276,.326,0,1,1,1,0,0,-1.6),c:'#2a2018'},
{geo:paint(taperTube([v(-.16,.18,0),v(-.30,.20,0)],t=>.035*(1-t*.6),6),(q,c)=>c.set(G_BACK)),m:M4(0,0,0,.6,1,1.8),c:null}]);
const grouseMat=creatureMat(.9,null,{bumpMap:barbBumpTex(),bumpScale:.18,rim:.15});
const grouseFeatherMat=creatureMat(.86,null,{side:T.DoubleSide,bumpMap:barbBumpTex(),bumpScale:.3,rim:.18});
const body=new T.Mesh(geo,grouseMat);body.castShadow=true;g.add(body);g.userData.body=body;
for(const sw of[-1,1]){
 // Overlapping pointed coverts and flight feathers, folded down each flank.
 for(let row=0;row<2;row++)for(let j=0;j<6;j++){
 const x=.115-j*.042-row*.012,y=.225-row*.022,z=sw*(.105+row*.012);
 const w=mesh(featherGeo(.11+row*.045,.032),grouseFeatherMat,v(x,y,z),v(1,1,1),g);
 paint(w.geometry,(q,c)=>{c.set(j%2?'#cfb785':'#b89a68');const edge=Math.abs(q.z)>.010;c.lerp(new T.Color('#312b21'),edge?.75:.14);});w.rotation.x=sw*1.35;w.rotation.y=sw*.10;
 }
 const leg=mesh(new T.CylinderGeometry(.008,.006,.095,6),creatureMat(.9),v(.04,.053,sw*.037),v(1,1,1),g);paint(leg.geometry,(q,c)=>c.set('#a8864d'));
 for(let toe=-1;toe<=1;toe++){const foot=mesh(new T.CylinderGeometry(.003,.002,.045,5),creatureMat(.9),v(.058,.009,sw*.037+toe*.009),v(1,1,1),g);foot.rotation.z=1.50;foot.rotation.y=toe*.35;paint(foot.geometry,(q,c)=>c.set('#a8864d'));}
}
g.userData.kind='sandgrouse';return g;}
const grouse=[];for(let i=0;i<3;i++){const g=makeGrouse();const a=2.4+i*.9;g.position.set(oasisC.x+Math.sin(a)*10.2,0,oasisC.z+Math.cos(a)*10.2);g.position.y=Math.max(meshHeight(g.position.x,g.position.z)+.06,oasisC.y+.52);g.userData.gy=g.position.y;g.rotation.y=a+Math.PI/2+i;scene.add(g);grouse.push(g);animals.push(g);}
// Scarab: rolling its ball across the sand near the caravan road.
const scarab=new T.Group();
const scarabParts=[
{geo:new T.SphereGeometry(1,10,8),m:M4(0,.035,0,.055,.038,.042),c:'#18120c'},
{geo:new T.SphereGeometry(1,8,6),m:M4(.052,.032,0,.028,.024,.030),c:'#100c08'}];
for(const lx of[.03,-.01,-.045])for(const s of[-1,1])scarabParts.push({geo:new T.CylinderGeometry(.004,.003,.06,4),m:M4(lx,.022,s*.05,1,1,1,s*.5,0,lx>0?.9:2.2),c:'#14100a'});
const scarabMesh=new T.Mesh(mergeParts(scarabParts),creatureMat(.3));scarabMesh.castShadow=true;scarab.add(scarabMesh);
const scarabBall=mesh(new T.SphereGeometry(.052,10,8),creatureMat(1),v(-.105,.052,0),v(1,1,1),scarab);paint(scarabBall.geometry,(q,c)=>c.set('#5a4028'));
scarab.userData.kind='scarab';scarab.userData.ball=scarabBall;
const scarabC=v(4,0,-14);scene.add(scarab);animals.push(scarab);
// Agama: yellow-spotted, doing push-ups on a warm rock by the oasis.
const agamaC=oasisC.clone().add(v(-8.5,0,6.5));agamaC.y=meshHeight(agamaC.x,agamaC.z);
const agamaRock=mesh(new T.SphereGeometry(1,10,7),creatureMat(.95),v(agamaC.x,agamaC.y-.24,agamaC.z),v(.55,.32,.45),scene);paint(agamaRock.geometry,(q,c)=>c.set('#a89880').lerp(new T.Color('#7a6c5c'),T.MathUtils.clamp((agamaC.y-.24-q.y)*3,0,.6)));agamaRock.castShadow=true;
const agamaParts=[
{geo:paint(taperTube([v(.14,.06,0),v(0,.055,0),v(-.14,.05,0)],t=>.052-t*.012,9),(q,c)=>{c.set('#9a8a70');if(Math.sin(q.x*38)*Math.sin(q.y*46+q.z*30)>.35)c.set('#d8b83c');}),m:M4(0,0,0),c:null},
{geo:paint(taperTube([v(-.14,.05,0),v(-.30,.055,.04),v(-.42,.075,.10)],t=>.030*(1-t*.55),7),(q,c)=>c.set('#8a7a60')),m:M4(0,0,0),c:null},
{geo:new T.SphereGeometry(1,9,7),m:M4(.18,.062,0,.045,.036,.038),c:function(q,c){c.set('#7d94a6');if(q.y<.055)c.lerp(new T.Color('#9fb4c2'),.55);}},
{geo:new T.SphereGeometry(.008,6,5),m:M4(.208,.072,.028),c:'#1a0f05'},
{geo:new T.SphereGeometry(.008,6,5),m:M4(.208,.072,-.028),c:'#1a0f05'}];
for(const s of[-1,1])agamaParts.push(
{geo:new T.CylinderGeometry(.009,.007,.075,5),m:M4(.09,.028,s*.055,1,1,1,s*.55,0,.5),c:'#8a7a60'},
{geo:new T.CylinderGeometry(.009,.007,.075,5),m:M4(-.08,.028,s*.055,1,1,1,s*.55,0,2.6),c:'#8a7a60'});
const agamaMesh=new T.Mesh(mergeParts(agamaParts),creatureMat(.85,null,{rim:.08}));agamaMesh.castShadow=true;
const agama=new T.Group();agama.add(agamaMesh);agama.position.set(agamaC.x,agamaC.y+.09,agamaC.z);agama.rotation.y=2.4;agama.userData.kind='agama';scene.add(agama);animals.push(agama);
const chapters=[
{title:'First light.<br><i>Long shadows.</i>',line:"The dunes hold the night's cold a little longer.",action:'Walk with the caravan',pos:v(-11,0,24),yaw:2.40,pitch:-.04,skyTop:'#8fb4d6',skyHor:'#f7c489',skyZen:'#5586d6',fog:.0030,ink:'#4a2f14',veil:['#3a240c30','#2a1a08e0','#22150af7'],sunLang:1,sun:v(.4951,.1392,-.8576),sunColor:'#ffc08a',sunI:7,hemiI:1.6,hemiSky:'#8fb2e0',hemiGround:'#c9a276',glowAmt:1.4,exp:1.12,glow:'#ffb36b',kind:'caravan',wind:.5},
{title:'The white<br><i>hour.</i>',line:'Light everywhere. Even shadows hide.',action:'Read the wind',pos:v(-2,0,34),yaw:Math.PI,pitch:.06,skyTop:'#d8e9ec',skyHor:'#fdf2da',fog:.0033,ink:'#4a2f14',veil:['#5a3c1440','#3a240cd8','#2a1a08ee'],sun:v(.1,.8,-.45),sunColor:'#fff4e0',sunI:3.4,hemiI:2.3,glowAmt:1.6,exp:1.45,glow:'#fff2d8',kind:'wind',wind:1.6},
{title:'A ring<br><i>of green.</i>',line:'Deep water, rising where the land dips low.',action:'Watch for the sandfish',pos:v(40,0,20),yaw:.695,pitch:-.16,skyTop:'#9cc4e0',skyHor:'#f0e2ba',fog:.0020,ink:'#3f2c12',veil:['#2c2c1030','#22301cd8','#1a2410ee'],sun:v(-.6,.5,.3),sunColor:'#ffe6c0',sunI:2.4,hemiI:1.9,glowAmt:.7,exp:1.12,glow:'#ffc98a',kind:'sandfish',wind:.6},
{title:'The river<br><i>of stars.</i>',line:'The cold returns. The sky fills.',action:'Meet the fennec',pos:v(-17,0,36),yaw:-.44,pitch:.18,skyTop:'#060b1c',skyHor:'#16233f',fog:.0009,ink:'#f3ead9',veil:['#04081440','#060a1ae0','#04060ef7'],sun:v(-.4,.72,-.5),sunColor:'#a8bcf0',sunI:1.3,hemiI:1.2,glowAmt:.5,exp:1.02,glow:'#5a76b8',kind:'fennec',wind:.3}];
let chapter=0,yaw=2.75,pitch=.05,targetYaw=2.75,targetPitch=.05,night=0,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,elapsed=0,last=performance.now(),dragged=false,down=null,encountered=false,frames=0;
let focusKind=null;const focusV=v(0,0,0);const shFocus=v(0,0,0);const frameKind=new URLSearchParams(location.search).get('frame');
if(new URLSearchParams(location.search).get('clean'))document.body.classList.add('clean');
function groundY(p){p.y=dune(p.x,p.z)+2.6;return p;}chapters.forEach(c=>groundY(c.pos));chapters[2].pos.y+=2.2;camera.position.copy(chapters[0].pos);
function pauseUI(){const b=$('#pause');b.setAttribute('aria-pressed',String(paused));b.setAttribute('aria-label',paused?'Resume ambient motion':'Pause ambient motion');}pauseUI();
function changeChapter(n){yawVel=0;chapter=(n+4)%4;const c=chapters[chapter];
const ca=elapsed*.03+.32,cx=caraC.x+Math.sin(ca)*caraR,cz=caraC.z+Math.cos(ca)*caraR;const subject=chapter===0||chapter===1?v(cx,meshHeight(cx,cz)+1.2,cz):chapter===2?oasisC.clone().add(v(0,innerWidth<900?-2.05:.35,0)):chapter===3?fennec.position.clone().add(v(0,.4,0)):null;
if(subject){const d=subject.sub(c.pos);c.yaw=Math.atan2(d.x,d.z);c.pitch=Math.atan2(d.y,Math.hypot(d.x,d.z));}if(chapter===3)c.pitch+=.08;if(chapter===0)c.pitch-=innerWidth<900?(innerHeight<640?.27:.09):0;
if(chapter===2){c.pos.set(innerWidth<900?36.5:43,0,innerWidth<900?15.7:24);groundY(c.pos);c.pos.y=innerWidth<900?17.5:14.2;if(innerWidth<900){const _d=oasisC.clone().add(v(0,0.8,0)).sub(c.pos);c.yaw=Math.atan2(_d.x,_d.z);c.pitch=Math.atan2(_d.y,Math.hypot(_d.x,_d.z));}}targetYaw=c.yaw;targetPitch=c.pitch;encountered=false;focusKind=null;$('#title').innerHTML=c.title;$('#line').textContent=c.line;$('#encounter').innerHTML=c.action+' <span aria-hidden="true">↗</span>';document.querySelectorAll('nav [data-chapter]').forEach(b=>b.setAttribute('aria-current',String(+b.dataset.chapter===chapter)));document.documentElement.style.setProperty('--ink',c.ink);soundscape.setScene(AUDIO_SCENES[chapter]);$('.veil').style.background=`linear-gradient(${c.veil[0]},transparent 28%,transparent 43%,${c.veil[1]} 77%,${c.veil[2]})`;$('#orientation').classList.remove('show');if(matchMedia('(prefers-reduced-motion: reduce)').matches){camera.position.copy(c.pos);yaw=targetYaw;pitch=targetPitch;}}
$('#reset').onclick=()=>{down=null;changeChapter(chapter);yaw=targetYaw;pitch=targetPitch;camera.position.copy(chapters[chapter].pos);};
const facts={caravan:['The long road.','For centuries, camel caravans crossed the Sahara between wells, carrying salt, gold and stories.'],wind:['A travelling desert.',"The Sahara is Earth's largest source of airborne dust. Some of it crosses the Atlantic and helps feed the Amazon rainforest."],sandfish:['A swimmer in sand.',"The sandfish skink doesn't burrow through loose sand - it swims through it, the way a fish moves through water."],fennec:['Ears like sails.','The fennec hunts at night. Its oversized ears shed heat and can hear prey moving under the sand.'],dove:['Laughing doves.','A year-round resident of Saharan oases and wadis. Its soft, laughing coo carries far in still evening air.'],viper:['The horned viper.','It hunts by lying buried with only its eyes and horns above the sand. Its track is a line of separate hooks - sidewinding.'],sandgrouse:['Sandgrouse at the pool.','They fly miles to water every morning. The males soak their belly feathers and carry water home to their chicks.'],scarab:['The dung roller.','A scarab pushes its ball backwards with its hind legs, steering by the sun. The ancient Egyptians saw the rising sun in that ball.'],agama:['The rock agama.','It claims its stone with push-ups, head bobbing like a tiny metronome. The yellow spots flash when it lifts into the light.']};
const foundSet=new Set();function updFound(){const el=document.getElementById('found');if(el)el.textContent=foundSet.size?`found ${foundSet.size} of ${Object.keys(facts).length}`:'';}
function encounter(kind){const f=facts[kind];if(!f)return;foundSet.add(kind);updFound();encountered=true;focusKind=kind;$('#title').textContent=f[0];$('#line').textContent=f[1];$('#encounter').innerHTML='Return to the crossing <span aria-hidden="true">↙</span>';}
$('#encounter').onclick=()=>encountered?changeChapter(chapter):encounter(chapters[chapter].kind);document.querySelectorAll('nav [data-chapter]').forEach(b=>b.onclick=()=>changeChapter(+b.dataset.chapter));$('#pause').onclick=()=>{paused=!paused;pauseUI();};$('#about').onclick=()=>$('#notes').showModal();$('#close').onclick=()=>$('#notes').close();$('#notes').onclick=e=>{if(e.target===$('#notes'))$('#notes').close();};
let yawVel=0;canvas.addEventListener('pointerdown',e=>{down={x:e.clientX,y:e.clientY,lx:e.clientX,ly:e.clientY,t:performance.now()};dragged=false;yawVel=0;canvas.setPointerCapture(e.pointerId);$('#orientation').classList.remove('show');});canvas.addEventListener('pointermove',e=>{if(!down)return;const dx=e.clientX-down.lx,dy=e.clientY-down.ly;if(Math.hypot(e.clientX-down.x,e.clientY-down.y)>6)dragged=true;const now=performance.now(),dtm=Math.max(8,now-down.t)/1000,d=-dx*.006;targetYaw+=d;yawVel=yawVel*.65+(d/dtm)*.35;targetPitch=Math.max(-.65,Math.min(.85,targetPitch+dy*.004));down.lx=e.clientX;down.ly=e.clientY;down.t=now;});const caster=new T.Raycaster();canvas.addEventListener('pointerup',e=>{if(down&&!dragged){caster.setFromCamera(new T.Vector2(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2),camera);const hit=caster.intersectObjects(animals,true)[0];if(hit){let o=hit.object;while(o.parent&&!o.userData.kind)o=o.parent;encounter(o.userData.kind);}}if(performance.now()-down.t>90||matchMedia('(prefers-reduced-motion: reduce)').matches)yawVel=0;yawVel=Math.max(-2.2,Math.min(2.2,yawVel));down=null;});canvas.addEventListener('pointercancel',()=>{yawVel=0;down=null;});
canvas.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();if(e.key==='ArrowLeft')targetYaw+=.16;if(e.key==='ArrowRight')targetYaw-=.16;if(e.key==='ArrowUp')targetPitch=Math.min(.85,targetPitch+.12);if(e.key==='ArrowDown')targetPitch=Math.max(-.65,targetPitch-.12);$('#orientation').classList.remove('show');}});
let sx=0,navDown=false,navSwiped=false;const nav=$('nav');nav.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();changeChapter(chapter+(e.key==='ArrowRight'?1:-1));nav.querySelector('[aria-current=true]').focus();}});nav.addEventListener('pointerdown',e=>{sx=e.clientX;navDown=true;navSwiped=false;});nav.addEventListener('pointerup',e=>{if(!navDown)return;navDown=false;const dx=e.clientX-sx;if(Math.abs(dx)>45){navSwiped=true;changeChapter(chapter+(dx<0?1:-1));}});nav.addEventListener('click',e=>{if(navSwiped){e.preventDefault();e.stopImmediatePropagation();navSwiped=false;}},true);
/* Opt-in desert sound, off by default. Synthesized from what the Sahara holds:
   dune wind and saltation hiss, camel bells on the dawn caravan, the oasis
   pool with palm rustle and doves, thin cold air with fennec yips at night.
   No samples, no voice; follows the chapter. */
const AUDIO_SCENES=['dawn','whiteHour','oasis','night'];
const soundscape=createSoundscape(soundProgram,{masterGain:.9});
let audioStarted=false;$('#sound').onclick=async()=>{
if(!audioStarted){audioStarted=true;await soundscape.start(AUDIO_SCENES[chapter]);}else soundscape.setOn(!soundscape.on);
$('#sound').setAttribute('aria-pressed',String(soundscape.on));$('#sound').setAttribute('aria-label',soundscape.on?'Turn desert sound off':'Turn desert sound on');};
document.addEventListener('visibilitychange',()=>{last=performance.now();soundscape.handleVisibility();});
window.__soundscape=soundscape;
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
const look=v(0,0,0),bg=new T.Color(),sunPos=v(0,0,0),skyTopC=new T.Color(),zenC=new T.Color(),skyHorC=new T.Color(),sunColC=new T.Color(),glowC=new T.Color('#ffb36b');
// Round 5: species-true behaviour cycles. Every pose is a pure function of
// elapsed, so pause and reduced-motion still freeze everything deterministically.
const smoothU=t=>t*t*(3-2*t);
function seq(t,durs){let tot=0;for(const d of durs)tot+=d;let u=((t%tot)+tot)%tot;for(let i=0;i<durs.length;i++){if(u<durs[i])return[i,u/durs[i]];u-=durs[i];}return[durs.length-1,1];}
const easeU=u=>smoothU(Math.min(1,Math.max(0,u)));
// attack-hold-release envelope over a phase's local 0..1
const ahr=(u,a,r)=>u<a?easeU(u/a):u>1-r?easeU((1-u)/r):1;
function animate(now){requestAnimationFrame(animate);if(document.hidden)return;const dt=Math.max(0,Math.min((now-last)/1000,.15));last=now;if(!paused&&!encountered)elapsed+=dt;const c=chapters[chapter];
const watching=frameKind||(encountered?focusKind:null);
const watchAnimal=watching==='caravan'||watching==='camel'?camels[1]:watching==='sandfish'?skink:watching==='fennec'?fennec:watching==='dove'?perchedDoves[0]:watching==='viper'?viper:watching==='sandgrouse'?grouse[0]:watching==='scarab'?scarab:watching==='agama'?agama:null;
if(watchAnimal){const ap=watchAnimal.position,FL={fennec:.55,sandfish:.3,dove:.2,caravan:-1.0,camel:-1.0,viper:.12,sandgrouse:.18,scarab:.06,agama:.15},FD={caravan:32,camel:32,fennec:3.4,sandfish:2.4,dove:1.9,viper:1.3,sandgrouse:1.6,scarab:.9,agama:1.3},FO={dove:.3,caravan:.5,camel:.5,viper:.8,sandgrouse:.5,scarab:1.0,agama:.6},lift=FL[watching]??.5,dist=FD[watching]??3,ry=watchAnimal.rotation.y;
const orbit=FO[watching]??2.5;
const caravanView=watching==='caravan'||watching==='camel';
if(caravanView)focusV.set(caraC.x+Math.sin(CARAVAN_VIEW_BEARING)*CARAVAN_VIEW_DIST,meshHeight(caraC.x,caraC.z)+CARAVAN_VIEW_LIFT,caraC.z+Math.cos(CARAVAN_VIEW_BEARING)*CARAVAN_VIEW_DIST);
else focusV.set(ap.x+Math.sin(ry+orbit)*dist,ap.y+lift+dist*.28,ap.z+Math.cos(ry+orbit)*dist);
if(frameKind||matchMedia('(prefers-reduced-motion: reduce)').matches)camera.position.copy(focusV);else camera.position.lerp(focusV,1-Math.exp(-dt*4));
focusV.set(ap.x,ap.y+lift,ap.z).sub(camera.position);targetYaw=Math.atan2(focusV.x,focusV.z);targetPitch=Math.atan2(focusV.y,Math.hypot(focusV.x,focusV.z));
if(frameKind){yaw=targetYaw;pitch=targetPitch;}}
else camera.position.lerp(c.pos,1-Math.exp(-dt*4));if(!down&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&yawVel){targetYaw+=yawVel*dt;yawVel*=Math.exp(-3.6*dt);if(Math.abs(yawVel)<.002)yawVel=0}canvas.dataset.yaw=yaw.toFixed(3);if(matchMedia('(prefers-reduced-motion: reduce)').matches){yaw=targetYaw;pitch=targetPitch;}else{yaw+=(targetYaw-yaw)*(1-Math.exp(-dt*9));pitch+=(targetPitch-pitch)*(1-Math.exp(-dt*9));}look.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).add(camera.position);camera.lookAt(look);
const k=matchMedia('(prefers-reduced-motion: reduce)').matches?1:1-Math.exp(-dt*3);night+=((chapter===3?1:0)-night)*k;if(Math.abs((chapter===3?1:0)-night)<.001)night=chapter===3?1:0;
skyTopC.set(c.skyTop);zenC.set(c.skyZen||c.skyTop);skyHorC.set(c.skyHor);sunColC.set(c.sunColor);
skyU.top.value.lerp(skyTopC,k);skyU.zen.value.lerp(zenC,k);skyU.hor.value.lerp(skyHorC,k);skyU.sunDir.value.lerp(c.sun,k).normalize();skyU.glowAmt.value+=(c.glowAmt-skyU.glowAmt.value)*k;skyU.glow.value.lerp(glowC.set(c.glow||'#ffb36b'),k);skyU.sunLang.value+=((c.sunLang||0)-skyU.sunLang.value)*k;skyU.night.value=night;
renderer.toneMappingExposure+=((c.exp||1.12)-renderer.toneMappingExposure)*k;
scene.background.copy(skyU.hor.value);scene.fog.color.copy(skyU.hor.value);scene.fog.density+=(c.fog-scene.fog.density)*k;
sunlight.color.lerp(sunColC,k);sunlight.intensity+=(c.sunI-sunlight.intensity)*k;hemi.intensity+=(c.hemiI-hemi.intensity)*k;hemi.color.set(c.hemiSky||'#ffe2c4').lerp(new T.Color('#6c89c2'),night);hemi.groundColor.set(c.hemiGround||'#7a5238').lerp(new T.Color('#18213f'),night);
const shFoc=chapter===0||chapter===1?v(caraC.x,meshHeight(caraC.x,caraC.z),caraC.z):chapter===2?oasisC:chapter===3?fennec.position:camera.position;shFocus.copy(camera.position).lerp(shFoc,.5);sunlight.position.copy(shFocus).addScaledVector(c.sun,180);sunlight.target.position.copy(shFocus);sunlight.target.updateMatrixWorld();
skyRig.position.copy(camera.position);
sunPos.copy(c.sun).normalize().multiplyScalar(900);sun.position.copy(sunPos);sun.lookAt(camera.position);sun.material.opacity=1-night;halo.position.copy(sunPos);halo.lookAt(camera.position);halo.material.opacity=.22*(1-night);
moon.position.copy(v(-.35,.57,.74).normalize().multiplyScalar(900));moon.lookAt(camera.position);moon.material.opacity=night*.95;stars.material.opacity=night*.95;skyRig.children.forEach(o=>{if(o.userData.isMilky){const base=o.userData.hazeOp??.9;if(o.material.uniforms&&o.material.uniforms.uOpacity)o.material.uniforms.uOpacity.value=night*base;else o.material.opacity=night*base;}});
sandMat.color.set('#ffffff').lerp(new T.Color('#414d81'),night*.85);
if(chapter===1){const fd=v(Math.sin(yaw),0,Math.cos(yaw));mirage.position.copy(camera.position).addScaledVector(fd,150);mirage.position.y=4.5;mirage.lookAt(camera.position);}mirage.material.uniforms.time.value=elapsed;mirage.material.uniforms.amt.value+=((chapter===1?1:0)-mirage.material.uniforms.amt.value)*k;pool.material.uniforms.time.value=elapsed;pool.material.uniforms.night.value=night;
// --- gait, behaviour and camera focus, replacing the primitive loops ---
for(let i=0;i<camels.length;i++){const a=elapsed*.03+i*.32,x=caraC.x+Math.sin(a)*caraR,z=caraC.z+Math.cos(a)*caraR,g=camels[i];
g.position.set(x,meshHeight(x,z),z);g.rotation.y=a+Math.PI;
const ph=elapsed*2.1+i*1.7;
g.position.y+=Math.abs(Math.sin(ph))*.045;g.rotation.z=Math.sin(ph)*.035;
const lgs=g.userData.legs;if(lgs){for(let l=0;l<4;l++){const side=l%2===0?1:-1;const lp=ph+(side>0?0:Math.PI)+(l<2?0:.18);
lgs[l].legG.rotation.x=Math.sin(lp)*.30;lgs[l].kneeG.rotation.x=-.62*Math.max(0,Math.sin(lp-.8));}
g.userData.head.rotation.z=-.45+Math.sin(ph+.6)*.05;g.userData.head.rotation.y=Math.sin(elapsed*.21+i*2.1)*.06;
g.userData.tail.rotation.x=Math.sin(elapsed*.9+i*2)*.28;g.userData.tail.rotation.z=Math.sin(elapsed*.53+i)*.12;}
else g.position.y+=Math.abs(Math.sin(ph))*.0;}
for(const mx of camelMixers)mx.update(dt);
// 6 m camera floor, enforced after the camera has been placed and aimed.
// Only the caravan animals are clamped: they are the sourced asset with a measured
// close-range limit. The procedural animals are unaffected.
for(const g of camels){const dx=camera.position.x-g.position.x,dz=camera.position.z-g.position.z,dh=Math.hypot(dx,dz);
  if(dh<CAMEL_MIN_DIST){if(dh<1e-3){camera.position.x+=CAMEL_MIN_DIST;}else{const f=CAMEL_MIN_DIST/dh;camera.position.x=g.position.x+dx*f;camera.position.z=g.position.z+dz*f;}}}
for(const c of contacts){const g=c.g;
  if(c.foot){c.foot.getWorldPosition(_fp);const gy=_gy(_fp.x,_fp.z);const h=Math.max(0,_fp.y-gy);const k=Math.max(0,1-h*2.6);
    contactAt(c.m,_fp.x,_fp.z);const sc=c.m.userData.s*(.62+.5*k);c.m.scale.set(sc,1,sc);c.m.userData.o=.52*k;}
  else{contactAt(c.m,g.position.x,g.position.z);c.m.position.y+=.05;c.m.scale.set(3.10*c.m.userData.s,1,1.75*c.m.userData.s);c.m.userData.o=.42;}
  const d=camera.position.distanceTo(c.m.position);
  c.m.visible=d<58;
  c.m.material.opacity=c.m.userData.o*Math.max(0,Math.min(1,(58-d)/26));}
for(let i=0;i<ROPES;i++){camels[i+1].userData.head.getWorldPosition(_ra);camels[i].userData.tail.getWorldPosition(_rb);_rb.y+=.4;ropeUpdate(ropes[i],_rb,_ra,.5);}
{const sa=elapsed*.35,sx2=skinkC.x+Math.sin(sa)*3.2,sz2=skinkC.z+Math.cos(sa)*2.2;
const hdX=Math.cos(sa)*3.2,hdZ=-Math.sin(sa)*2.2;
skink.rotation.y=Math.atan2(-hdZ,hdX);skink.rotation.x=Math.sin(elapsed*9)*.10;
const surf=(elapsed+4)%12;let sy=.01,crest=0;
if(frameKind==='sandfish'){sy=.26;crest=.65;skink.rotation.z=Math.cos(elapsed*8.5)*.3;}
else if(surf>10.2){const u=Math.min(1,(surf-10.2)/1.8);sy=Math.sin(u*Math.PI)*.5;crest=Math.sin(u*Math.PI);skink.rotation.z=Math.cos(elapsed*8.5)*.4*crest;}else skink.rotation.z=0;
skink.position.set(sx2,meshHeight(sx2,sz2)+.05+sy,sz2);
wake.position.set(sx2-Math.cos(skink.rotation.y)*.4,meshHeight(sx2,sz2)+.05,sz2+Math.sin(skink.rotation.y)*.4);wake.rotation.y=skink.rotation.y;
wake.scale.set(1.05*(1-crest*.4),.10*(1-crest*.6)+.03,.32*(1-crest*.25));
if(elapsed-(trail.t||0)>.5){trail.t=elapsed;const t=trail.shift();trail.push(t);t.position.set(sx2,meshHeight(sx2,sz2)+.03,sz2);t.userData.born=elapsed;}
for(const t of trail){const age=elapsed-(t.userData.born||0);const s2=Math.max(.001,1-age*.4);t.scale.set(1.1*s2,.085*s2,.3*s2);}}
{const fe=fennec.userData;
// Night cycle: doze -> alert scan -> dig -> settle. Real fennecs nap in short
// bouts, snap upright with ears locked at a sound, and dig after buried prey.
const [fs,fu]=seq(elapsed+3.5,[10,7,5.5,7]);
const alert=fs===1?ahr(fu,.18,.25):0,dig=fs===2?ahr(fu,.2,.3):0;
const relaxed=1-alert*.85-dig;
fennec.position.y=denC.y+.02+Math.sin(elapsed*1.3)*(.008+.005*(1-alert-dig))+alert*.014;
fennec.rotation.y=Math.sin(elapsed*.23)*.5*relaxed+2.2+dig*.3;
fennec.rotation.z=dig*Math.sin(fu*Math.PI*4)*.05;
fe.earL.rotation.z=-.12+alert*.10+Math.sin(elapsed*2.1)*.10*relaxed*.6+Math.max(0,Math.sin(elapsed*.41+2))*.22*relaxed;
fe.earR.rotation.z=-.12+alert*.10+Math.sin(elapsed*1.7+1)*.10*relaxed*.6+Math.max(0,Math.sin(elapsed*.37))*.22*relaxed;
fe.earL.rotation.y=Math.sin(elapsed*.53)*.2*relaxed+alert*.15;
fe.earR.rotation.y=Math.sin(elapsed*.47+3)*.2*relaxed+alert*.15;
const scan=alert*Math.sin(fu*Math.PI*2)*.6;
fe.head.rotation.y=Math.sin(elapsed*.19)*Math.sin(elapsed*.31+1)*.9*(1-alert*.5)+scan;
fe.head.rotation.z=Math.sin(elapsed*.13+2)*.12*(1-alert)-dig*.55*ahr((fu*2.5)%1,.35,.35);
const blink=(elapsed%4.3)<.13&&!alert;for(const e of fe.eyes)e.scale.y=blink?.12:1;}
for(let i=0;i<doves.length;i++){const a=elapsed*.22+i*1.26,d=doves[i];
const r=16+Math.sin(elapsed*.11+i*2)*2.5;
d.position.set(oasisC.x+Math.sin(a)*r,oasisC.y+11+Math.sin(elapsed*.9+i)*2+Math.sin(elapsed*.23+i*3)*1.5,oasisC.z+Math.cos(a)*r);
d.rotation.y=a;d.rotation.x=-.38; 
const cyc=(elapsed*.9+i*1.3)%4.4,gate=cyc<2.2?1:Math.max(0,1-(cyc-2.2)*4);
const base=.10+(1-gate)*.30,osc=.55*gate*Math.sin(elapsed*9+i*2);
d.userData.wingL.rotation.x=-(base+osc);d.userData.wingR.rotation.x=base+osc;
d.userData.wingL.userData.outer.rotation.x=-.25*gate*Math.sin(elapsed*9+i*2-.7);
d.userData.wingR.userData.outer.rotation.x=.25*gate*Math.sin(elapsed*9+i*2-.7);
d.position.y+=Math.sin(elapsed*9+i*2)*.05*gate;d.rotation.z=Math.sin(elapsed*.9+i)*.05;}
for(let i=0;i<perchedDoves.length;i++){const d=perchedDoves[i];
// Feeding cycle: amble -> peck burst -> head-up watch -> preen, like a real
// ground-feeding dove. The merged body pitches and turns as one piece.
const [ds,du]=seq(elapsed*.8+i*4.1,[5,3.4,4,5]);
const peck=ds===1&&du<.85?ahr((du*3.2)%1,.4,.4):0;
const watch=ds===2?ahr(du,.25,.3):0;
const preen=ds===3?ahr(du,.3,.3):0;
const amble=ds===0?Math.sin(du*Math.PI*4):0;
d.children[0].rotation.z=-.42*peck+watch*.14-preen*.2+amble*.04;
d.children[0].rotation.y=watch*Math.sin(elapsed*.8+i*2)*.4+preen*.95;
d.rotation.y+=Math.sin(elapsed*.5+i*2)*.0006+amble*.0018;}
{viper.rotation.y=.8+Math.sin(elapsed*.13)*.1;const vh=viper.userData;
// Ambush rhythm: long stillness, a slow testing weave with the head raised,
// then settle. Tongue flickers in irregular bursts of two or three.
const [vs,vu]=seq(elapsed,[14,6,9]);
const weave=vs===1?ahr(vu,.3,.3):0;
vh.head.rotation.y=Math.sin(elapsed*.5)*.10+weave*Math.sin(vu*Math.PI*3)*.55;
vh.head.rotation.z=Math.sin(elapsed*.23)*.06+weave*.28;
const tb=elapsed%7.3,tf=tb%1.1;
vh.tongue.scale.setScalar(tb<3.3&&tf<.35?1:.01);}
for(let i=0;i<grouse.length;i++){const g2=grouse[i];
// Dawn watering cycle, true to sandgrouse at a pool: amble in, crouch and dip
// the bill with raised-head swallows, soak the belly, then freeze and watch.
const [gs,gu]=seq(elapsed*.7+i*5.3,[6,4.5,3,5.5]);
const dip=gs===1?ahr(gu,.2,.3):0;
const swallow=dip*Math.max(0,Math.sin(gu*Math.PI*6))*.1;
const soak=gs===2?ahr(gu,.3,.3):0;
const freeze=gs===3?ahr(gu,.15,.2):0;
const ambleG=gs===0?Math.max(0,Math.sin(gu*Math.PI*6)):0;
g2.userData.body.rotation.z=-.48*dip+swallow-.16*soak+.1*freeze-.14*ambleG;
g2.userData.body.position.y=-soak*.035;
g2.rotation.y+=Math.sin(elapsed*.4+i*2)*.0008*(1-freeze*.8);}
{// Roll, pause, climb: a real dung beetle stops, mounts its ball to read the
// sun for a heading, then climbs down and pushes on.
const [ss2,su2]=seq(elapsed*.6,[8,2,3,8]);
const rolling=ss2===0||ss2===3,climb=ss2===2?ahr(su2,.35,.35):0;
const sa2=elapsed*.12,sx3=scarabC.x+Math.sin(sa2)*1.8,sz3=scarabC.z+Math.cos(sa2)*1.8;
scarab.position.set(sx3,meshHeight(sx3,sz3)+climb*.07,sz3);
scarab.rotation.y=Math.atan2(Math.sin(sa2),Math.cos(sa2))+climb*.8;
scarab.rotation.z=-climb*.45;
if(rolling)scarab.userData.ball.rotation.z+=.12*1.8*dt/.052;}
{// Territorial display: bursts of rapid push-ups with the head high, then a
// short dash to a new lookout on the rock and a hard freeze.
const [as3,au3]=seq(elapsed*.85,[6,4,1.2,6.8]);
const disp=as3===1?ahr(au3,.12,.15):0;
const bob=disp?Math.max(0,Math.sin(au3*Math.PI*8)):Math.max(0,Math.sin(elapsed*2.4))*.25;
const dash=as3===2?smoothU(au3):as3===3?1:0;
const ddx=Math.sin(dash*.9)*.26,ddz=Math.cos(dash*.9)*.2;
const rockTop=agamaC.y-.24+.32*Math.sqrt(Math.max(0,1-(ddx/.55)**2-(ddz/.45)**2));
agama.position.set(agamaC.x+ddx,rockTop+.01+bob*bob*.028,agamaC.z+ddz);
agama.rotation.y=2.4+dash*.7;
agama.rotation.z=disp?Math.sin(au3*Math.PI*8)*.05:Math.sin(elapsed*1.1)*.02;}
const sp=streaks.geometry.attributes.position;for(let i=0;i<sp.count;i++){let x=(streakBase[i]+elapsed*c.wind*9)%140;if(x>70)x-=140;if(x<-70)x+=140;sp.setX(i,x);}sp.needsUpdate=true;streaks.position.set(camera.position.x,0,camera.position.z);streaks.material.opacity=.35*(1-night*.6);
canvas.dataset.yaw=yaw.toFixed(5);canvas.dataset.pitch=pitch.toFixed(5);canvas.dataset.entryYaw=c.yaw.toFixed(5);canvas.dataset.entryPitch=c.pitch.toFixed(5);document.body.dataset.chapter=chapter;$('#compass').textContent=['N','E','S','W'][Math.floor((((yaw*180/Math.PI)%360+360+45)%360)/90)]+' · '+String(Math.round((yaw*180/Math.PI%360+360)%360)).padStart(3,'0')+'°';renderer.render(scene,camera);if(++frames===2){$('#status').remove();}if(frames===500)$('#orientation').classList.remove('show');}
changeChapter(0);requestAnimationFrame(animate);

/* Chrome: the desert leads. The caravan tools greet on entry, then retire;
   they visit when called (top/bottom edge, hint star, keyboard) and leave when left. */
const PIN_KEY='sahara-chrome-pin',TOP_ZONE=96,BOTTOM_ZONE=150,RETIRE_MS=2600;
let pinned=false;try{pinned=localStorage.getItem(PIN_KEY)==='1'}catch(e){}
let chromeOn=true,focusWithin=false,retireTimer=null;const pinBtn=$('#pin');
function applyChrome(){document.body.classList.toggle('chrome-on',chromeOn||pinned);}
function pinUI(){pinBtn.setAttribute('aria-pressed',String(pinned));pinBtn.setAttribute('aria-label',pinned?'Let controls retire':'Keep controls visible');}
function retireSoon(){clearTimeout(retireTimer);retireTimer=setTimeout(()=>{if(!focusWithin){chromeOn=false;applyChrome();}},RETIRE_MS);}
function wakeChrome(){chromeOn=true;applyChrome();retireSoon();}
pinBtn.onclick=()=>{pinned=!pinned;try{pinned?localStorage.setItem(PIN_KEY,'1'):localStorage.removeItem(PIN_KEY)}catch(e){}if(pinned)chromeOn=true;pinUI();applyChrome();};
$('#chrome-hint').onclick=wakeChrome;
document.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;if(!e.clientX&&!e.clientY)return; /* synthetic (0,0) move must not pin the chrome awake */if(e.target.closest&&e.target.closest('#chrome-hint'))return;if(e.clientY<TOP_ZONE||e.clientY>innerHeight-BOTTOM_ZONE)wakeChrome();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pinned){focusWithin=false;chromeOn=false;applyChrome();}});
document.addEventListener('focusin',e=>{if(e.target.closest&&e.target.closest('header,.crossing,#chrome-hint')){focusWithin=true;clearTimeout(retireTimer);chromeOn=true;applyChrome();}});
document.addEventListener('focusout',e=>{if(!e.relatedTarget||!e.relatedTarget.closest||!e.relatedTarget.closest('header,.crossing')){focusWithin=false;retireSoon();}});
pinUI();applyChrome();retireSoon();
// Gravel plain (reg): dense dark desert-varnish pebbles on a flat stretch near the route.
{const geo=new T.IcosahedronGeometry(1,0);let s=7;const rnd=()=>{s=(s*16807)%2147483647;return s/2147483647;};
const cl=[];for(let c=0;c<26;c++){const a=rnd()*6.283,r=Math.sqrt(rnd())*30;cl.push([20+Math.cos(a)*r,-30+Math.sin(a)*r,2.5+rnd()*9]);}
const tones=['#8a6e50','#9a8062','#a98d6c','#b79b78','#c2a684'];
for(let i=0;i<1300;i++){let x,z;if(rnd()<.8){const c=cl[Math.floor(rnd()*cl.length)],a=rnd()*6.283,r=Math.pow(rnd(),.7)*c[2];x=c[0]+Math.cos(a)*r;z=c[1]+Math.sin(a)*r;}else{const a=rnd()*6.283,r=Math.sqrt(rnd())*34;x=20+Math.cos(a)*r*1.3;z=-30+Math.sin(a)*r;}
const k=.02+Math.pow(rnd(),3)*.085;
stamp('rockgrav',geo,tones[Math.floor(rnd()*tones.length)],new T.Vector3(x,dune(x,z)+k*.25,z),new T.Vector3(k*(1+rnd()*1.2),k*(.4+rnd()*.3),k*(1+rnd()*1.2)),new T.Quaternion().setFromEuler(new T.Euler(0,rnd()*6.28,0)));}}

// Wadi pebbles: pale cobbles on the channel floor, a few low dry shrubs on its banks.
{const geo=new T.IcosahedronGeometry(1,0);let q=13;const rnd=()=>{q=(q*16807)%2147483647;return q/2147483647;};
for(let i=0;i<2900;i++){const u=(rnd()*2-1)*38,w=(rnd()+rnd()-1)*7;const ea=u/38,fd=ea<.3?1:Math.max(0,1-(ea-.3)/.7);if(rnd()>.25+.75*fd*fd)continue;const a=-2.5*0+0;const ww=w+4*Math.sin(u*.09);const x0=38+u*.675+ww*.737,z0=-30-u*.737+ww*.675;
const k=(.07+Math.pow(rnd(),3)*.12)*(.55+.45*fd);
stamp('rockwadi',geo,rnd()<.5?'#ab9478':'#98805f',new T.Vector3(x0,dune(x0,z0)+k*.25,z0),new T.Vector3(k*(1+rnd()),k*.6,k*(1+rnd())),new T.Quaternion().setFromEuler(new T.Euler(0,rnd()*6.28,0)));}}


// Draped blanket for the sourced caravan camel. The procedural blanket is a shell
// built for the old box body, so on the eb78 hump it reads as a flat slab. This
// one is generated against the measured back line of the eb78 torso (sampled from
// the mesh itself, y 1.91 at x -0.9 rising to 2.59 at x -0.2, back down to 2.50
// at x 0.3) and falls away across the flanks, so it follows the hump instead of
// cutting through it.
const HUMP=[[-0.9,1.91],[-0.8,1.96],[-0.7,2.08],[-0.6,2.19],[-0.5,2.32],[-0.4,2.49],[-0.3,2.53],[-0.2,2.59],[-0.1,2.59],[0,2.55],[0.1,2.54],[0.2,2.53],[0.3,2.50]];
const humpTop=x=>{if(x<=HUMP[0][0])return HUMP[0][1];const L=HUMP.length;if(x>=HUMP[L-1][0])return HUMP[L-1][1];
  for(let i=1;i<L;i++){if(x<=HUMP[i][0]){const a=HUMP[i-1][0],ya=HUMP[i-1][1],b=HUMP[i][0],yb=HUMP[i][1];return ya+(yb-ya)*(x-a)/(b-a);}}return 2.5;};
function makeDrape(col){
  const nx=20,nz=12,X0=-0.95,X1=0.30,W=0.58,DROP=0.58;
  const pos=[],colr=[],idx=[];const c0=new T.Color(col).lerp(new T.Color('#7a6448'),.55),hi=new T.Color('#cdbb96');
  for(let i=0;i<=nx;i++){const u=i/nx,x=X0+(X1-X0)*u,top=humpTop(x)+0.03;
    for(let j=0;j<=nz;j++){const v=j/nz,z=(v-0.5)*2*W,f=Math.abs(z)/W;
      const y=top-DROP*f*f-0.06*Math.sin(Math.PI*u)*f;
      pos.push(x,y,z);
      const stripe=Math.floor((x+1)*9)%3;const c=c0.clone();
      if(stripe===0)c.multiplyScalar(.88);else if(stripe===1)c.lerp(hi,.12);
      if(f>0.85)c.multiplyScalar(.86);
      colr.push(c.r,c.g,c.b);}}
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){const a=i*(nz+1)+j,b=a+nz+1;idx.push(a,a+1,b,a+1,b+1,b);}
  const g2=new T.BufferGeometry();g2.setAttribute('position',new T.Float32BufferAttribute(pos,3));g2.setAttribute('color',new T.Float32BufferAttribute(colr,3));g2.setIndex(idx);g2.computeVertexNormals();
  const m=new T.Mesh(g2,new T.MeshStandardMaterial({vertexColors:true,roughness:.93,side:T.DoubleSide}));m.castShadow=true;m.receiveShadow=false;/* the cloth sits 3 cm off the hump: receiving shadows on a two-sided sheet at that distance self-shadows into a hard black band */m.userData.isDrape=true;return m;
}
for(let i=0;i<4;i++){const g=camels[i];g.traverse(o=>{if(o.userData.isBlanket)o.visible=false;});}
