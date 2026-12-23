const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');

(async () => {
  assert.equal(process.platform, 'darwin');
  const version = require('../package.json').version;
  const binary = path.resolve('dist-mac', process.arch, process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'SV Browser.app', 'Contents', 'MacOS', 'SV Browser');
  const icon = await fs.readFile(path.resolve('assets/icon.icns'));
  assert.equal(icon.subarray(0, 4).toString(), 'icns');
  const { execFileSync } = require('node:child_process');
  const plist = path.resolve(path.dirname(binary), '..', 'Info.plist');
  const iconName = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIconFile', plist], { encoding: 'utf8' }).trim();
  const packagedIcon = await fs.readFile(path.resolve(path.dirname(binary), '..', 'Resources', iconName.endsWith('.icns') ? iconName : iconName + '.icns'));
  assert.deepEqual(packagedIcon, icon, 'Packaged Mac app must use the supplied SV icon');
  const asar = require('@electron/asar');
  const packagedBrand = asar.extractFile(path.resolve(path.dirname(binary), '..', 'Resources', 'app.asar'), 'src/assets/brand.png');
  assert.deepEqual(packagedBrand, await fs.readFile('assets/icon.png'), 'Renderer branding must be bundled inside app.asar');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'sv-app-smoke-'));
  const child = spawn(binary, ['--remote-debugging-port=59222', `--user-data-dir=${temp}`], { stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = '';
  child.stderr.on('data', chunk => { errors += chunk.toString(); });
  child.on('error', error => { errors += error.message; });
  try {
    let renderer;
    for (let n = 0; n < 60; n++) {
      if (child.exitCode !== null || child.signalCode !== null) throw Error(`App exited: ${errors}`);
      try {
        const pages = await (await fetch('http://127.0.0.1:59222/json/list')).json();
        renderer = pages.find(p => p.type === 'page' && p.url.includes('index.html'));
        if (renderer) break;
      } catch {}
      await new Promise(r => setTimeout(r, 500));
    }
    assert.ok(renderer, `App renderer did not start: ${errors}`);
    const ws = new WebSocket(renderer.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    try {
      let found = false;
      for (let n = 0; n < 30; n++) {
        const reply = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Renderer did not respond')), 5000);
          ws.addEventListener('message', e => { clearTimeout(timer); resolve(JSON.parse(e.data)); }, { once: true });
        });
        ws.send(JSON.stringify({ id: n + 1, method: 'Runtime.evaluate', params: { expression: `Boolean(window.api && document.getElementById('profiles-tbody') && document.getElementById('titlebar-app-ver-text')?.textContent.includes('${version}'))`, returnByValue: true } }));
        const result = await reply;
        if (result.result?.result?.value === true) { found = true; break; }
        await new Promise(r => setTimeout(r, 500));
      }
      assert.ok(found, `Packaged UI or preload failed: ${errors}`);
      const brandReply = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Brand image check timeout')), 10000);
        ws.addEventListener('message', event => { clearTimeout(timer); resolve(JSON.parse(event.data)); }, { once: true });
      });
      ws.send(JSON.stringify({ id: 999, method: 'Runtime.evaluate', params: {
        expression: "(async()=>{const img=document.querySelector('.brand-icon');if(!img)return false;await img.decode();return img.naturalWidth===1024&&img.currentSrc.includes('/src/assets/brand.png')&&parseFloat(getComputedStyle(img).borderRadius)>=8})()",
        awaitPromise:true, returnByValue:true
      } }));
      assert.equal((await brandReply).result?.result?.value, true, 'Mac sidebar logo must load and have rounded corners');
      console.log('PASS: packaged Mac sidebar logo decodes from renderer assets with rounded corners.');
      const historyReply = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('History IPC timeout')), 5000);
        ws.addEventListener('message', event => { clearTimeout(timer); resolve(JSON.parse(event.data)); }, { once: true });
      });
      ws.send(JSON.stringify({ id: 1000, method: 'Runtime.evaluate', params: {
        expression: "(async()=>{const h=await window.api.getProfileHistory({});const root=document.documentElement;const wasDark=root.classList.contains('dark');root.classList.add('dark');const darkOK=getComputedStyle(document.body).backgroundColor==='rgb(11, 17, 32)';if(!wasDark)root.classList.remove('dark');return darkOK&&Array.isArray(h.rows)&&typeof h.summary.total==='number'&&!document.querySelector('[data-tab=plugins],[data-tab=appstore],[data-tab=proxy]')&&document.querySelectorAll('.nav-icon').length>=8})()",
        awaitPromise: true, returnByValue: true
      } }));
      assert.equal((await historyReply).result?.result?.value, true, 'History IPC or refreshed navigation failed');
      console.log(`PASS: packaged macOS ${process.arch} app opens, preload bridge works, profile table and version render.`);
    } finally { ws.close(); }
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 1500));
    await fs.rm(temp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
