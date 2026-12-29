import { COOKIE_CONSENT_KEYWORDS } from '../config/links.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

export function randBetween(min, max) {
    return min + Math.random() * (max - min);
}

export function randInt(min, max) {
    return Math.floor(randBetween(min, max + 1));
}

export function foldText(text) {
    if (!text) return '';
    const map = {
        ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ø: 'o', Ø: 'O',
        ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ı: 'i',
    };
    return String(text)
        .replace(/[łŁđĐøØßæÆœŒı]/g, (c) => map[c] || c)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

export function kwHit(foldedName, foldedKw) {
    if (!foldedKw) return false;
    if (/[\u2E80-\u9FFF\u0E00-\u0E7F]/.test(foldedKw)) {
        return foldedName.includes(foldedKw);
    }
    const escaped = foldedKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<!\\w)${escaped}(?!\\w)`).test(foldedName);
}

export function matchesAny(text, keywords) {
    const folded = foldText(text);
    if (!folded) return false;
    return keywords.some((kw) => folded.includes(foldText(kw)));
}

export function matchesExactOrBoundary(text, keywords, negKeywords = []) {
    const folded = foldText(text);
    if (!folded) return false;
    if (negKeywords.some((kw) => kwHit(folded, foldText(kw)))) return false;
    return keywords.some((kw) => {
        const fk = foldText(kw);
        return folded === fk || kwHit(folded, fk);
    });
}

export function parseUrlHost(raw) {
    if (!raw) return { host: null, full: null };
    const s = String(raw).trim();
    if (!s || s.includes(' ')) return { host: null, full: null };
    if (/^(about|chrome|edge|chrome-error|edge-error|data|blob|file|view-source|devtools|chrome-extension):/i.test(s)) {
        return { host: '__internal__', full: null };
    }
    try {
        const u = new URL(s.includes('://') ? s : `https://${s}`);
        let host = u.hostname.toLowerCase();
        if (host.startsWith('www.')) host = host.slice(4);
        if (!host || (!host.includes('.') && host !== 'localhost' && !host.startsWith('['))) {
            return { host: null, full: null };
        }
        return { host, full: u.toString() };
    } catch {
        return { host: null, full: null };
    }
}

export async function waitForPageReady(page, { minWaitMs = 6000, maxWaitMs = 30000, stableNeeded = 3, log } = {}) {
    const t0 = Date.now();
    await sleep(minWaitMs);

    let lastUrl = '';
    let stable = 0;
    while (Date.now() - t0 < maxWaitMs) {
        const url = (page.url() || '').toLowerCase();
        if (url && !url.startsWith('about:') && !url.startsWith('data:')) {
            if (url === lastUrl) stable += 1;
            else {
                lastUrl = url;
                stable = 1;
            }
        } else {
            stable = 0;
        }
        let interactiveCount = 0;
        try {
            interactiveCount = await page.evaluate(() => document.querySelectorAll('button, a, [role="button"]').length);
        } catch {
            interactiveCount = 0;
        }
        if (stable >= stableNeeded && interactiveCount >= 1) {
            log?.('PageReady', `Ready after ${((Date.now() - t0) / 1000).toFixed(1)}s url=${lastUrl.slice(0, 90)}`);
            return true;
        }
        await sleep(700);
    }
    log?.('PageReady', `Max wait ${(maxWaitMs / 1000).toFixed(0)}s reached — proceeding`);
    return false;
}

export async function dismissCookiePopups(page, keywords = COOKIE_CONSENT_KEYWORDS, log) {
    let clickedAny = false;
    for (let attempt = 0; attempt < 3; attempt++) {
        const match = await page.evaluate((kws) => {
            const buttons = Array.from(document.querySelectorAll('button, [role="button"], a'));
            for (const el of buttons) {
                const r = el.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) continue;
                const txt = (el.innerText || el.getAttribute('aria-label') || '').trim();
                if (!txt || txt.length > 60) continue;
                const low = txt.toLowerCase();
                if (kws.some((k) => low.includes(k))) {
                    return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: txt };
                }
            }
            return null;
        }, keywords.map((k) => k.toLowerCase())).catch(() => null);

        if (!match) break;
        log?.('Cookies', `Cookie button (attempt ${attempt + 1}): '${match.text.slice(0, 40)}'`);
        await page.mouse.click(match.x, match.y).catch(() => {});
        clickedAny = true;
        await sleep(1500);
    }
    if (clickedAny) await sleep(1500);
    return clickedAny;
}

export function bezierPath(x1, y1, x2, y2, steps) {
    const dist = Math.hypot(x2 - x1, y2 - y1) || 1;
    const nx = -(y2 - y1) / dist;
    const ny = (x2 - x1) / dist;
    const bend1 = randBetween(-0.22, 0.22) * dist;
    const bend2 = randBetween(-0.22, 0.22) * dist;
    const c1x = x1 + (x2 - x1) * 0.30 + nx * bend1;
    const c1y = y1 + (y2 - y1) * 0.30 + ny * bend1;
    const c2x = x1 + (x2 - x1) * 0.70 + nx * bend2;
    const c2y = y1 + (y2 - y1) * 0.70 + ny * bend2;

    const pts = [];
    for (let i = 1; i <= steps; i++) {
        let t = i / steps;
        t = t * t * (3 - 2 * t); // smoothstep
        const a = (1 - t) ** 3;
        const b = 3 * (1 - t) ** 2 * t;
        const c = 3 * (1 - t) * t ** 2;
        const d = t ** 3;
        pts.push({
            x: a * x1 + b * c1x + c * c2x + d * x2,
            y: a * y1 + b * c1y + c * c2y + d * y2,
        });
    }
    return pts;
}

export async function humanMove(page, state, x, y, { speed = 1.0, overshootProb = 0 } = {}) {
    const vp = page.viewportSize() || { width: 1366, height: 768 };
    const clampX = (v) => Math.max(3, Math.min(vp.width - 4, v));
    const clampY = (v) => Math.max(3, Math.min(vp.height - 4, v));
    const tx = clampX(x);
    const ty = clampY(y);
    const dist = Math.hypot(tx - state.mouseX, ty - state.mouseY);
    if (dist < 4) return;

    const durationMs = Math.max(180, Math.min(1200, (dist / (0.95 * Math.max(0.4, speed))) + randBetween(80, 260)));
    const targets = (overshootProb && dist > 220 && Math.random() < overshootProb)
        ? [{ x: clampX(tx + randInt(-28, 28)), y: clampY(ty + randInt(-22, 22)) }, { x: tx, y: ty }]
        : [{ x: tx, y: ty }];

    for (let idx = 0; idx < targets.length; idx++) {
        const tgt = targets[idx];
        const segDur = idx === 0 ? durationMs : randBetween(120, 280);
        const steps = Math.max(8, Math.min(40, Math.floor(Math.hypot(tgt.x - state.mouseX, tgt.y - state.mouseY) / 16)));
        const pts = bezierPath(state.mouseX, state.mouseY, tgt.x, tgt.y, steps);
        for (const pt of pts) {
            await page.mouse.move(clampX(pt.x), clampY(pt.y)).catch(() => {});
            await sleep(segDur / steps);
        }
        state.mouseX = tgt.x;
        state.mouseY = tgt.y;
    }
}

export async function getFocusedInfo(page) {
    return page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) return null;
        const r = el.getBoundingClientRect();
        return {
            tag: el.tagName,
            text: (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim(),
            href: el.getAttribute('href') || '',
            rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
        };
    }).catch(() => null);
}

export async function tabPressToTarget(page, { keywords, negKeywords = [], maxTabs = 8, tag = 'TabNav', log, clickAnchorYRatio = 0.42 }) {
    const vp = page.viewportSize() || { width: 1366, height: 768 };
    await page.mouse.click(vp.width / 2, Math.floor(vp.height * clickAnchorYRatio)).catch(() => {});
    await sleep(600);

    const seen = [];
    for (let i = 1; i <= maxTabs; i++) {
        await page.keyboard.press('Tab');
        await sleep(450);
        const info = await getFocusedInfo(page);
        if (!info) {
            log?.(tag, `TAB ${i}: no focused element`);
            continue;
        }
        const shortText = info.text.slice(0, 35);
        seen.push(`${shortText}/${info.tag}`);
        const inPage = info.rect.width > 0 && info.rect.height > 0;
        const isMatch = inPage && info.text.length <= 60 && matchesExactOrBoundary(info.text, keywords, negKeywords);
        log?.(tag, `TAB ${i}: focus='${shortText}' <${info.tag}> match=${isMatch}`);
        if (isMatch) {
            await sleep(300);
            await page.keyboard.press('Enter');
            log?.(tag, `TAB ${i}: pressed Enter on '${shortText}'`);
            return true;
        }
    }
    log?.(tag, `Target not focused within ${maxTabs} TABs (saw: ${seen.join(' | ')})`);
    return false;
}

export async function collectPageText(page, maxLen = 4000) {
    return page.evaluate((limit) => (document.body?.innerText || '').slice(0, limit).toLowerCase(), maxLen).catch(() => '');
}

export async function findAndClickControl(page, { keywords, negKeywords = [], maxTextLen = 80, selectors = 'button, a, [role="button"], input[type="submit"], input[type="button"]', minTopRatio = 0, allowBelowFold = true, log, tag = 'Click' }) {
    const vp = page.viewportSize() || { width: 1366, height: 768 };
    const hit = await page.evaluate((opts) => {
        const els = Array.from(document.querySelectorAll(opts.selectors));
        const fold = (s) => String(s || '').toLowerCase().trim();
        for (const el of els) {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) continue;
            const cy = r.top + r.height / 2;
            if (opts.minTopRatio > 0 && cy < opts.vpH * opts.minTopRatio) continue;
            if (!opts.allowBelowFold && cy > opts.vpH * 0.92) continue;
            const txt = fold(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '');
            if (!txt || txt.length > opts.maxTextLen) continue;
            if (opts.neg.some((k) => txt.includes(k))) continue;
            const matched = opts.kws.find((k) => txt === k || txt.includes(k));
            if (matched) {
                return { x: r.left + r.width / 2, y: cy, text: txt, tag: el.tagName, matched, width: r.width, height: r.height };
            }
        }
        return null;
    }, {
        selectors,
        kws: keywords.map((k) => foldText(k)),
        neg: negKeywords.map((k) => foldText(k)),
        maxTextLen,
        minTopRatio,
        allowBelowFold,
        vpH: vp.height,
    }).catch(() => null);

    if (!hit) return false;
    log?.(tag, `Matched '${hit.text.slice(0, 50)}' <${hit.tag}> via '${hit.matched}' at (${Math.round(hit.x)},${Math.round(hit.y)})`);
    try {
        await page.mouse.move(hit.x, hit.y, { steps: 6 });
        await sleep(120);
        await page.mouse.click(hit.x, hit.y);
        return true;
    } catch {
        return false;
    }
}
