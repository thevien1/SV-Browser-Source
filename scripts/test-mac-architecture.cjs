const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { readMacArchitectures } = require('../macArchitecture');
const { supportsArchitecture } = require('../macBrowser');
const X64 = 0x01000007, ARM64 = 0x0100000c;
function thin(cpu, little = true, bits64 = true) {
  const b = Buffer.alloc(bits64 ? 32 : 28);
  b.writeUInt32BE(bits64 ? (little ? 0xcffaedfe : 0xfeedfacf) : (little ? 0xcefaedfe : 0xfeedface), 0);
  b[little ? 'writeUInt32LE' : 'writeUInt32BE'](cpu, 4);
  return b;
}
function fat(little, bits64) {
  const stride = bits64 ? 32 : 20, offset = 8 + stride * 2;
  const b = Buffer.alloc(offset + 64);
  b.writeUInt32BE(bits64 ? (little ? 0xbfbafeca : 0xcafebabf) : (little ? 0xbebafeca : 0xcafebabe), 0);
  const write = (v, p) => b[little ? 'writeUInt32LE' : 'writeUInt32BE'](v, p);
  write(2, 4);
  for (const [i, cpu] of [X64, ARM64].entries()) {
    const entry = 8 + stride * i, start = offset + i * 32;
    write(cpu, entry);
    if (bits64) {
      b[little ? 'writeBigUInt64LE' : 'writeBigUInt64BE'](BigInt(start), entry + 8);
      b[little ? 'writeBigUInt64LE' : 'writeBigUInt64BE'](32n, entry + 16);
    } else { write(start, entry + 8); write(32, entry + 12); }
    thin(cpu).copy(b, start);
  }
  return b;
}
function fixture(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-mach-o-'));
  const file = path.join(dir, 'Chromium');
  try { run(file); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
for (const little of [true, false]) {
  test('thin Mach-O CPU identification without developer tools, littleEndian=' + little, () => fixture(file => {
    for (const [cpu, arch, other] of [[X64, 'x64', 'arm64'], [ARM64, 'arm64', 'x64']]) {
      fs.writeFileSync(file, thin(cpu, little));
      assert.deepEqual(readMacArchitectures(file), [arch]);
      assert.equal(supportsArchitecture(file, arch), true);
      assert.equal(supportsArchitecture(file, other), false);
    }
    fs.writeFileSync(file, thin(7, little, false));
    assert.deepEqual(readMacArchitectures(file), []);
  }));
  for (const bits64 of [true, false]) {
    test('universal Mach-O supports Intel and Apple Silicon, littleEndian=' + little + ', fat64=' + bits64, () => fixture(file => {
      fs.writeFileSync(file, fat(little, bits64));
      assert.deepEqual(readMacArchitectures(file), ['x64', 'arm64']);
      assert.equal(supportsArchitecture(file, 'x64'), true);
      assert.equal(supportsArchitecture(file, 'arm64'), true);
    }));
  }
}
test('reject malformed, truncated or mismatched headers without accepting a wrong CPU', () => fixture(file => {
  const badFat = fat(false, false); badFat.writeUInt32BE(ARM64, 8);
  const hugeCount = fat(false, false); hugeCount.writeUInt32BE(0xffffffff, 4);
  const outOfBounds = fat(false, true); outOfBounds.writeBigUInt64BE(0xffffffffffffffffn, 16);
  for (const bytes of [Buffer.alloc(0), Buffer.from('MZ Windows'), thin(X64).subarray(0, 8), badFat, hugeCount, outOfBounds, fat(false, false).subarray(0, 50)]) {
    fs.writeFileSync(file, bytes);
    assert.throws(() => readMacArchitectures(file));
    assert.equal(supportsArchitecture(file, 'x64'), false);
  }
  assert.equal(supportsArchitecture(file + '-missing', 'x64'), false);
}));
