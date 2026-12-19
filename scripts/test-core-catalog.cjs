const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCores, downloadError } = require('../coreCatalog');
const { fetchCoreCatalog, matchInstalledCore, prepareCoreDownloads } = require('../coreCatalog');
const entries = [
  { id: 'mac', platform: 'macos', coreVersion: '156.0.8078.79', downloadUrl: 'https://github.com/ungoogled-software/ungoogled-chromium/archive/refs/tags/156.0.8078.79-1.zip' },
  { id: 'win155', platform: 'windows', coreVersion: '155', downloadUrl: 'https://github.com/Hibbiki/chromium-win64/releases/download/v155.0.8059.80-r1697595/chrome.7z' },
  { id: 'win154', platform: 'windows', coreVersion: '154', downloadUrl: 'https://example.com/chrome.7z' },
];
for (const field of ['cores', 'data']) {
  test(`${field}: Windows hides Mac; Mac hides Windows and preserves API URL/version`, () => {
    const response = { success: true, [field]: entries };
    assert.deepEqual(normalizeCores(response, 'win32').map(c => c.id), ['win155', 'win154']);
    const [mac] = normalizeCores(response, 'darwin');
    assert.equal(mac.id, 'mac'); assert.equal(mac.version, '156.0.8078.79');
    assert.equal(mac.downloadUrl, entries[0].downloadUrl);
    assert.equal(mac.platform, 'macos'); assert.equal(mac.canInstall, false);
    assert.match(mac.downloadError, /mã nguồn/);
  });
}
test('empty, failed or foreign-platform API never falls back to another source', () => {
  for (const value of [null, { cores: [] }, { success: false, cores: entries }, { cores: [entries[0]] }]) {
    assert.deepEqual(normalizeCores(value, 'win32'), []);
  }
  assert.equal(normalizeCores({ cores: [{ coreVersion: '155', downloadUrl: 'https://example.com/chrome.7z' }] }, 'darwin').length, 0);
});
test('same version on two OSes stays separate; architecture and download guards apply', () => {
  const list = ['windows', 'macos'].map(platform => ({ platform, version: '156', downloadUrl: 'https://example.com/core.zip' }));
  assert.equal(normalizeCores(list, 'win32')[0].platform, 'windows');
  assert.equal(normalizeCores(list, 'darwin')[0].platform, 'macos');
  assert.equal(normalizeCores([{ ...list[1], arch: 'arm64' }], 'darwin', 'x64').length, 0);
  assert.match(downloadError('https://example.com/chrome.dmg', 'windows'), /macOS/);
  assert.match(downloadError(entries[1].downloadUrl, 'macos'), /Windows/);
});

test('raw Core 158 wins over a stale converted 153 entry and conflicting labels', () => {
  const raw = { id: 'raw-158', coreVersion: '158', platform: 'windows', name: 'ChromiumCore_v153', majorVersion: '153', description: 'Core 158', downloadUrl: 'https://example.com/158.7z' };
  const [core] = normalizeCores({ data: [raw], cores: [{ ...raw, coreVersion: '153' }] }, 'win32');
  assert.equal(core.name, 'ChromiumCore_v158'); assert.equal(core.majorVersion, '158'); assert.equal(core.version, '158'); assert.equal(core.id, raw.id); assert.equal(core.downloadUrl, raw.downloadUrl);
  assert.equal(matchInstalledCore(core, [{ name: 'ChromiumCore_v158', version: '153.0.8010.53', majorVersion: '153' }]), undefined);
  assert.equal(matchInstalledCore(core, [{ name: 'ChromiumCore_v153', version: '153.0.8010.53' }]), undefined);
  const installed = { name: 'ChromiumCore_v158', version: '158.0.8127.89', path: '/fixture/chrome' };
  assert.equal(matchInstalledCore(core, [installed]), installed);
  assert.deepEqual(normalizeCores({ data: [], cores: [raw] }, 'win32'), []);
});

test('versions sort numerically newest first, independent of API order or installed state', () => {
  const versions = ['99', '158.0.9.1', '157', '158.0.10.1', '100', '153'];
  const cores = normalizeCores(versions.map(coreVersion => ({ coreVersion, platform: 'windows', downloadUrl: 'https://example.com/core.7z' })), 'win32');
  assert.deepEqual(cores.map(core => core.version), ['158.0.10.1', '158.0.9.1', '157', '153', '100', '99']);
  assert.equal(matchInstalledCore(cores[0], [{ version: '158.0.9.1' }]), undefined);
});

test('catalog requests all pages with limit=1000 and fresh responses, then normalizes the complete data', async () => {
  const calls = [];
  const payloads = [
    { success: true, data: [{ coreVersion: '157', platform: 'windows' }], pagination: { page: 1, pageSize: 1, totalPages: 2 } },
    { success: true, data: [{ coreVersion: '158', platform: 'windows' }], pagination: { page: 2, pageSize: 1, totalPages: 2 } }
  ];
  const result = await fetchCoreCatalog(undefined, async (url, options) => { calls.push({ url: new URL(url), options }); return { ok: true, json: async () => payloads[calls.length - 1] }; });
  assert.equal(calls.length, 2); assert.equal(calls[0].url.searchParams.get('limit'), '1000'); assert.equal(calls[1].url.searchParams.get('page'), '2'); assert.equal(calls[0].options.cache, 'no-store');
  assert.deepEqual(normalizeCores(result, 'win32').map(core => core.version), ['158', '157']);
  await assert.rejects(fetchCoreCatalog(undefined, async () => ({ ok: false, status: 503 })), /503/);
});

test('update manager renders Core 158 first with a download button and keeps installed 153 separate', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../src/components/Modals.js'), 'utf8').replace(/^import .*$/gm, '').replace('export class ModalsComponent', 'class ModalsComponent');
  const context = { window: { api: {} }, getBrowserIconHtml: () => '' }; vm.createContext(context); vm.runInContext(source + ';globalThis.Modals=ModalsComponent;', context);
  const list = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const modal = Object.create(context.Modals.prototype); modal.container = { querySelector: () => list };
  const locals = [{ name: 'ChromiumCore_v153', version: '153.0.8010.53' }];
  const cores = normalizeCores({ data: [
    { coreVersion: '153', platform: 'windows', downloadUrl: 'https://example.com/153.7z' },
    { coreVersion: '158', platform: 'windows', downloadUrl: 'https://example.com/158.7z', description: 'Core 158' }
  ] }, 'win32').map(core => { const installed = matchInstalledCore(core, locals); return { ...core, isInstalled: !!installed, installedVersion: installed?.version }; });
  modal.renderUpdateItems({ cores, installedAppVersion: '1.0.83' });
  assert.ok(list.innerHTML.indexOf('ChromiumCore_v158') < list.innerHTML.indexOf('ChromiumCore_v153'));
  const first = list.innerHTML.slice(list.innerHTML.indexOf('data-core-id='), list.innerHTML.lastIndexOf('data-core-id='));
  assert.match(first, /data-action="download"/); assert.doesNotMatch(first, /153\.0\.8010\.53/);
  assert.match(list.innerHTML, /153\.0\.8010\.53/);
});

test('generic official Mac snapshots choose the native artifact of the same API revision', async () => {
  const intel = 'https://storage.googleapis.com/chromium-browser-snapshots/Mac/1737421/chrome-mac.zip';
  const arm = intel.replace('/Mac/', '/Mac_Arm/');
  const response = { data: [{ id: 'mac-156', platform: 'macos', coreVersion: '156.0.8078.79', downloadUrl: intel }] };
  const requests = [];
  const [core] = await prepareCoreDownloads(response, 'darwin', 'arm64', async (url, options) => {
    requests.push({ url, method: options.method }); return { ok: true, headers: new Map([['content-length', '184255267']]) };
  });
  assert.deepEqual(requests, [{ url: arm, method: 'HEAD' }]); assert.equal(core.canInstall, true);
  assert.equal(core.downloadUrl, arm); assert.equal(core.apiDownloadUrl, intel); assert.equal(core.arch, 'arm64'); assert.equal(core.version, '156.0.8078.79'); assert.equal(core.downloadSizeBytes, 184255267);
  assert.equal(normalizeCores(response, 'darwin', 'x64')[0].downloadUrl, intel);
  assert.equal(matchInstalledCore(core, [{ version: core.version, arch: 'x64' }]), undefined);
  const native = { ...response.data[0], id: 'native-arm', downloadUrl: arm, arch: 'arm64' };
  assert.equal(normalizeCores({ data: [...response.data, native] }, 'darwin', 'arm64')[0].id, 'native-arm');
});

test('missing architecture variants fail clearly without changing server revision or source', async () => {
  const url = 'https://storage.googleapis.com/chromium-browser-snapshots/Mac/1737421/chrome-mac.zip';
  const item = { platform: 'macos', version: '156', downloadUrl: url };
  const [missing] = await prepareCoreDownloads([item], 'darwin', 'arm64', async () => ({ ok: false, status: 404 }));
  assert.equal(missing.canInstall, false); assert.match(missing.downloadError, /404/);
  assert.deepEqual(normalizeCores([{ ...item, arch: 'x64' }], 'darwin', 'arm64'), []);
  const pinned = normalizeCores([{ ...item, sha256: 'pinned-intel-hash' }], 'darwin', 'arm64')[0];
  assert.equal(pinned.downloadUrl, url); assert.equal(pinned.canInstall, false);
  const other = normalizeCores([{ ...item, downloadUrl: 'https://example.com/chromium-browser-snapshots/Mac/1737421/chrome-mac.zip' }], 'darwin', 'arm64')[0];
  assert.equal(other.downloadUrl.startsWith('https://example.com/'), true); assert.equal(other.architectureResolved, undefined);
});
