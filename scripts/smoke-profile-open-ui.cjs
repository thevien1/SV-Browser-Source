const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const http = require('node:http'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { CDP } = require('../profileRuntime');
const root = process.env.SV_UI_TEST_ROOT ? path.resolve(process.env.SV_UI_TEST_ROOT) : path.resolve(__dirname, '..');
const html = `<!doctype html><div id="view-profiles"></div><script type="module">
import { ProfilesViewComponent } from '/src/components/ProfilesView.js';
import { ModalsComponent } from '/src/components/Modals.js';
import { enhanceSelects } from '/src/components/PrettySelect.js';
try {
 const records=[{id:'one',name:'Profile One',status:'ready',lastRunAt:'2026-12-01T00:00:00.000Z'},{id:'two',name:'Profile Two',status:'ready',lastRunAt:'2026-12-02T00:00:00.000Z'}];
 let count=0,reads=0;const errors=[];window.alert=s=>errors.push(s);
 window.api={getProfiles:async()=>{reads++;return structuredClone(records)},getTags:async()=>[],updateProfile:async(id,data)=>{const p=records.find(p=>p.id===id);p.tags=data.tags;p.tagsUpdatedAt='2026-12-12T10:02:03.000Z';return structuredClone(p)},launchProfile:async(id)=>{count++;records.find(p=>p.id===id).status='running';return {success:true,lastRunAt:'2099-01-01T00:00:00.000Z'};},closeProfile:async(id)=>{records.find(p=>p.id===id).status='ready';return {success:true}}};
 const view=new ProfilesViewComponent();view.licenseStatus={isActivated:true};view.filter.sort='last_run_desc';view.render();await view.loadProfiles();
 const wait=async(fn)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('Timed out waiting for row update')};
 for(let n=0;n<2;n++){
  const before=reads;document.querySelector('.btn-action-open[data-id="one"] span').click();
  await wait(()=>reads>before&&view.profiles.find(p=>p.id==='one').lastRunAt===records[0].lastRunAt);
  const first=document.querySelector('#profiles-tbody tr');if(first.dataset.id!=='two')throw Error('Opening must not reorder rows');
  const row=document.querySelector('#profiles-tbody tr[data-id="one"]');if(!row.cells[4].textContent.includes(view.formatLastRun({lastRunAt:'2026-12-01T00:00:00.000Z'})))throw Error('Opening changed the displayed time');
  document.querySelector('.btn-action-close[data-id="one"]').click();await wait(()=>document.querySelector('.btn-action-open[data-id="one"]'));
 }
 document.querySelector('.btn-edit-tag[data-id="one"]').click();document.querySelector('#edit-tags-input-value').value='VIP';document.querySelector('#btn-save-edit-tags').click();
 await wait(()=>view.profiles.find(p=>p.id==='one').tagsUpdatedAt==='2026-12-12T10:02:03.000Z');
 const row=document.querySelector('#profiles-tbody tr');if(row.dataset.id!=='one')throw Error('Tag change did not reorder rows');if(!row.cells[4].textContent.includes(view.formatLastRun(records[0])))throw Error('Tag time not shown');
 if(errors.length)throw Error(errors.join('; '));
 const controls=document.createElement('div');document.body.append(controls);
 for(const prefix of ['', 'edit-'])for(const [key,values] of [['hw-cpu',['8','16']],['hw-ram',['8GB','32GB']],['sw-screen',['-1x-1','1536x864']]]){const select=document.createElement('select');select.id=prefix+key;for(const value of values)select.add(new Option(value,value));controls.append(select)}
 enhanceSelects(controls,'select');const modal=Object.create(ModalsComponent.prototype);modal.container=controls;modal.updateSummary=()=>{};modal.updateEditSummary=()=>{};
 const random=Math.random;try{Math.random=()=>0.999;modal.randomizeParameters();modal.randomizeEditParameters()}finally{Math.random=random}
 for(const prefix of ['','edit-']){const select=controls.querySelector('#'+prefix+'sw-screen');if(select.value!=='1536x864'||select.prettySelect.button.querySelector('.pretty-value').textContent!=='1536x864')throw Error('Screen label does not match actual selected value after randomize')}
 window.__report={success:true,launches:count,reads,tagsUpdatedAt:view.profiles.find(p=>p.id==='one').tagsUpdatedAt};
}catch(error){window.__report={success:false,error:error.stack};}
</script>`;
(async () => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-row-open-ui-'));
 const server=http.createServer((req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end(html)}
  const file=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]));
  if(!file.startsWith(root+path.sep+'src'+path.sep)||!file.endsWith('.js')){res.statusCode=404;return res.end()}
  res.setHeader('Content-Type','application/javascript');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const exe=process.env.SV_CHROME_TEST_EXE||path.join(process.env.APPDATA,'sv-browser','SVBrowserData','drivers','ChromiumCore_v157','Chrome-bin','chrome.exe');
 const child=spawn(exe,['--headless=new','--no-first-run','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+dir,'http://127.0.0.1:'+server.address().port+'/'],{stdio:['ignore','ignore','pipe'],windowsHide:true});
 let cdp;
 try {
  const url=await new Promise((resolve,reject)=>{let output='';const timeout=setTimeout(()=>reject(Error('Chrome startup timeout')),15000);child.once('error',e=>{clearTimeout(timeout);reject(e)});child.stderr.on('data',data=>{output+=data;const match=output.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timeout);resolve(match[1])}})});
  cdp=await CDP.connect(url);let report;
  for(let n=0;n<100;n++){
   const target=(await cdp.send('Target.getTargets')).targetInfos.find(t=>t.type==='page');
   if(target){const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:true});const result=await cdp.send('Runtime.evaluate',{expression:'window.__report',returnByValue:true},sessionId);report=result.result.value;await cdp.send('Target.detachFromTarget',{sessionId});if(report)break;}
   await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(report,'UI report missing');assert.equal(report.success,true,report.error);assert.equal(report.launches,2);console.log('PASS row open/close preserves time/order; Tags updates time/sort; Screen labels match actual values:',JSON.stringify(report));
 } finally {
  const exit=child.exitCode===null?once(child,'exit'):Promise.resolve();
  if(cdp){try{await cdp.send('Browser.close')}catch{}cdp.close()}else child.kill();
  await exit;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  for(let n=0;;n++){try{fs.rmSync(dir,{recursive:true,force:true});break}catch(error){if(n>=20)throw error;await new Promise(r=>setTimeout(r,100))}}
 }
})().catch(error=>{console.error(error);process.exitCode=1});
