/**
 * Build public/print-helper/YesWeighPrintHelper.zip for shop laptops.
 * The exe is the official signed Windows Node binary, renamed. server.mjs is unchanged.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const NODE_VERSION = '22.23.1';
const ZIP_NAME = `node-v${NODE_VERSION}-win-x64.zip`;
const ZIP_URL = `https://nodejs.org/dist/v${NODE_VERSION}/${ZIP_NAME}`;
const SUMS_URL = `https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt`;

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const CACHE = join(HERE, '.cache');
const OUT_DIR = join(ROOT, 'public', 'print-helper');
const OUT_ZIP = join(OUT_DIR, 'YesWeighPrintHelper.zip');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= min; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error('ZIP end of central directory not found.');
}

function extractZipEntry(buf, suffix) {
  const eocd = findEocd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let cd = buf.readUInt32LE(eocd + 16);
  if (cd === 0xffffffff) throw new Error('Zip64 archives are not supported.');
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('Bad ZIP central directory.');
    const method = buf.readUInt16LE(cd + 10);
    const compSize = buf.readUInt32LE(cd + 20);
    const nameLen = buf.readUInt16LE(cd + 28);
    const extraLen = buf.readUInt16LE(cd + 30);
    const commentLen = buf.readUInt16LE(cd + 32);
    const localOff = buf.readUInt32LE(cd + 42);
    const name = buf.subarray(cd + 46, cd + 46 + nameLen).toString('utf8');
    cd += 46 + nameLen + extraLen + commentLen;
    if (!name.endsWith(suffix)) continue;
    if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error(`Bad local header for ${name}.`);
    const localNameLen = buf.readUInt16LE(localOff + 26);
    const localExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) return Buffer.from(compressed);
    if (method === 8) return inflateRawSync(compressed);
    throw new Error(`Unsupported ZIP method ${method} for ${name}.`);
  }
  throw new Error(`ZIP entry ending in ${suffix} was not found.`);
}

function dosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980);
  return {
    dosTime: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    dosDate: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function buildZip(files) {
  const parts = [];
  const centrals = [];
  let offset = 0;
  const { dosTime, dosDate } = dosDateTime(new Date());
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const crc = crc32(file.data);
    const deflated = deflateRawSync(file.data, { level: 6 });
    const store = deflated.length >= file.data.length;
    const payload = store ? file.data : deflated;
    const method = store ? 0 : 8;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, payload);
    centrals.push(central, name);
    offset += local.length + name.length + payload.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, eocd]);
}

function toCrlf(text) {
  return Buffer.from(text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), 'utf8');
}

async function sha256File(path) {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    createReadStream(path).on('data', chunk => hash.update(chunk)).on('end', resolve).on('error', reject);
  });
  return hash.digest('hex');
}

async function downloadNodeZip(dest) {
  const sumsRes = await fetch(SUMS_URL);
  if (!sumsRes.ok) throw new Error(`Could not download Node checksums (${sumsRes.status}).`);
  const sums = await sumsRes.text();
  const line = sums.split(/\r?\n/).find(entry => entry.endsWith(ZIP_NAME));
  const expected = line?.split(/\s+/)[0]?.toLowerCase();
  if (!expected || expected.length !== 64) throw new Error(`No SHA256 for ${ZIP_NAME}.`);

  if (existsSync(dest)) {
    const have = await sha256File(dest);
    if (have === expected) return;
  }

  console.log(`Downloading ${ZIP_URL}`);
  const res = await fetch(ZIP_URL);
  if (!res.ok) throw new Error(`Could not download Node (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  const have = createHash('sha256').update(buf).digest('hex');
  if (have !== expected) throw new Error(`Node zip checksum mismatch: ${have}`);
  writeFileSync(dest, buf);
}

const cacheZip = join(CACHE, ZIP_NAME);
mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT_DIR, { recursive: true });
await downloadNodeZip(cacheZip);

console.log('Packing YesWeighPrintHelper.zip');
const nodeExe = extractZipEntry(readFileSync(cacheZip), '/node.exe');
const zip = buildZip([
  { name: 'YesWeighPrintHelper.exe', data: nodeExe },
  { name: 'server.mjs', data: readFileSync(join(HERE, 'server.mjs')) },
  { name: 'Install.cmd', data: toCrlf(readFileSync(join(HERE, 'install.cmd'), 'utf8')) },
  { name: 'start-hidden.vbs', data: toCrlf(readFileSync(join(HERE, 'start-hidden.vbs'), 'utf8')) },
]);
writeFileSync(OUT_ZIP, zip);
console.log(`Wrote ${OUT_ZIP} (${Math.round(zip.length / 1024 / 1024)} MB)`);
