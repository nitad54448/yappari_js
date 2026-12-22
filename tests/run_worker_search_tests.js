'use strict';
const assert=require('assert'),fs=require('fs'),vm=require('vm'),path=require('path');
Object.defineProperty(global,'navigator',{value:{hardwareConcurrency:16},configurable:true});
global.Y={coreSources:[],fit:{run:()=>({ok:true})}};
let live=0,peak=0,created=0,running=0,maxRunning=0;
class Worker {
 constructor(){created++;live++;peak=Math.max(peak,live);this.dead=false;}
 postMessage(m){running++;maxRunning=Math.max(maxRunning,running);this.timer=setTimeout(()=>{
  if(this.dead)return;running--;m.jobs.forEach((job,i)=>this.onmessage({data:{k:m.first+i,result:{ok:true,id:job.id},last:i===m.jobs.length-1}}));
 },20);}
 terminate(){if(this.dead)return;this.dead=true;live--;if(this.timer){clearTimeout(this.timer);this.timer=null;}}
}
global.Worker=Worker;
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../js/workers.js'),'utf8'));
// Workers that stop. mode 'start': before they have started (no ready message); 'job': started, then stopped by every job.
async function crashes(){
 const src=fs.readFileSync(path.join(__dirname,'../js/workers.js'),'utf8'),keep=[global.Worker,Y.pool,Y.globalFit,console.warn];
 let mode,mainRuns,made,ended;console.warn=()=>{};
 Y.globalFit={run:()=>{mainRuns++;return{ok:true};}};const run=Y.fit.run;Y.fit.run=()=>{mainRuns++;return{ok:true};};
 global.Worker=class{
  constructor(){made++;setTimeout(()=>{if(this.dead)return;if(mode==='start'){this.dead=true;if(this.onerror)this.onerror({});}else this.onmessage({data:{ready:true}});},1);}
  postMessage(){setTimeout(()=>{if(!this.dead)this.onerror({});},5);}
  terminate(){this.dead=true;ended++;}
 };
 const limit=p=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(Error('the fit never ended: '+mode)),5000).unref())]);
 const fresh=m=>{mode=m;mainRuns=made=ended=0;vm.runInThisContext(src);};
 // a job that stops every worker fails, again and again, and never runs on the main thread
 fresh('job');
 for(let i=0;i<4;i++){const r=await limit(Y.pool.globalFit({}).promise);assert(!r.ok&&/twice/.test(r.msg));}
 const many=await limit(Y.pool.fitMany([{id:1},{id:2}],null,null,{workerCount:1}).promise);
 assert(many.every(r=>!r.ok&&/twice/.test(r.msg)));assert.equal(mainRuns,0);assert(Y.pool.usingWorkers());
 // workers that cannot start: the fits run on the main thread, whether the pool was made just now or some time before
 for(const wait of [0,30])for(const kind of ['many','global']){
  fresh('start');if(wait){Y.pool.usingWorkers();await new Promise(r=>setTimeout(r,wait));assert(!Y.pool.usingWorkers(),'given up while idle');assert(made>0&&made===ended,'stopped workers are ended');}
  const r=kind==='many'?await limit(Y.pool.fitMany([{id:1},{id:2},{id:3}]).promise):[await limit(Y.pool.globalFit({}).promise)];
  assert(r.every(x=>x.ok),kind+' '+wait);assert.equal(mainRuns,r.length);assert(!Y.pool.usingWorkers());
 }
 // one worker only: a global fit gets no strike while no worker has ever started
 navigator.hardwareConcurrency=2;fresh('start');assert((await limit(Y.pool.globalFit({}).promise)).ok);assert.equal(mainRuns,1);
 // the real worker source, run in a context of its own
 const B=global.Blob,U=URL.createObjectURL,all=[];let source='';
 global.Blob=class{constructor(p){source=p.join('');}};URL.createObjectURL=()=>'blob:test';
 global.Worker=class{
  constructor(){all.push(this);const w=this,send=(k,d)=>setTimeout(()=>{if(!w.dead&&w[k])w[k](d);},1);
   w.self={postMessage:d=>send('onmessage',{data:d})};w.fail=()=>send('onerror',{message:'x'});vm.runInNewContext(source,{self:w.self});}
  postMessage(m){setTimeout(()=>{if(this.dead)return;try{this.self.onmessage({data:m});}catch(e){this.fail();}},1);}
  terminate(){this.dead=true;}
 };
 const cores=Y.coreSources;
 Y.coreSources=['Y.fit={run:function(j){return{ok:true,id:j.id};}};Y.globalFit={run:function(){return{ok:true};}};'];
 fresh('real');const got=[],prog=[];
 const res=await limit(Y.pool.fitMany([{id:1},{id:2},{id:3}],(r,k)=>got.push(k),(n)=>prog.push(n)).promise);
 assert.deepEqual(res.map(r=>r.id),[1,2,3]);assert.deepEqual(got,[0,1,2]);assert.deepEqual(prog,[1,2,3]);
 // a worker that stops after its jobs is ended and replaced for the next fit
 for(const next of [()=>Y.pool.fitMany([{id:4}]),()=>Y.pool.globalFit({})]){
  const w=all[all.length-1];w.fail();await new Promise(r=>setTimeout(r,10));assert(w.dead);
  const r=await limit(next().promise);assert((Array.isArray(r)?r[0]:r).ok);assert(all[all.length-1]!==w);
 }
 const last=all[all.length-1];last.fail();await new Promise(r=>setTimeout(r,10));assert(last.dead,'after a global fit');
 assert.equal(mainRuns,0);
 Y.coreSources=['Y.fit={run:function(){throw Error();}};Y.globalFit={run:function(){throw Error();}};'];
 fresh('real');for(let i=0;i<3;i++)assert(!(await limit(Y.pool.globalFit({}).promise)).ok);
 assert.equal(mainRuns,0,'a job that stops real workers never runs on the main thread');
 Y.coreSources=cores;global.Blob=B;URL.createObjectURL=U;navigator.hardwareConcurrency=16;
 [global.Worker,Y.pool,Y.globalFit,console.warn]=keep;Y.fit.run=run;
 console.log('PASS a job that stops its workers fails; workers that cannot start give way to the main thread');
}
(async()=>{
 const jobs=Array.from({length:12},(_,id)=>({id})),seen=[];
 await Y.pool.fitMany(jobs,(r,i)=>seen.push([r.id,i]),null,{workerCount:8}).promise;
 assert.equal(live,8);assert.equal(peak,8);assert.equal(maxRunning,8);assert.equal(seen.length,12);assert(seen.every(([id,i])=>id===i));
 seen.length=0;await Y.pool.fitMany(jobs,(r,i)=>seen.push([r.id,i]),null,{workerCount:1}).promise;
 assert.equal(live,1);assert.equal(seen.length,12);
 const p=Y.pool.fitMany(jobs,()=>{throw Error('cancelled fit delivered')},null,{workerCount:8});p.cancel();await p.promise;
 assert(p.stopped());
 await crashes();
 console.log('PASS worker budgets, parallel dispatch, indexed results, resize and cancellation');
})().catch(e=>{console.error(e);process.exitCode=1});
