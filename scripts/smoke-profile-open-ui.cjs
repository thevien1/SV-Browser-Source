const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const http = require('node:http'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { CDP } = require('../profileRuntime');
const root = process.env.SV_UI_TEST_ROOT ? path.resolve(process.env.SV_UI_TEST_ROOT) : path.resolve(__dirname, '..');
const html = `<!doctype html><link rel="stylesheet" href="/src/style.css"><link rel="stylesheet" href="/src/workspace.css"><link rel="stylesheet" href="/src/controls.css"><div id="view-profiles"></div><aside id="sidebar" style="display:none"></aside><div id="view-placeholder" style="display:none"></div><script type="module">
import { SidebarComponent } from '/src/components/Sidebar.js';
import { PlaceholderViewComponent } from '/src/components/PlaceholderView.js';
import { ProfilesViewComponent } from '/src/components/ProfilesView.js';
import { ModalsComponent } from '/src/components/Modals.js';
import { enhanceSelects } from '/src/components/PrettySelect.js';
import { installFeedback, showConfirm, showPrompt } from '/src/components/Feedback.js';
try {
 installFeedback();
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
 let copied='';Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{copied=text}}});
 document.querySelector('.btn-row-more[data-id="one"]').click();document.querySelector('.profile-context-menu [data-action="copy-id"]').click();
 await wait(()=>copied==='one'&&!document.querySelector('#gpm-global-toast')?.hidden);
 if(document.querySelector('dialog[open]'))throw Error('Copy opened a blocking dialog');
 const checkbox=document.querySelector('.profile-checkbox[data-id="one"]');if(getComputedStyle(checkbox).cursor!=='pointer')throw Error('Checkbox has no hand cursor');checkbox.click();
 let cleaned=0;window.api.freeDiskSpace=async()=>{cleaned++;return {success:true,freedBytes:1024}};
 document.querySelector('#btn-tool-free-disk').click();await wait(()=>document.querySelector('dialog[open]'));
 if(cleaned)throw Error('Cleanup ran before confirmation');document.querySelector('.feedback-cancel').click();await wait(()=>!document.querySelector('dialog'));
 if(cleaned)throw Error('Cancel performed cleanup');
 document.querySelector('#btn-tool-free-disk').click();await wait(()=>document.querySelector('dialog[open]'));document.querySelector('.feedback-accept').click();await wait(()=>cleaned===1);
 const confirm=showConfirm('Xóa thử nghiệm');await wait(()=>document.querySelector('dialog[open]'));if(!document.querySelector('.feedback-cancel').matches(':focus'))throw Error('Cancel must receive initial focus');document.querySelector('dialog').dispatchEvent(new Event('cancel',{cancelable:true}));if(await confirm)throw Error('Escape/cancel accepted deletion');
 const prompt=showPrompt('Tên nhóm','Nhóm mẫu');await wait(()=>document.querySelector('.feedback-input'));if(document.querySelector('.feedback-input').value!=='Nhóm mẫu')throw Error('Prompt lost its default');document.querySelector('.feedback-cancel').click();if(await prompt!==null)throw Error('Prompt cancel must return null');
 installFeedback();window.alert('Thông báo thử nghiệm');await wait(()=>document.querySelector('dialog[open]'));if(!document.querySelector('#feedback-dialog-message').textContent.includes('Thông báo thử nghiệm'))throw Error('Alert did not use the custom dialog');document.querySelector('.feedback-accept').click();
 navigator.clipboard.writeText=async()=>{throw Error('Test clipboard failure')};if(await window.copyToClipboard('test'))throw Error('Failed clipboard reported success');if(!document.querySelector('#gpm-global-toast').classList.contains('is-warning'))throw Error('Clipboard failure needs an error toast');
 navigator.clipboard.writeText=async text=>{copied=text};await window.copyToClipboard('one','Đã sao chép ID profile');
 await new Promise(r=>setTimeout(r,3200));if(!document.querySelector('#gpm-global-toast').hidden)throw Error('Toast did not auto-dismiss');
 new SidebarComponent().render();
 const mark=document.querySelector('.brand-icon');await mark.decode();
 if(mark.naturalWidth!==1024||!mark.currentSrc.includes('/src/assets/brand.png'))throw Error('Packaged renderer branding missing');
 if(parseFloat(getComputedStyle(mark).borderRadius)<8)throw Error('Sidebar brand corners missing');
 const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.drawImage(mark,0,0);
 if(ctx.getImageData(0,0,1,1).data[3]!==0||ctx.getImageData(512,512,1,1).data[3]<250)throw Error('Rounded icon alpha invalid');
 window.api.getAppVersion=async()=>'test';await new PlaceholderViewComponent().show('about','Giới thiệu');
 const about=document.querySelector('.about-brand img');await about.decode();if(about.naturalWidth!==1024)throw Error('About logo missing');
 window.__report={success:true,brandLoaded:true,rounded:true,launches:count,reads,tagsUpdatedAt:view.profiles.find(p=>p.id==='one').tagsUpdatedAt};
}catch(error){window.__report={success:false,error:error.stack};}
</script>`;
(async () => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-row-open-ui-'));
 const server=http.createServer((req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end(html)}
  const file=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]));
  if(!file.startsWith(root+path.sep+'src'+path.sep)||!['.js','.css','.svg','.png'].includes(path.extname(file))){res.statusCode=404;return res.end()}
  res.setHeader('Content-Type',file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':file.endsWith('.png')?'image/png':'application/javascript');res.end(fs.readFileSync(file));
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
  assert.ok(report,'UI report missing');assert.equal(report.success,true,report.error);assert.equal(report.launches,2);console.log('PASS branding/rounded alpha, checkbox, copy success/failure toast, auto-dismiss, confirmation/cancel, prompt, custom alert; profile time/sort unchanged:',JSON.stringify(report));
 } finally {
  const exit=child.exitCode===null?once(child,'exit'):Promise.resolve();
  if(cdp){try{await cdp.send('Browser.close')}catch{}cdp.close()}else child.kill();
  await exit;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  for(let n=0;;n++){try{fs.rmSync(dir,{recursive:true,force:true});break}catch(error){if(n>=20)throw error;await new Promise(r=>setTimeout(r,100))}}
 }
})().catch(error=>{console.error(error);process.exitCode=1});
