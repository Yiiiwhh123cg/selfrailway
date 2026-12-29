import {
    DOWNLOAD_BUTTON_KEYWORDS,
    DOWNLOAD_CONFIRM_URL_FRAGMENTS,
    EXTENSION_CONFIRM_KEYWORDS,
    EXTENSION_INSTALL_KEYWORDS,
} from '../config/links.js';
import {
    collectPageText,
    dismissCookiePopups,
    findAndClickControl,
    getFocusedInfo,
    matchesAny,
    sleep,
} from '../utils/interactions.js';
import { clickSmartLinkInterstitial, isStillOnGateHost } from './smartLink.js';

export async function detectOperaVariant(page, softwareType, dbg) {
    if (!['opera_smart_link', 'dynamic_opera', 'ad_mvn', 'opera_one', 'opera_gx'].includes(softwareType)) {
        return softwareType;
    }
    const url = (page.url() || '').toLowerCase();
    const text = await collectPageText(page, 2500);
    const blob = `${url} ${text}`;

    if (['opera gx', 'operagx', '/gx/', 'gx.opera', 'gaming browser', 'gx corner', 'gx control', 'operagxsetup'].some((m) => blob.includes(m))) {
        dbg.log('DL-Engine', `Variant detected -> opera_gx (url=${url.slice(0, 80)})`);
        return 'opera_gx';
    }
    if (['opera one', 'opera.com/computer', '/computer/', 'aria browser', 'tab islands', 'operasetup'].some((m) => blob.includes(m))) {
        dbg.log('DL-Engine', `Variant detected -> opera_one (url=${url.slice(0, 80)})`);
        return 'opera_one';
    }
    return softwareType === 'opera_gx' ? 'opera_gx' : 'opera_one';
}

export async function tryClickExtensionInstall(page, dbg) {
    const clicked = await findAndClickControl(page, {
        keywords: EXTENSION_INSTALL_KEYWORDS,
        maxTextLen: 70,
        tag: 'ExtInstall',
        log: (t, m) => dbg.log(t, m),
    });
    if (!clicked) return false;
    await sleep(2000);
    await findAndClickControl(page, {
        keywords: EXTENSION_CONFIRM_KEYWORDS,
        negKeywords: ['cancel', 'close', 'no'],
        maxTextLen: 40,
        tag: 'ExtConfirm',
        log: (t, m) => dbg.log(t, m),
    });
    return true;
}

async function sizeScoredHeroClick(page, dbg, tag, maxYRatio = 0.95) {
    const vp = page.viewportSize() || { width: 1366, height: 768 };
    const hit = await page.evaluate(({ vpW, vpH, maxYR, dlKws }) => {
        const skip = [
            'menu', 'nav', 'close', 'sign', 'log', 'cookie', 'privacy',
            'search', 'home', 'back', 'settings', 'accepter', 'accept',
            'consent', 'akzeptieren', 'aceptar', 'aceitar', 'accetta', 'not now', 'never',
        ];
        const els = Array.from(document.querySelectorAll('button, a, [role="button"]'));
        const cands = [];
        for (const el of els) {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            if (r.width <= 80 || r.height <= 25) continue;
            if (cy >= vpH * maxYR || cx <= vpW * 0.10 || cx >= vpW * 0.90) continue;
            const label = (el.innerText || el.getAttribute('aria-label') || '').toLowerCase().trim();
            if (skip.some((s) => label.includes(s))) continue;
            const area = r.width * r.height;
            const isDl = dlKws.some((k) => label.includes(k));
            if (!isDl && area < 12000) continue;
            cands.push({ area, cx, cy, label: label.slice(0, 45), isDl });
        }
        cands.sort((a, b) => (b.isDl - a.isDl) || (b.area - a.area));
        return cands[0] || null;
    }, { vpW: vp.width, vpH: vp.height, maxYR: maxYRatio, dlKws: DOWNLOAD_BUTTON_KEYWORDS }).catch(() => null);

    if (!hit) return false;
    dbg.log('DL-Engine', `${tag} size candidate '${hit.label}' area=${Math.round(hit.area)} at (${Math.round(hit.cx)},${Math.round(hit.cy)})`);
    await page.mouse.move(hit.cx, hit.cy, { steps: 6 }).catch(() => {});
    await page.mouse.click(hit.cx, hit.cy).catch(() => {});
    return true;
}

async function scrollForDownload(page, steps, dbg) {
    const vp = page.viewportSize() || { width: 1366, height: 768 };
    await page.mouse.move(vp.width * 0.5, vp.height * 0.55).catch(() => {});
    for (let i = 0; i < steps; i++) {
        if (i % 2 === 0) await page.keyboard.press('PageDown').catch(() => {});
        else await page.mouse.wheel(0, 520).catch(() => {});
        await sleep(550);
    }
    dbg.log('DL-Engine', `Scrolled ${steps} steps for below-fold CTA`);
}

async function tabNavigateToDownload(page, maxTabs, dbg) {
    const urlBefore = (page.url() || '').toLowerCase();
    for (let i = 1; i <= maxTabs; i++) {
        await page.keyboard.press('Tab');
        await sleep(280);
        const urlNow = (page.url() || '').toLowerCase();
        if (urlNow !== urlBefore && DOWNLOAD_CONFIRM_URL_FRAGMENTS.some((f) => urlNow.includes(f))) {
            dbg.log('DL-Engine', `Tab#${i}: URL confirms download CTA -> ${urlNow.slice(0, 90)}`);
            await page.keyboard.press('Enter');
            await sleep(800);
            return true;
        }
        const focused = await getFocusedInfo(page);
        if (focused && focused.text && focused.text.length < 80 && matchesAny(focused.text, DOWNLOAD_BUTTON_KEYWORDS)) {
            dbg.log('DL-Engine', `Tab#${i}: focused download CTA '${focused.text.slice(0, 50)}' -> Enter`);
            await page.keyboard.press('Enter');
            await sleep(800);
            return true;
        }
    }
    return false;
}

export async function clickDownloadButton6Pass(page, softwareType, dbg) {
    await dismissCookiePopups(page, undefined, (t, m) => dbg.log(t, m));
    await detectOperaVariant(page, softwareType, dbg);

    // Pass 1/2: Keyword + size-scored scan
    if (await findAndClickControl(page, { keywords: DOWNLOAD_BUTTON_KEYWORDS, allowBelowFold: true, tag: 'DL-P1', log: (t, m) => dbg.log(t, m) })) return true;
    if (await sizeScoredHeroClick(page, dbg, 'DL-P2', 0.95)) return true;

    // Pass 3: id/class hints
    const idHit = await page.evaluate(() => {
        const hints = ['download', 'cta', 'btn-download', 'hero-btn', 'get-btn', 'install-btn', 'download-btn', 'dl-btn', 'primary-btn'];
        const els = Array.from(document.querySelectorAll('a, button, [role="button"]'));
        for (const el of els) {
            const id = (el.id || '').toLowerCase();
            const cls = String(el.className || '').toLowerCase();
            if (hints.some((h) => id.includes(h) || cls.includes(h))) {
                const r = el.getBoundingClientRect();
                if (r.width > 40 && r.height > 20) {
                    return { x: r.left + r.width / 2, y: r.top + r.height / 2, id, cls: cls.slice(0, 40) };
                }
            }
        }
        return null;
    }).catch(() => null);
    if (idHit) {
        dbg.log('DL-Engine', `Pass 3 id/class match id='${idHit.id}' cls='${idHit.cls}'`);
        await page.mouse.click(idHit.x, idHit.y).catch(() => {});
        return true;
    }

    // Pass 4: Large hero-area button (top 75%)
    if (await sizeScoredHeroClick(page, dbg, 'DL-P4-hero', 0.75)) return true;

    // Pass 5: Scroll down 7 steps + rescan, then 4 steps + rescan
    await scrollForDownload(page, 7, dbg);
    await dismissCookiePopups(page, undefined, (t, m) => dbg.log(t, m));
    if (await findAndClickControl(page, { keywords: DOWNLOAD_BUTTON_KEYWORDS, allowBelowFold: true, tag: 'DL-P5', log: (t, m) => dbg.log(t, m) })) return true;
    await scrollForDownload(page, 4, dbg);
    if (await findAndClickControl(page, { keywords: DOWNLOAD_BUTTON_KEYWORDS, allowBelowFold: true, tag: 'DL-P5b', log: (t, m) => dbg.log(t, m) })) return true;

    // Pass 6: Skip multi-TAB on gate hosts; otherwise Home + TAB x16 (+ scroll & TAB x12)
    if (isStillOnGateHost(page.url())) {
        dbg.log('DL-Engine', 'Pass 6: still on gate host — using smart-link interstitial');
        return clickSmartLinkInterstitial(page, dbg);
    }
    dbg.log('DL-Engine', 'Pass 6: Home + TAB x16 navigation');
    await page.keyboard.press('Home').catch(() => {});
    await sleep(400);
    if (await tabNavigateToDownload(page, 16, dbg)) return true;

    await scrollForDownload(page, 5, dbg);
    if (await tabNavigateToDownload(page, 12, dbg)) return true;

    dbg.log('DL-Engine', 'All 6 download-button passes exhausted');
    return false;
}

export async function runDownloadEngine({ page, softwareType, downloadState, dbg, installTimeoutSec = 120 }) {
    const deadline = Date.now() + Math.max(30, installTimeoutSec) * 1000;
    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts && !downloadState.triggered && Date.now() < deadline; attempt++) {
        dbg.log('DL-Engine', `Download click attempt ${attempt}/${maxAttempts}`);
        if (attempt === 1 && ['opera_smart_link', 'dynamic_opera'].includes(softwareType)) {
            if (await tryClickExtensionInstall(page, dbg)) {
                await dbg.screenshot(page, 'ext_cta_clicked');
                for (let w = 0; w < 20 && !downloadState.triggered; w++) await sleep(1000);
                if (downloadState.triggered) return { ok: true, via: 'extension' };
            }
        }
        await clickDownloadButton6Pass(page, softwareType, dbg);
        await dbg.screenshot(page, `dl_attempt_${attempt}`);

        const waitUntil = Math.min(deadline, Date.now() + 20000);
        while (Date.now() < waitUntil && !downloadState.triggered) {
            await sleep(500);
        }
    }

    return { ok: downloadState.triggered };
}
