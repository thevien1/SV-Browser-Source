const test = require('node:test');
const assert = require('node:assert/strict');
const { assertReleaseVersion } = require('./check-release-version.cjs');
test('reject downgraded builds even when an older version was published most recently', () => {
  const releases = [{tag_name:'mac-v1.0.88'}, {tag_name:'mac-v1.0.92'}, {tag_name:'v1.0.9'}, {tag_name:'mac-v9.0.0',draft:true}];
  assert.throws(() => assertReleaseVersion('1.0.88', releases), /downgrade/);
  assert.equal(assertReleaseVersion('1.0.93', releases), '1.0.92');
  assert.equal(assertReleaseVersion('1.0.92', releases), '1.0.92');
});
