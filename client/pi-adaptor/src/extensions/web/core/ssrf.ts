import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { LookupAddress } from 'node:dns';
import { Agent, type Dispatcher } from 'undici';

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

export type LookupFn = (hostname: string) => Promise<LookupAddress[]>;

export interface ResolveUrlOptions {
  allowPrivateNetwork?: boolean;
  lookup?: LookupFn;
}

export interface ResolvedTarget {
  url: URL;
  hostname: string;
  address: string;
  family: 4 | 6;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
];

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

function normalizeHostname(hostname: string): string {
  return stripBrackets(hostname).replace(/\.+$/, '').toLowerCase();
}

export function isBlockedHostname(hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return true;
  if (BLOCKED_HOSTNAMES.has(normalized)) return true;
  return BLOCKED_HOSTNAME_SUFFIXES.some(suffix => normalized.endsWith(suffix));
}

function parseIpv4(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value * 256) + octet;
  }
  return value >>> 0;
}

function ipv4InCidr(ipNum: number, base: string, prefixBits: number): boolean {
  const baseNum = parseIpv4(base);
  if (baseNum === null) return false;
  const mask = prefixBits === 0 ? 0 : (~0 << (32 - prefixBits)) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}

const BLOCKED_IPV4_CIDRS: ReadonlyArray<[string, number]> = [
  ['0.0.0.0', 8],       // Current network
  ['10.0.0.0', 8],      // RFC 1918 private
  ['100.64.0.0', 10],   // Carrier-grade NAT (RFC 6598)
  ['127.0.0.0', 8],     // Loopback
  ['169.254.0.0', 16],  // Link-local & cloud metadata (169.254.169.254)
  ['172.16.0.0', 12],   // RFC 1918 private
  ['192.0.0.0', 24],    // IETF protocol assignments
  ['192.0.2.0', 24],    // TEST-NET-1
  ['192.88.99.0', 24],  // 6to4 relay anycast
  ['192.168.0.0', 16],  // RFC 1918 private
  ['198.18.0.0', 15],   // Benchmarking / Clash fake-ip range
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24],  // TEST-NET-3
  ['224.0.0.0', 4],     // Multicast
  ['240.0.0.0', 4],     // Reserved & broadcast
];

function isBlockedIpv4Number(ipNum: number): boolean {
  return BLOCKED_IPV4_CIDRS.some(([base, bits]) => ipv4InCidr(ipNum, base, bits));
}

function parseIpv6Groups(raw: string): number[] | null {
  const zoneIndex = raw.indexOf('%');
  const ip = (zoneIndex === -1 ? raw : raw.slice(0, zoneIndex)).toLowerCase();
  if (!ip) return null;

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegment = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const ipv4 = parseIpv4(token);
        if (ipv4 === null) return null;
        out.push((ipv4 >>> 16) & 0xffff, ipv4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        out.push(Number.parseInt(token, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegment(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const head = parseSegment(doubleColonParts[0]);
  const tail = parseSegment(doubleColonParts[1]);
  if (!head || !tail) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}

function isBlockedIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (!groups) return true;

  const allZeroExceptLast = groups.slice(0, 7).every(g => g === 0);
  // :: (unspecified) and ::1 (loopback)
  if (allZeroExceptLast && (groups[7] === 0 || groups[7] === 1)) return true;

  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  if (groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0xffff) {
    const embeddedIpv4 = ((groups[6] << 16) | groups[7]) >>> 0;
    return isBlockedIpv4Number(embeddedIpv4);
  }

  // 64:ff9b::/96 (NAT64 well-known prefix)
  if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0) {
    const embeddedIpv4 = ((groups[6] << 16) | groups[7]) >>> 0;
    return isBlockedIpv4Number(embeddedIpv4);
  }

  // 2002::/16 (6to4 embeds IPv4 in groups[1] and groups[2])
  if (groups[0] === 0x2002) {
    const embeddedIpv4 = ((groups[1] << 16) | groups[2]) >>> 0;
    return isBlockedIpv4Number(embeddedIpv4);
  }

  // fc00::/7 (Unique local address)
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-local)
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  // fec0::/10 (Deprecated site-local)
  if ((groups[0] & 0xffc0) === 0xfec0) return true;
  // ff00::/8 (Multicast)
  if ((groups[0] & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (Documentation)
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true;
  // 100::/64 (Discard-only)
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true;

  return false;
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = stripBrackets(rawIp.trim());
  const zoneIndex = ip.indexOf('%');
  const bare = zoneIndex === -1 ? ip : ip.slice(0, zoneIndex);
  const family = isIP(bare);
  if (family === 4) {
    const parsed = parseIpv4(bare);
    return parsed === null ? true : isBlockedIpv4Number(parsed);
  }
  if (family === 6) {
    return isBlockedIpv6(ip);
  }
  return true;
}

async function defaultLookup(hostname: string): Promise<LookupAddress[]> {
  return dnsLookup(hostname, { all: true, verbatim: true });
}

export async function validateAndResolveUrl(rawUrl: string, options: ResolveUrlOptions = {}): Promise<ResolvedTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfError(`无效的 URL：${rawUrl}`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SsrfError(`不支持的协议 "${url.protocol}"，仅允许 http: 或 https:`);
  }

  if (url.username || url.password) {
    throw new SsrfError('URL 不允许包含内嵌用户名或密码');
  }

  const hostname = normalizeHostname(url.hostname);
  if (!hostname) {
    throw new SsrfError('URL 缺少有效的主机名');
  }

  const allowPrivate = options.allowPrivateNetwork === true;
  const ipVersion = isIP(hostname);

  if (ipVersion === 4 || ipVersion === 6) {
    if (!allowPrivate && isBlockedIp(hostname)) {
      throw new SsrfError(`禁止访问回环、内网或保留地址：${hostname}`);
    }
    return { url, hostname, address: hostname, family: ipVersion };
  }

  if (!allowPrivate && isBlockedHostname(hostname)) {
    throw new SsrfError(`禁止访问本地或内网域名：${hostname}`);
  }

  const lookup = options.lookup ?? defaultLookup;
  let records: LookupAddress[];
  try {
    records = await lookup(hostname);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SsrfError(`域名解析失败 (${hostname})：${detail}`);
  }

  if (!records || records.length === 0) {
    throw new SsrfError(`域名未解析到有效 IP 地址：${hostname}`);
  }

  for (const record of records) {
    if (!allowPrivate && isBlockedIp(record.address)) {
      throw new SsrfError(`域名 ${hostname} 解析到了受限地址 (${record.address})，已拦截请求`);
    }
  }

  const primary = records[0];
  const family: 4 | 6 = primary.family === 6 ? 6 : 4;
  return { url, hostname, address: primary.address, family };
}

/**
 * Pins undici connections to the exact IP validated during DNS resolution,
 * eliminating TOCTOU DNS-rebinding windows while reusing keep-alive pools.
 */
export class PinnedDispatcherPool {
  private readonly agents = new Map<string, Agent>();
  private readonly maxAgents: number;
  private closed = false;

  constructor(maxAgents = 32) {
    this.maxAgents = maxAgents;
  }

  getDispatcher(target: ResolvedTarget): Dispatcher {
    if (this.closed) {
      throw new Error('PinnedDispatcherPool 已关闭');
    }
    const key = `${target.hostname}|${target.address}|${target.family}`;
    const existing = this.agents.get(key);
    if (existing) {
      this.agents.delete(key);
      this.agents.set(key, existing);
      return existing;
    }

    const { address, family } = target;
    const agent = new Agent({
      connections: 6,
      keepAliveTimeout: 10_000,
      keepAliveMaxTimeout: 30_000,
      connect: {
        lookup: (_hostname, opts, callback) => {
          if (opts && (opts as { all?: boolean }).all) {
            (callback as (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)(null, [
              { address, family },
            ]);
          } else {
            (callback as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
              null,
              address,
              family,
            );
          }
        },
      },
    });

    if (this.agents.size >= this.maxAgents) {
      const oldestKey = this.agents.keys().next().value;
      if (oldestKey !== undefined) {
        const oldest = this.agents.get(oldestKey);
        this.agents.delete(oldestKey);
        void oldest?.close().catch(() => {});
      }
    }

    this.agents.set(key, agent);
    return agent;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const entries = [...this.agents.values()];
    this.agents.clear();
    await Promise.allSettled(entries.map(agent => agent.close()));
  }
}
