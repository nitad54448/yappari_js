'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert'),rounds=require('./pool_rounds.js');
for(const f of ['core/namespace','core/elements','core/circuit','core/linalg','core/fit','core/modelrank','ui/model_search'])vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../js',f+'.js'),'utf8'));
const M=Y.modelSearch, allowed=Object.fromEntries(Object.keys(Y.elements).map(k=>[k,true]));
let checks=0;function test(name,fn){fn();checks++;console.log('PASS '+name);}
test('all nine types and exact multi-letter filtering',()=>{for(const k of Object.keys(Y.elements))assert(M.candidate(k,allowed,1));assert.equal(M.candidate('Wo',{W:true},1),null);assert.equal(M.candidate('RC',allowed,1),null);assert.throws(()=>M.candidate('evil',allowed,1));});
const c=M.candidate('R(Q[WoHN])',allowed,4),data={f:Float64Array.from([1,10,100]),zr:Float64Array.from([100,100,100]),zi:new Float64Array(3)};
test('requested number of starts; every Q/HN parameter fitted within bounds',()=>{let calls=0;const rnd=()=>{calls++;return .25};const j=M.jobs(c,data,{method:'TRDL',weight:'mod',maxIter:100,tol:1e-8},rnd,6);assert.equal(j.length,6);assert.equal(calls,6*16*5*c.elements);assert(j.every(x=>x.starts.length===16*x.p.length));for(const job of j){assert(Array.from(job.fit).every(v=>v===1));assert(job.p.every((p,i)=>p>=job.lo[i]&&p<=job.hi[i]));assert.equal(job.maxIter,100);}assert.equal(M.jobs(c,data,{},()=>.5).length,32);assert(c.prog.names.includes('Q1_n'));assert(c.prog.names.includes('HN1_a'));});
test('starts make every element visible in the measured window',()=>{
 const d={f:Float64Array.from([1,10,100,1000]),zr:Float64Array.from([1e4,5e3,1e3,100]),zi:Float64Array.from([-1e3,-2e3,-500,-10])};
 const rg=Y.dataRanges(d),cc=M.candidate('R(RC)L(QW)',allowed,6),z=(w,re,im)=>Math.hypot(re,im);
 assert(rg.wmin===2*Math.PI&&rg.wmax===2000*Math.PI);
 for(let s=0;s<50;s++){const st=M.limitsOf(cc),p=Y.randomStart(cc.prog.params,st.lo,st.hi,Y.randomStream(s,cc.prog.cdc),rg),P=Object.fromEntries(cc.prog.names.map((n,i)=>[n,p[i]]));
  assert(P.R1>=rg.zmin&&P.R1<=rg.zmax&&P.R2>=rg.zmin&&P.R2<=rg.zmax);
  const wc=1/(P.R2*P.C1);assert(wc>=rg.wmin*rg.zmin/rg.zmax*0.999&&wc<=rg.wmax*rg.zmax/rg.zmin*1.001,'RC corner within the data window scaled by the |Z| range');
  assert(P.Q1_n>=0.6&&P.Q1_n<=1);
  for(const n of cc.prog.names){const i=cc.prog.names.indexOf(n);assert(p[i]>=st.lo[i]&&p[i]<=st.hi[i],n);}
 }
});
test('seeded starts are reproducible per circuit and differ between seeds',()=>{
 const a=M.jobs(c,data,{},Y.randomStream(42,c.prog.cdc),4),b=M.jobs(c,data,{},Y.randomStream(42,c.prog.cdc),4),e=M.jobs(c,data,{},Y.randomStream(43,c.prog.cdc),4);
 assert.deepEqual(a.map(j=>Array.from(j.p)),b.map(j=>Array.from(j.p)));assert.notDeepEqual(a.map(j=>Array.from(j.p)),e.map(j=>Array.from(j.p)));
 const r=Y.randomStream(7,'R1');for(let i=0;i<1000;i++){const v=r();assert(v>=0&&v<1);}
});
test('four randomized fits can recover known resistor',()=>{const r=M.candidate('R',allowed,1);const batch=M.jobs(r,data,{method:'TRDL',weight:'mod2',maxIter:300,tol:1e-10});const results=batch.map(Y.fit.run).map(result=>M.assess(r,result,data)).filter(Boolean);assert(results.length);assert(Math.min(...results.map(r=>r.rms))<1e-4);});
test('complexity penalty favors fewer elements for same impedance',()=>{const r=M.candidate('R',allowed,1),rr=M.candidate('RR',allowed,2);const a=M.assess(r,{ok:true,p:[90]},data),b=M.assess(rr,{ok:true,p:[45,45]},data);assert(a.score>b.score);assert.equal(a.rms,b.rms);assert.equal(M.assess(r,{ok:false,p:[100]},data),null);assert.equal(M.assess(r,{ok:true,p:[NaN]},data),null);});
test('top 100 classes replace the worst and keep the best fit of a circuit',()=>{const R=Y.modelRank,rows=[];const e=(cdc,lw)=>({cdc,lw,key:cdc,parameters:1,rms:1,curve:null});
 for(let i=0;i<120;i++)R.addEntry(rows,e('R'+i,i-120));assert.equal(rows.length,100);assert.equal(rows[0].lw,-1);assert.equal(rows[99].lw,-100);
 assert(!R.addEntry(rows,e('R119',-500)));R.addEntry(rows,e('R119',1));assert.equal(rows[0].lw,1);assert.equal(rows.length,100);});
// the mode chosen does not count: with one dataset selected the mode in force is Individual (js/app.js), so the search asks for one dataset and nothing else
test('availability exactly one dataset and idle, whatever the mode chosen',()=>{Y.state={S:{busy:false},selected:()=>[{}],busyText:()=>'A fit is running.'};Y.app={fitMode:()=> 'single'};assert.equal(M.why(),'');Y.app.fitMode=()=> 'global';assert.equal(M.why(),'');Y.state.selected=()=>[{},{}];assert.equal(M.why(),'Select exactly one dataset.');Y.app.fitMode=()=> 'single';assert.equal(M.why(),'Select exactly one dataset.');Y.state.selected=()=>[];assert.equal(M.why(),'Select exactly one dataset.');Y.state.selected=()=>[{}];Y.state.S.busy=true;assert.equal(M.why(),'A fit is running.');});
test('display sorting toggles without changing top-100 retention',()=>{
 const a={cdc:'Q1',score:10,lw:5,lnZ:4,elements:1,parameters:2,rms:3,hits:1,starts:8,weight:2,notes:['at limit: Q1_n'],result:{msg:'converged'}},b={cdc:'R1',score:5,lw:2.5,lnZ:3,elements:1,parameters:1,rms:1,hits:4,starts:4,weight:0.5,notes:[],result:{msg:'iteration limit'}};
 const rows=[{rep:a,members:[a],lw:5},{rep:b,members:[b,b],lw:2.5}];
 for(const key of ['rank','cdc','equiv','elements','parameters','prob','score','evidence','prior','rms','hits','status','notes','residuals']){const asc=M.displayRows(rows,key,true),desc=M.displayRows(rows,key,false);assert.equal(asc.length,2);assert.equal(desc.length,2);if(key!=='elements')assert.equal(asc[0],desc[1],key);}
 assert.equal(rows[0].lw,5);
});
test('scaled residual plot includes percent and frequency labels',()=>{
 let labels=[],dashes=[];const ctx={beginPath(){},moveTo(){},lineTo(){},stroke(){},setLineDash(d){dashes.push(d.length)},fillText(t){labels.push(t)}};
 Y.theme={get:()=>({font:'sans-serif',ink2:'#000',axis:'#000',reportZr:'#00f',reportZi:'#f00'})};
 M.plot({getContext:()=>ctx},[[0,-.1,.2],[2,.3,-.4]]);assert(labels.some(t=>t.includes('%')));assert(labels.some(t=>t.includes('f /Hz')));assert(labels.includes('0%'));assert(dashes.some(n=>n>0),'Zi is dashed');
});
test('FOM follows fit weights; known sigma uses weighted SSE',()=>{
 const c=M.candidate('R',allowed,1), d={f:Float64Array.from([1,10]),zr:Float64Array.from([1,10]),zi:Float64Array.from([0,0])};
 const r={ok:true,p:[2]};
 for(const weight of ['unit','mod','mod2']){
  const metric=M.scoring(d,weight,0), entry=M.assess(c,r,d,metric), wt=Y.fit.weights(d.zr,d.zi,weight);
  const sse=wt[0]*1+wt[1]*64,energy=wt[0]+100*wt[1];
  assert(Math.abs(entry.score-(-4*Math.log(sse/energy)-Math.log(4)))<1e-10);
 }
 const sigma={...d,sr:Float64Array.from([2,4]),si:Float64Array.from([3,5])};
 const metric=M.scoring(sigma,'unit',1),entry=M.assess(c,r,sigma,metric);
 assert(Math.abs(entry.score-(-4.25-2*Math.log(4)))<1e-10);
 assert(M.assess(c,r,d,M.scoring(d,'unit',0)).score>M.assess(c,r,d,M.scoring(d,'unit',1)).score);
 assert.throws(()=>M.scoring({...d,sr:[0,1],si:[1,1]},'unit',1));
});
test('unknown-scale FOM invariant under impedance unit scaling',()=>{
 const c=M.candidate('R',allowed,1);
 for(const mode of ['unit','mod','mod2']){
  const a=M.assess(c,{ok:true,p:[90]},data,M.scoring(data,mode,1));
  const d={...data,zr:Float64Array.from(data.zr,v=>v*1000),zi:Float64Array.from(data.zi,v=>v*1000)};
  const b=M.assess(c,{ok:true,p:[90000]},d,M.scoring(d,mode,1));assert(Math.abs(a.score-b.score)<1e-10);
 }
});
test('quality: failures rejected; limits and large SE noted, discarded only on request',()=>{
 const c=M.candidate('R',allowed,1), good={ok:true,p:[100],msg:'converged',se:[2],atBound:[0]};
 assert.deepEqual(M.quality(c,good),{reject:'',notes:[]});
 for(const bad of [{ok:false},{msg:'iteration limit'},{msg:'stopped: no further progress'},{se:null},{atBound:null},{p:[NaN]},{p:[]}])assert(M.quality(c,{...good,...bad}).reject);
 for(const weak of [{atBound:[1],se:[NaN]},{se:[NaN]},{se:[Infinity]},{se:[51]}]){const q=M.quality(c,{...good,...weak});assert.equal(q.reject,'');assert.equal(q.notes.length,1);}
 assert(/R1 51%/.test(M.quality(c,{...good,se:[51]}).notes[0]));
 assert.equal(M.quality(c,{...good,se:[51]},{se:true}).reject,'standard error above 50%');
 assert.equal(M.quality(c,{...good,se:[51]},{se:true,maxSE:60}).reject,'');
 assert.equal(M.quality(c,{...good,atBound:[1],se:[NaN]},{bounds:true}).reject,'parameter at a limit');
 assert.equal(M.quality(c,{...good,se:[50]},{se:true}).reject,'');
});
test('exponent of a CPE: not below 0.4 in the search, a fit that ends there is rejected',()=>{
 const q=M.candidate('R(RQ)',allowed,3),at=q.prog.names.indexOf('Q1_n'),lo=()=>M.limitsOf(q).lo[at];
 const fit=(n,b)=>{const p=[1,1,1,1],atBound=[0,0,0,0];p[at]=n;atBound[at]=b;return M.quality(q,{ok:true,p,msg:'converged',se:[1,1,1,1],atBound});};
 assert.equal(lo(),0.4);assert(/CPE/.test(fit(0.4,1).reject));assert.equal(fit(0.41,0).reject,'');assert.equal(fit(1.2,1).reject,'');assert.equal(fit(1.2,1).notes.length,1);
 const old=Y.elementOverrides;Y.elementOverrides={Q:[{},{min:0.6}]};try{assert.equal(lo(),0.6);assert.equal(fit(0.6,1).reject,'');}finally{Y.elementOverrides=old;}
});
test('same minimum counts the starts of every group that ends at the best fit',()=>{
 const c=M.candidate('R',allowed,1),item=M.newItem(c,1),e=(chi2,lw)=>({chi2,lw}),good={reject:'',notes:[]};
 M.consider(item,e(2,1),good,7);M.consider(item,e(1,5),good,3);assert.equal(item.hits,3);
 M.consider(item,e(1*(1+1e-8),4.9),good,2);assert.equal(item.hits,5);assert.equal(item.best.lw,5);
 M.consider(item,e(1,5.1),good,1);assert.equal(item.hits,6);assert.equal(item.best.lw,5.1);assert.equal(item.kept.lw,5.1);
 M.consider(item,e(0.5,9),{reject:'too weak',notes:[]},1);assert.equal(item.kept.lw,5.1,'discarded fit not kept');assert.equal(item.best.lw,9);assert.equal(item.hits,1);
});
test('short fits are grouped by chi2, best first, failed ones left out',()=>{
 const r=(chi2w,ok=true)=>({ok,p:[1],chi2w}),g=Y.fit.groups([r(5),r(1.0005),r(NaN),r(1),r(0.1,false),r(5.004),r(1.1),null]);
 assert.deepEqual(g.map(x=>[x.result.chi2w,x.count]),[[1,2],[1.1,1],[5,2]]);assert.deepEqual(Y.fit.groups([]),[]);
});
test('a fit with several sets of start values begins from the one nearest to the data',()=>{
 const f=Float64Array.from({length:20},(_,i)=>Math.pow(10,5-i/4)),cc=M.candidate('R(RC)',allowed,3),z=Y.circuit.impedance(cc.prog,f,Float64Array.from([10,100,1e-5]));
 const d={f,zr:z.re,zi:z.im},set={method:'TRDL',weight:'mod2',maxIter:1,tol:1e-10},far=[1e6,1e6,1e-12],near=[11,90,1.1e-5];
 const j=M.jobs(cc,d,set,Y.randomStream(1,'x'),1)[0],one=(starts,p)=>Y.fit.run(Object.assign({},j,{starts:starts&&Float64Array.from(starts),p:Float64Array.from(p)}));
 const want=one(null,near);
 for(const s of [[...far,...near],[...near,...far],[NaN,NaN,NaN,...near]])assert.deepEqual(Array.from(one(s,far).p),Array.from(want.p));
 assert.deepEqual(Array.from(one([NaN,NaN,NaN],near).p),Array.from(want.p),'p when no set gives a curve');
 const zero={...j,zr:Float64Array.from(d.zr),zi:Float64Array.from(d.zi),weight:'unit',starts:Float64Array.from([...far,...near])};zero.zr[3]=zero.zi[3]=0;assert(Y.fit.run(zero).ok,'a point with Z = 0 does not stop the choice');
 const before=Array.from(j.p);Y.fit.run(j);assert.deepEqual(Array.from(j.p),before,'the job is not changed');
});
test('short fits are limited; the full fit continues from their parameters with the user settings and all flags',()=>{
 const c=M.candidate('Q',allowed,1), job=M.jobs(c,{...data,sr:[1,1,1],si:[2,2,2]},{method:'LMB',weight:'unit',maxIter:900,tol:1e-9},()=>.5)[0];
 const result={p:Float64Array.from([1e-8,.8])}, short=Y.fit.shortJob(job), final=M.finishJob(job,result);
 assert.equal(short.maxIter,30);assert.equal(short.hessian,false);assert.equal(short.starts,job.starts);assert.equal(job.maxIter,900);assert.equal(Y.fit.shortJob({...job,maxIter:5}).maxIter,5);
 assert.equal(final.starts,null,'the draws must not replace the parameters of the short fit');assert.equal(final.hessian,true);
 assert.deepEqual(Array.from(final.p),[1e-8,.8]);final.p[0]=1;assert.equal(result.p[0],1e-8);
 for(const key of ['method','weight','maxIter','tol','fit','lo','hi','sr','si'])assert.equal(final[key],job[key]);
});
// Exercise both fit phases and cancellation with a controlled worker pool.
class Node {
 constructor(tag){this.tag=tag;this.tagName=tag.toUpperCase();this.children=[];this.textContent='';this.className='';this.attrs={};this.controls={'.search-penalty':{value:'1'}};}
 appendChild(n){this.children.push(n);return n;}
 contains(n){return this===n||this.children.some(c=>c===n||(c.contains&&c.contains(n)));}
 setAttribute(k,v){this.attrs[k]=String(v);} removeAttribute(k){delete this.attrs[k];} getContext(){return null;} querySelector(s){return this.controls[s]||null;}
 querySelectorAll(s){return this.controls[s]||[];}
 closest(){return {querySelectorAll:()=>[{focus(){}},{focus(){}},{focus(){}}],classList:{add(){}},contains:()=>false};}
}
async function lifecycle(action){
 let ds={id:'test',fit:{},p:{}},busy=false,applied=0,history=0,cancelled=0,calls=0,modelOpts='unset',meta=null;
 const sdata={...data,sr:Float64Array.from([1,1,1]),si:Float64Array.from([1,1,1]),sigma:'measured'};
 let finished, finish=new Promise(r=>finished=r), progress;
 Object.defineProperty(global,'navigator',{value:{hardwareConcurrency:16},configurable:true});
 global.fetch=async url=>({ok:true,status:200,text:async()=>/priors/.test(url)?'default\t1\ncircuit\tR\t4\n':'R\nR2\nC\n'});
 global.document={createElement:tag=>new Node(tag)};
 Y.ui={toast:(msg,kind)=>{if(kind==='err')throw Error(msg)},modal:async opts=>{
  const b=opts.body;
  if(opts.title==='Search models'){
   assert(opts.body.innerHTML.includes('type="range"'));assert(opts.body.innerHTML.includes('value="1"'));
   b.controls['.search-max']={value:'1'};b.controls['.search-kinds input[type=checkbox]:checked']=[{value:'R'}];
   b.controls['.search-starts']={value:'16'};b.controls['.search-seed']={value:'12345'};b.controls['.search-maxse']={value:'50'};
   b.controls['.search-drop-bounds']={checked:false};b.controls['.search-drop-se']={checked:action==='reject'};return true;
  }
  b.controls['.search-status']=new Node('p');b.controls['.search-progress']=new Node('progress');b.controls['.search-count']=new Node('p');b.controls['tbody']=new Node('tbody');
  b.controls['.search-note']=new Node('p');b.controls['.search-results']={classList:{toggle(){}}};opts.onOpen(b);
  progress=()=>{
   if(action==='cancel'){finished(null);return;}
   if(action==='stopApply'){opts.buttons[0].onClick();assert(busy);assert.equal(applied,0);}
   if(['completeApply','applySigma','reject','noSeed'].includes(action)){
    assert(b.controls['.search-status'].textContent.includes('2 of 2 models done'));
    assert.equal(b.controls['.search-progress'].value,2);assert.equal(b.controls['.search-progress'].max,2);
    assert(b.controls['.search-count'].textContent.includes((action==='noSeed'?32:34)+' fits completed'),b.controls['.search-count'].textContent);
    if(action==='applySigma')assert(b.controls['.search-count'].textContent.includes(' · noise: the measured σ · '),b.controls['.search-count'].textContent);
   }
   if(action==='reject'||action==='noSeed'){
    assert(b.controls['.search-count'].textContent.includes('2 rejected'));
    assert.equal(b.controls['tbody'].children.length,0);finished(null);return;
   }
   const row=b.controls['tbody'].children[0];assert(row,'reliable completed fit retained');row.onclick();
   opts.buttons[2].onClick();finished('apply');
  };return finish;
 }};
 Y.app={fitMode:()=> 'single'};
 Y.state={S:{busy:false,datasets:[ds],settings:{method:'TRDL',weight:'mod2',maxIter:50,tol:1e-8}},selected:()=>[ds],fitData:()=>action==='applySigma'?sdata:data,
  setBusy:v=>{busy=v;Y.state.S.busy=v},setModel:(t,o)=>{applied++;modelOpts=o},applyResult:(d,r,m)=>{ds.p.R1=r.p[0];meta=m}};
 Y.history={take:()=>history++};Y.bus={emit:()=>{}};
 function result(){return {ok:true,p:Float64Array.from([100]),chi2w:1,msg:'converged',se:[action==='reject'?60:1],atBound:[0]};}
 Y.pool=rounds((batch,callback,_,options)=>{
  calls++;assert.equal(options.workerCount,12);const phase=calls;
  // two circuits with 16 short fits each; all came to the same chi2, so one full fit each
  assert.equal(batch.length,phase===1?32:2);if(phase===1)assert(batch.every(j=>j.maxIter===30&&j.starts));
  if(phase===2&&action!=='noSeed')batch.forEach(j=>{assert.equal(j.p[0],100);assert.equal(j.weight,'mod2');assert.equal(j.method,'TRDL');assert.equal(j.fit[0],1);assert.equal(j.maxIter,50);assert.equal(j.starts,null);});
  let resolve;const promise=new Promise(r=>resolve=r);
  setTimeout(()=>{
   if(phase===1&&action==='cancel'){callback(result(),0);setTimeout(progress,450);return;}
   if(phase===2&&['apply','stopApply'].includes(action)){callback(result(),0);setTimeout(progress,450);return;}
   batch.forEach((_,i)=>callback(action==='noSeed'?{ok:false,msg:'failed'}:result(),i));resolve([]);
   if(phase===2||action==='noSeed')setTimeout(progress,450);
  },0);
  return {promise,cancel:()=>{cancelled++;resolve([])}};
 });
 await M.open();assert(!busy);
 const cancelledAction=['cancel','apply','stopApply'].includes(action);
 assert(cancelledAction?cancelled>=1:cancelled===0);
 if(['cancel','reject','noSeed'].includes(action)){assert.equal(applied,0);assert.equal(history,0);assert.deepEqual(ds.p,{});}
 else{assert.equal(applied,1);assert.equal(history,1);assert.equal(ds.p.R1,100);assert.equal(ds.fit.R1,true);
  assert(modelOpts&&modelOpts.limits&&modelOpts.limits.R1,'limits passed to setModel');assert.equal(meta.weight,action==='applySigma'?'sigma':'mod2');if(action==='applySigma')assert.equal(meta.sigma,'measured');}
 assert.equal(calls,['cancel','noSeed'].includes(action)?1:2);
 console.log('PASS lifecycle '+action);
}
// the six best groups are finished; the next ones only when none of these converges
async function nextGroups(){
 for(const good of [0,7,99]){
  let finished,finish=new Promise(r=>finished=r),body,ds={id:'g',fit:{},p:{}};const sizes=[];
  global.fetch=async url=>({ok:true,status:200,text:async()=>/models_1/.test(url)?'R\n':'default\t1\n'});
  global.document={createElement:tag=>new Node(tag)};
  Y.ui={toast:(m,k)=>{if(k==='err')throw Error(m)},modal:async opts=>{
   body=opts.body;const k=body.controls;
   if(opts.title==='Search models'){Object.assign(k,{'.search-max':{value:'1'},'.search-kinds input[type=checkbox]:checked':[{value:'R'}],'.search-starts':{value:'16'},'.search-seed':{value:'1'},'.search-maxse':{value:'50'},'.search-drop-bounds':{checked:false},'.search-drop-se':{checked:false}});return true;}
   ['.search-status','.search-progress','.search-count','tbody','.search-note'].forEach(s=>k[s]=new Node('p'));k['.search-results']={classList:{toggle(){}}};opts.onOpen(body);
   const wait=setInterval(()=>{if(/^Search (complete|stopped)/.test(k['.search-status'].textContent)){clearInterval(wait);finished(null);}},20);return finish;}};
  Y.state={S:{busy:false,datasets:[ds],settings:{method:'TRDL',weight:'mod2',maxIter:50,tol:1e-8}},selected:()=>[ds],fitData:()=>data,setBusy:v=>{Y.state.S.busy=v}};
  // short fits: chi2 1, 2, 3 ... in groups of two starts; the full fit of group g converges when g >= good
  Y.pool=rounds((batch,cb)=>{sizes.push(batch.length);const phase=sizes.length;return {promise:new Promise(r=>setTimeout(()=>{batch.forEach((j,i)=>{const g=phase===1?i>>1:Math.round(j.p[0]-100);
   cb({ok:true,p:Float64Array.from([100+g]),chi2w:1+g,se:[1],atBound:[0],msg:phase>1&&g>=good?'converged':'iteration limit reached'},i);});r([]);},0)),cancel(){}};});
  await M.open();
  assert.deepEqual(sizes,good===0?[16,6]:[16,6,2],'fits per phase');
  const rows=body.controls['tbody'].children,count=body.controls['.search-count'].textContent;
  assert.equal(rows.length,good===99?0:1);assert(count.includes(good===99?'1 rejected':'0 rejected'),count);assert(count.includes('1 circuits fitted'),count);
  if(good===0)assert.equal(rows[0].children[10].textContent,'2 / 16','same minimum: the two starts of the best group');
 }
 console.log('PASS best groups finished first');
}
async function equivSelectHold(){
 const css=fs.readFileSync(path.join(__dirname,'../style.css'),'utf8');
 assert(/\.search-results\s+td\.c-eq\s+select\s*\{[^}]*\bwidth:\s*230px\b/.test(css),'equivalent select should have uniform width: 230px');
 let ds={id:'eq',fit:{},p:{}},applied=null,busy=false,calls=0,finished,finish=new Promise(r=>finished=r),body,press;
 const f=Float64Array.from([1,10,100,1000,1e4]), pV=[10,100,1e-5,200,1e-4], pL=[10,9.090909090909098e-6,120.39800995024875,179.60199004975124,1.0174011583983883e-4];
 const z=Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse('R(RC)(RC)')),f,Float64Array.from(pV)), eqData={f,zr:z.re,zi:z.im};
 global.fetch=async url=>({ok:true,status:200,text:async()=>/models_5_elements/.test(url)?'R(RC)(RC)\nR(C[R(RC)])\n':/models_3_elements/.test(url)?'R(RC)\n':/priors/.test(url)?'default\t1\n':''});
 global.document={createElement:tag=>new Node(tag)};
 Y.ui={toast:(msg,kind)=>{if(kind==='err')throw Error(msg)},modal:async opts=>{
  body=opts.body;
  if(opts.title==='Search models'){
   body.controls['.search-max']={value:'5'};body.controls['.search-mode']={value:'bic'};body.controls['.search-kinds input[type=checkbox]:checked']=[{value:'R'},{value:'C'}];
   body.controls['.search-starts']={value:'4'};body.controls['.search-seed']={value:'1'};body.controls['.search-maxse']={value:'50'};
   body.controls['.search-drop-bounds']={checked:false};body.controls['.search-drop-se']={checked:false};return true;
  }
  body.controls['.search-status']=new Node('p');body.controls['.search-progress']=new Node('progress');body.controls['.search-count']=new Node('p');body.controls['tbody']=new Node('tbody');
  body.controls['.search-note']=new Node('p');body.controls['.search-results']={classList:{toggle(){}}};
  press=opts.buttons[2].onClick;opts.onOpen(body);return finish;
 }};
 Y.app={fitMode:()=>'single'};
 Y.state={S:{busy:false,datasets:[ds],settings:{method:'TRDL',weight:'mod',maxIter:50,tol:1e-8}},selected:()=>[ds],fitData:()=>eqData,
  setBusy:v=>{busy=v;Y.state.S.busy=v},setModel:t=>{applied=Y.circuit.compile(t).cdc},applyResult:()=>{}};
 Y.history={take:()=>{}};Y.bus={emit:()=>{}};
 const findSel=()=>{const tb=body&&body.controls['tbody'];if(!tb)return null;for(const r of tb.children){if(r.children[2]&&r.children[2].children.length)return r.children[2].children[0];}return null;};
 const findEqRow=()=>{const tb=body&&body.controls['tbody'];return tb&&tb.children.find(r=>r.children[2]&&r.children[2].children.length)||null;};
 function mockFit(cdc){
  const five=!/1\(C1R2\)|R1\(C1R2\)/.test(cdc)&&cdc.length>8;
  if(!five){const j=new Float64Array(9);j[0]=j[4]=j[8]=1e4;return {ok:true,chi2w:2,p:Float64Array.from([10,1e-5,300]),msg:'converged',se:[1,1,1],atBound:[0,0,0],jtj:j,free:Uint16Array.from([0,1,2])};}
  const j=new Float64Array(25);for(let k=0;k<5;k++)j[k*6]=1e6;
  return {ok:true,chi2w:1,p:Float64Array.from(/\[/.test(cdc)?pL:pV),msg:'converged',se:[1,1,1,1,1],atBound:[0,0,0,0,0],jtj:j,free:Uint16Array.from([0,1,2,3,4])};
 }
 Y.pool=rounds((batch,callback)=>{
  calls++;const my=calls;let resolve;const promise=new Promise(r=>resolve=r);
  setTimeout(()=>{
   if(my===2){ // Full fits: hold back the 3-element circuit until after the mouse hold begins
    const later=j=>j.p.length!==5;assert.equal(batch.filter(later).length,1);assert.equal(batch.length,3);
    batch.forEach((j,i)=>{if(!later(j))callback(mockFit(j.cdc),i);});
    setTimeout(()=>{batch.forEach((j,i)=>{if(later(j))callback(mockFit(j.cdc),i);});resolve([]);},550);
   }else{batch.forEach((j,i)=>callback(mockFit(j.cdc),i));resolve([]);}
  },0);
  return {promise,cancel:()=>{resolve([])}};
 });
 const pOpen=M.open();
 try{
  for(let w=0;w<80&&!findSel();w++)await new Promise(r=>setTimeout(r,30));
  const sel=findSel(), tr=findEqRow(), tbody=body.controls['tbody'];
  assert(sel,'expected multi-member equivalent select to render: '+(body&&body.controls['.search-status']&&body.controls['.search-status'].textContent));
  assert.equal(sel.children.length,2,'two equivalent members rendered');
  // 1. Mouse hold: keep exact sel node intact when render timer ticks while dirty
  sel.onmousedown();sel.onfocus();
  tr._cl.rep.hits=99;
  // Trigger a live progress update during hold via another render tick
  await new Promise(r=>setTimeout(r,500));
  assert.strictEqual(findEqRow(),tr,'row must not be rebuilt while select is held open');
  assert.strictEqual(findSel(),sel,'exact select element must survive progress timer tick');
  // Mouse onchange releases hold and selects the chosen option (and flushes deferred renders)
  sel.value=sel.children[1].value;sel.onchange();
  assert.equal(tr._cl.pick,sel.children[1].value);
  // 2. Keyboard hold: Space on select target must NOT trigger row choose(), onchange syncs selection without destroying sel, Escape flushes
  const sel2=findSel(), tr2=findEqRow();
  sel2.onfocus();
  tr2.onkeydown({key:' ',target:sel2,preventDefault(){}});
  assert.strictEqual(findSel(),sel2,'Space on focused select must keep select alive');
  sel2.value=sel2.children[0].value;sel2.onchange();
  assert.strictEqual(findSel(),sel2,'keyboard Arrow change must keep select alive while focused');
  assert.equal(tr2.attrs['aria-current'],'true');
  sel2.onkeydown({key:'Escape',stopPropagation(){}});
  await new Promise(r=>setTimeout(r,20));
  const chosen=sel2.value;press();finished('apply');await pOpen;assert.equal(applied,chosen,'the form chosen in the list is applied');console.log('PASS equivSelectHold');
 }finally{finished(null);await pOpen.catch(()=>{});}
}
// circuits of the prior file that the catalogue does not contain
{
 const text=fs.readFileSync(path.join(__dirname,'../catalog/priors.txt'),'utf8'),pr=Y.modelRank.parsePriors(text);
 const all=Object.fromEntries(Object.keys(Y.elements).map(k=>[k,true])),rclqw={R:1,C:1,L:1,Q:1,W:1},present=Object.create(null);
 for(let n=1;n<=5;n++)fs.readFileSync(path.join(__dirname,`../catalog/models_${n}_elements.txt`),'utf8').split(/\r?\n/).forEach(l=>{if(l&&l[0]!=='#')present[Y.modelRank.canon(Y.circuit.parse(l))]=true;});
 const codes=(a,m,big)=>M.listedCircuits(pr,present,a,m,big).map(x=>x.cdc);
 assert.deepEqual(codes(rclqw,5,false),[],'the catalogue has every listed R, C, L, Q, W circuit up to 5 elements');
 const five=codes(all,5,false);
 for(const c of ['RWo','RWs','RG','(RC)GG','R(C[RWs])','R(Q[RWo])'])assert(five.includes(c),c+' is fitted from the list');
 assert(M.listedCircuits(pr,present,all,5,false).every(x=>x.count<=5));
 const every=codes(all,5,true);
 for(const k in pr.circuits)assert(present[k]||every.includes(pr.circuits[k].code),pr.circuits[k].code+' must be reachable');
 assert.deepEqual(M.listedCircuits(Y.modelRank.parsePriors('circuit\tRWo\t0\n'),{},all,5,true),[],'weight 0 stays excluded');
 // the largest ones give valid fit jobs
 for(const x of M.listedCircuits(pr,present,all,5,true)){const c=M.candidate(x.cdc,all,x.count),j=M.jobs(c,data,{method:'TRDL',weight:'mod2',maxIter:5,tol:1e-8},Y.randomStream(1,c.prog.cdc),1)[0];assert(j.p.length===x.parameters&&Array.from(j.p).every(isFinite),x.cdc);}
 console.log('PASS listed circuits outside the catalogue');
}
// a whole search with the real fit: RWo is only in the prior file, and must win on its own spectrum
async function listedSearch(mode){
 const f=Float64Array.from({length:25},(_,i)=>Math.pow(10,4-6*i/24)),z=Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse('RWo')),f,Float64Array.from([20,50,2]));
 const d={f,zr:z.re.map((v,k)=>v*(1+2e-3*Math.sin(7*k))),zi:z.im.map((v,k)=>v*(1+2e-3*Math.cos(5*k)))},ds={id:'l',fit:{},p:{}};
 // the list Literature prior ranks the same fits again; the first row stays the selected one, or the row that the user chose
 function strengths(c){
  const list=c['.search-strength'],status=()=>c['.search-status'].textContent,rows=()=>c.tbody.children,col=k=>rows().map(r=>r.children[k].textContent),code=()=>col(1),n=fitted.size;
  const rank=v=>{list.value=v;list.onchange();};
  assert(/models done\. The top circuit is selected\.$/.test(status()),status());
  assert.equal(code()[0],'R1Wo1');assert.equal(col(6)[0],'0.0');assert.equal(col(7)[0],'0.0');
  assert(c['.search-count'].textContent.includes('noise: residuals of '),c['.search-count'].textContent);
  const full=rows().map(r=>[r.children[1].textContent,+r.children[6].textContent,+r.children[7].textContent,+r.children[8].textContent]);
  for(const [cdc,dP,dZ,w] of full)assert(Math.abs(dP-dZ-Math.log(w/full[0][3]))<0.11,cdc+': the two differences differ by the prior '+[dP,dZ,w]);
  rank('none');assert(/Ranked by the evidence only\. The top circuit is selected\.$/.test(status()),status());assert.deepEqual(col(6),col(7),'without a prior ln P is ln Z');
  assert(rows()[0]._cl.rep.cdc===rows()[0].children[1].textContent&&rows()[0].attrs['aria-current']==='true');
  const last=rows()[rows().length-1],other=last.children[1].textContent;last.onclick();rank('weak');
  assert(status().endsWith('Ranked with the weak prior. '+other+' is selected.'),status());assert.equal(rows().filter(r=>r.attrs['aria-current']==='true').map(r=>r.children[1].textContent).join(),other);
  rank('full');assert.deepEqual(rows().map(r=>[r.children[1].textContent,+r.children[6].textContent,+r.children[7].textContent,+r.children[8].textContent]),full,'back to the first ranking');
  rows()[0].onclick();assert.equal(fitted.size,n,'nothing is fitted again');
 }
 let failed=null,finished,finish=new Promise(r=>finished=r),body,applied=null,fitted=new Set();
 global.fetch=async url=>({ok:true,status:200,text:async()=>/priors/.test(url)?'default\t0.5\ncircuit\tRWo\t2\ncircuit\tR(QR)\t9\ncircuit\tRWs\t0\ncircuit\tR(C[RWo])\t3\ncircuit\tRG\t2\n':/models_2/.test(url)?'RC\nRQ\nRW\n':/models_3/.test(url)?'R(RQ)\nR(RC)\n':''});
 global.document={createElement:tag=>{const n=new Node(tag);if(mode==='bayes')n.controls['.search-strength']=new Node('select');return n;}};
 Y.ui={toast:(m,k)=>{if(k==='err')throw Error(m)},modal:async opts=>{
  body=opts.body;const c=body.controls;
  if(opts.title==='Search models'){Object.assign(c,{'.search-max':{value:'3'},'.search-mode':{value:mode},'.search-large':{checked:mode==='bic'},'.search-kinds input[type=checkbox]:checked':['R','C','Q','W','Wo','Ws'].map(value=>({value})),
   '.search-starts':{value:'8'},'.search-seed':{value:'3'},'.search-maxse':{value:'50'},'.search-drop-bounds':{checked:false},'.search-drop-se':{checked:false}});return true;}
  ['.search-status','.search-progress','.search-count','tbody','.search-note'].forEach(k=>c[k]=new Node('p'));c['.search-results']={classList:{toggle(){}}};
  Object.defineProperty(c.tbody,'textContent',{set(){this.children=[]},get(){return ''}});         // as in a page: the old rows go
  assert.equal(body.innerHTML.includes('class="search-strength"'),mode==='bayes','the strength of the prior is for the Bayesian ranking only');
  opts.onOpen(body);
  const wait=setInterval(()=>{if(/^Search (complete|stopped)/.test(c['.search-status'].textContent)){clearInterval(wait);try{if(mode==='bayes')strengths(c);opts.buttons[2].onClick();finished('apply');}catch(e){finished(null);failed=e;}}},20);return finish;}};
 Y.app={fitMode:()=>'single'};
 Y.state={S:{busy:false,datasets:[ds],settings:{method:'TRDL',weight:'mod2',maxIter:300,tol:1e-10}},selected:()=>[ds],fitData:()=>d,setBusy:v=>{Y.state.S.busy=v},setModel:t=>{applied=Y.circuit.compile(t).cdc},applyResult:()=>{}};
 Y.history={take:()=>{}};Y.bus={emit:()=>{}};
 Y.pool=rounds((batch,cb)=>({promise:new Promise(r=>setTimeout(()=>{batch.forEach((j,i)=>{fitted.add(j.cdc);cb(Y.fit.run(j),i);});r([]);},0)),cancel(){}}));
 await M.open();if(failed)throw failed;
 const big=mode==='bic';
 assert.equal(applied,'R1Wo1',mode+': the listed circuit wins on its own spectrum');
 assert.equal(fitted.has('R1(C1[R2Wo1])'),big,'more elements than the maximum only when asked for');
 assert(!fitted.has('R1Ws1'),'weight 0 is not fitted');assert(!fitted.has('R1G1'),'an element that is not ticked is not fitted');
 assert.equal([...fitted].filter(c=>c==='R1(Q1R2)'||c==='R1(R2Q1)').length,1,'a circuit of both sources is fitted once');
 assert(body.controls['.search-count'].textContent.includes((big?2:1)+' added from catalog/priors.txt'),body.controls['.search-count'].textContent);
 console.log('PASS search of listed circuits '+mode);
}
// a row holds equivalent forms, and another of them can become its first one after the click: the clicked circuit is the one applied.
// late: the form fitted after the click on the row of the other one; its weight puts it first with the full prior
async function clickedForm(late,again){
 const forms=['R(RC)(RC)','R(C[R(RC)])'].map(s=>M.candidate(s,allowed,5).prog.cdc),shown=forms.find(s=>s!==forms[late]),other=forms[late];
 const f=Float64Array.from({length:41},(_,i)=>Math.pow(10,5-i/6)),z=Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse('R(RC)(RC)')),f,Float64Array.from([20,300,2e-5,40,2e-3]));
 const rnd=Y.randomStream(3,'noise'),d={f,zr:z.re.map(v=>v*(1+4e-3*(rnd()-.5))),zi:z.im.map(v=>v*(1+4e-3*(rnd()-.5)))},ds={id:'k',fit:{},p:{}};
 let body,opts2,applied=null,open,held=new Promise(r=>open=r),finished,finish=new Promise(r=>finished=r);
 const until=async ok=>{for(let i=0;i<600&&!ok();i++)await new Promise(r=>setTimeout(r,20));assert(ok(),'waited in vain: '+ok);};
 global.fetch=async url=>({ok:true,status:200,text:async()=>/priors/.test(url)?'default\t1\ncircuit\t'+['R(RC)(RC)','R(C[R(RC)])'][late]+'\t50\n':/models_5/.test(url)?'R(RC)(RC)\nR(C[R(RC)])\n':''});
 global.document={createElement:tag=>{const n=new Node(tag);n.controls['.search-strength']=new Node('select');return n;}};
 Y.ui={toast:(m,k)=>{if(k==='err')throw Error(m)},modal:async opts=>{
  body=opts.body;const c=body.controls;
  if(opts.title==='Search models'){Object.assign(c,{'.search-max':{value:'5'},'.search-mode':{value:'bayes'},'.search-large':{checked:false},'.search-kinds input[type=checkbox]:checked':['R','C'].map(value=>({value})),
   '.search-starts':{value:'8'},'.search-seed':{value:'3'},'.search-maxse':{value:'50'},'.search-drop-bounds':{checked:false},'.search-drop-se':{checked:false}});return true;}
  ['.search-status','.search-progress','.search-count','tbody','.search-note'].forEach(k=>c[k]=new Node('p'));c['.search-results']={classList:{toggle(){}}};
  Object.defineProperty(c.tbody,'textContent',{set(){this.children=[]},get(){return ''}});
  opts2=opts;opts.onOpen(body);return finish;}};
 Y.app={fitMode:()=>'single'};
 Y.state={S:{busy:false,datasets:[ds],settings:{method:'TRDL',weight:'mod2',maxIter:300,tol:1e-10}},selected:()=>[ds],fitData:()=>d,setBusy:v=>{Y.state.S.busy=v},setModel:t=>{applied=Y.circuit.compile(t).cdc},applyResult:()=>{}};
 Y.history={take:()=>{}};Y.bus={emit:()=>{}};
 // a queue of its own: the fits of the late form wait for the click
 Y.pool={size:()=>1,fitQueue:(next,cb)=>{let off=false;const wait=[];return {cancel(){off=true;},promise:(async()=>{
  const run=async t=>{const r=Y.fit.run(t.job);await new Promise(q=>setTimeout(q,0));if(!off)cb(r,t);};
  for(;;){const got=next();if(off||!got)break;if(!got.length){if(!wait.length)break;await held;for(const t of wait.splice(0))await run(t);continue;}for(const t of got)if(t.job.cdc===other&&!clickedNow)wait.push(t);else await run(t);}
 })()};}};
 let clickedNow=false;
 const task=M.open();
 try{
  const rows=()=>body.controls.tbody?body.controls.tbody.children:[],status=()=>body.controls['.search-status'].textContent,rank=v=>{const l=body.controls['.search-strength'];l.value=v;l.onchange();};
  const list=()=>rows()[0].children[2].children[0].children.find(o=>o.selected).value;
  await until(()=>rows().length===1);assert.equal(rows()[0].children[1].textContent,shown);
  rows()[0].onclick();clickedNow=true;open();
  await until(()=>/^Search complete/.test(status()));
  assert.equal(rows().length,1,'one row for both forms');assert.equal(rows()[0].children[1].textContent,other,'the form with the higher prior heads the row');
  if(again){rows()[0].onclick();assert(status().endsWith(' The top circuit is selected.'),status());}         // a click takes what the row shows now
  const want=again?other:shown;
  for(const s of ['none','weak','full','none']){
   rank(s);const first=rows()[0].children[1].textContent;seen.add(first===want);
   assert.equal(list(),want,s+': the list of the row shows the form that will be applied');
   assert(status().endsWith(first===want?' The top circuit is selected.':' '+want+' is selected.'),s+': '+status());
  }
  opts2.buttons[2].onClick();finished('apply');await task;assert.equal(applied,want,'the clicked form is applied');
 }finally{finished(null);await task.catch(()=>{});}
}
const seen=new Set();
// the tick box "Leave out circuits with a C or Q directly in series or in parallel with another C or Q": which circuits it means, and a
// whole search with the tick and without it. The circuits that the prior file lists with a weight above 0 are fitted all the same.
test('a C or Q beside another C or Q: the circuits that the search leaves out',()=>{
 const is=(code,pr)=>M.beside(M.candidate(code,allowed,Y.circuit.elements(Y.circuit.parse(code)).length),pr),none=Y.modelRank.builtin();
 for(const code of ['(R1Q1[Q2Q3])Q4','R(CQ)','R(QQ)','RCQ','(RQQ)R','(RCQ)','R(R[QQ])','(Q[(QQ)R])R','(C[CQ])'])assert.equal(is(code,none),true,code);
 for(const code of ['R','RQ','R(RQ)','R(RQ)(RQ)','R(Q[RW])','R(C[R(RC)])','(Q[(RQ)R])R','R(QW)','RQ(RQ)','R(RC)(RC)C','L(R[CL])Q'])assert.equal(is(code,none),false,code);
 assert.equal(is('(RQ)CQ',none),true,'in series, with a group between them in the code');
 const pr=Y.modelRank.parsePriors('default\t1\ncircuit\t(RCQ)\t12\ncircuit\tR(QQ)\t0\n');
 assert.equal(is('(QCR)',pr),false,'a listed circuit stays, however it is written');assert.equal(is('(QQ)R',pr),true,'a weight of 0 lists nothing');assert.equal(is('R(CQ)',pr),true);
 const shipped=Y.modelRank.parsePriors(fs.readFileSync(path.join(__dirname,'../catalog/priors.txt'),'utf8'));
 assert.equal(is('(R1Q1[Q2Q3])Q4',shipped),true);assert.equal(is('(RQQ)R',shipped),false,'papers use it');assert.equal(is('(RCQ)',shipped),false);
 // the catalogue of up to 5 elements: a third of it is left out, and the circuits of the shipped prior file that have such elements stay
 let total=0,out=0,kept=0;
 for(let n=1;n<=5;n++)for(const line of fs.readFileSync(path.join(__dirname,'../catalog/models_'+n+'_elements.txt'),'utf8').split(/\r?\n/)){
  if(!line.trim())continue;const c=M.candidate(line.trim(),allowed,n);total++;
  if(M.beside(c,shipped))out++;else if(Y.modelRank.structure(c.tree).C_beside_C>0){kept++;assert(shipped.circuits[c.canon].weight>0,line);}
 }
 assert.deepEqual([total,out,kept],[10905,3657,17]);
});
async function besideSearch(mode,on){
 const f=Float64Array.from({length:25},(_,i)=>Math.pow(10,5-5*i/24)),z=Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse('R(RQ)')),f,Float64Array.from([20,300,2e-5,0.8]));
 const d={f,zr:z.re.map((v,k)=>v*(1+2e-3*Math.sin(7*k))),zi:z.im.map((v,k)=>v*(1+2e-3*Math.cos(5*k)))},ds={id:'b',fit:{},p:{}};
 const code=s=>M.candidate(s,allowed,Y.circuit.elements(Y.circuit.parse(s)).length).prog.cdc;
 let failed=null,finished,finish=new Promise(r=>finished=r),body,applied=null,fitted=new Set(),setup='';
 global.fetch=async url=>({ok:true,status:200,text:async()=>/priors/.test(url)?'default\t1\ncircuit\tR(RCQ)\t12\ncircuit\tR(QQ)\t0\n':/models_3/.test(url)?'R(RQ)\nR(CQ)\nR(QQ)\nRCQ\n':/models_4/.test(url)?'R(RCQ)\n':''});
 global.document={createElement:tag=>{const n=new Node(tag);if(mode==='bayes')n.controls['.search-strength']=new Node('select');return n;}};
 Y.ui={toast:(m,k)=>{if(k==='err')throw Error(m)},modal:async opts=>{
  body=opts.body;const c=body.controls;
  if(opts.title==='Search models'){setup=body.innerHTML;Object.assign(c,{'.search-max':{value:'4'},'.search-mode':{value:mode},'.search-large':{checked:false},'.search-beside':{checked:on},'.search-kinds input[type=checkbox]:checked':['R','C','Q'].map(value=>({value})),
   '.search-starts':{value:'8'},'.search-seed':{value:'3'},'.search-maxse':{value:'50'},'.search-drop-bounds':{checked:false},'.search-drop-se':{checked:false}});return true;}
  ['.search-status','.search-progress','.search-count','tbody','.search-note'].forEach(k=>c[k]=new Node('p'));c['.search-results']={classList:{toggle(){}}};
  Object.defineProperty(c.tbody,'textContent',{set(){this.children=[]},get(){return ''}});
  assert.equal(/are left out, unless catalog\/priors\.txt lists them/.test(body.innerHTML),on,'the text on the ranking says what was left out');
  opts.onOpen(body);
  const wait=setInterval(()=>{if(/^Search (complete|stopped)/.test(c['.search-status'].textContent)){clearInterval(wait);try{opts.buttons[2].onClick();finished('apply');}catch(e){finished(null);failed=e;}}},20);return finish;}};
 Y.app={fitMode:()=>'single'};
 Y.state={S:{busy:false,datasets:[ds],settings:{method:'TRDL',weight:'mod2',maxIter:300,tol:1e-10}},selected:()=>[ds],fitData:()=>d,setBusy:v=>{Y.state.S.busy=v},setModel:t=>{applied=Y.circuit.compile(t).cdc},applyResult:()=>{}};
 Y.history={take:()=>{}};Y.bus={emit:()=>{}};
 Y.pool=rounds((batch,cb)=>({promise:new Promise(r=>setTimeout(()=>{batch.forEach((j,i)=>{fitted.add(j.cdc);cb(Y.fit.run(j),i);});r([]);},0)),cancel(){}}));
 await M.open();if(failed)throw failed;
 // the box is ticked when the dialog opens, and its label is its name
 assert(/<label><input type="checkbox" class="search-beside" checked> Leave out circuits with a C or Q directly in series or in parallel with another C or Q<\/label>/.test(setup),setup);
 const count=body.controls['.search-count'].textContent,got=[...fitted].sort();
 // R(QQ) has the weight 0: the Bayesian ranking never fits it; with the tick it is one of those left out in both rankings
 const want=(on?['R(RQ)','R(RCQ)']:mode==='bic'?['R(RQ)','R(CQ)','R(QQ)','RCQ','R(RCQ)']:['R(RQ)','R(CQ)','RCQ','R(RCQ)']).map(code).sort();
 assert.deepEqual(got,want,mode+(on?', ticked: ':', not ticked: ')+got);
 assert.equal(count.includes('3 left out (a C or Q beside another C or Q)'),on,count);assert.equal(/left out/.test(count),on,count);
 assert.equal(count.includes('1 excluded (prior weight 0)'),!on&&mode==='bayes',count);
 assert(count.includes('5 models scanned'),count);assert(want.includes(applied),'the circuit applied is one of those fitted: '+applied);
 console.log('PASS search '+(on?'without':'with')+' the circuits that have a C or Q beside another one, '+mode);
}
// a file that finishes reading while the settings are open selects its dataset: the search must not run on another dataset than the one meant
async function otherDataset(){
 const a={id:'a',fit:{},p:{}},b={id:'b',fit:{},p:{}};let now=[a],said=[];
 const started=()=>{throw Error('the search started')};
 global.document={createElement:tag=>new Node(tag)};
 Y.app={fitMode:()=>'single'};
 Y.state={S:{busy:false,datasets:[a,b],settings:{}},selected:()=>now,fitData:started,setBusy:started,busyText:()=>'A fit is running.'};
 Y.ui={toast:(m,kind)=>said.push([m,kind]),modal:async opts=>{assert.equal(opts.title,'Search models');now=[b];return true;}};
 await M.open();
 assert.deepEqual(said,[['The search did not start: things changed while its settings were open. Another dataset is selected now. Start the search again.','warn']]);
 now=[a];said=[];Y.ui.modal=async()=>{Y.state.S.busy=true;return true;};
 await M.open();
 assert.deepEqual(said,[['The search did not start: things changed while its settings were open. A fit is running.','warn']]);
 console.log('PASS another dataset, or a fit, while the settings are open');
}
// A search that never ends must fail the run. It can end this file without an error, so the exit code says that something failed until
// the last check has passed; or, while its window is open, keep it running, so there is a time limit (the checks take some seconds)
process.exitCode=1;setTimeout(()=>{console.error('A model search did not end within 2 minutes.');process.exit(1)},120000).unref();
(async()=>{for(const action of ['cancel','apply','stopApply','completeApply','applySigma','reject','noSeed'])await lifecycle(action);await otherDataset();await nextGroups();await equivSelectHold();await listedSearch('bayes');await listedSearch('bic');
 for(const mode of ['bayes','bic'])for(const on of [true,false])await besideSearch(mode,on);
 for(const late of [0,1])for(const again of [false,true])await clickedForm(late,again);
 assert.equal(seen.size,2,'the first form of the row did change with the prior');console.log('PASS the clicked form stays chosen when its row is ranked again');
 console.log(checks+' model search tests passed');process.exitCode=0;})().catch(e=>{console.error(e);process.exitCode=1});
