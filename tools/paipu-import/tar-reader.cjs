const fs = require('node:fs');
const crypto = require('node:crypto');

class TarReader {
  constructor(filename, offset = 0) {
    this.descriptor = fs.openSync(filename, 'r');
    this.buffer = Buffer.alloc(8 * 1024 * 1024);
    this.cursor = 0;
    this.available = 0;
    this.position = offset;
    this.physicalPosition = offset;
    this.pax = {};
    this.longName = null;
  }

  read(length) {
    if (!length) return Buffer.alloc(0);
    const output = Buffer.allocUnsafe(length);
    let written = 0;
    while (written < length) {
      if (this.cursor === this.available) {
        this.available = fs.readSync(this.descriptor, this.buffer, 0, this.buffer.length, this.physicalPosition);
        this.physicalPosition += this.available;
        this.cursor = 0;
        if (!this.available) throw new Error('Unexpected TAR EOF at ' + this.position);
      }
      const count = Math.min(length - written, this.available - this.cursor);
      this.buffer.copy(output, written, this.cursor, this.cursor + count);
      this.cursor += count;
      this.position += count;
      written += count;
    }
    return output;
  }

  next() {
    while (true) {
      const headerOffset = this.position;
      const header = this.read(512);
      if (header.every(value => value === 0)) return null;
      const expected = parseInt(header.toString('ascii', 148, 156).replace(/\0/g, '').trim(), 8);
      let checksum = 0;
      for (let index = 0; index < 512; index++) checksum += index >= 148 && index < 156 ? 32 : header[index];
      if (checksum !== expected) throw new Error('Invalid TAR header checksum at ' + headerOffset);
      if (header[124] & 128) throw new Error('Unsupported base-256 TAR size');
      const size = parseInt(header.toString('ascii', 124, 136).replace(/\0/g, '').trim() || '0', 8);
      if (!Number.isSafeInteger(size) || size < 0 || size > 64 * 1024 * 1024) throw new Error('Unsupported TAR member size: ' + size);
      const type = String.fromCharCode(header[156]);
      const name = header.toString('utf8', 0, 100).split('\0')[0];
      const prefix = header.toString('utf8', 345, 500).split('\0')[0];
      const payload = this.read(size);
      this.read((512 - size % 512) % 512);
      if (type === 'x' || type === 'g') {
        for (const match of payload.toString('utf8').matchAll(/\d+ ([^=]+)=([^\n]*)\n/g)) this.pax[match[1]] = match[2];
        continue;
      }
      if (type === 'L') {
        this.longName = payload.toString('utf8').split('\0')[0];
        continue;
      }
      const member = this.pax.path || this.longName || (prefix ? prefix + '/' : '') + name;
      this.pax = {};
      this.longName = null;
      if (type === '5') continue;
      if (type !== '0' && type !== '\0') throw new Error('Unsupported TAR member type: ' + type);
      return {name: member, payload, headerOffset, nextOffset: this.position};
    }
  }

  close() { fs.closeSync(this.descriptor); }
}

function hashArchive(filename) {
  const descriptor = fs.openSync(filename, 'r');
  const buffer = Buffer.allocUnsafe(8 * 1024 * 1024);
  const hash = crypto.createHash('sha256');
  try {
    let count;
    while ((count = fs.readSync(descriptor, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, count));
  } finally {
    fs.closeSync(descriptor);
  }
  return hash.digest('hex');
}

module.exports = {TarReader, hashArchive};
