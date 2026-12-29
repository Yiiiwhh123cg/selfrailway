import {
    AVAST_CLICKHERE_KW,
    AVAST_COOKIE_NEG,
    AVAST_COOKIE_OK,
    AVAST_DL_NEG,
    AVAST_FREE_DL_KW,
} from '../config/links.js';
import {
    findAndClickControl,
    randInt,
    sleep,
    tabPressToTarget,
    waitForPageReady,
} from '../utils/interactions.js';
import { clickSmartLinkInterstitial } from './smartLink.js';

function isOnAvastSite(url) {
    return /^https?:\/\/([^/]*\.)?avast\./i.test(String(url || ''));
}

async function avast1FindAndClickCta(page, dbg, round) {
    const vp = page.viewportSize() || { width: 1366, height: 768 };
    const hit = await page.evaluate(({ kws, neg, vpW }) => {
        const els = Array.from(document.querySelectorAll('a, button, [role="button"]'));
        for (const el of els) {
            const r = el.getBoundingClientRect();
            if (r.width < vpW * 0.12 || r.height <= 0) continue;
            const txt = (el.innerText || el.getAttribute('aria-label') || '').toLowerCase().trim();
            if (!txt || txt.length > 110) continue;
            if (neg.some((k) => txt.includes(k))) continue;
            if (kws.some((k) => txt.includes(k))) {
                return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: txt.slice(0, 45) };
            }
        }
        return null;
    }, { kws: AVAST_FREE_DL_KW, neg: AVAST_DL_NEG, vpW: vp.width }).catch(() => null);

    if (hit) {
        dbg.log('Avast1', `Round ${round}: clicking CTA '${hit.text}' at (${Math.round(hit.x)},${Math.round(hit.y)})`);
        await page.mouse.move(hit.x, hit.y, { steps: 6 }).catch(() => {});
        await page.mouse.click(hit.x, hit.y).catch(() => {});
        return true;
    }

    // Visual-area blue button heuristic fallback inside (8%-92% X, 17%-72% Y)
    const blueBtn = await page.evaluate(({ vpW, vpH }) => {
        const els = Array.from(document.querySelectorAll('a, button, [role="button"]'));
        for (const el of els) {
            const r = el.getBoundingClientRect();
            if (r.width < vpW * 0.16 || r.width > vpW * 0.48 || r.height < vpH * 0.04 || r.height > vpH * 0.16) continue;
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            if (cx < vpW * 0.08 || cx > vpW * 0.92 || cy < vpH * 0.17 || cy > vpH * 0.72) continue;
            const bg = getComputedStyle(el).backgroundColor || '';
            const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            if (!m) continue;
            const [red, green, blue] = [Number(m[1]), Number(m[2]), Number(m[3])];
            if (blue >= 200 && blue - red >= 100 && green >= 70 && green <= 160) {
                return { x: cx, y: cy };
            }
        }
        return null;
    }, { vpW: vp.width, vpH: vp.height }).catch(() => null);

    if (blueBtn) {
        dbg.log('Avast1', `Round ${round}: clicking blue CTA at (${Math.round(blueBtn.x)},${Math.round(blueBtn.y)})`);
        await page.mouse.click(blueBtn.x, blueBtn.y).catch(() => {});
        return true;
    }

    // TAB + ENTER backup (1..3 tabs, require width >= 12% viewport)
    dbg.log('Avast1', `Round ${round}: TAB + ENTER backup`);
    await page.mouse.click(vp.width / 2, vp.height / 2).catch(() => {});
    await sleep(600);
    for (let i = 1; i <= 3; i++) {
        await page.keyboard.press('Tab');
        await sleep(550);
        const focusedBig = await page.evaluate((minW) => {
            const el = document.activeElement;
            if (!el || el === document.body) return null;
            const r = el.getBoundingClientRect();
            if (r.width >= minW && r.top > window.innerHeight * 0.10) {
                return (el.innerText || el.tagName || '').trim().slice(0, 35);
            }
            return null;
        }, vp.width * 0.12).catch(() => null);
        if (focusedBig) {
            await page.keyboard.press('Enter');
            dbg.log('Avast1', `TAB ${i}: focused '${focusedBig}' -> ENTER`);
            return true;
        }
    }
    return false;
}

async function runAvastInterstitial(page, dbg, maxRounds = 3) {
    if (isOnAvastSite(page.url())) {
        dbg.log('AvastGate', 'Already on avast.com — skipping interstitial');
        return true;
    }
    for (let rnd = 1; rnd <= maxRounds; rnd++) {
        const url0 = page.url();
        dbg.log('AvastGate', `Interstitial attempt ${rnd}/${maxRounds} (smart-link card first)`);
        await clickSmartLinkInterstitial(page, dbg);
        await sleep(3000);
        if (page.url() !== url0) return true;

        // TAB x1..3 backup
        const vp = page.viewportSize() || { width: 1366, height: 768 };
        for (const n of [1, 2, 3]) {
            await page.mouse.click(vp.width / 2, Math.floor(vp.height * 0.26)).catch(() => {});
            await sleep(400);
            for (let t = 0; t < n; t++) {
                await page.keyboard.press('Tab');
                await sleep(400);
            }
            await page.keyboard.press('Enter');
            dbg.log('AvastGate', `TAB x${n} + ENTER backup`);
            await sleep(3000);
            if (page.url() !== url0) return true;
        }
    }
    return false;
}

export async function runAvastWebStep({ page, actionMode, downloadState, dbg }) {
    if (!isOnAvastSite(page.url())) return false;
    dbg.log('AvastWeb', 'avast.* reached — waiting page settle + 10s');
    await waitForPageReady(page, { minWaitMs: 3000, maxWaitMs: 30000, log: (t, m) => dbg.log(t, m) });
    await sleep(10000);

    // Cookie banner step (up to 3 attempts, TAB first then DOM click)
    for (let i = 1; i <= 3; i++) {
        const ok = await tabPressToTarget(page, {
            keywords: AVAST_COOKIE_OK,
            negKeywords: AVAST_COOKIE_NEG,
            maxTabs: 8,
            tag: 'AvastCookies',
            log: (t, m) => dbg.log(t, m),
        });
        if (ok) {
            await sleep(3000);
            break;
        }
        const clicked = await findAndClickControl(page, {
            keywords: AVAST_COOKIE_OK,
            negKeywords: AVAST_COOKIE_NEG,
            maxTextLen: 35,
            minTopRatio: 0.12,
            tag: 'AvastCookies-DOM',
            log: (t, m) => dbg.log(t, m),
        });
        if (clicked) {
            await sleep(3000);
            break;
        }
        if (i === 1) {
            dbg.log('AvastCookies', 'No cookie banner detected — continuing');
            break;
        }
    }
    await dbg.screenshot(page, 'avast_cookies');
    if (actionMode !== 'install') return true;

    // Install mode: Free Download CTA (up to 3 attempts, TAB first then DOM click)
    for (let i = 1; i <= 3 && !downloadState.triggered; i++) {
        dbg.log('AvastWeb', `Free Download attempt ${i}/3`);
        const ok = await tabPressToTarget(page, {
            keywords: AVAST_FREE_DL_KW,
            negKeywords: AVAST_DL_NEG,
            maxTabs: 8,
            tag: 'AvastFreeDL',
            log: (t, m) => dbg.log(t, m),
        });
        if (!ok) {
            await findAndClickControl(page, {
                keywords: AVAST_FREE_DL_KW,
                negKeywords: AVAST_DL_NEG,
                maxTextLen: 45,
                minTopRatio: 0.12,
                tag: 'AvastFreeDL-DOM',
                log: (t, m) => dbg.log(t, m),
            });
        }
        await dbg.screenshot(page, `avast_dl_try_${i}`);
        for (let w = 0; w < 10 && !downloadState.triggered; w++) await sleep(1000);
        if (downloadState.triggered) return true;
    }

    // Wait up to 20s more then try "click here" fallback
    for (let w = 0; w < 20 && !downloadState.triggered; w++) await sleep(1000);
    if (!downloadState.triggered) {
        dbg.log('AvastWeb', 'Download not started — trying "click here" link');
        await findAndClickControl(page, {
            keywords: AVAST_CLICKHERE_KW,
            maxTextLen: 35,
            tag: 'AvastClickHere',
            log: (t, m) => dbg.log(t, m),
        });
        for (let w = 0; w < 20 && !downloadState.triggered; w++) await sleep(1000);
    }
    return downloadState.triggered;
}

export async function runAvastPath({ page, isAvast1, actionMode, downloadState, dbg, installTimeoutSec }) {
    if (isAvast1) {
        dbg.log('Avast1', 'avst1xsmrt 2-page gate — waiting 30s settle');
        await sleep(30000);
        await waitForPageReady(page, { minWaitMs: 2000, maxWaitMs: 20000, log: (t, m) => dbg.log(t, m) });
        const maxClicks = actionMode === 'install' ? 2 : 1;
        let clicks = 0;
        for (let rnd = 1; rnd <= 3 && clicks < maxClicks && !downloadState.triggered; rnd++) {
            const ok = await avast1FindAndClickCta(page, dbg, rnd);
            if (!ok) {
                if (clicks > 0) break;
                await sleep(3000);
                continue;
            }
            clicks += 1;
            await dbg.screenshot(page, `avast1_click_${clicks}`);
            const waitSec = randInt(5, 10);
            for (let w = 0; w < waitSec && !downloadState.triggered; w++) await sleep(1000);
        }
        if (downloadState.triggered) return { ok: true };
        if (isOnAvastSite(page.url())) {
            await runAvastWebStep({ page, actionMode, downloadState, dbg });
        }
        if (actionMode === 'install' && !downloadState.triggered) {
            const rem = Math.min(30, Math.max(5, installTimeoutSec - 30));
            for (let w = 0; w < rem && !downloadState.triggered; w++) await sleep(1000);
        }
        return { ok: downloadState.triggered };
    }

    // Standard avast (avstxsmrt)
    await runAvastInterstitial(page, dbg, actionMode === 'install' ? 3 : 1);
    await dbg.screenshot(page, 'avast_after_gate');
    await waitForPageReady(page, { minWaitMs: 4000, maxWaitMs: 28000, log: (t, m) => dbg.log(t, m) });
    await runAvastWebStep({ page, actionMode, downloadState, dbg });
    return { ok: downloadState.triggered };
}
