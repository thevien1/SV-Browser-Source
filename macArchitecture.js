const fs = require('fs');

// Read Mach-O headers directly: end-user Macs do not need Xcode or lipo.
function readMacArchitectures(executable) {
  const fd = fs.openSync(executable, 'r');
  try {
    const fileSize = fs.fstatSync(fd).size;
    const read = (offset, length) => {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset + length > fileSize) throw Error('Invalid Mach-O bounds');
      const buffer = Buffer.alloc(length);
      if (fs.readSync(fd, buffer, 0, length, offset) !== length) throw Error('Truncated Mach-O header');
      return buffer;
    };
    const thin = (header, length) => {
      const magic = header.readUInt32BE(0);
      const little = magic === 0xcefaedfe || magic === 0xcffaedfe;
      const bits64 = magic === 0xfeedfacf || magic === 0xcffaedfe;
      if (![0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe].includes(magic) || length < (bits64 ? 32 : 28)) throw Error('Invalid Mach-O header');
      return little ? header.readUInt32LE(4) : header.readUInt32BE(4);
    };
    const header = read(0, 8);
    const magic = header.readUInt32BE(0);
    const cpus = [];
    if ([0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca].includes(magic)) {
      const little = magic === 0xbebafeca || magic === 0xbfbafeca;
      const fat64 = magic === 0xcafebabf || magic === 0xbfbafeca;
      const u32 = (b, offset) => little ? b.readUInt32LE(offset) : b.readUInt32BE(offset);
      const u64 = (b, offset) => {
        const value = little ? b.readBigUInt64LE(offset) : b.readBigUInt64BE(offset);
        if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('Invalid Mach-O offset');
        return Number(value);
      };
      const count = u32(header, 4), entrySize = fat64 ? 32 : 20;
      if (count < 1 || count > 32) throw Error('Invalid Mach-O architecture count');
      const tableEnd = 8 + count * entrySize, table = read(8, count * entrySize);
      for (let i = 0; i < count; i++) {
        const entry = i * entrySize;
        const cpu = u32(table, entry);
        const offset = fat64 ? u64(table, entry + 8) : u32(table, entry + 8);
        const length = fat64 ? u64(table, entry + 16) : u32(table, entry + 12);
        if (offset < tableEnd || length < 28 || offset + length > fileSize) throw Error('Invalid Mach-O slice');
        if (thin(read(offset, 8), length) !== cpu) throw Error('Mach-O architecture mismatch');
        cpus.push(cpu);
      }
    } else cpus.push(thin(header, fileSize));
    const names = new Map([[0x01000007, 'x64'], [0x0100000c, 'arm64']]);
    return [...new Set(cpus.map(cpu => names.get(cpu)).filter(Boolean))];
  } finally { fs.closeSync(fd); }
}
module.exports = { readMacArchitectures };
