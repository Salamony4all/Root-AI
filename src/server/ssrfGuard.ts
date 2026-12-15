import net from 'node:net';

/**
 * Shared SSRF IP validation guard covering IPv4 private/loopback/link-local/CGNAT
 * and IPv6 loopback/ULA/link-local/IPv4-mapped (both dotted-quad and hex) ranges.
 */
export function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, '').split('%')[0];
  const family = net.isIP(clean);

  if (family === 4) {
    return isPrivateOrLoopbackIpv4(clean);
  }

  if (family === 6) {
    const lower = clean.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff')
    ) {
      return true;
    }

    // Dotted IPv4-mapped IPv6: e.g. ::ffff:172.16.0.1, ::ffff:100.64.0.1, ::ffff:127.0.0.1
    const dottedMatch = lower.match(/^(?:0*:)*ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (dottedMatch) {
      return isPrivateOrLoopbackIpv4(dottedMatch[1]);
    }

    // Hex IPv4-mapped IPv6: e.g. ::ffff:7f00:1 or ::ffff:ac10:0001
    const hexMatch = lower.match(/^(?:0*:)*ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const a = (hi >> 8) & 0xff;
      const b = hi & 0xff;
      const c = (lo >> 8) & 0xff;
      const d = lo & 0xff;
      return isPrivateOrLoopbackIpv4(`${a}.${b}.${c}.${d}`);
    }

    // IPv4-compatible IPv6 ::a.b.c.d
    const compatMatch = lower.match(/^::(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (compatMatch) {
      return isPrivateOrLoopbackIpv4(compatMatch[1]);
    }

    return false;
  }

  return false;
}

function isPrivateOrLoopbackIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}
