const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const Store=require('../profileStore');
function fixture(t,count=10){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sv-export-test-')),input=path.join(root,'profiles'),output=path.join(root,"backup & user's folder");fs.mkdirSync(input);
 t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
 const store=Object.create(Store.prototype);Object.assign(store,{settings:{},localStorageDefault:input,profiles:[],getDpapiHelperPath:()=>''});
 const original=new Map();
 for(let i=0;i<count;i++){
  const id='id-'+i,source=path.join(input,id);fs.mkdirSync(source);
  const name=i<2?(i===0?'Gmail trùng tên':'Gmail trùng tên'.normalize('NFD')):i===2?'..':'Gmail '+i;
  const p={id,name,profilePath:source,note:'keep',cookies:'[fixture]',software:{userAgent:'fixture'}};store.profiles.push(p);
  for(const file of ['Local State','Default/Network/Cookies','Default/Local Storage/leveldb/000001.log','Default/IndexedDB/mail/000001.ldb','Default/Cache/Cache_Data/data_0','Extensions/app/manifest.json','.hidden-state','profile_info.json']){
   const target=path.join(source,file);fs.mkdirSync(path.dirname(target),{recursive:true});const bytes=crypto.randomBytes(32768);fs.writeFileSync(target,bytes);original.set(target,crypto.createHash('sha256').update(bytes).digest('hex'));
  }
 }
 return{root,input,output,store,original};
}
function extract(zip,dest){
 fs.mkdirSync(dest);
 if(process.platform==='win32')execFileSync(path.resolve('tools/7za.exe'),['x',zip,'-o'+dest,'-y'],{stdio:'ignore'});
 else if(process.platform==='darwin')execFileSync('/usr/bin/ditto',['-x','-k',zip,dest]);
 else execFileSync('unzip',['-q',zip,'-d',dest]);
}
for(const format of ['folder','zip'])test('full '+format+' export preserves all login/cache/hidden files and leaves sources unchanged',async t=>{
 const f=fixture(t),progress=[];let ticks=0;const timer=setInterval(()=>ticks++,5);
 const result=await f.store.exportProfiles(f.store.profiles.map(p=>p.id),f.output,format,p=>progress.push(p));clearInterval(timer);
 assert.equal(result.success,true,JSON.stringify(result));assert.equal(result.count,10);assert.ok(ticks>2,'Main event loop must remain responsive');
 let output=result.filePath;if(format==='zip'){output=path.join(f.root,'unpacked');extract(result.filePath,output);}
 const metadata=JSON.parse(fs.readFileSync(path.join(output,'profiles_export.json'),'utf8'));assert.equal(new Set(metadata.map(p=>p.exportFolder.toLowerCase())).size,10);
 for(const p of metadata){const source=path.join(f.input,p.id),dest=path.join(output,p.exportFolder);for(const [file,hash]of f.original){if(!file.startsWith(source+path.sep))continue;const relative=path.relative(source,file);assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dest,relative))).digest('hex'),hash,relative);assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash,'source '+relative);}}
 assert.equal(progress.at(-1).percent,100);assert.ok(progress.some(p=>p.totalBytes>0));assert.equal(f.store.isProfileExporting('id-0'),false);
});
test('reject output nested inside a source and do not create recursive backups',async t=>{
 const f=fixture(t,1),target=path.join(f.input,'id-0','backup');const r=await f.store.exportProfiles(['id-0'],target,'zip');assert.equal(r.success,false);assert.equal(fs.existsSync(target),false);
});
test('cancel actually stops export and removes partial outputs; parallel export is rejected',async t=>{
 const f=fixture(t),promise=f.store.exportProfiles(f.store.profiles.map(p=>p.id),f.output,'zip',()=>f.store.cancelExport());
 const second=await f.store.exportProfiles(['id-0'],f.output,'zip');assert.equal(second.success,false);const result=await promise;assert.equal(result.cancelled,true);assert.deepEqual(fs.readdirSync(f.output),[]);assert.equal(f.store.isProfileExporting('id-0'),false);
});


test('opening a profile being exported is rejected without launching a browser',async()=>{
 const Launcher=require('../browserLauncher');const launcher=Object.create(Launcher.prototype);launcher.profileStore={isProfileExporting:()=>true};
 const r=await launcher.launchProfile({id:'exporting'});assert.equal(r.success,false);assert.match(r.error,/export/);
});
test('Desktop export asks to close running profiles and never closes or logs them out automatically',async()=>{
 const vm=require('node:vm'),handlers=new Map();let exports=0;
 const source=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');const a=source.indexOf("ipcMain.handle('profiles:export'"),b=source.indexOf('// Import Profiles IPC',a);
 vm.runInNewContext(source.slice(a,b),{ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},profileStore:{exportProfiles:()=>{exports++;return{success:true}},cancelExport:()=>({success:true})},browserLauncher:{getRunningInfo:()=>({pid:1}),closeProfile:()=>{throw Error('Must not close source profiles')}},console});
 const r=await handlers.get('profiles:export')({sender:{}},['one'],'output','zip');assert.equal(r.success,false);assert.equal(exports,0);assert.match(r.message,/đóng cửa sổ/);
});
