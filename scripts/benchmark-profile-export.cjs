const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),vm=require('node:vm');
const {execFileSync}=require('node:child_process'),{createRequire}=require('node:module');
const Store=require('../profileStore');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 if(process.platform!=='win32')throw Error('Windows baseline uses the previous Compress-Archive path');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sv-export-bench-'));
 try{
  const input=path.join(root,'input');fs.mkdirSync(input);const profiles=[];
  const random=crypto.randomBytes(16384),text=Buffer.from(('fixture cache and application data '.repeat(600)).slice(0,16384));let bytes=0,files=0;
  for(let i=0;i<10;i++){
   const id='fixture-'+i,source=path.join(input,id);profiles.push({id,name:'Gmail fixture '+i,profilePath:source,group:'Default group'});
   for(let f=0;f<400;f++){
    const relative=f===0?'Local State':f===1?'Default/Network/Cookies':f===2?'Default/IndexedDB/mail/data.ldb':f===3?'Default/Local Storage/leveldb/data.log':'Default/Cache/Cache_Data/file-'+f;
    const target=path.join(source,relative);fs.mkdirSync(path.dirname(target),{recursive:true});const data=f%2?random:text;fs.writeFileSync(target,data);bytes+=data.length;files++;
   }
  }
  const legacySource=execFileSync('git',['show','95c613b:profileStore.js'],{cwd:path.resolve(__dirname,'..'),encoding:'utf8',maxBuffer:4e6});
  const module={exports:{}},requireFromRoot=createRequire(path.resolve(__dirname,'../profileStore.js'));
  vm.runInNewContext(legacySource,{module,exports:module.exports,require:requireFromRoot,__dirname:path.resolve(__dirname,'..'),process,console,Buffer,setTimeout,clearTimeout});
  const old=Object.create(module.exports.prototype),current=Object.create(Store.prototype);
  for(const s of [old,current])Object.assign(s,{settings:{},localStorageDefault:input,profiles,exportProfileDpapiKeys:()=>{},getDpapiHelperPath:()=>''});
  async function timed(action){let last=Date.now(),gap=0,ticks=0;const timer=setInterval(()=>{const now=Date.now();gap=Math.max(gap,now-last);last=now;ticks++},10);await sleep(30);const start=performance.now();const result=await action();const elapsedMs=performance.now()-start;await sleep(30);clearInterval(timer);if(!result.success)throw Error(JSON.stringify(result));execFileSync(path.resolve(__dirname,'../tools/7za.exe'),['t',result.filePath],{stdio:'ignore'});return{elapsedMs:Math.round(elapsedMs),archiveBytes:fs.statSync(result.filePath).size,maxEventLoopGapMs:gap,heartbeats:ticks};}
  const before=await timed(()=>old.exportProfiles(profiles.map(p=>p.id),path.join(root,'before'),'zip'));
  const after=await timed(()=>current.exportProfiles(profiles.map(p=>p.id),path.join(root,'after'),'zip'));
  console.log(JSON.stringify({generatedFixtures:true,profiles:10,files,inputBytes:bytes,sessionHelperExcludedForSyntheticFixtures:true,before,after,speedup:Number((before.elapsedMs/after.elapsedMs).toFixed(2))},null,2));
 }finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
})().catch(e=>{console.error(e);process.exitCode=1});
