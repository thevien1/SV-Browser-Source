const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

(async () => {
  const archive = process.env.SV_APP_ASAR;
  assert.ok(archive, 'SV_APP_ASAR must identify the packaged app');
  const { startExport } = require(path.join(archive, 'profileExport.js'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-packaged-export-'));
  try {
    const source = path.join(root, 'source');
    const data = Buffer.from('fixture login storage — preserved verbatim');
    fs.mkdirSync(path.join(source, 'Default', 'Network'), { recursive: true });
    fs.writeFileSync(path.join(source, 'Default', 'Network', 'Cookies'), data);
    fs.writeFileSync(path.join(source, 'Local State'), data);
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    let result;
    try {
      result = await startExport({ profiles: [{ profile: { id: 'fixture', name: 'Packaged fixture' }, source }], targetDir: path.join(root, 'backup'), format: 'zip', helperPath: '', resourceBase: path.dirname(archive) });
    } finally { clearInterval(timer); }
    assert.equal(result.success, true, JSON.stringify(result));
    assert.ok(ticks > 2, 'Packaged main process remains responsive');
    const unpacked = path.join(root, 'unpacked');
    fs.mkdirSync(unpacked);
    if (process.platform === 'win32') execFileSync(path.join(path.dirname(archive), 'tools', '7za.exe'), ['x', result.filePath, '-o' + unpacked, '-y'], { stdio: 'ignore', windowsHide: true });
    else execFileSync('/usr/bin/ditto', ['-x', '-k', result.filePath, unpacked]);
    const record = JSON.parse(fs.readFileSync(path.join(unpacked, 'profiles_export.json'), 'utf8'))[0];
    assert.ok(fs.readFileSync(path.join(unpacked, record.exportFolder, 'Default', 'Network', 'Cookies')).equals(data));
    assert.ok(fs.readFileSync(path.join(unpacked, record.exportFolder, 'Local State')).equals(data));
    assert.ok(fs.readFileSync(path.join(source, 'Local State')).equals(data));
    console.log('PASS packaged ASAR export: isolated child, native ZIP tool, responsive event loop, full fixture storage preserved.');
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
