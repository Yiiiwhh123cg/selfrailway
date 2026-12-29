import { chromium, firefox, webkit } from 'playwright';
import { wildcardToRegex } from './config/links.js';
import { parseUrlHost } from './utils/interactions.js';

function cleanRefUrl(val) {
    const ru = String(val || '').trim();
    if (!ru) return '';
    if (/^(https?|android-app):\/\//i.test(ru)) return ru;
    if (/^[a-z][a-z0-9+.-]*:/i.test(ru)) return '';
    return ru.includes('.') ? `https://${ru.replace(/^\/+/, '')}` : '';
}

export function parseRefConfig(input, jobNum = 1) {
    let meta = {};
    const rm = String(input.refMeta || '').trim();
    if (rm.startsWith('{')) {
        try {
            const p = JSON.parse(rm);
            if (p && typeof p === 'object') meta = p;
        } catch {
            // ignore invalid json
        }
    }
    let rawUrl = String(input.refUrl || '').trim();
    if (rawUrl.startsWith('{')) {
        try {
            const pu = JSON.parse(rawUrl);
            if (pu && typeof pu === 'object') {
                meta = { ...pu, ...meta };
                rawUrl = '';
            }
        } catch {
            // ignore
        }
    }
    let rawUa = String(input.refUa || '').trim();
    if (Array.isArray(meta.pool) && meta.pool.length > 0) {
        const idx = (Math.max(1, Number(jobNum) || 1) - 1) % meta.pool.length;
        if (meta.pool[idx] && typeof meta.pool[idx] === 'object') {
            meta = { ...meta, ...meta.pool[idx] };
            rawUrl = '';
            rawUa = '';
        }
    }

    const refUrl = cleanRefUrl(rawUrl || meta.ref_url || meta.referer || meta.referrer || '');
    const refUa = (rawUa || String(meta.ref_ua || meta.user_agent || meta.userAgent || '')).trim();
    const uam = meta.userAgentMetadata || meta.user_agent_metadata;
    const mtp = meta.maxTouchPoints ?? meta.max_touch_points ?? null;
    return {
        refUrl,
        refUa,
        platform: String(meta.platform || meta.navPlatform || 'Win32').trim(),
        acceptLanguage: String(meta.accept_language || meta.acceptLanguage || '').trim(),
        hideUad: Boolean(meta.hide_uad),
        maxTouchPoints: mtp !== null && /^\d+$/.test(String(mtp)) ? Number(mtp) : null,
        userAgentMetadata: uam && typeof uam === 'object' ? uam : null,
    };
}

export async function createBrowserSession({ input, task, proxyInfo, dbg }) {
    const isInstall = task.actionMode === 'install';
    const refCfg = parseRefConfig(input, task.taskIndex);
    const applyMasking = Boolean(input.applyMasking);
    const browserTypeName = String(input.browserType || 'chromium').toLowerCase();
    const useChrome = browserTypeName === 'chromium' && Boolean(input.useChrome);
    const headless = input.headedLiveView ? false : (input.headless !== false);
    const ignoreSslErrors = Boolean(input.ignoreSslErrors);
    const ignoreCorsAndCsp = Boolean(input.ignoreCorsAndCsp);
    const slowMo = Math.max(0, Number(input.slowMoMs || 0));

    const locale = applyMasking ? (proxyInfo.locale || 'en-US') : 'en-US';
    const primaryLang = locale.split('-')[0].toLowerCase();
    const acceptLang = refCfg.acceptLanguage || `${locale},${primaryLang};q=0.9,en;q=0.8`;

    const launchOpts = {
        headless,
        slowMo,
    };

    if (browserTypeName === 'chromium') {
        const launchArgs = [
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-sync',
            '--disable-blink-features=AutomationControlled',
            '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
            '--disable-quic',
            '--dns-prefetch-disable',
            `--lang=${locale}`,
            `--accept-lang=${acceptLang}`,
        ];
        if (ignoreCorsAndCsp) launchArgs.push('--disable-web-security');
        if (ignoreSslErrors) launchArgs.push('--ignore-certificate-errors');
        launchOpts.args = launchArgs;
        if (useChrome) launchOpts.channel = 'chrome';
    }

    const engine = browserTypeName === 'firefox'
        ? firefox
        : (browserTypeName === 'webkit' ? webkit : chromium);

    dbg.log(
        'Browser',
        `Launching ${browserTypeName}${useChrome ? ' (Chrome)' : ''} | headless=${headless} | ignoreSSL=${ignoreSslErrors} | ignoreCORS=${ignoreCorsAndCsp} | slowMo=${slowMo}ms | proxy=${proxyInfo.useProxy ? proxyInfo.server : 'direct'}`
    );

    const browser = await engine.launch(launchOpts);

    const contextOpts = {
        viewport: { width: 1280, height: 720 },
        acceptDownloads: isInstall,
        locale,
        timezoneId: applyMasking ? (proxyInfo.timezoneIana || 'UTC') : 'UTC',
        ignoreHTTPSErrors: ignoreSslErrors,
        bypassCSP: ignoreCorsAndCsp,
        userAgent: refCfg.refUa || undefined,
    };

    if (proxyInfo.useProxy && proxyInfo.server) {
        contextOpts.proxy = {
            server: proxyInfo.server,
            username: proxyInfo.username || undefined,
            password: proxyInfo.password || undefined,
        };
    }

    const context = await browser.newContext(contextOpts);
    await dbg.startTracing(context);

    const page = await context.newPage();
    await dbg.attachOverlay(page);

    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });

    // Option B CDP overrides (Chromium only)
    let cdp = null;
    let refCleared = false;
    if (browserTypeName === 'chromium' && (refCfg.refUa || refCfg.userAgentMetadata || refCfg.refUrl)) {
        cdp = await context.newCDPSession(page).catch(() => null);
        if (cdp) {
            await cdp.send('Page.enable').catch(() => {});
            await cdp.send('Network.enable').catch(() => {});

            if (refCfg.refUa || refCfg.userAgentMetadata) {
                const uaParams = {
                    userAgent: refCfg.refUa || await page.evaluate(() => navigator.userAgent),
                    acceptLanguage: acceptLang,
                    platform: refCfg.platform || 'Win32',
                };
                if (refCfg.userAgentMetadata) uaParams.userAgentMetadata = refCfg.userAgentMetadata;
                await cdp.send('Emulation.setUserAgentOverride', uaParams).catch((e) => {
                    dbg.log('CDP', `UA override skipped: ${e.message}`);
                });
                if (refCfg.hideUad) {
                    await page.addInitScript(() => {
                        try { Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined, configurable: true }); } catch {}
                    });
                }
                if (refCfg.maxTouchPoints !== null) {
                    const mtp = refCfg.maxTouchPoints;
                    await page.addInitScript((val) => {
                        try { Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => val, configurable: true }); } catch {}
                    }, mtp);
                }
            }

            if (refCfg.refUrl) {
                await cdp.send('Network.setExtraHTTPHeaders', { headers: { Referer: refCfg.refUrl } }).catch(() => {});
                const shortHosts = (input.shortHosts || []).map((h) => String(h).trim().toLowerCase());
                await page.addInitScript(({ ref, hosts }) => {
                    try {
                        const orig = Object.getOwnPropertyDescriptor(Document.prototype, 'referrer')?.get;
                        Object.defineProperty(Document.prototype, 'referrer', {
                            get() {
                                const cur = orig ? orig.call(this) : '';
                                if (!cur) return ref;
                                try {
                                    const h = new URL(cur).host.toLowerCase();
                                    if (hosts.includes(h)) return ref;
                                } catch {}
                                return cur;
                            },
                            configurable: true,
                        });
                    } catch {}
                }, { ref: refCfg.refUrl, hosts: shortHosts });
            }
            dbg.log('CDP', `Option B active | referer=${refCfg.refUrl || 'none'} | uaOverride=${Boolean(refCfg.refUa)}`);
        }
    }

    const clearExtraReferer = async () => {
        if (refCleared || !refCfg.refUrl || !cdp) return;
        refCleared = true;
        await cdp.send('Network.setExtraHTTPHeaders', { headers: {} }).catch(() => {});
        dbg.log('CDP', 'Cleared extra Referer header before in-site scrolling/surfing');
    };

    const hostsSeen = [];
    const recordUrl = (url, source) => {
        const { host } = parseUrlHost(url);
        if (!host || host === '__internal__') return;
        if (!hostsSeen.includes(host) && hostsSeen.length < 15) {
            hostsSeen.push(host);
            dbg.log('LANDING-SEEN', `${source}: ${host} (${url.slice(0, 120)})`);
        }
    };
    const attachNetDebug = (targetPage, label = 'main') => {
        targetPage.on('pageerror', (err) => {
            dbg.log('PageErr', `[${label}] ${(err?.message || String(err)).slice(0, 140)}`);
        });
        targetPage.on('console', (msg) => {
            if (msg.type() === 'error') {
                dbg.log('Console', `[${label}] ${msg.text().slice(0, 140)}`);
            }
        });
        targetPage.on('requestfailed', (req) => {
            const u = req.url();
            const rt = req.resourceType();
            if (rt === 'document' || rt === 'script' || rt === 'xhr' || rt === 'fetch') {
                dbg.log('NetFail', `[${label}] ${rt} ${req.failure()?.errorText || 'failed'} -> ${u.slice(0, 110)}`);
            }
        });
        targetPage.on('response', (res) => {
            const st = res.status();
            const u = res.url();
            const rt = res.request().resourceType();
            if (rt === 'document' && (st >= 300 || u.includes('show.php'))) {
                const loc = res.headers()['location'] || '';
                dbg.log('Net', `[${label}] HTTP ${st} ${u.slice(0, 100)}${loc ? ` -> ${loc.slice(0, 100)}` : ''}`);
            } else if (st >= 400 && (rt === 'script' || rt === 'xhr' || rt === 'fetch')) {
                dbg.log('Net', `[${label}] HTTP ${st} ${rt} ${u.slice(0, 100)}`);
            }
        });
    };
    attachNetDebug(page, 'main');
    page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) recordUrl(frame.url(), 'nav');
    });

    const exeRegex = wildcardToRegex(task.exeFilter || '*.exe');
    const downloadState = {
        triggered: false,
        matched: false,
        filename: null,
        url: null,
        blockedLeaks: 0,
    };

    const attachDownloadHandler = (targetPage) => {
        targetPage.on('download', async (download) => {
            const filename = download.suggestedFilename() || 'unknown';
            const dlUrl = download.url() || '';
            if (isInstall) {
                const isMatch = exeRegex.test(filename);
                dbg.log('Download', `Event started: '${filename}' | filter=${task.exeFilter} | match=${isMatch}`);
                if (!downloadState.triggered) {
                    downloadState.triggered = true;
                    downloadState.matched = isMatch;
                    downloadState.filename = filename;
                    downloadState.url = dlUrl;
                }
                await download.cancel().catch(() => {});
                dbg.log('Download', `Cancelled '${filename}' immediately after confirming start`);
            } else {
                downloadState.blockedLeaks += 1;
                await download.cancel().catch(() => {});
                dbg.log('AntiDL', `Blocked & cancelled download leak in ${task.actionMode} mode: '${filename}'`);
            }
        });
    };
    attachDownloadHandler(page);

    context.on('page', (newPage) => {
        attachDownloadHandler(newPage);
        dbg.attachOverlay(newPage).catch(() => {});
        attachNetDebug(newPage, 'popup');
        newPage.on('framenavigated', (frame) => {
            if (frame === newPage.mainFrame()) recordUrl(frame.url(), 'popup');
        });
    });

    const navigateInitial = async (url) => {
        dbg.log('Navigate', `Opening ${url}`);
        if (refCfg.refUrl) {
            await page.goto(url, { referer: refCfg.refUrl, waitUntil: 'domcontentloaded', timeout: 45000 });
        } else {
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        }
        const title = await page.title().catch(() => '');
        dbg.log('Page', `Loaded URL=${page.url()} | title="${title.slice(0, 80)}"`);
        recordUrl(page.url(), 'initial');
    };

    return {
        browser,
        context,
        page,
        cdp,
        refCfg,
        hostsSeen,
        downloadState,
        clearExtraReferer,
        navigateInitial,
        mouseState: { mouseX: 640, mouseY: 360 },
    };
}
