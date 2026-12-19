const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

test('old Chromium icon markers refresh; unchanged icons skip; failed patches retry', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-driver-icon-'));
  try {
    const tools = path.join(root, 'tools');
    const bin = path.join(root, 'drivers', 'ChromiumCore_v158', 'Chrome-bin');
    fs.mkdirSync(tools, { recursive: true });
    fs.mkdirSync(bin, { recursive: true });
    const master = path.join(tools, 'logo.ico');
    const local = path.join(bin, 'logo.ico');
    const marker = path.join(bin, '.icon_patched');
    fs.writeFileSync(master, 'new logo');
    fs.writeFileSync(local, 'old logo');
    fs.writeFileSync(marker, '2026-01-01T00:00:00Z');
    fs.writeFileSync(path.join(tools, 'rcedit-x64.exe'), 'fixture');
    fs.writeFileSync(path.join(bin, 'chrome.exe'), 'fixture');
    let calls = 0, status = 0;
    const context = { module: { exports: {} }, process: { platform: 'win32' },
      console: { log() {}, warn() {}, error() {} },
      require(name) {
        return name === 'child_process' ? { spawnSync() { calls++; return { status }; } } : require(name);
      } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'driverIconManager.js'), 'utf8'), context);
    const manager = new context.module.exports(root);
    manager.syncAllDriverIcons();
    assert.equal(calls, 1);
    assert.equal(fs.readFileSync(local, 'utf8'), 'new logo');
    const digest = crypto.createHash('sha256').update('new logo').digest('hex');
    assert.equal(fs.readFileSync(marker, 'utf8'), digest);
    manager.syncAllDriverIcons();
    assert.equal(calls, 1);
    fs.writeFileSync(master, 'next logo');
    status = 1;
    manager.syncAllDriverIcons();
    assert.equal(calls, 2);
    assert.equal(fs.readFileSync(marker, 'utf8'), digest);
    status = 0;
    manager.syncAllDriverIcons();
    assert.equal(calls, 3);
    assert.equal(fs.readFileSync(local, 'utf8'), 'next logo');
    assert.notEqual(fs.readFileSync(marker, 'utf8'), digest);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
