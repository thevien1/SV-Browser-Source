const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process'),{once}=require('node:events');
const {CDP}=require('../profileRuntime'),Store=require('../profileStore');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sv-export-login-'));let active;
 const server=http.createServer((req,res)=>{
  if(req.url==='/me'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({authenticated:/(?:^|; )sid=fixture-session(?:;|$)/.test(req.headers.cookie||'')}));return;}
  const login=req.url==='/login';if(login)res.setHeader('Set-Cookie','sid=fixture-session; HttpOnly; Path=/; SameSite=Lax; Max-Age=86400');
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><script>(async()=>{try{const login='+login+';if(login)localStorage.setItem("fixture-login","kept");const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("session-fixture",1);r.onupgradeneeded=()=>r.result.createObjectStore("session");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});if(login)await new Promise((resolve,reject)=>{const t=db.transaction("session","readwrite");t.objectStore("session").put("kept","auth");t.oncomplete=resolve;t.onerror=()=>reject(t.error)});const idb=await new Promise(resolve=>{const r=db.transaction("session").objectStore("session").get("auth");r.onsuccess=()=>resolve(r.result)});db.close();window.__report={local:localStorage.getItem("fixture-login"),indexed:idb,cookie:(await(await fetch("/me")).json()).authenticated};}catch(e){window.__report={error:e.message}}})()</script>');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const exe=process.env.SV_CHROME_TEST_EXE||(process.platform==='win32'?path.join(process.env.APPDATA,'sv-browser','SVBrowserData','drivers','ChromiumCore_v157','Chrome-bin','chrome.exe'):require('../macBrowser').detectBrowsers().chrome);
 async function start(dir,route){
  const child=spawn(exe,['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+dir,base+route],{stdio:['ignore','ignore','pipe'],windowsHide:true});
  let stderr='';const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Chrome startup timeout '+stderr)),20000);child.once('error',reject);child.stderr.on('data',b=>{stderr+=b;const m=stderr.match(/DevTools listening on (ws:[^\s]+)/);if(m){clearTimeout(timer);resolve(m[1]);}})});
  const cdp=await CDP.connect(url);active={child,cdp};let report;
  for(let n=0;n<100;n++){
   const p=(await cdp.send('Target.getTargets')).targetInfos.find(t=>t.type==='page'&&t.url.startsWith(base));
   if(p){const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:p.targetId,flatten:true});report=(await cdp.send('Runtime.evaluate',{expression:'window.__report',returnByValue:true},sessionId)).result.value;await cdp.send('Target.detachFromTarget',{sessionId});if(report)break;}
   await sleep(100);
  }
  assert.deepEqual(report,{local:'kept',indexed:'kept',cookie:true});
 }
 async function close(){if(!active)return;const {child,cdp}=active;const exit=child.exitCode===null?once(child,'exit'):Promise.resolve();try{await cdp.send('Browser.close')}catch{}cdp.close();await exit;active=null;await sleep(500);}
 try{
  const source=path.join(root,'original');await start(source,'/login');await close();
  const store=Object.create(Store.prototype);Object.assign(store,{settings:{},localStorageDefault:root,profiles:[{id:'fixture',name:'Logged in fixture',profilePath:source}],getDpapiHelperPath:()=>''});
  const result=await store.exportProfiles(['fixture'],path.join(root,'output'),'zip');assert.equal(result.success,true,JSON.stringify(result));
  const unpacked=path.join(root,'restored');fs.mkdirSync(unpacked);
  if(process.platform==='win32')execFileSync(path.resolve('tools/7za.exe'),['x',result.filePath,'-o'+unpacked,'-y'],{stdio:'ignore'});
  else execFileSync('/usr/bin/ditto',['-x','-k',result.filePath,unpacked]);
  const record=JSON.parse(fs.readFileSync(path.join(unpacked,'profiles_export.json'),'utf8'))[0];
  await start(path.join(unpacked,record.exportFolder),'/check');await close();
  console.log('PASS real browser fixture: HttpOnly login cookie, Local Storage and IndexedDB survive ZIP export/extraction into another directory on the same machine. No Gmail account was used.');
 }finally{if(active){try{await close()}catch{active.child.kill()}}server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true,maxRetries:20,retryDelay:100});}
})().catch(e=>{console.error(e);process.exitCode=1});
