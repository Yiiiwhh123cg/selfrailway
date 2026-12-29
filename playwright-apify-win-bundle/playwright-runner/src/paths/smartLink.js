import { sleep } from '../utils/interactions.js';
import { GATE_HOST_FRAGMENTS } from '../config/links.js';

export function isStillOnGateHost(url) {
    const low = String(url || '').toLowerCase();
    if (!low) return false;
    if (low.includes('opera.com')) return false;
    return GATE_HOST_FRAGMENTS.some((h) => low.includes(h));
}

export async function isRedirectLoaderPage(page) {
    try {
        const url = (page.url() || '').toLowerCase();
        const isShowPhp = url.includes('/show.php') || url.includes('show.php?');
        const info = await page.evaluate(() => {
            const title = (document.title || '').toLowerCase();
            const text = (document.body?.innerText || '').trim().toLowerCase().slice(0, 400);
            const interactive = document.querySelectorAll('a[href], button, [role="button"]').length;
            return { title, text, interactive };
        }).catch(() => ({ title: '', text: '', interactive: 0 }));

        const loadingTitle = /loading\s*offer|redirecting|please\s*wait|one\s*moment/.test(info.title);
        const loadingText = info.text.length < 180 && /loading|redirect|please\s*wait/.test(info.text);
        if (isShowPhp && info.interactive === 0) return true;
        if ((loadingTitle || loadingText) && info.interactive === 0) return true;
        return false;
    } catch {
        return false;
    }
}

async function waitForNavigationOrPopup(page, context, urlBefore, timeoutMs = 5000) {
    const start = Date.now();
    let popup = null;
    const onPage = (p) => {
        if (!popup && p && p !== page) popup = p;
    };
    if (context) context.on('page', onPage);
    try {
        while (Date.now() - start < timeoutMs) {
            if (popup) {
                await popup.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
                return { changed: true, popup, url: popup.url() || '' };
            }
            const cur = (page.url() || '').toLowerCase();
            if (cur && cur !== urlBefore) {
                return { changed: true, popup: null, url: page.url() };
            }
            await sleep(250);
        }
        return { changed: false, popup: null, url: page.url() };
    } finally {
        if (context) context.off('page', onPage);
    }
}

export async function waitForRedirectLoader(page, { context, dbg, maxWaitMs = 25000 }) {
    const startUrl = (page.url() || '').toLowerCase();
    const start = Date.now();
    const diag = await page.evaluate(() => {
        const meta = document.querySelector('meta[http-equiv="refresh" i]');
        const metaContent = meta ? meta.getAttribute('content') || '' : '';
        const iframes = Array.from(document.querySelectorAll('iframe')).map((f) => (f.getAttribute('src') || '').slice(0, 90)).filter(Boolean);
        const scripts = Array.from(document.querySelectorAll('script[src]')).map((s) => (s.getAttribute('src') || '').slice(0, 90)).filter(Boolean);
        const inlineHint = Array.from(document.querySelectorAll('script:not([src])'))
            .map((s) => (s.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean)
            .join(' | ')
            .slice(0, 220);
        const bodyTxt = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        return {
            title: document.title || '',
            readyState: document.readyState,
            metaContent,
            iframes: iframes.slice(0, 3),
            scripts: scripts.slice(0, 3),
            inlineHint,
            bodyTxt,
        };
    }).catch(() => null);
    if (diag) {
        dbg.log('LoaderDiag', `state=${diag.readyState} title="${diag.title}" text="${diag.bodyTxt}"${diag.metaContent ? ` meta="${diag.metaContent}"` : ''}${diag.iframes.length ? ` iframes=${JSON.stringify(diag.iframes)}` : ''}${diag.scripts.length ? ` scripts=${JSON.stringify(diag.scripts)}` : ''}`);
        if (diag.inlineHint) dbg.log('LoaderJS', diag.inlineHint);
    }
    let hintUrl = '';
    if (diag?.metaContent) {
        const m = /url\s*=\s*['"]?([^'">\s]+)/i.exec(diag.metaContent);
        if (m && /^https?:\/\//i.test(m[1])) hintUrl = m[1];
    }
    if (!hintUrl && diag?.inlineHint) {
        const j = /location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i.exec(diag.inlineHint);
        if (j) hintUrl = j[1];
    }
    const waitMs = hintUrl ? Math.min(5000, maxWaitMs) : maxWaitMs;
    dbg.log('SmartLink', `Detected redirect loader (${startUrl.slice(0, 90)}) — waiting up to ${Math.round(waitMs / 1000)}s${hintUrl ? ` (redirect target detected)` : ' for redirect/popup'}`);
    const res = await waitForNavigationOrPopup(page, context, startUrl, waitMs);
    if (res.popup) {
        dbg.log('SmartLink', `Redirect loader opened popup tab -> ${res.url.slice(0, 110)}`);
        return { changed: true, newPage: res.popup, url: res.url };
    }
    if (res.changed) {
        dbg.log('SmartLink', `Redirect loader navigated after ${((Date.now() - start) / 1000).toFixed(1)}s -> ${res.url.slice(0, 110)}`);
        return { changed: true, newPage: null, url: res.url };
    }
    if (hintUrl) {
        dbg.log('SmartLink', `Following stalled loader redirect -> ${hintUrl.slice(0, 120)}`);
        await page.goto(hintUrl, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch((e) => {
            dbg.log('SmartLink', `Follow redirect error: ${e?.message || String(e)}`);
        });
        return { changed: (page.url() || '').toLowerCase() !== startUrl, newPage: null, url: page.url() };
    }
    dbg.log('SmartLink', `Redirect loader still on ${startUrl.slice(0, 90)} after ${Math.round(maxWaitMs / 1000)}s`);
    return { changed: false, newPage: null, url: page.url() };
}

async function findInterstitialCandidate(page) {
    const vp = page.viewportSize() || { width: 1280, height: 720 };
    return page.evaluate(({ vpW, vpH }) => {
        const skip = [
            'new tab', 'close', 'minimize', 'maximize', 'settings',
            'address', 'search', 'omnibox', 'favorites', 'extensions',
            'history', 'downloads', 'password', 'cookie', 'privacy',
        ];
        const boost = [
            'download', 'telecharger', 'télécharger', 'install',
            'installez', 'opera', 'gx', 'get it', 'continue', 'start',
        ];
        const els = Array.from(document.querySelectorAll('a, button, img, [role="button"], main div, section div'));
        const found = [];
        for (const el of els) {
            const r = el.getBoundingClientRect();
            const area = Math.max(0, r.width) * Math.max(0, r.height);
            if (area < 8000) continue;
            // Ignore full-page wrappers
            if (r.width >= vpW * 0.96 && r.height >= vpH * 0.96) continue;
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            if (cy < vpH * 0.10 || cy > vpH * 0.90) continue;
            if (cx < vpW * 0.04 || cx > vpW * 0.96) continue;
            const label = `${el.innerText || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('alt') || ''}`.trim().toLowerCase();
            if (skip.some((s) => label.includes(s))) continue;
            const tag = el.tagName.toLowerCase();
            const href = el.getAttribute?.('href') || '';
            const target = el.getAttribute?.('target') || '';

            // If this is a large <a> wrapper containing an image/card, target the inner image/button center
            let clickX = cx;
            let clickY = cy;
            if ((tag === 'a' || tag === 'div') && area > 120000) {
                const inner = el.querySelector('img, button, [role="button"]');
                if (inner) {
                    const ir = inner.getBoundingClientRect();
                    if (ir.width > 40 && ir.height > 40) {
                        clickX = ir.left + ir.width / 2;
                        clickY = ir.top + ir.height / 2;
                    }
                }
            }

            let score = area;
            if (tag === 'a' || tag === 'button') score += 45000;
            if (href) score += 25000;
            if (boost.some((k) => label.includes(k))) score += 60000;
            found.push({
                score,
                area,
                cx: clickX,
                cy: clickY,
                tag,
                href: href.slice(0, 120),
                target,
                label: label.slice(0, 60),
            });
        }
        found.sort((a, b) => b.score - a.score);
        return found[0] || null;
    }, { vpW: vp.width, vpH: vp.height }).catch(() => null);
}

export async function clickSmartLinkInterstitial(page, dbg, { context = null } = {}) {
    const urlBefore = (page.url() || '').toLowerCase();

    // If we already landed on a blank redirect loader like show.php ("Loading Offer.."), wait instead of clicking
    if (await isRedirectLoaderPage(page)) {
        const waited = await waitForRedirectLoader(page, { context, dbg, maxWaitMs: 25000 });
        return { navigated: waited.changed, newPage: waited.newPage, url: waited.url };
    }

    const vp = page.viewportSize() || { width: 1280, height: 720 };
    const candidate = await findInterstitialCandidate(page);

    if (candidate) {
        dbg.log(
            'SmartLink',
            `Interstitial candidate '${candidate.label}' <${candidate.tag}> area=${Math.round(candidate.area)} at (${Math.round(candidate.cx)},${Math.round(candidate.cy)}) score=${Math.round(candidate.score)}${candidate.href ? ` href=${candidate.href}` : ''}${candidate.target ? ` target=${candidate.target}` : ''}`,
        );

        // Attempt 1: mouse move + click
        await page.mouse.move(candidate.cx, candidate.cy, { steps: 6 }).catch(() => {});
        await sleep(120);
        await page.mouse.click(candidate.cx, candidate.cy).catch(() => {});
        let nav = await waitForNavigationOrPopup(page, context, urlBefore, 4500);
        if (nav.changed) {
            dbg.log('SmartLink', `${nav.popup ? 'Popup tab opened' : 'Mouse click navigated'} -> ${nav.url.slice(0, 110)}`);
            return { navigated: true, newPage: nav.popup, url: nav.url };
        }

        // Attempt 2: JS click on element at (cx, cy) in case an overlay intercepted pointer events
        dbg.log('SmartLink', 'Mouse click did not navigate — trying direct DOM click fallback');
        const domClicked = await page.evaluate(({ x, y }) => {
            const target = document.elementFromPoint(x, y);
            const clickable = target?.closest?.('a, button, [role="button"]') || document.querySelector('a[href], button');
            if (!clickable) return null;
            clickable.click();
            return { tag: clickable.tagName.toLowerCase(), href: (clickable.getAttribute('href') || '').slice(0, 100) };
        }, { x: candidate.cx, y: candidate.cy }).catch(() => null);
        if (domClicked) {
            dbg.log('SmartLink', `DOM click fired on <${domClicked.tag}>${domClicked.href ? ` href=${domClicked.href}` : ''}`);
        }
        nav = await waitForNavigationOrPopup(page, context, urlBefore, 4500);
        if (nav.changed) {
            dbg.log('SmartLink', `${nav.popup ? 'Popup tab opened' : 'DOM click navigated'} -> ${nav.url.slice(0, 110)}`);
            return { navigated: true, newPage: nav.popup, url: nav.url };
        }
    } else {
        dbg.log('SmartLink', 'No interstitial candidate found on current DOM');
    }

    // Fallback 1: center content click
    const cx = Math.round(vp.width * 0.50);
    const cy = Math.round(vp.height * 0.48);
    dbg.log('SmartLink', `Center content click fallback at (${cx},${cy})`);
    await page.mouse.move(cx, cy, { steps: 5 }).catch(() => {});
    await page.mouse.click(cx, cy).catch(() => {});
    let nav = await waitForNavigationOrPopup(page, context, urlBefore, 4000);
    if (nav.changed) {
        dbg.log('SmartLink', `${nav.popup ? 'Popup tab opened' : 'Center click navigated'} -> ${nav.url.slice(0, 110)}`);
        return { navigated: true, newPage: nav.popup, url: nav.url };
    }

    // Fallback 2: TAB + ENTER (up to 3 tabs, logging focused element each time)
    dbg.log('SmartLink', 'TAB + ENTER fallback');
    await page.mouse.click(cx, Math.round(vp.height * 0.42)).catch(() => {});
    await sleep(300);
    for (let i = 1; i <= 3; i++) {
        await page.keyboard.press('Tab');
        await sleep(500);
        const focused = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el || el === document.body || el === document.documentElement) return null;
            return {
                tag: el.tagName.toLowerCase(),
                text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40),
                href: (el.getAttribute('href') || '').slice(0, 80),
            };
        }).catch(() => null);
        dbg.log('SmartLink', `TAB ${i}: focus=${focused ? `<${focused.tag}> '${focused.text}'${focused.href ? ` href=${focused.href}` : ''}` : 'none'}`);
        if (focused && (focused.tag === 'a' || focused.tag === 'button')) {
            await page.keyboard.press('Enter');
            nav = await waitForNavigationOrPopup(page, context, urlBefore, 4000);
            if (nav.changed) {
                dbg.log('SmartLink', `${nav.popup ? 'Popup tab opened' : `TAB ${i} + Enter navigated`} -> ${nav.url.slice(0, 110)}`);
                return { navigated: true, newPage: nav.popup, url: nav.url };
            }
        }
    }

    return { navigated: false, newPage: null, url: page.url() };
}
