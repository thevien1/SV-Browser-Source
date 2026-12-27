const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { fork, spawn } = require('child_process');
const abortError = () => Object.assign(Error('Đã hủy export.'), { code: 'EXPORT_CANCELLED' });
const within = (root, candidate) => { const relative = path.relative(root, candidate); return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)); };
async function canonical(location) {
  let current = path.resolve(location), tail = [];
  for (;;) {
    try { return path.resolve(await fsp.realpath(current), ...tail); }
    catch (e) { if (e.code !== 'ENOENT') throw e; const parent = path.dirname(current); if (parent === current) throw e; tail.unshift(path.basename(current)); current = parent; }
  }
}
async function startExport(snapshot, onProgress, signal) {
  let temp, child, partial, cancelTimer;
  const cancelled = () => signal?.aborted;
  try {
    const output = await canonical(snapshot.targetDir);
    for (const p of snapshot.profiles) if (within(await canonical(p.source), output)) throw Error('Chọn thư mục export nằm bên ngoài các profile nguồn để tránh sao chép lặp.');
    if (cancelled()) throw abortError();
    await fsp.mkdir(output, { recursive: true });
    const name = 'SVBrowser_Profiles_' + new Date().toISOString().replace(/[:.]/g, '-') + '_' + crypto.randomUUID().slice(0, 8);
    const destination = path.join(output, name + (snapshot.format === 'zip' ? '.zip' : ''));
    partial = snapshot.format === 'zip' ? destination.slice(0, -4) + '.partial.zip' : destination + '.partial';
    temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sv-export-'));
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    const result = await new Promise((resolve, reject) => {
      let finished = false;
      const finish = (error, value) => { if (finished) return; finished = true; clearTimeout(cancelTimer); signal?.removeEventListener('abort', cancel); error ? reject(error) : resolve(value); };
      const cancel = () => { if (child?.connected) child.send({ type: 'cancel' }); cancelTimer = setTimeout(() => child?.kill(), 2000); cancelTimer.unref?.(); };
      child = fork(__filename, [], { execPath: process.execPath, execArgv: [], env, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
      signal?.addEventListener('abort', cancel, { once: true });
      child.on('message', message => {
        if (message.type === 'progress') { try { onProgress?.(message.progress); } catch {} }
        if (message.type === 'result') finish(null, message.result);
      });
      child.once('error', e => finish(e));
      child.once('exit', code => { if (!finished) finish(cancelled() ? abortError() : Error('Tiến trình export kết thúc bất thường (' + code + ').')); });
      child.once('spawn', () => { if (cancelled()) cancel(); else child.send({ type: 'start', snapshot, temp, partial, destination }); });
    });
    return result;
  } catch (error) {
    return { success: false, cancelled: cancelled() || error.code === 'EXPORT_CANCELLED', message: error.message };
  } finally {
    clearTimeout(cancelTimer);
    if (temp) await fsp.rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
    if (partial) await fsp.rm(partial, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
  }
}
async function perform(job, control) {
  const { snapshot, temp, partial, destination } = job;
  const store = Object.create(require('./profileStore').prototype);
  store.getDpapiHelperPath = () => snapshot.helperPath;
  const stage = snapshot.format === 'zip' ? path.join(temp, 'profiles') : partial;
  await fsp.mkdir(stage, { recursive: true });
  let count = 0, copiedBytes = 0, totalBytes = 0, percent = 0;
  const total = snapshot.profiles.length, started = Date.now();
  const check = () => { if (control.cancelled) throw abortError(); };
  const report = (pct, status, name = '') => { percent = Math.max(percent, Math.min(100, Math.round(pct))); process.send?.({ type: 'progress', progress: { current: count, total, percent, name, status, copiedBytes, totalBytes, elapsedMs: Date.now() - started } }); };
  const metadata = [], used = new Set(), files = [];
  for (const item of snapshot.profiles) {
    check();
    let name = String(item.profile.name || item.profile.id).normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').trim();
    if (!name || ['.', '..'].includes(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = 'Profile_' + item.profile.id;
    const base = name; let suffix = 1; while (used.has(name.toLowerCase())) name = base + '_' + (++suffix); used.add(name.toLowerCase());
    const dest = path.join(stage, name);
    const walk = async (src, dst) => {
      check(); await fsp.mkdir(dst, { recursive: true });
      for (const entry of await fsp.readdir(src, { withFileTypes: true })) {
        const a = path.join(src, entry.name), b = path.join(dst, entry.name);
        if (entry.isDirectory()) await walk(a, b);
        else { const stat = await fsp.lstat(a); files.push({ src: a, dst: b, size: stat.isFile() ? stat.size : 0 }); totalBytes += stat.isFile() ? stat.size : 0; }
      }
    };
    report(0, 'Đang thống kê dữ liệu profile...', item.profile.name);
    await walk(item.source, dest);
    metadata.push({ ...item.profile, exportFolder: name });
  }
  let next = 0, lastReport = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < files.length) {
      check(); const file = files[next++];
      await fsp.cp(file.src, file.dst, { dereference: false, preserveTimestamps: true, mode: fs.constants.COPYFILE_FICLONE });
      copiedBytes += file.size;
      if (Date.now() - lastReport > 120) { lastReport = Date.now(); report(70 * copiedBytes / Math.max(1, totalBytes), 'Đang sao chép đầy đủ dữ liệu: ' + (copiedBytes / 1048576).toFixed(1) + '/' + (totalBytes / 1048576).toFixed(1) + ' MB'); }
    }
  }));
  for (const profile of metadata) { check(); const dest = path.join(stage, profile.exportFolder); if (!fs.existsSync(path.join(dest, 'profile_info.txt'))) store.writeProfileInfoTxt(profile, dest); if (!fs.existsSync(path.join(dest, 'profile_info.json'))) await fsp.writeFile(path.join(dest, 'profile_info.json'), JSON.stringify(profile, null, 2)); count++; }
  await fsp.writeFile(path.join(stage, 'profiles_export.json'), JSON.stringify(metadata, null, 2));
  check(); report(75, 'Đang hoàn tất dữ liệu phiên đăng nhập...');
  if (process.platform === 'win32' && snapshot.helperPath && fs.existsSync(snapshot.helperPath)) {
    // Preserve the existing session-preparation helper; only its process invocation is asynchronous.
    await new Promise(resolve => {
      const helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', snapshot.helperPath, '-Action', 'batch-export', '-TargetDir', stage], { windowsHide: true, stdio: 'ignore' });
      control.helper = helper; helper.once('error', () => { control.helper = null; resolve(); }); helper.once('close', () => { control.helper = null; resolve(); });
    });
  }
  await new Promise(resolve => setImmediate(resolve)); check();
  if (snapshot.format === 'zip') {
    report(80, 'Đang nén ZIP đầy đủ dữ liệu...');
    const seven = [path.join(snapshot.resourceBase, 'tools', '7za.exe'), path.join(snapshot.resourceBase, 'tools', '7z.exe')].find(p => fs.existsSync(p));
    let exe, args;
    if (process.platform === 'win32') {
      if (!seven) throw Error('Thiếu công cụ nén 7-Zip trong bộ cài.');
      exe = seven; args = ['a', '-tzip', '-mx=5', '-mmt=4', '-bsp1', '-bso0', partial, '.'];
    } else if (process.platform === 'darwin') { exe = '/usr/bin/ditto'; args = ['-c', '-k', '--sequesterRsrc', '--zlibCompressionLevel', '5', stage, partial]; }
    else { exe = 'zip'; args = ['-q', '-r', '-5', partial, '.']; }
    await new Promise((resolve, reject) => {
      const zip = spawn(exe, args, { cwd: stage, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); control.zip = zip;
      let errorText = '';
      zip.stdout.on('data', data => { const matches = String(data).matchAll(/(\d{1,3})%/g); for (const m of matches) report(80 + Math.min(100, Number(m[1])) * 0.19, 'Đang nén ZIP: ' + m[1] + '%'); });
      zip.stderr.on('data', data => { errorText = (errorText + data).slice(-2000); });
      const timer = setInterval(async () => { try { const size = (await fsp.stat(partial)).size; report(percent, 'Đang nén ZIP: đã ghi ' + (size / 1048576).toFixed(1) + ' MB'); } catch {} }, 500);
      zip.once('error', e => { clearInterval(timer); control.zip = null; reject(e); });
      zip.once('close', code => { clearInterval(timer); control.zip = null; control.cancelled ? reject(abortError()) : code === 0 ? resolve() : reject(Error('Nén ZIP thất bại (' + code + '): ' + errorText)); });
    });
  }
  check(); await fsp.rename(partial, destination); report(100, 'Hoàn thành export ' + count + ' profile.');
  return { success: true, count, filePath: destination, bytes: snapshot.format === 'zip' ? (await fsp.stat(destination)).size : totalBytes, elapsedMs: Date.now() - started, message: 'Đã export đầy đủ ' + count + ' profile vào: ' + destination };
}
module.exports = { startExport };
if (require.main === module && process.send) {
  const control = { cancelled: false, zip: null }; let busy = false;
  process.on('message', async message => {
    if (message.type === 'cancel') { control.cancelled = true; control.zip?.kill(); control.helper?.kill(); return; }
    if (message.type !== 'start' || busy) return; busy = true;
    let result;
    try { result = await perform(message, control); }
    catch (e) { result = { success: false, cancelled: e.code === 'EXPORT_CANCELLED', message: e.message }; }
    if (process.connected) process.send({ type: 'result', result }, () => process.exit(0));
    else {
      await fsp.rm(message.temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
      await fsp.rm(message.partial, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
      process.exit(0);
    }
  });
  process.once('disconnect', () => { control.cancelled = true; control.zip?.kill(); control.helper?.kill(); if (!busy) process.exit(0); });
}
