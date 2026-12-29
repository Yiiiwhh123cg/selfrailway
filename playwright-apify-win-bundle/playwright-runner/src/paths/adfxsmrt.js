import {
    ADFX_GATE_HOST_FRAGMENTS,
    ADFX_UNLOCK_COUNTDOWN_KEYWORDS,
    CONTINUE_TO_FILE_KEYWORDS,
    DOWNLOAD_BUTTON_KEYWORDS,
} from '../config/links.js';
import {
    collectPageText,
    findAndClickControl,
    sleep,
    waitForPageReady,
} from '../utils/interactions.js';
import { runDownloadEngine, tryClickExtensionInstall } from './downloadEngine.js';

async function hasUnlockCountdown(page) {
    const blob = await collectPageText(page, 3000);
    if (!blob) return false;
    if (ADFX_UNLOCK_COUNTDOWN_KEYWORDS.some((kw) => blob.includes(kw))) return true;
    return /unlocks?\s+in\s+\d+\s*(s|sec|secs|second|seconds)?/i.test(blob);
}

async function continueButtonVisible(page) {
    const blob = await collectPageText(page, 3000);
    return CONTINUE_TO_FILE_KEYWORDS.some((kw) => blob.includes(kw));
}

async function stillOnAdfxGate(page) {
    const url = (page.url() || '').toLowerCase();
    if (ADFX_GATE_HOST_FRAGMENTS.some((h) => url.includes(h))) return true;
    if (await hasUnlockCountdown(page)) return true;
    if (await continueButtonVisible(page)) return true;
    return false;
}

async function clickContinueToYourFile(page, dbg) {
    // 1. Keyword scan (ignoring countdown labels)
    const clicked = await findAndClickControl(page, {
        keywords: CONTINUE_TO_FILE_KEYWORDS,
        negKeywords: ADFX_UNLOCK_COUNTDOWN_KEYWORDS,
        maxTextLen: 80,
        tag: 'AdfxContinue',
        log: (t, m) => dbg.log(t, m),
    });
    if (clicked) return true;

    // 2. Bottom-right region button scan (x > 45%, y > 65%)
    const vp = page.viewportSize() || { width: 1366, height: 768 };
    const regionHit = await page.evaluate(({ vpW, vpH }) => {
        const btns = Array.from(document.querySelectorAll('button, a, [role="button"]'));
        const cands = [];
        for (const el of btns) {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            if (cx > vpW * 0.45 && cy > vpH * 0.65 && r.width > 40 && r.height > 20) {
                const label = (el.innerText || el.getAttribute('aria-label') || '').toLowerCase();
                let score = r.width * r.height;
                if (/continue|file|continuar|weiter|continuer/.test(label)) score += 50000;
                cands.push({ score, cx, cy, label: label.slice(0, 40) });
            }
        }
        cands.sort((a, b) => b.score - a.score);
        return cands[0] || null;
    }, { vpW: vp.width, vpH: vp.height }).catch(() => null);

    if (regionHit) {
        dbg.log('AdfxContinue', `Region candidate '${regionHit.label}' at (${Math.round(regionHit.cx)},${Math.round(regionHit.cy)})`);
        await page.mouse.click(regionHit.cx, regionHit.cy).catch(() => {});
        return true;
    }

    // 3. TAB x 3 + ENTER fallback
    dbg.log('AdfxContinue', 'TAB x3 + ENTER fallback');
    await page.mouse.click(vp.width * 0.5, vp.height * 0.55).catch(() => {});
    await sleep(350);
    for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Tab');
        await sleep(550);
    }
    await page.keyboard.press('Enter');
    await sleep(1000);
    return true;
}

export async function runAdfxPath({ page, actionMode, downloadState, dbg, installTimeoutSec }) {
    await sleep(12000);

    if (actionMode === 'click' || actionMode === 'surf') {
        let leftGate = false;
        for (let attempt = 1; attempt <= 6; attempt++) {
            dbg.log('Adfx', `Continue attempt ${attempt}/6`);
            await clickContinueToYourFile(page, dbg);
            await sleep(2500);

            if (await hasUnlockCountdown(page)) {
                dbg.log('Adfx', 'Unlock countdown detected — waiting up to 12s');
                for (let w = 0; w < 12; w++) {
                    await sleep(1000);
                    if ((await continueButtonVisible(page)) && !(await hasUnlockCountdown(page))) {
                        dbg.log('Adfx', `Continue visible again after ${w + 1}s`);
                        break;
                    }
                    if (!(await stillOnAdfxGate(page))) {
                        dbg.log('Adfx', `Left gate during countdown (${w + 1}s)`);
                        leftGate = true;
                        break;
                    }
                }
                if (leftGate) break;
                continue;
            }

            if (!(await stillOnAdfxGate(page))) {
                dbg.log('Adfx', `Left gate after attempt ${attempt}`);
                leftGate = true;
                break;
            }
            await sleep(2000);
        }

        await waitForPageReady(page, { minWaitMs: 6000, maxWaitMs: 28000, log: (t, m) => dbg.log(t, m) });
        await dbg.screenshot(page, 'adfx_gate_passed');
        if (actionMode === 'click') await sleep(10000);
        return { leftGate };
    }

    // Install mode
    dbg.log('Adfx', 'Clicking interstitial Download CTA');
    const clicked = await findAndClickControl(page, {
        keywords: DOWNLOAD_BUTTON_KEYWORDS,
        allowBelowFold: true,
        tag: 'AdfxInterstitial',
        log: (t, m) => dbg.log(t, m),
    });
    if (!clicked) {
        const vp = page.viewportSize() || { width: 1366, height: 768 };
        dbg.log('AdfxInterstitial', 'TAB x1 + ENTER fallback');
        await page.mouse.click(vp.width * 0.5, vp.height * 0.5).catch(() => {});
        await sleep(300);
        await page.keyboard.press('Tab');
        await sleep(500);
        await page.keyboard.press('Enter');
    }

    await dbg.screenshot(page, 'adfx_dl_click');
    await waitForPageReady(page, { minWaitMs: 6000, maxWaitMs: 28000, log: (t, m) => dbg.log(t, m) });

    // Wait up to 18s for immediate download event
    for (let i = 0; i < 18 && !downloadState.triggered; i++) await sleep(1000);
    if (downloadState.triggered) return { ok: true };

    // Secondary product-page scan
    dbg.log('Adfx', `Secondary product-page download scan url=${page.url().slice(0, 90)}`);
    if (await tryClickExtensionInstall(page, dbg)) {
        for (let i = 0; i < 20 && !downloadState.triggered; i++) await sleep(1000);
        if (downloadState.triggered) return { ok: true };
    }
    return runDownloadEngine({ page, softwareType: 'adfxsmrt', downloadState, dbg, installTimeoutSec });
}
