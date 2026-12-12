const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const OLD='2026-12-01T00:00:00.000Z';
function storeFixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-tag-time-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const store=Object.create(require('../profileStore').prototype);
 Object.assign(store,{profiles:[{id:'one',name:'One',tags:['US'],lastRunAt:OLD,lastRun:OLD}],settings:{},localStorageDefault:dir,profilesFilePath:path.join(dir,'profiles.json'),tagsFilePath:path.join(dir,'tags.json'),tags:[{id:'us',name:'US'},{id:'vip',name:'VIP'}]});
 store.saveProfiles();return store;
}
function viewFixture(){
 const source=fs.readFileSync(path.join(__dirname,'../src/components/ProfilesView.js'),'utf8').replace(/^import .*$/gm,'').replace('export class ProfilesViewComponent','class ProfilesViewComponent');
 const api={},context={Intl,console,window:{api}};vm.createContext(context);vm.runInContext(source+';globalThis.View=ProfilesViewComponent;',context);
 const view=Object.create(context.View.prototype);Object.assign(view,{api,container:{querySelector:()=>null},filter:{sort:'last_run_desc',search:'',group:'',tag:'',proxyStatus:''},cleanupStatuses:new Map()});
 view.isProfileTableBusy=()=>false;view.updateSortIndicator=()=>{};view.renderTableRows=()=>{view.rendered=view.getFilteredProfiles()};return view;
}
test('app/API open and close record history without changing the displayed timestamp',t=>{
 const profileStore=storeFixture(t),browserLauncher=new EventEmitter();browserLauncher.runningProfiles=new Map();let sessions=0;
 const source=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8'),start=source.indexOf("browserLauncher.on('profile-opened', data => {"),end=source.indexOf('// Khởi động REST API Gateway',start);
 assert.ok(start>=0&&end>start);
 vm.runInNewContext(source.slice(start,end),{browserLauncher,profileStore,activityStore:{opened:()=>sessions++,closed:()=>{}},console});
 const before=fs.readFileSync(profileStore.profilesFilePath,'utf8');
 for(const source of ['app','api']){browserLauncher.emit('profile-opened',{profileId:'one',source,lastRunAt:'2026-12-12T10:00:00.000Z'});browserLauncher.emit('profile-closed',{profileId:'one'});}
 assert.equal(sessions,2);assert.equal(fs.readFileSync(profileStore.profilesFilePath,'utf8'),before);
});
test('only actual tag changes stamp persistent time; unchanged tags, notes and status preserve it',t=>{
 const store=storeFixture(t);store.updateProfile('one',{status:'Live',ip:'127.0.0.1',note:'Note',lastRunAt:'2099-01-01T00:00:00.000Z'});assert.equal(store.getProfile('one').lastRunAt,OLD);
 store.updateProfile('one',{tags:'US, US'});assert.equal(store.getProfile('one').lastRunAt,OLD);
 const before=Date.now();store.updateProfile('one',{tags:['US','VIP']});const changed=store.getProfile('one').tagsUpdatedAt;
 assert.ok(Date.parse(changed)>=before);assert.equal(store.getProfile('one').lastRunAt,changed);assert.equal(JSON.parse(fs.readFileSync(store.profilesFilePath))[0].tagsUpdatedAt,changed);
 store.updateProfile('one',{tags:['VIP','US'],name:'Renamed',notes:'Updated note'});assert.equal(store.getProfile('one').tagsUpdatedAt,changed);
 store.updateProfile('one',{tag:''});assert.deepEqual(store.getProfile('one').tags,[]);assert.ok(Date.parse(store.getProfile('one').tagsUpdatedAt)>=Date.parse(changed));
 const clone=store.cloneProfile('one');assert.equal(clone.tagsUpdatedAt,null);assert.equal(clone.lastRunAt,null);
});
test('row-open, close and stray open timestamps preserve time/order; changed tags reorder',async()=>{
 const view=viewFixture();view.profiles=[{id:'one',lastRunAt:OLD,status:'ready'},{id:'two',tagsUpdatedAt:'2026-12-02T00:00:00.000Z'}];
 view.api.launchProfile=async()=>({success:true,lastRunAt:'2099-01-01T00:00:00.000Z'});view.api.getProfiles=async()=>view.profiles.map(p=>({...p}));
 await view.launchProfileAndRefresh('one');view.updateProfileStatus('one',true,'2099-01-01T00:00:00.000Z');view.updateProfileStatus('one',false);
 assert.equal(view.profiles[0].lastRunAt,OLD);assert.equal(view.rendered[0].id,'two');
 const updated={...view.profiles[0],tagsUpdatedAt:'2026-12-12T10:00:00.000Z'};view.api.getProfiles=async()=>[updated,view.profiles[1]];await view.loadProfiles();
 assert.equal(view.rendered[0].id,'one');assert.match(view.formatLastRun(updated),/12\/12\/2026/);
});
test('late list replies do not replace fresh running state or the preserved tag time',async()=>{
 const view=viewFixture(),old={id:'one',lastRunAt:OLD,status:'ready'},fresh={...old,status:'running'};view.profiles=[{...old}];
 let finish,calls=0;view.api.getProfiles=()=>++calls===1?new Promise(r=>{finish=r}):Promise.resolve([fresh]);const pending=view.loadProfiles();view.updateProfileStatus('one',true);finish([old]);await pending;assert.equal(calls,2);assert.equal(view.profiles[0].status,'running');assert.equal(view.profiles[0].lastRunAt,OLD);
});
