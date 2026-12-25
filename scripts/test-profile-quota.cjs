const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {once}=require('node:events');
const ProfileStore=require('../profileStore'),LicenseManager=require('../licenseManager');
const {profileEntitlements}=require('../profileQuota');
function fixture(t,count=0,type='monthly'){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-quota-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const s=Object.create(ProfileStore.prototype);Object.assign(s,{dataDir:dir,settings:{},localStorageDefault:dir,profiles:Array.from({length:count},(_,i)=>({id:'existing-'+i,name:'Existing '+i,group:'Default group'})),trash:[],tags:[],groups:[],profilesFilePath:path.join(dir,'profiles.json'),trashFilePath:path.join(dir,'trash.json'),tagsFilePath:path.join(dir,'tags.json'),groupsFilePath:path.join(dir,'groups.json')});
 for(const p of s.profiles){p.profilePath=path.join(dir,p.id);fs.mkdirSync(p.profilePath);}s.saveProfiles();
 s.generateFingerprint=()=>({});s.setLicenseStatus({isActivated:true,licenseType:type});return s;
}
test('only lifetime type unlocks more profiles; trial/null-expiry and inconsistent flags stay limited',t=>{
 for(const type of ['trial','monthly','6months','custom','unknown']){
  const s=fixture(t,19,type);s.createProfile({name:'twentieth'});assert.equal(s.profiles.length,20);
  assert.throws(()=>s.createProfile({name:'blocked'}),{code:'PROFILE_LIMIT_REACHED'});assert.equal(s.profiles.length,20);
  assert.equal(profileEntitlements({licenseType:type,isLifetime:true,unlimitedProfiles:true,profileLimit:null}).profileLimit,20);
 }
 const s=fixture(t,20,'lifetime');assert.equal(s.batchCreate({count:3}).length,3);assert.equal(s.profiles.length,23);
});
test('batch, clone, import and restore cannot bypass quota or mutate data when rejected',t=>{
 const s=fixture(t,19);const before=fs.readdirSync(s.dataDir);
 assert.throws(()=>s.batchCreate({count:2}),{code:'PROFILE_LIMIT_REACHED'});
 assert.throws(()=>s.cloneProfile('existing-0',{count:2}),{code:'PROFILE_LIMIT_REACHED'});
 assert.deepEqual(fs.readdirSync(s.dataDir),before);assert.equal(s.profiles.length,19);
 s.profiles.push({id:'twenty'});s.trash=[{id:'restore-me'}];
 assert.throws(()=>s.createImportedProfile('/does-not-exist','Import','Default group'),{code:'PROFILE_LIMIT_REACHED'});
 assert.throws(()=>s.restoreProfiles(['restore-me']),{code:'PROFILE_LIMIT_REACHED'});assert.equal(s.trash.length,1);
 s.setLicenseStatus({isActivated:true,licenseType:'lifetime',isBlocked:true});assert.throws(()=>s.createProfile({}),{code:'LICENSE_REQUIRED'});
});
test('an existing account above 20 keeps its data but cannot add profiles after downgrade',t=>{
 const s=fixture(t,27);assert.throws(()=>s.createProfile({}),{code:'PROFILE_LIMIT_REACHED'});assert.equal(s.getAllProfiles().length,27);
});
test('a null expiration on an unused trial is never classified as a lifetime license',()=>{
 const manager=Object.create(LicenseManager.prototype);
 const status=manager.getLicenseStatus({payload:{type:'trial',days:7},expiresAt:null,activatedAt:Date.now()});
 assert.equal(status.licenseType,'trial');assert.equal(status.isLifetime,false);assert.equal(status.profileLimit,20);
 const changed=manager.getLicenseStatus({payload:{type:'lifetime',days:0},serverLicenseType:'monthly',expiresAt:Date.now()+86400000});
 assert.equal(changed.profileLimit,20);assert.equal(changed.isLifetime,false);
});
test('HTTP API concurrent profile creation permits exactly one final slot and returns 403 for the next',async t=>{
 const store=fixture(t,19),GpmApiServer=require('../gpmApiServer');
 const manager={checkStatus:async()=>({isActivated:true,licenseType:'monthly'})};
 const api=new GpmApiServer(store,{},8725,false,manager);api.port=0;api.start();await once(api.server,'listening');
 t.after(()=>new Promise(r=>api.server.close(r)));
 const url='http://127.0.0.1:'+api.server.address().port+'/api/v1/profiles/create';
 const replies=await Promise.all([1,2].map(i=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Concurrent '+i})})));
 assert.deepEqual(replies.map(r=>r.status).sort(),[200,403]);assert.equal(store.profiles.length,20);
 const rejected=await replies.find(r=>r.status===403).json();assert.equal(rejected.code,'PROFILE_LIMIT_REACHED');assert.equal(rejected.profileLimit,20);
});


test('Desktop creation refreshes server status instead of using a stale lifetime cache',async t=>{
 const store=fixture(t,20,'lifetime'),handlers=new Map();let status={isActivated:true,licenseType:'monthly'};
 const source=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
 const a=source.indexOf('async function withProfileCreation('),b=source.indexOf("ipcMain.handle('profiles:update'",a);
 require('node:vm').runInNewContext(source.slice(a,b),{profileStore:store,licenseManager:{checkStatus:async()=>status},ipcMain:{handle:(name,handler)=>handlers.set(name,handler)}});
 await assert.rejects(handlers.get('profiles:create')(null,{name:'blocked'}),error=>error.code==='PROFILE_LIMIT_REACHED');
 status={isActivated:false,message:'Key đã khóa'};
 await assert.rejects(handlers.get('profiles:batch-create')(null,{count:1}),/Key đã khóa/);
 assert.equal(store.profiles.length,20);
});


test('server-confirmed custom keys without expiry remain valid but are restricted to 20 profiles',()=>{
 const manager=Object.create(LicenseManager.prototype);
 const status=manager.getLicenseStatus({payload:{type:'custom',days:0},serverLicenseType:'custom',serverSynced:true,expiresAt:0,activatedAt:Date.now()});
 assert.equal(status.isActivated,true);assert.equal(status.isLifetime,false);assert.equal(status.profileLimit,20);
});
