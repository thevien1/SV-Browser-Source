const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{EventEmitter}=require('node:events');
const {launchAutomateEditor}=require('../automateLauncher');
test('source Editor uses Electron directly instead of opening a BAT/console; clears Node mode',async()=>{
 const dir=path.resolve('fixture editor & unicode'),runtime=path.join(dir,'node_modules','electron','dist','electron.exe');let call;
 const result=await launchAutomateEditor({installed:true,type:'bat',path:dir,executable:path.join(dir,'Chay_Phan_Mem.bat')},{env:{ELECTRON_RUN_AS_NODE:'1',KEEP:'yes'},existsSync:p=>p===runtime,spawn:(exe,args,options)=>{call={exe,args,options};const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child;}});
 assert.equal(result.success,true);assert.equal(call.exe,runtime);assert.deepEqual(call.args,['.']);assert.equal(call.options.cwd,dir);assert.equal(call.options.shell,false);assert.equal(call.options.windowsHide,true);assert.equal(call.options.env.ELECTRON_RUN_AS_NODE,undefined);assert.equal(call.options.env.KEEP,'yes');
});
test('a failed Editor spawn is reported as failure instead of showing a success toast',async()=>{
 const result=await launchAutomateEditor({installed:true,type:'exe',path:'fixture',executable:'editor.exe'},{existsSync:()=>true,spawn:()=>{const c=new EventEmitter();queueMicrotask(()=>c.emit('error',Error('ENOENT fixture')));return c;}});
 assert.equal(result.success,false);assert.match(result.error,/ENOENT/);
 assert.equal((await launchAutomateEditor({installed:false})).success,false);
});
