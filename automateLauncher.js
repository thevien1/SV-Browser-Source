const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
async function launchAutomateEditor(info, options = {}) {
  if (!info?.installed) return { success: false, error: 'Chưa cài đặt SV Browser Automate Editor' };
  const exists = options.existsSync || fs.existsSync;
  const runtime = path.join(info.path, 'node_modules', 'electron', 'dist', 'electron.exe');
  let executable, args = [];
  if (info.type === 'exe' && info.executable && exists(info.executable)) executable = info.executable;
  else if (exists(runtime)) { executable = runtime; args = ['.']; }
  else if (info.type === 'bat' && options.openPath) {
    try { const error = await options.openPath(info.executable); return error ? { success: false, error } : { success: true, path: info.path, executable: info.executable }; }
    catch (error) { return { success: false, error: error.message }; }
  } else return { success: false, error: 'Không tìm thấy chương trình Editor hoặc Electron runtime. Vui lòng cài lại Editor.' };
  const env = { ...(options.env || process.env) };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise(resolve => {
    try {
      const child = (options.spawn || spawn)(executable, args, { cwd: path.dirname(executable) === path.dirname(runtime) ? info.path : path.dirname(executable), detached: true, windowsHide: true, stdio: 'ignore', shell: false, env });
      child.once('error', error => resolve({ success: false, error: error.message }));
      child.once('spawn', () => { child.unref(); resolve({ success: true, path: info.path, executable }); });
    } catch (error) { resolve({ success: false, error: error.message }); }
  });
}
module.exports = { launchAutomateEditor };
