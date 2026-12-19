const CORE_API = 'https://api.svbrowser.site/api/v1/updates/cores?page=1&limit=1000';
function compareCoreVersions(a, b) {
  const first = String(a || '').split('.').map(Number), second = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(first.length, second.length); i++) {
    const difference = (first[i] || 0) - (second[i] || 0);
    if (difference) return difference;
  }
  return 0;
}
async function fetchCoreCatalog(url = CORE_API, request = fetch) {
  const target = new URL(url);
  target.searchParams.set('page', '1');
  target.searchParams.set('limit', '1000');
  let combined, field;
  for (let page = 1; page <= 100; page++) {
    target.searchParams.set('page', String(page));
    const response = await request(target.href, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw Error(`Không tải được catalog core: HTTP ${response.status}`);
    const payload = await response.json();
    if (payload?.success === false) throw Error('Server từ chối danh sách core');
    const source = Array.isArray(payload?.data) ? 'data' : Array.isArray(payload?.cores) ? 'cores' : '';
    if (!source) {
      if (page === 1 && Array.isArray(payload)) return payload;
      throw Error('Danh sách core không đúng định dạng');
    }
    if (!combined) { field = source; combined = { ...payload, [field]: [] }; }
    if (source !== field) throw Error('Định dạng catalog thay đổi giữa các trang');
    combined[field].push(...payload[source]);
    const totalPages = Number(payload.pagination?.totalPages || 1);
    if (page >= totalPages) return combined;
  }
  throw Error('Danh sách core vượt giới hạn phân trang');
}
function platformName(value) {
  return ({ win32: 'windows', win64: 'windows', windows: 'windows', darwin: 'macos', mac: 'macos', macos: 'macos' })[String(value || '').toLowerCase()] || '';
}
function downloadError(url, platform) {
  if (!url) return 'Chưa có link tải core trên server.';
  let parsed;
  try { parsed = new URL(url); } catch { return 'Link tải core không hợp lệ.'; }
  if (parsed.protocol !== 'https:') return 'Link tải core phải dùng HTTPS.';
  if (/\/archive\/(refs\/tags\/|refs\/heads\/|v?\d)/i.test(parsed.pathname) || parsed.hostname === 'codeload.github.com') {
    return 'Link này là mã nguồn, không phải trình duyệt đã build. Hãy cập nhật downloadUrl trên server thành file .zip/.dmg chứa Chromium.app cho macOS hoặc core Windows đã build.';
  }
  if (platform === 'macos' && (/\.(exe|7z)$/i.test(parsed.pathname) || /chromium-win|\/win64\//i.test(parsed.pathname))) return 'Đây là core Windows, không chạy trên macOS.';
  if (platform === 'windows' && (/\.dmg$/i.test(parsed.pathname) || /(?:macos|mac-arm64|mac-x64)/i.test(parsed.pathname))) return 'Đây là core macOS, không chạy trên Windows.';
  return '';
}
function normalizeCores(response, host = process.platform, arch = process.arch) {
  const platform = platformName(host);
  if (!platform || response?.success === false) return [];
  const list = Array.isArray(response?.data) ? response.data : Array.isArray(response?.cores) ? response.cores : Array.isArray(response) ? response : [];
  const unique = new Map();
  for (const item of list) {
    // Legacy API entries without a platform were Windows-only.
    const itemPlatform = item.platform ? platformName(item.platform) : 'windows';
    if (itemPlatform !== platform) continue;
    const itemArch = String(item.arch || item.architecture || '').toLowerCase().replace('aarch64', 'arm64').replace('amd64', 'x64');
    if (itemArch && itemArch !== 'universal' && itemArch !== arch) continue;
    const version = String(item.coreVersion || item.version || item.majorVersion || '').trim().replace(/^v/i, '');
    if (!/^\d+(?:\.\d+)*$/.test(version)) continue;
    const major = version.split('.')[0];
    const type = item.type || (/firefox/i.test(item.name || '') ? 'firefox' : 'chromium');
    const name = type === 'chromium' ? `ChromiumCore_v${major}` : item.name || `FirefoxCore_v${major}`;
    const core = { ...item, id: item.id || `${name}_${platform}`, name, platform, version, majorVersion: major,
      coreVersion: version, type, downloadUrl: item.downloadUrl || '' };
    core.downloadError = downloadError(core.downloadUrl, platform);
    if (platform === 'macos') {
      let snapshotArch = '';
      try {
        const url = new URL(core.downloadUrl);
        const snapshot = url.hostname === 'storage.googleapis.com' && url.pathname.match(/^\/chromium-browser-snapshots\/(Mac|Mac_Arm)\/(\d+)\/chrome-mac\.zip$/);
        if (snapshot) {
          snapshotArch = snapshot[1] === 'Mac' ? 'x64' : 'arm64';
          // A generic macOS API entry can select the CPU-specific artifact of the
          // exact same official snapshot. Explicit architecture/hash pins win.
          if (snapshotArch !== arch && ['arm64', 'x64'].includes(arch) && !itemArch && !url.search
            && !item.sha256 && !item.sha512 && !item.digest && !item.checksum) {
            core.apiDownloadUrl = core.downloadUrl;
            url.pathname = `/chromium-browser-snapshots/${arch === 'arm64' ? 'Mac_Arm' : 'Mac'}/${snapshot[2]}/chrome-mac.zip`;
            core.downloadUrl = url.href;
            core.architectureResolved = true;
            snapshotArch = arch;
          }
        }
      } catch {}
      if (snapshotArch) {
        core.arch = snapshotArch;
        if (snapshotArch !== arch) core.downloadError = `Core này dành cho Mac ${snapshotArch === 'x64' ? 'Intel' : 'Apple Silicon'}, không đúng kiến trúc máy (${arch}). Hãy bổ sung link đúng kiến trúc trên server.`;
      }
    }
    core.canInstall = !core.downloadError;
    const key = `${platform}:${name.toLowerCase()}:${version}:${core.arch || itemArch}`;
    if (!unique.has(key) || (unique.get(key).architectureResolved && !core.architectureResolved)) unique.set(key, core);
  }
  return [...unique.values()].sort((a, b) => compareCoreVersions(b.version, a.version)
    || (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
    || String(a.id).localeCompare(String(b.id)));
}
async function prepareCoreDownloads(response, host = process.platform, arch = process.arch, request = fetch) {
  const cores = normalizeCores(response, host, arch);
  await Promise.all(cores.map(async core => {
    if (!core.architectureResolved || !core.canInstall) return;
    try {
      const res = await request(core.downloadUrl, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw Error(`HTTP ${res.status}`);
      const bytes = Number(res.headers?.get('content-length'));
      if (bytes > 0) core.downloadSizeBytes = bytes;
    } catch (error) {
      core.canInstall = false;
      core.downloadError = `Chưa tải được core ${arch === 'arm64' ? 'Apple Silicon (ARM64)' : 'Intel (x64)'} cùng revision: ${error.message}. Hãy kiểm tra hoặc bổ sung link đúng kiến trúc trên server.`;
    }
  }));
  return cores;
}
function matchInstalledCore(core, localCores) {
  return localCores.find(local => {
    if (local.platform && platformName(local.platform) !== core.platform) return false;
    if (local.arch && core.arch && local.arch !== 'universal' && local.arch !== core.arch) return false;
    const localType = local.type || (/firefox/i.test(local.name || '') ? 'firefox' : 'chromium');
    if (localType !== core.type) return false;
    const version = String(local.version || local.majorVersion || '').replace(/^v/i, '');
    if (!/^\d+(?:\.\d+)*$/.test(version) || version.split('.')[0] !== core.majorVersion) return false;
    return !core.version.includes('.') || compareCoreVersions(version, core.version) === 0;
  });
}
module.exports = { CORE_API, platformName, normalizeCores, downloadError, compareCoreVersions, fetchCoreCatalog, matchInstalledCore, prepareCoreDownloads };
