import { createHmac, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export function isPublicAddress(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0];
  const family = isIP(normalized);
  if (family === 4) {
    const octets = normalized.split('.').map(Number);
    const [a, b, c] = octets;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (family !== 6) return false;

  // Convert IPv4-mapped IPv6 addresses before checking their embedded address.
  const mappedDotted = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedDotted) return isPublicAddress(mappedDotted[1]);
  const mappedHex = normalized.match(/^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/);
  if (mappedHex) {
    const high = Number.parseInt(mappedHex[1], 16);
    const low = Number.parseInt(mappedHex[2], 16);
    return isPublicAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }

  const halves = normalized.split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  const zeroCount = 8 - left.length - right.length;
  if (zeroCount < 0 || (halves.length === 1 && zeroCount !== 0)) return false;
  const words = [...left, ...Array(zeroCount).fill('0'), ...right].map(x => Number.parseInt(x || '0', 16));
  if (words.length !== 8) return false;
  const first = words[0];
  const second = words[1];
  // Only global-unicast 2000::/3 addresses are allowed. Exclude protocol
  // assignments, documentation ranges, and 6to4 transition addresses.
  return first >= 0x2000 && first <= 0x3fff &&
    !(first === 0x2001 && second <= 0x01ff) && first !== 0x2002;
}

export function parsePublicHttpsUrl(input: string): URL {
  const url = new URL(input);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const normalizedHostname = hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      url.port && url.port !== '443' || !hostname || isIP(hostname) ||
      normalizedHostname === 'localhost' || normalizedHostname.endsWith('.localhost') ||
      normalizedHostname.endsWith('.local') || normalizedHostname.endsWith('.internal') ||
      !normalizedHostname.includes('.')) {
    throw new Error('Webhook URL must be a public HTTPS hostname on port 443, without credentials or fragments.');
  }
  return url;
}

export async function resolvePublicHttpsUrl(input: string) {
  const url = parsePublicHttpsUrl(input);
  const records = await lookup(url.hostname, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw new Error('Webhook host must resolve only to public IP addresses.');
  }
  return { url, address: records[0] };
}

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return `sha256=${digest}`;
}

export function verifyWebhookSignature(secret: string, timestamp: string, rawBody: string, signature: string): boolean {
  const match = /^sha256=([a-f0-9]{64})$/.exec(signature);
  if (!match) return false;
  const expected = Buffer.from(signWebhookPayload(secret, timestamp, rawBody).slice(7), 'hex');
  const received = Buffer.from(match[1], 'hex');
  return expected.length === received.length && timingSafeEqual(expected, received);
}
