import { COUNTRY_MAP, COUNTRY_LOCALE, COUNTRY_TIMEZONE_POOL } from './config/links.js';

const SCRAPEOPS_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REDSCRAPE_RE = /^[0-9a-f]{32}$/i;
const GOLOGIN_RE = /^ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const FLOPPY_RE = /^[A-Za-z0-9_]{30,80}$/;

function randLetters(n = 6) {
    const chars = 'abcdefghijklmnopqrstuvwxyz';
    let out = '';
    for (let i = 0; i < n; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
}

function randomTzForCountry(cc) {
    const pool = COUNTRY_TIMEZONE_POOL[(cc || 'US').toUpperCase()] || ['UTC'];
    return pool[Math.floor(Math.random() * pool.length)];
}

export function parseGenericProxy(proxyStr) {
    const original = String(proxyStr || '').trim();
    if (!original) return null;
    let protocol = 'http';
    let rest = original;
    if (rest.includes('://')) {
        [protocol, rest] = rest.split('://', 2);
        protocol = protocol.toLowerCase();
        if (protocol === 'geolocation') protocol = 'http';
        if (protocol === 'socks' || protocol === 'socks5h') protocol = 'socks5';
    }
    const patterns = [
        // user:pass@[ipv6]:port
        { re: /^([^:@\s]+):([^:@\s]+)@(\[[^\]]+\]):(\d+)$/, map: (m) => ({ username: m[1], password: m[2], host: m[3], port: Number(m[4]) }) },
        // [ipv6]:port:user:pass
        { re: /^(\[[^\]]+\]):(\d+):([^:@\s]+):([^:@\s]+)$/, map: (m) => ({ host: m[1], port: Number(m[2]), username: m[3], password: m[4] }) },
        // [ipv6]:port
        { re: /^(\[[^\]]+\]):(\d+)$/, map: (m) => ({ host: m[1], port: Number(m[2]), username: '', password: '' }) },
        // user:pass@host:port
        { re: /^([^:@\s]+):([^:@\s]+)@([^:@\s]+):(\d+)$/, map: (m) => ({ username: m[1], password: m[2], host: m[3], port: Number(m[4]) }) },
        // host:port:user:pass
        { re: /^([^:@\s]+):(\d+):([^:@\s]+):([^:@\s]+)$/, map: (m) => ({ host: m[1], port: Number(m[2]), username: m[3], password: m[4] }) },
        // user:pass:host:port
        { re: /^([^:@\s]+):([^:@\s]+):([^:@\s]+):(\d+)$/, map: (m) => ({ username: m[1], password: m[2], host: m[3], port: Number(m[4]) }) },
        // host:port@user:pass
        { re: /^([^:@\s]+):(\d+)@([^:@\s]+):([^:@\s]+)$/, map: (m) => ({ host: m[1], port: Number(m[2]), username: m[3], password: m[4] }) },
        // user@host:port
        { re: /^([^:@\s]+)@([^:@\s]+):(\d+)$/, map: (m) => ({ username: m[1], password: '', host: m[2], port: Number(m[3]) }) },
        // host:port
        { re: /^([^:@\s]+):(\d+)$/, map: (m) => ({ host: m[1], port: Number(m[2]), username: '', password: '' }) },
    ];
    for (const { re, map } of patterns) {
        const m = re.exec(rest);
        if (m) {
            const p = map(m);
            const scheme = protocol === 'socks5' ? 'socks5' : (protocol === 'https' ? 'https' : 'http');
            return {
                ...p,
                scheme,
                server: `${scheme}://${p.host}:${p.port}`,
                original,
            };
        }
    }
    return null;
}

function parseProxyUrlFromApify(proxyUrl) {
    try {
        const u = new URL(proxyUrl);
        const scheme = u.protocol.replace(':', '').toLowerCase();
        return {
            scheme,
            host: u.hostname,
            port: Number(u.port || (scheme === 'https' ? 443 : 80)),
            server: `${scheme}://${u.hostname}:${u.port || (scheme === 'https' ? 443 : 80)}`,
            username: u.username ? decodeURIComponent(u.username) : '',
            password: u.password ? decodeURIComponent(u.password) : '',
            original: proxyUrl,
        };
    } catch {
        return parseGenericProxy(proxyUrl);
    }
}

export class ProxyManager {
    constructor(input) {
        this.input = input || {};
        this.proxyConfigInput = input?.proxyConfiguration && typeof input.proxyConfiguration === 'object'
            ? input.proxyConfiguration
            : null;
        this.useApifyProxyCfg = Boolean(
            this.proxyConfigInput?.useApifyProxy
            || (Array.isArray(this.proxyConfigInput?.proxyUrls) && this.proxyConfigInput.proxyUrls.some((u) => String(u || '').trim()))
        );
        this.apifyProxyConfiguration = null;

        this.rawInput = String(input.proxyInput || '').trim();
        this.proxyTypeRaw = String(input.proxyType || 'None / Without Proxy').trim();
        this.proxyTypeLow = this.proxyTypeRaw.toLowerCase();
        this.withoutProxy = !this.useApifyProxyCfg && (this.proxyTypeLow.includes('without') || this.proxyTypeLow === 'none' || !this.rawInput);
        this.noVerify = !this.useApifyProxyCfg && this.proxyTypeLow === 'manual no verify';
        this.geoManual = String(input.proxyCountry || '').trim().toLowerCase() === 'manual';
        this.ccPrimary = (COUNTRY_MAP[input.proxyCountry] || 'us').toUpperCase();
        this.ccFallback = input.fallbackCountry && input.fallbackCountry !== 'No Fallback'
            ? (COUNTRY_MAP[input.fallbackCountry] || 'us').toUpperCase()
            : null;

        const useLow = String(input.proxyUse || 'Unique IPs').toLowerCase();
        this.reuse = useLow.includes('both') || useLow.includes('reuse');
        this.uniqueIp = useLow.includes('both') || useLow.includes('unique');

        this.claimedIps = new Set();
        this.manualProxies = [];
        this.bytesflowProxies = [];
        this.scrapeopsKeys = [];
        this.gologinKeys = [];
        this.floppyKeys = [];
        this.redscrapeKeys = [];

        this._categorize();
    }

    async init() {
        if (!this.useApifyProxyCfg) return;
        const { Actor } = await import('apify');
        this.apifyProxyConfiguration = await Actor.createProxyConfiguration(this.proxyConfigInput);
        const mode = this.proxyConfigInput.useApifyProxy
            ? `Apify Proxy (groups=${(this.proxyConfigInput.apifyProxyGroups || ['AUTO']).join(',')}, country=${this.proxyConfigInput.apifyProxyCountry || 'AUTO'})`
            : `Custom proxyUrls (${this.proxyConfigInput.proxyUrls.length})`;
        console.log(`[Proxy] Initialized proxyConfiguration -> ${mode}`);
    }

    _categorize() {
        if (this.useApifyProxyCfg || this.withoutProxy) return;
        const tokens = this.rawInput.split(/\s+/).map((t) => t.trim()).filter(Boolean);
        for (const item of tokens) {
            if (GOLOGIN_RE.test(item)) this.gologinKeys.push(item);
            else if (item.toLowerCase().includes('bytesflows.com')) this.bytesflowProxies.push(item);
            else if (REDSCRAPE_RE.test(item)) this.redscrapeKeys.push(item);
            else if (SCRAPEOPS_RE.test(item)) this.scrapeopsKeys.push(item);
            else if (FLOPPY_RE.test(item) && !item.includes(':') && !item.includes('@')) this.floppyKeys.push(item);
            else if (item.includes(':') || item.includes('@') || item.includes('://') || item.includes('.')) {
                this.manualProxies.push(item);
            }
        }
        if (this.geoManual) {
            this.manualProxies.push(...this.bytesflowProxies);
            this.bytesflowProxies = [];
            this.scrapeopsKeys = [];
            this.gologinKeys = [];
            this.floppyKeys = [];
            this.redscrapeKeys = [];
        }
    }

    async _buildCandidate(taskIndex, attempt) {
        if (this.apifyProxyConfiguration) {
            const sessionId = `t${taskIndex}_a${attempt}_${randLetters(5)}`;
            const url = await this.apifyProxyConfiguration.newUrl(sessionId);
            if (!url) return null;
            const parsed = parseProxyUrlFromApify(url);
            if (!parsed) return null;
            const provider = this.proxyConfigInput?.useApifyProxy ? 'apify-proxy' : 'proxy-urls';
            const expectedCc = String(this.proxyConfigInput?.apifyProxyCountry || this.ccPrimary || 'US').toUpperCase();
            return { ...parsed, provider, expectedCc };
        }

        const expectedCc = (attempt >= 7 && this.ccFallback && !this.geoManual) ? this.ccFallback : this.ccPrimary;
        const isMobile = this.proxyTypeLow === 'mobile';
        const isDc = this.proxyTypeLow === 'datacenter';

        if (this.manualProxies.length) {
            const idx = (taskIndex - 1 + attempt) % this.manualProxies.length;
            const parsed = parseGenericProxy(this.manualProxies[idx]);
            return parsed ? { ...parsed, provider: 'manual', expectedCc } : null;
        }
        if (this.bytesflowProxies.length) {
            const base = parseGenericProxy(this.bytesflowProxies[attempt % this.bytesflowProxies.length]);
            if (!base || !base.username) return null;
            const baseUser = (base.username.match(/^(?:u-)?([A-Za-z0-9]+)/)?.[1]) || base.username.split('-')[0];
            const username = `u-${baseUser}-loc-${expectedCc}-t-10-s-${randLetters(8)}`;
            return { ...base, username, provider: 'bytesflow', expectedCc };
        }
        if (this.scrapeopsKeys.length) {
            const key = this.scrapeopsKeys[(Math.floor(taskIndex / 15) + attempt) % this.scrapeopsKeys.length];
            let username = `scrapeops.country=${expectedCc.toLowerCase()}`;
            if (isMobile) username += '.mobile=true';
            else if (isDc) username += '.datacenter=true';
            username += `.sticky_session=t${taskIndex}${randLetters(4)}`;
            return {
                server: 'http://residential-proxy.scrapeops.io:8181',
                host: 'residential-proxy.scrapeops.io',
                port: 8181,
                scheme: 'http',
                username,
                password: key,
                provider: 'scrapeops',
                expectedCc,
            };
        }
        return null;
    }

    async acquire(taskIndex, log) {
        if (this.withoutProxy) {
            log?.('Proxy', 'Running direct (no proxy configured).');
            return {
                useProxy: false,
                provider: 'none',
                ip: 'direct',
                countryCode: 'US',
                locale: 'en-US',
                timezoneIana: 'UTC',
            };
        }

        const hasSupported = Boolean(
            this.apifyProxyConfiguration
            || this.manualProxies.length
            || this.bytesflowProxies.length
            || this.scrapeopsKeys.length
        );
        if (!hasSupported) {
            log?.('Proxy', 'No usable proxy configured — running direct (no proxy).');
            return {
                useProxy: false,
                provider: 'none',
                ip: 'direct',
                countryCode: 'US',
                locale: 'en-US',
                timezoneIana: 'UTC',
            };
        }

        const maxAttempts = this.noVerify ? 1 : (this.apifyProxyConfiguration ? 8 : 12);
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const cand = await this._buildCandidate(taskIndex, attempt);
            if (!cand) continue;

            if (this.noVerify) {
                const cc = cand.expectedCc || 'US';
                log?.('Proxy', `Using UNVERIFIED ${cand.provider} proxy ${cand.server} (Manual no verify — expected ${cc})`);
                return {
                    useProxy: true,
                    server: cand.server,
                    username: cand.username || undefined,
                    password: cand.password || undefined,
                    provider: cand.provider,
                    ip: 'unverified',
                    countryCode: cc,
                    locale: COUNTRY_LOCALE[cc] || 'en-US',
                    timezoneIana: randomTzForCountry(cc),
                };
            }

            const { request } = await import('playwright');
            let ctx;
            try {
                ctx = await request.newContext({
                    proxy: {
                        server: cand.server,
                        username: cand.username || undefined,
                        password: cand.password || undefined,
                    },
                    ignoreHTTPSErrors: true,
                    timeout: 15000,
                });
                const res = await ctx.get('http://ip-api.com/json/');
                if (res.ok()) {
                    const data = await res.json();
                    if (data?.status === 'success' && data.query) {
                        const ip = String(data.query);
                        const cc = String(data.countryCode || cand.expectedCc || 'US').toUpperCase();
                        const tz = String(data.timezone || randomTzForCountry(cc));
                        if (this.uniqueIp && this.claimedIps.has(ip)) {
                            log?.('Proxy', `IP ${ip} already claimed by another task — retrying`);
                            continue;
                        }
                        if (!this.apifyProxyConfiguration && !this.geoManual && this.ccFallback && cc !== cand.expectedCc) {
                            log?.('Proxy', `Country mismatch got ${cc} expected ${cand.expectedCc} — retrying`);
                            continue;
                        }
                        this.claimedIps.add(ip);
                        log?.('Proxy', `Verified ${cand.provider} (${cand.server}) -> ${ip} (${cc}, ${tz})`);
                        return {
                            useProxy: true,
                            server: cand.server,
                            username: cand.username || undefined,
                            password: cand.password || undefined,
                            provider: cand.provider,
                            ip,
                            countryCode: cc,
                            locale: COUNTRY_LOCALE[cc] || 'en-US',
                            timezoneIana: tz,
                        };
                    }
                }
                log?.('Proxy', `Attempt ${attempt + 1}/${maxAttempts} (${cand.server}) returned HTTP ${res.status()}`);
            } catch (err) {
                log?.('Proxy', `Attempt ${attempt + 1}/${maxAttempts} (${cand.server}) probe failed: ${err.message}`);
            } finally {
                await ctx?.dispose().catch(() => {});
            }
        }

        throw new Error(`Could not acquire a working proxy after ${maxAttempts} attempts`);
    }
}
