//баг 16, SSRF-защита для URL-инструментов (allowlist доменов + блокировка private/link-local IP + DNS rebinding)
import { isIP } from 'node:net';

export const SSRF_TIMEOUT_MS = 5000;
export const SSRF_MAX_BYTES = 1_048_576;

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const lower = ip.toLowerCase().trim();
  if (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80:')
  ) {
    return true;
  }
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
  const parts = v4.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 10) return true; //10.0.0.0/8
  if (a === 127) return true; //127.0.0.0/8
  if (a === 0) return true; //0.0.0.0/8
  if (a === 169 && b === 254) return true; //169.254.0.0/16 (AWS metadata / link-local)
  if (a === 172 && b >= 16 && b <= 31) return true; //172.16.0.0/12
  if (a === 192 && b === 168) return true; //192.168.0.0/16
  return false;
}

export type DnsResolver = (hostname: string) => Promise<string[]>;

export async function validateSafeUrl(
  rawUrl: string,
  allowlist: readonly string[],
  resolveDns?: DnsResolver,
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError('Некорректный URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfBlockedError(`Запрещенный протокол: ${parsed.protocol}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new SsrfBlockedError('Доступ к localhost запрещен');
  }

  if (isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    throw new SsrfBlockedError(`Запрещенный приватный IP: ${host}`);
  }

  const allowed = allowlist.some(
    (domain) => host === domain.toLowerCase() || host.endsWith(`.${domain.toLowerCase()}`),
  );
  if (!allowed) {
    throw new SsrfBlockedError(`Домен не входит в allowlist: ${host}`);
  }

  if (resolveDns) {
    const ips = await resolveDns(host);
    if (ips.length === 0 || ips.some((ip) => isPrivateOrReservedIp(ip))) {
      throw new SsrfBlockedError(`DNS вернул приватный IP для ${host}`);
    }
  }

  return parsed.toString();
}
