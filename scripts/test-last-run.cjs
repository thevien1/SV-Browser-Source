const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

function viewFixture() {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/ProfilesView.js'), 'utf8')
    .replace(/^import .*$/gm, '').replace('export class ProfilesViewComponent', 'class ProfilesViewComponent');
  const context = { Intl, console };
  vm.createContext(context);
  vm.runInContext(source + ';globalThis.View=ProfilesViewComponent;', context);
  const view = Object.create(context.View.prototype);
  view.filter = { sort: 'last_run_desc', search: '', group: '', tag: '', proxyStatus: '' };
  view.cleanupStatuses = new Map();
  view.renderTableRows = () => { view.rendered = view.getFilteredProfiles(); };
  return view;
}

test('successful app/API open events persist actual time independently of history; close does not replace it', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-last-run-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ProfileStore = require('../profileStore');
  const profileStore = Object.create(ProfileStore.prototype);
  Object.assign(profileStore, { profiles: [{ id: 'one', name: 'One', lastRun: 'Vừa xong' }],
    settings: {}, localStorageDefault: dir, profilesFilePath: path.join(dir, 'profiles.json') });
  const browserLauncher = new EventEmitter();
  const source = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
  const start = source.indexOf("browserLauncher.on('profile-opened', data => {");
  const end = source.indexOf("browserLauncher.on('profile-closed'", start);
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(source.slice(start, end), { browserLauncher, profileStore, activityStore: null, console });
  for (const [source, lastRunAt] of [['app', '2026-12-04T12:30:00.000Z'], ['api', '2026-12-05T06:20:30.000Z']]) {
    browserLauncher.emit('profile-opened', { profileId: 'one', lastRunAt, source });
    const saved = JSON.parse(fs.readFileSync(profileStore.profilesFilePath))[0];
    assert.equal(saved.lastRunAt, lastRunAt);
    assert.equal(saved.lastRun, lastRunAt);
  }
  const before = fs.readFileSync(profileStore.profilesFilePath, 'utf8');
  browserLauncher.emit('profile-closed', { profileId: 'one' });
  assert.equal(fs.readFileSync(profileStore.profilesFilePath, 'utf8'), before);
  const cloned = profileStore.cloneProfile('one');
  assert.equal(cloned.lastRunAt, null);
  assert.equal(cloned.lastRun, 'Chưa chạy');
});

test('last-open sorting uses dates, leaves unknown legacy times last and updates immediately on open', () => {
  const view = viewFixture();
  view.profiles = [
    { id: 'legacy', name: 'Legacy', lastRun: 'Vừa xong' },
    { id: 'older', name: 'Older', lastRunAt: '2026-12-04T23:59:59.000Z' },
    { id: 'never', name: 'Never', lastRun: 'Chưa chạy' },
    { id: 'newer', name: 'Newer', lastRun: '2026-12-05T00:00:01.000Z' }
  ];
  const ids = () => Array.from(view.getFilteredProfiles(), p => p.id);
  assert.deepEqual(ids(), ['newer', 'older', 'legacy', 'never']);
  view.filter.sort = 'last_run_asc';
  assert.deepEqual(ids(), ['older', 'newer', 'legacy', 'never']);
  view.filter.sort = 'last_run_desc';
  const time = '2026-12-05T13:20:30.000Z';
  view.updateProfileStatus('older', true, time);
  assert.equal(view.rendered[0].id, 'older');
  assert.equal(view.profiles[1].lastRunAt, time);
  const formatted = view.formatLastRun(view.profiles[1]);
  assert.match(formatted, /05\/12\/2026/);
  assert.match(formatted, /\d{2}:20:30/);
  view.updateProfileStatus('older', false);
  assert.equal(view.profiles[1].lastRunAt, time);
  view.updateProfileStatus('older', true); // A status-only notification is not a new open time.
  assert.equal(view.profiles[1].lastRunAt, time);
  assert.equal(view.formatLastRun(view.profiles[0]), 'Chưa ghi nhận thời gian');
  assert.equal(view.formatLastRun(view.profiles[2]), 'Chưa chạy');
  view.filter.group = 'Other';
  assert.equal(view.getFilteredProfiles().length, 0);
});
