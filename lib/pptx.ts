import { inflateRawSync } from 'node:zlib';
import { posix } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { assertStudyFileCount, StudyFileInputError, validateStudyFileMetadata } from './study-files';

const MAX_ARCHIVE_ENTRIES = 2_000;
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 30 * 1024 * 1024;
const MAX_XML_ENTRY_BYTES = 1024 * 1024;
export { StudyFileInputError };

type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  crc: number;
  localOffset: number;
};

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: false,
  trimValues: true,
  processEntities: true,
});

export function validatePresentationFileMetadata(file: { name: string; type: string; size: number }) {
  validateStudyFileMetadata(file, '.pptx', 'PowerPoint presentation', [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
    'application/octet-stream',
  ]);
}

export function assertPresentationCount(count: number) {
  assertStudyFileCount(count);
}

function findEndOfCentralDirectory(bytes: Buffer) {
  const minimum = Math.max(0, bytes.length - 65_557);
  for (let offset = bytes.length - 22; offset >= minimum; offset--) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new StudyFileInputError('This file is not a valid PowerPoint (.pptx) presentation.');
}

function readZipEntries(bytes: Buffer): Map<string, ZipEntry> {
  const endOffset = findEndOfCentralDirectory(bytes);
  const disk = bytes.readUInt16LE(endOffset + 4);
  const centralDisk = bytes.readUInt16LE(endOffset + 6);
  const diskEntries = bytes.readUInt16LE(endOffset + 8);
  const totalEntries = bytes.readUInt16LE(endOffset + 10);
  const centralSize = bytes.readUInt32LE(endOffset + 12);
  const centralOffset = bytes.readUInt32LE(endOffset + 16);

  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries ||
      totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff ||
      totalEntries > MAX_ARCHIVE_ENTRIES || centralOffset + centralSize > endOffset) {
    throw new StudyFileInputError('This presentation has an unsupported or invalid PowerPoint archive structure.');
  }

  const entries = new Map<string, ZipEntry>();
  let offset = centralOffset;
  let totalUncompressed = 0;

  for (let index = 0; index < totalEntries; index++) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) {
      throw new StudyFileInputError('This presentation has an invalid PowerPoint archive structure.');
    }
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const crc = bytes.readUInt32LE(offset + 16);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const uncompressedSize = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const next = offset + 46 + nameLength + extraLength + commentLength;
    if (next > bytes.length || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new StudyFileInputError('This presentation uses an unsupported PowerPoint archive format.');
    }
    if ((flags & 1) !== 0) throw new StudyFileInputError('Password-protected presentations are not supported.');
    if (method !== 0 && method !== 8) throw new StudyFileInputError('This presentation uses an unsupported compression format.');

    const name = new TextDecoder('utf-8').decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (name.includes('\0')) throw new StudyFileInputError('This presentation contains an invalid file path.');
    if (!name.endsWith('/')) {
      totalUncompressed += uncompressedSize;
      if (uncompressedSize > MAX_ARCHIVE_UNCOMPRESSED_BYTES || totalUncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
        throw new StudyFileInputError('This presentation expands beyond the supported 30 MB processing limit.');
      }
      if (entries.has(name)) throw new StudyFileInputError('This presentation contains duplicate archive entries.');
      entries.set(name, { name, method, compressedSize, uncompressedSize, crc, localOffset });
    }
    offset = next;
  }

  if (offset > centralOffset + centralSize) {
    throw new StudyFileInputError('This presentation has an invalid PowerPoint archive directory.');
  }
  return entries;
}

function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readZipEntry(bytes: Buffer, entry: ZipEntry): Buffer {
  if (entry.uncompressedSize > MAX_XML_ENTRY_BYTES) {
    throw new StudyFileInputError('A PowerPoint slide contains too much XML text to process safely.');
  }
  const offset = entry.localOffset;
  if (offset + 30 > bytes.length || bytes.readUInt32LE(offset) !== 0x04034b50) {
    throw new StudyFileInputError('This presentation has an invalid PowerPoint slide entry.');
  }
  const localMethod = bytes.readUInt16LE(offset + 8);
  const nameLength = bytes.readUInt16LE(offset + 26);
  const extraLength = bytes.readUInt16LE(offset + 28);
  if (localMethod !== entry.method) throw new StudyFileInputError('This presentation has inconsistent archive metadata.');
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw new StudyFileInputError('This presentation contains a truncated slide.');

  let output: Buffer;
  try {
    const compressed = bytes.subarray(start, end);
    output = entry.method === 0
      ? Buffer.from(compressed)
      : inflateRawSync(compressed, { maxOutputLength: MAX_XML_ENTRY_BYTES });
  } catch {
    throw new StudyFileInputError('A PowerPoint slide could not be decompressed. Check that the file is valid.');
  }
  if (output.length !== entry.uncompressedSize || crc32(output) !== entry.crc) {
    throw new StudyFileInputError('A PowerPoint slide failed its integrity check. Re-save the presentation and try again.');
  }
  return output;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function readTextRuns(value: unknown, into: string[] = []) {
  if (Array.isArray(value)) {
    for (const child of value) readTextRuns(child, into);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if ((key === 'a:t' || key === 't') && typeof child === 'string') into.push(child);
      else readTextRuns(child, into);
    }
  }
  return into;
}

function readParagraphs(value: unknown, into: string[] = []) {
  if (Array.isArray(value)) {
    for (const child of value) readParagraphs(child, into);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'a:p') {
        const paragraph = readTextRuns(child).join('').trim();
        if (paragraph) into.push(paragraph);
      } else {
        readParagraphs(child, into);
      }
    }
  }
  return into;
}

function parseXml(xml: Buffer) {
  const source = xml.toString('utf8');
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
    throw new StudyFileInputError('PowerPoint slides with custom XML entities are not supported.');
  }
  try {
    return xmlParser.parse(source) as Record<string, unknown>;
  } catch {
    throw new StudyFileInputError('A PowerPoint slide could not be read. Check that the file is a valid .pptx presentation.');
  }
}

export function extractPowerPointText(data: Uint8Array): string {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) {
    throw new StudyFileInputError('This file is not a valid PowerPoint (.pptx) presentation.');
  }
  const entries = readZipEntries(bytes);
  const presentationEntry = entries.get('ppt/presentation.xml');
  const relationshipEntry = entries.get('ppt/_rels/presentation.xml.rels');
  if (!presentationEntry || !relationshipEntry) {
    throw new StudyFileInputError('This file is not a valid PowerPoint (.pptx) presentation.');
  }

  const presentationXml = parseXml(readZipEntry(bytes, presentationEntry));
  const relationshipsXml = parseXml(readZipEntry(bytes, relationshipEntry));
  const presentation = presentationXml['p:presentation'] as Record<string, unknown> | undefined;
  const slideList = presentation?.['p:sldIdLst'] as Record<string, unknown> | undefined;
  const slideRefs = asArray(slideList?.['p:sldId'] as Record<string, unknown> | Record<string, unknown>[] | undefined)
    .map(slide => slide['@_r:id'])
    .filter((id): id is string => typeof id === 'string');
  const relationshipsRoot = relationshipsXml.Relationships as Record<string, unknown> | undefined;
  const relationships = asArray(relationshipsRoot?.Relationship as Record<string, unknown> | Record<string, unknown>[] | undefined);
  const targetById = new Map<string, string>();
  for (const relation of relationships) {
    if (typeof relation['@_Id'] === 'string' && typeof relation['@_Target'] === 'string') {
      targetById.set(relation['@_Id'], relation['@_Target']);
    }
  }
  if (!slideRefs.length) throw new StudyFileInputError('This presentation does not contain readable slides.');

  const slideTexts: string[] = [];
  for (const [index, relationId] of slideRefs.entries()) {
    const target = targetById.get(relationId);
    if (!target) throw new StudyFileInputError('This presentation has a broken slide reference.');
    const slidePath = posix.normalize(target.startsWith('/') ? target.slice(1) : posix.join('ppt', target));
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(slidePath)) {
      throw new StudyFileInputError('This presentation has an unsupported slide path.');
    }
    const slideEntry = entries.get(slidePath);
    if (!slideEntry) throw new StudyFileInputError('A referenced PowerPoint slide is missing.');
    const slide = parseXml(readZipEntry(bytes, slideEntry));
    const paragraphs = readParagraphs(slide);
    const text = paragraphs.length ? paragraphs.join('\n') : readTextRuns(slide).join(' ').trim();
    if (text) slideTexts.push(`[Slide ${index + 1}]\n${text}`);
  }
  return slideTexts.join('\n\n');
}
