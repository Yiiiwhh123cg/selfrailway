import { Actor } from 'apify';
import { applyShortLinkTags } from './config/links.js';
import { buildTaskQueue } from './queue.js';
import { ProxyManager } from './proxies.js';
import { createBrowserSession } from './browser.js';
import { TaskDebugger } from './debug.js';
import { LiveViewServer } from './liveView.js';
import { sleep, waitForPageReady } from './utils/interactions.js';
import { clickSmartLinkInterstitial, isStillOnGateHost, isRedirectLoaderPage, waitForRedirectLoader } from './paths/smartLink.js';
import { runAdfxPath } from './paths/adfxsmrt.js';
import { runAvastPath, runAvastWebStep } from './paths/avast.js';
import { runDownloadEngine } from './paths/downloadEngine.js';
import { runClickOnlySession, runScrollSession, runSurfSession } from './paths/behaviors.js';

function parseFailureThreshold(raw) {
    const s = String(raw || '3 Consecutive Failures').trim();
    if (s.toLowerCase().startsWith('disabled')) return Infinity;
    const digits = s.replace(/\D+/g, '');
    const n = Number.parseInt(digits || '3', 10);
    return Math.max(1, Math.min(5, n));
}

async function runSingleTask({ task, input, proxyManager, kvStore, liveView, runId }) {
    const startedAt = Date.now();
    const dbg = new TaskDebugger({
        taskIndex: task.taskIndex,
        displayName: task.displayName,
        debugMode: input.debugMode ?? true,
        saveStepScreenshots: input.saveStepScreenshots ?? true,
        recordTrace: input.recordTrace || 'on_failure',
        kvStore,
        liveView,
        onLog: liveView ? (steps) => liveView.updateTask(task.taskIndex, { steps, screenshotUrls: dbg.screenshotUrls }) : null,
    });

    liveView?.updateTask(task.taskIndex, {
        displayName: task.displayName,
        softwareType: task.softwareType,
        actionMode: task.actionMode,
        status: 'running',
        url: task.targetUrl,
        proxy: 'acquiring…',
        download: 'none',
        steps: dbg.steps,
    });

    const result = {
        taskIndex: task.taskIndex,
        displayName: task.displayName,
        actionMode: task.actionMode,
        softwareType: task.softwareType,
        targetSource: task.targetSource || 'softwareChoice',
        postBehavior: task.postBehavior,
        profileTag: task.profileTag || null,
        status: 'failed',
        downloadTriggered: false,
        downloadMatchedFilter: false,
        downloadFilename: null,
        downloadUrl: null,
        blockedLeaks: 0,
        finalUrl: null,
        hostsSeen: [],
        proxyIp: null,
        proxyCountry: null,
        durationSec: 0,
        screenshotKeys: [],
        traceKey: null,
        error: null,
        steps: dbg.steps,
    };

    dbg.log('Target', `source=${result.targetSource} | linkName="${task.linkName}" | type=${task.softwareType} | url=${task.targetUrl}`);

    if (task.delaySeconds > 0) {
        dbg.log('Delay', `Consecutive same-type delay: sleeping ${task.delaySeconds}s`);
        await sleep(task.delaySeconds * 1000);
    }

    let session;
    let activePage = null;
    let stopFrameLoop = null;
    let failed = false;
    try {
        const proxyInfo = await proxyManager.acquire(task.taskIndex, (t, m) => dbg.log(t, m));
        result.proxyIp = proxyInfo.ip;
        result.proxyCountry = proxyInfo.countryCode;
        liveView?.updateTask(task.taskIndex, {
            proxy: `${proxyInfo.provider} | ${proxyInfo.ip} (${proxyInfo.countryCode})`,
        });

        const targetUrl = applyShortLinkTags(task.targetUrl, input.shortHosts || [], {
            runId,
            jobNum: task.taskIndex,
        });

        session = await createBrowserSession({ input, task, proxyInfo, dbg });
        const { context, downloadState, clearExtraReferer, navigateInitial, mouseState } = session;
        activePage = session.page;
        if (liveView) stopFrameLoop = liveView.attachPageLoop(task.taskIndex, activePage);

        const switchActivePage = (newPage) => {
            if (!newPage || newPage === activePage || newPage.isClosed()) return;
            activePage = newPage;
            stopFrameLoop?.();
            if (liveView) stopFrameLoop = liveView.attachPageLoop(task.taskIndex, activePage);
            dbg.log('Tab', `Switched active page to popup -> ${activePage.url().slice(0, 110)}`);
        };

        await navigateInitial(targetUrl);
        await waitForPageReady(activePage, { minWaitMs: 6000, maxWaitMs: 30000, log: (t, m) => dbg.log(t, m) });
        await dbg.screenshot(activePage, 'loaded');

        const installTimeoutSec = Math.max(30, Math.min(450, Number(input.installTimeoutSec || 120)));

        if (task.softwareType === 'adfxsmrt') {
            await runAdfxPath({
                page: activePage,
                actionMode: task.actionMode,
                downloadState,
                dbg,
                installTimeoutSec,
            });
        } else if (task.softwareType === 'avast' || task.softwareType === 'avast1') {
            if (task.actionMode === 'install') {
                await runAvastPath({
                    page: activePage,
                    isAvast1: task.softwareType === 'avast1',
                    actionMode: task.actionMode,
                    downloadState,
                    dbg,
                    installTimeoutSec,
                });
            } else {
                const clickRes = await clickSmartLinkInterstitial(activePage, dbg, { context });
                if (clickRes?.newPage) switchActivePage(clickRes.newPage);
                await waitForPageReady(activePage, { minWaitMs: 6000, maxWaitMs: 28000, log: (t, m) => dbg.log(t, m) });
                await dbg.screenshot(activePage, 'gate_passed');
                if (task.actionMode === 'click') {
                    await runAvastWebStep({ page: activePage, actionMode: 'click', downloadState, dbg });
                }
            }
        } else if (task.softwareType === 'opera_smart_link') {
            await sleep(8000);
            await dbg.screenshot(activePage, 'before_click');
            const firstClick = await clickSmartLinkInterstitial(activePage, dbg, { context });
            if (firstClick?.newPage) switchActivePage(firstClick.newPage);
            await dbg.screenshot(activePage, 'after_click');

            // If we landed on show.php / "Loading Offer..", follow meta/JS redirect fast or wait cleanly
            if (await isRedirectLoaderPage(activePage)) {
                const loaderRes = await waitForRedirectLoader(activePage, { context, dbg, maxWaitMs: 30000 });
                if (loaderRes.newPage) switchActivePage(loaderRes.newPage);
                await dbg.screenshot(activePage, 'after_redirect');
            } else {
                await waitForPageReady(activePage, { minWaitMs: 6000, maxWaitMs: 28000, log: (t, m) => dbg.log(t, m) });
            }

            if (isStillOnGateHost(activePage.url())) {
                if (await isRedirectLoaderPage(activePage)) {
                    const loaderRes2 = await waitForRedirectLoader(activePage, { context, dbg, maxWaitMs: 20000 });
                    if (loaderRes2.newPage) switchActivePage(loaderRes2.newPage);
                } else {
                    dbg.log('SmartLink', `Still on gate host (${activePage.url().slice(0, 80)}) — retrying once`);
                    const retryClick = await clickSmartLinkInterstitial(activePage, dbg, { context });
                    if (retryClick?.newPage) switchActivePage(retryClick.newPage);
                    await waitForPageReady(activePage, { minWaitMs: 4000, maxWaitMs: 20000, log: (t, m) => dbg.log(t, m) });
                }
            }
            await dbg.screenshot(activePage, 'smartlink_dest');
            if (task.actionMode === 'install') {
                await sleep(5000);
                await runDownloadEngine({ page: activePage, softwareType: task.softwareType, downloadState, dbg, installTimeoutSec });
            } else {
                await sleep(8000);
            }
        } else {
            if (task.actionMode === 'install') {
                await sleep(8000);
                await runDownloadEngine({ page: activePage, softwareType: task.softwareType, downloadState, dbg, installTimeoutSec });
            } else {
                await sleep(5000);
            }
        }

        if (task.actionMode === 'click' || task.actionMode === 'surf') {
            if (task.postBehavior === 'surf') {
                await runSurfSession({ page: activePage, mouseState, profileTag: task.profileTag, clearExtraReferer, dbg });
            } else if (task.postBehavior === 'scroll') {
                await runScrollSession({ page: activePage, mouseState, clearExtraReferer, dbg });
            } else {
                await runClickOnlySession({ page: activePage, dbg });
            }
            result.status = 'success';
        } else {
            result.downloadTriggered = downloadState.triggered;
            result.downloadMatchedFilter = downloadState.matched;
            result.downloadFilename = downloadState.filename;
            result.downloadUrl = downloadState.url;
            result.status = downloadState.triggered ? 'success' : 'no_download';
            if (!downloadState.triggered) failed = true;
            liveView?.updateTask(task.taskIndex, {
                download: downloadState.triggered ? `${downloadState.filename} (cancelled)` : 'not triggered',
            });
        }

        result.blockedLeaks = downloadState.blockedLeaks;
        result.finalUrl = activePage.url();
        result.hostsSeen = session.hostsSeen;
        await dbg.screenshot(activePage, result.status);
    } catch (err) {
        failed = true;
        result.status = 'error';
        result.error = err?.message || String(err);
        dbg.log('Error', result.error);
        if (activePage) {
            result.finalUrl = activePage.url();
            result.hostsSeen = session?.hostsSeen || [];
            await dbg.screenshot(activePage, 'error');
        }
    } finally {
        stopFrameLoop?.();
        if (session?.context) {
            result.traceKey = await dbg.finishTracing(session.context, failed);
        }
        await session?.context?.close().catch(() => {});
        await session?.browser?.close().catch(() => {});
        result.durationSec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
        result.screenshotKeys = dbg.screenshotKeys;
        liveView?.updateTask(task.taskIndex, { status: result.status, url: result.finalUrl || task.targetUrl });
    }

    await Actor.pushData(result);
    return !failed;
}

await Actor.main(async () => {
    const input = (await Actor.getInput()) || {};
    const queue = buildTaskQueue(input);
    const maxConcurrency = Math.max(1, Math.min(10, Number.parseInt(input.maxConcurrency ?? 1, 10) || 1));
    const failThreshold = parseFailureThreshold(input.consecutiveFailuresCancel);
    const runId = process.env.APIFY_ACTOR_RUN_ID || `local-${Date.now()}`;

    if (queue.length === 0) {
        console.log('No tasks configured (numInstalls=0, numClicks=0, numSurfs=0). Exiting.');
        return;
    }

    console.log(`Queued ${queue.length} task(s) | maxConcurrency=${maxConcurrency} | failThreshold=${failThreshold}`);
    console.log(`Target source=${queue[0].targetSource} | linkName="${queue[0].linkName}" | type=${queue[0].softwareType} | url=${queue[0].targetUrl}`);
    console.log(`Browser config: type=${input.browserType || 'chromium'} | useChrome=${Boolean(input.useChrome)} | headless=${input.headedLiveView ? false : (input.headless !== false)} | ignoreSSL=${Boolean(input.ignoreSslErrors)} | ignoreCORS=${Boolean(input.ignoreCorsAndCsp)}`);

    const liveView = input.liveView === false ? null : new LiveViewServer();
    liveView?.start();

    const proxyManager = new ProxyManager(input);
    await proxyManager.init();
    const kvStore = await Actor.openKeyValueStore();

    let nextIdx = 0;
    let consecutiveFailures = 0;
    let aborted = false;

    const worker = async () => {
        while (!aborted) {
            const idx = nextIdx;
            if (idx >= queue.length) break;
            nextIdx += 1;

            const task = queue[idx];
            const ok = await runSingleTask({ task, input, proxyManager, kvStore, liveView, runId });
            if (ok) {
                consecutiveFailures = 0;
            } else {
                consecutiveFailures += 1;
                if (consecutiveFailures >= failThreshold) {
                    console.log(`Failure guard triggered: ${consecutiveFailures} consecutive failed tasks. Aborting remaining queue.`);
                    aborted = true;
                }
            }
        }
    };

    const workers = Array.from({ length: Math.min(maxConcurrency, queue.length) }, () => worker());
    await Promise.all(workers);

    liveView?.stop();
    console.log(`Run finished. Completed=${nextIdx}/${queue.length} aborted=${aborted}`);
});
