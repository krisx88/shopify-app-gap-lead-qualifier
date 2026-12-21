import dns from 'node:dns/promises';
import net from 'node:net';

export class SsrfBlockedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

const BLOCKED_IPV4_CIDRS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
].map(([base, prefix]) => {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return { network: (ipv4ToInt(base) & mask) >>> 0, mask };
});

export function isBlockedIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return true;
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(ip);
  if (version === 4) {
    const val = ipv4ToInt(ip);
    if (val === null) return true;
    return BLOCKED_IPV4_CIDRS.some(({ network, mask }) => ((val & mask) >>> 0) === network);
  }
  if (version === 6) {
    // Check IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isBlockedIp(mapped);
      }
      // Hex-encoded IPv4-mapped e.g. ::ffff:7f00:1
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isBlockedIp(v4);
        }
      }
    }
    if (ip === '::' || ip === '::1') return true;
    if (/^f[cd][0-9a-f]{2}:/.test(ip) || ip === 'fc00::' || ip === 'fd00::') return true; // fc00::/7
    if (/^fe[89ab][0-9a-f]:/.test(ip) || ip.startsWith('fe80:')) return true; // fe80::/10
    if (/^ff[0-9a-f]{2}:/.test(ip)) return true; // ff00::/8 multicast
    if (ip.startsWith('0:0:0:0:0:0:0:')) {
      const last = ip.split(':').pop();
      if (last === '0' || last === '1') return true;
    }
    return false;
  }
  return true;
}

export function normalizeStoreInput(rawInput) {
  if (typeof rawInput !== 'string') {
    throw new SsrfBlockedError('URL input must be a non-empty string');
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new SsrfBlockedError('URL input is empty');
  }

  // Reject explicit non-http(s) schemes immediately (e.g. file://, ftp://, javascript:, data:)
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      throw new SsrfBlockedError(`Blocked non-HTTP scheme: ${scheme}`);
    }
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new SsrfBlockedError(`Malformed URL: ${trimmed}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfBlockedError(`Blocked protocol: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError('Credentials in URL are not allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!hostname || !hostname.includes('.') && net.isIP(hostname.replace(/^\[|\]$/g, '')) === 0) {
    if (hostname === 'localhost') {
      throw new SsrfBlockedError('Blocked localhost hostname');
    }
    throw new SsrfBlockedError(`Invalid public hostname: ${hostname || '<empty>'}`);
  }

  if (
    hostname === 'localhost' ||
    hostname === 'localhost.localdomain' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new SsrfBlockedError(`Blocked internal hostname: ${hostname}`);
  }

  const normalizedOrigin = `${parsed.protocol}//${parsed.host}`;
  return {
    domain: hostname,
    normalizedUrl: normalizedOrigin,
    requestUrl: parsed.toString(),
    hostname,
  };
}

export async function defaultDnsResolver(hostname) {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => r.address);
}

export async function assertSafeOutboundUrl(rawUrl, resolver = defaultDnsResolver) {
  const info = normalizeStoreInput(rawUrl);
  const bareHost = info.hostname.replace(/^\[|\]$/g, '');

  if (net.isIP(bareHost) !== 0) {
    if (isBlockedIp(bareHost)) {
      throw new SsrfBlockedError(`Blocked private or reserved IP literal: ${bareHost}`);
    }
    return info;
  }

  let addresses;
  try {
    addresses = await resolver(bareHost);
  } catch (err) {
    const wrapped = new Error(`DNS lookup failed for ${bareHost}: ${err?.message || String(err)}`);
    wrapped.code = err?.code || 'ENOTFOUND';
    throw wrapped;
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    const err = new Error(`DNS resolved zero addresses for ${bareHost}`);
    err.code = 'ENOTFOUND';
    throw err;
  }

  for (const addr of addresses) {
    if (isBlockedIp(addr)) {
      throw new SsrfBlockedError(`Blocked resolved private/reserved IP ${addr} for ${bareHost}`);
    }
  }

  return info;
}
