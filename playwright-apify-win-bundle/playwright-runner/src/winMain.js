import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { applyShortLinkTags, resolveTarget, wildcardToRegex } from './config/links.js';
import { TaskDebugger } from './debug.js';
import { sleep, waitForPageReady, parseUrlHost } from './utils/interactions.js';
import { clickSmartLinkInterstitial, isStillOnGateHost, isRedirectLoaderPage, waitForRedirectLoader } from './paths/smartLink.js';
import { runAdfxPath } from './paths/adfxsmrt.js';
import { runAvastPath, runAvastWebStep } from './paths/avast.js';
import { runDownloadEngine } from './paths/downloadEngine.js';
import { runClickOnlySession, runScrollSession, runSurfSession } from './paths/behaviors.js';

function envStr(name, fallback = '') {
    return String(process.env[name] ?? fallback).trim();
}

function buildProxyConfig() {
    const mode = envStr('PROXY_MODE', 'apify').toLowerCase();
    if (mode === 'none' || mode === 'direct') {
        return { useProxy: false, provider: 'direct', server: '', username: '', password: '', countryCode: '' };
    }
    const country = envStr('PROXY_COUNTRY', '').toUpperCase();
    if (mode === 'custom') {
        const raw = envStr('CUSTOM_PROXIES', '');
        const lines = raw.split(/[\r\n]+/).map((s) => s.trim()).filter(Boolean);
        if (lines.length) {
            const pick = lines[Math.floor(Math.random() * lines.length)];
            const u = new URL(pick.includes('://') ? pick : `http://${pick}`);
            return {
                useProxy: true,
                provider: 'custom',
                server: `${u.protocol}//${u.hostname}:${u.port || 80}`,
                username: decodeURIComponent(u.username || ''),
                password: decodeURIComponent(u.password || ''),
                countryCode: country,
            };
        }
        return { useProxy: false, provider: 'direct', server: '', username: '', password: '', countryCode: '' };
    }
    // Apify Proxy (default)
    const password = envStr('APIFY_PROXY_PASSWORD', '');
    if (!password) {
        console.log('[Proxy] APIFY_PROXY_PASSWORD secret not set — falling back to direct connection');
        return { useProxy: false, provider: 'direct', server: '', username: '', password: '', countryCode: '' };
    }
    const groupsRaw = envStr('APIFY_PROXY_GROUPS', 'RESIDENTIAL');
    const groups = groupsRaw.split(',').map((g) => g.trim()).filter(Boolean);
    const parts = [];
    if (groups.length) parts.push(`groups-${groups.join('+')}`);
    if (country && /^[A-Z]{2}$/.test(country)) parts.push(`country-${country}`);
    parts.push(`session-zt_${Date.now()}_${Math.floor(Math.random() * 9999)}`);
    return {
        useProxy: true,
        provider: 'apify-proxy',
        server: 'http://proxy.apify.com:8000',
        username: parts.join(','),
        password,
        countryCode: country || 'AUTO',
    };
}

function parseRefInputs() {
    let refUrl = envStr('REF_URL');
    let refUa = envStr('REF_UA');
    let meta = {};
    const rm = envStr('REF_META');
    if (rm.startsWith('{')) {
        try { meta = JSON.parse(rm) || {}; } catch {}
    }
    if (Array.isArray(meta.pool) && meta.pool.length > 0) {
        const idx = Math.max(0, (Number(envStr('JOB_IDX', '1')) || 1) - 1) % meta.pool.length;
        const p = meta.pool[idx];
        if (p && typeof p === 'object') {
            meta = { ...meta, ...p };
            refUrl = p.ref_url || p.referer || refUrl;
            refUa = p.ref_ua || p.user_agent || p.userAgent || refUa;
        }
    }
    refUrl = refUrl || String(meta.ref_url || meta.referer || '').trim();
    refUa = refUa || String(meta.ref_ua || meta.user_agent || meta.userAgent || '').trim();
    return {
        refUrl,
        refUa,
        platform: String(meta.platform || meta.navPlatform || 'Win32'),
        hideUad: Boolean(meta.hide_uad),
        maxTouchPoints: typeof meta.maxTouchPoints === 'number' ? meta.maxTouchPoints : null,
        userAgentMetadata: meta.userAgentMetadata || null,
    };
}

async function run() {
    const jobIdx = Math.max(1, Number(envStr('JOB_IDX', '1')) || 1);
    const actionMode = envStr('ACTION_MODE', 'install').toLowerCase(); // install | click | surf
    const isInstall = actionMode === 'install';
    const postBehavior = envStr('POST_BEHAVIOR', 'none').toLowerCase();
    const installTimeoutSec = Math.max(30, Math.min(450, Number(envStr('INSTALL_TIMEOUT_SEC', '120')) || 120));
    const browserType = envStr('BROWSER_TYPE', 'chromium').toLowerCase();
    const headless = envStr('HEADLESS', 'false').toLowerCase() === 'true';
    const ignoreSsl = envStr('IGNORE_SSL_ERRORS', 'false').toLowerCase() === 'true';
    const ignoreCors = envStr('IGNORE_CORS_CSP', 'false').toLowerCase() === 'true';
    const outDir = path.resolve(envStr('ARTIFACTS_DIR', 'artifacts'));
    const dlDir = path.resolve(envStr('DOWNLOAD_DIR', path.join(os.tmpdir(), 'zt-downloads')));
    await fs.mkdir(outDir, { recursive: true });
    await fs.mkdir(dlDir, { recursive: true });

    const target = resolveTarget({
        softwareChoice: envStr('SOFTWARE_CHOICE', '04 Opera - Oliver'),
        manualSoftwareUrl: envStr('MANUAL_SOFTWARE_URL', ''),
    });
    const targetUrl = applyShortLinkTags(target.targetUrl, [], {
        runId: envStr('GITHUB_RUN_ID', `gh-${Date.now()}`),
        jobNum: jobIdx,
    });

    const dbg = new TaskDebugger({
        taskIndex: jobIdx,
        displayName: `GH-${jobIdx}-${actionMode}`,
        outDir,
        recordTrace: 'always',
    });

    const proxy = buildProxyConfig();
    const refCfg = parseRefInputs();
    dbg.log('Target', `mode=${actionMode} | type=${target.softwareType} | source=${target.targetSource} | url=${targetUrl}`);
    dbg.log('Proxy', proxy.useProxy ? `${proxy.provider} | server=${proxy.server} | user=${proxy.username}` : 'direct');

    // Choose Playwright engine & channel (use msedge on windows-11-arm when requested or auto)
    let engine = chromium;
    let channel = undefined;
    if (browserType === 'firefox') engine = firefox;
    else if (browserType === 'webkit') engine = webkit;
    else if (browserType === 'msedge') channel = 'msedge';
    else if (browserType === 'chrome') channel = 'chrome';

    const launchOpts = { headless, channel };
    if (engine === chromium) {
        launchOpts.args = [
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-blink-features=AutomationControlled',
            '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
            '--disable-quic',
            ...(ignoreSsl ? ['--ignore-certificate-errors'] : []),
            ...(ignoreCors ? ['--disable-web-security'] : []),
        ];
    }

    const browser = await engine.launch(launchOpts);
    const contextOpts = {
        viewport: { width: 1280, height: 720 },
        acceptDownloads: true,
        ignoreHTTPSErrors: ignoreSsl,
        bypassCSP: ignoreCors,
        userAgent: refCfg.refUa || undefined,
    };
    if (proxy.useProxy) {
        contextOpts.proxy = {
            server: proxy.server,
            username: proxy.username || undefined,
            password: proxy.password || undefined,
        };
    }

    const context = await browser.newContext(contextOpts);
    await dbg.startTracing(context);
    const page = await context.newPage();
    await dbg.attachOverlay(page);

    const exeRegex = wildcardToRegex(target.exeFilter || '*.exe');
    const downloadState = {
        triggered: false,
        matched: false,
        filename: null,
        url: null,
        savedPath: null,
        sizeBytes: 0,
        sha256: null,
        blockedLeaks: 0,
    };
    const pendingSaves = [];

    const attachPageHandlers = (p, label = 'main') => {
        p.on('pageerror', (e) => dbg.log('PageErr', `[${label}] ${(e?.message || String(e)).slice(0, 140)}`));
        p.on('console', (m) => { if (m.type() === 'error') dbg.log('Console', `[${label}] ${m.text().slice(0, 140)}`); });
        p.on('requestfailed', (req) => {
            const rt = req.resourceType();
            if (rt === 'document' || rt === 'script' || rt === 'xhr' || rt === 'fetch') {
                dbg.log('NetFail', `[${label}] ${rt} ${req.failure()?.errorText || 'failed'} -> ${req.url().slice(0, 110)}`);
            }
        });
        p.on('response', (res) => {
            const st = res.status();
            const rt = res.request().resourceType();
            if (rt === 'document' && (st >= 300 || res.url().includes('show.php'))) {
                const loc = res.headers()['location'] || '';
                dbg.log('Net', `[${label}] HTTP ${st} ${res.url().slice(0, 100)}${loc ? ` -> ${loc.slice(0, 100)}` : ''}`);
            }
        });
        p.on('download', (download) => {
            const filename = download.suggestedFilename() || 'installer.exe';
            const dlUrl = download.url() || '';
            if (!isInstall) {
                downloadState.blockedLeaks += 1;
                download.cancel().catch(() => {});
                dbg.log('AntiDL', `Cancelled leaked download in ${actionMode} mode: '${filename}'`);
                return;
            }
            const isMatch = exeRegex.test(filename);
            dbg.log('Download', `Started '${filename}' | filter=${target.exeFilter} | match=${isMatch}`);
            downloadState.triggered = true;
            downloadState.matched = isMatch;
            downloadState.filename = filename;
            downloadState.url = dlUrl;
            const saveTask = (async () => {
                const dest = path.join(dlDir, filename);
                await download.saveAs(dest);
                const buf = await fs.readFile(dest);
                downloadState.savedPath = dest;
                downloadState.sizeBytes = buf.length;
                downloadState.sha256 = crypto.createHash('sha256').update(buf).digest('hex');
                dbg.log('Download', `Saved to Windows disk: ${dest} (${buf.length} bytes | sha256=${downloadState.sha256.slice(0, 16)}...)`);
            })().catch((err) => {
                dbg.log('Download', `saveAs failed: ${err.message}`);
            });
            pendingSaves.push(saveTask);
        });
    };

    attachPageHandlers(page, 'main');
    let activePage = page;
    context.on('page', (np) => {
        attachPageHandlers(np, 'popup');
        dbg.attachOverlay(np).catch(() => {});
    });

    const switchActivePage = (np) => {
        if (!np || np === activePage || np.isClosed()) return;
        activePage = np;
        dbg.log('Tab', `Switched active page to popup -> ${activePage.url().slice(0, 110)}`);
    };

    let failed = false;
    try {
        dbg.log('Navigate', `Opening ${targetUrl}`);
        if (refCfg.refUrl) {
            await activePage.goto(targetUrl, { referer: refCfg.refUrl, waitUntil: 'domcontentloaded', timeout: 45000 });
        } else {
            await activePage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        }
        await waitForPageReady(activePage, { minWaitMs: 6000, maxWaitMs: 30000, log: (t, m) => dbg.log(t, m) });
        await dbg.screenshot(activePage, 'loaded');

        if (target.softwareType === 'adfxsmrt') {
            await runAdfxPath({ page: activePage, actionMode, downloadState, dbg, installTimeoutSec });
        } else if (target.softwareType === 'avast' || target.softwareType === 'avast1') {
            if (isInstall) {
                await runAvastPath({ page: activePage, isAvast1: target.softwareType === 'avast1', actionMode, downloadState, dbg, installTimeoutSec });
            } else {
                const c = await clickSmartLinkInterstitial(activePage, dbg, { context });
                if (c?.newPage) switchActivePage(c.newPage);
                await waitForPageReady(activePage, { minWaitMs: 6000, maxWaitMs: 28000, log: (t, m) => dbg.log(t, m) });
                await dbg.screenshot(activePage, 'gate_passed');
                if (actionMode === 'click') await runAvastWebStep({ page: activePage, actionMode: 'click', downloadState, dbg });
            }
        } else if (target.softwareType === 'opera_smart_link') {
            await sleep(8000);
            await dbg.screenshot(activePage, 'before_click');
            const first = await clickSmartLinkInterstitial(activePage, dbg, { context });
            if (first?.newPage) switchActivePage(first.newPage);
            await dbg.screenshot(activePage, 'after_click');

            if (await isRedirectLoaderPage(activePage)) {
                const lr = await waitForRedirectLoader(activePage, { context, dbg, maxWaitMs: 30000 });
                if (lr.newPage) switchActivePage(lr.newPage);
                await dbg.screenshot(activePage, 'after_redirect');
            } else {
                await waitForPageReady(activePage, { minWaitMs: 6000, maxWaitMs: 28000, log: (t, m) => dbg.log(t, m) });
            }

            if (isStillOnGateHost(activePage.url()) && !await isRedirectLoaderPage(activePage)) {
                const retry = await clickSmartLinkInterstitial(activePage, dbg, { context });
                if (retry?.newPage) switchActivePage(retry.newPage);
                await waitForPageReady(activePage, { minWaitMs: 4000, maxWaitMs: 20000, log: (t, m) => dbg.log(t, m) });
            }
            await dbg.screenshot(activePage, 'smartlink_dest');
            if (isInstall) {
                await sleep(5000);
                await runDownloadEngine({ page: activePage, softwareType: target.softwareType, downloadState, dbg, installTimeoutSec });
            } else {
                await sleep(6000);
            }
        } else if (isInstall) {
            await sleep(6000);
            await runDownloadEngine({ page: activePage, softwareType: target.softwareType, downloadState, dbg, installTimeoutSec });
        }

        if (isInstall && pendingSaves.length) {
            dbg.log('Download', `Waiting for ${pendingSaves.length} download(s) to finish saving to disk...`);
            await Promise.all(pendingSaves);
        } else if (!isInstall) {
            if (postBehavior === 'surf') await runSurfSession({ page: activePage, mouseState: { mouseX: 640, mouseY: 360 }, clearExtraReferer: async () => {}, dbg });
            else if (postBehavior === 'scroll') await runScrollSession({ page: activePage, mouseState: { mouseX: 640, mouseY: 360 }, clearExtraReferer: async () => {}, dbg });
            else await runClickOnlySession({ page: activePage, dbg });
        }

        await dbg.screenshot(activePage, isInstall ? (downloadState.savedPath ? 'downloaded' : 'no_download') : 'done');
        if (isInstall && !downloadState.savedPath) failed = true;
    } catch (err) {
        failed = true;
        dbg.log('Error', err?.message || String(err));
        await dbg.screenshot(activePage, 'error');
    } finally {
        await dbg.finishTracing(context, failed);
        await context.close().catch(() => {});
        await browser.close().catch(() => {});
        const summary = {
            jobIdx,
            actionMode,
            softwareType: target.softwareType,
            targetUrl,
            finalUrl: activePage?.url() || '',
            proxyProvider: proxy.provider,
            proxyCountry: proxy.countryCode,
            download: downloadState,
            failed,
            screenshots: dbg.screenshotKeys,
            trace: dbg.traceKey,
        };
        await fs.writeFile(path.join(outDir, 'downloaded_installer.json'), JSON.stringify(summary, null, 2));
        console.log(JSON.stringify(summary, null, 2));
    }

    if (failed) process.exit(1);
}

run();
