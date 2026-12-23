const { compareVersions } = require('../macUpdates');
function assertReleaseVersion(version, releases) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !Array.isArray(releases)) throw Error('Invalid release version data');
  const versions = releases.filter(r => !r.draft && !r.prerelease).map(r => r.tag_name?.match(/^(?:mac-)?v?(\d+\.\d+\.\d+)$/)?.[1]).filter(Boolean);
  const latest = versions.sort((a, b) => compareVersions(b, a))[0];
  if (latest && compareVersions(version, latest) < 0) throw Error('Refusing version downgrade: ' + version + ' < published ' + latest);
  return latest;
}
module.exports = { assertReleaseVersion };
if (require.main === module) (async () => {
  const version = require('../package.json').version;
  const releases = [];
  for (let page = 1; ; page++) {
    const response = await fetch('https://api.github.com/repos/thevien1/SV-Browser-Source/releases?per_page=100&page=' + page, { signal: AbortSignal.timeout(15000), cache: 'no-store', headers: process.env.GH_TOKEN ? { Authorization: 'Bearer ' + process.env.GH_TOKEN } : {} });
    if (!response.ok) throw Error('Release version check HTTP ' + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw Error('Invalid release list');
    releases.push(...rows);
    if (rows.length < 100) break;
    if (page >= 100) throw Error('Release history exceeds safety limit');
  }
  console.log('Release version verified: ' + version + '; highest published: ' + (assertReleaseVersion(version, releases) || 'none'));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
