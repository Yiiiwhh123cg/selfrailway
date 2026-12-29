import { DANGEROUS_CLICK_KEYWORDS, SAFE_SURF_KEYWORDS } from '../config/links.js';
import {
    humanMove,
    parseUrlHost,
    randBetween,
    randInt,
    sleep,
    waitForPageReady,
} from '../utils/interactions.js';

const SURF_HARD_CAP_SEC = 180;
const SURF_MIN_SEC = 35;
const FILE_EXT_RE = /\.(pdf|zip|rar|7z|exe|msi|apk|dmg|iso|torrent|mp4|mkv|avi|mp3|docx?|xlsx?|pptx?|csv)(\?|#|$)/i;

const ARCHETYPES = [
    {
        name: 'Deep Content Reader', dur: [95, 180], pause: [3.5, 9.0], down: 0.83, links: [1, 2], stay: [14, 26],
        speed: 0.82, keyProb: 0.10, idleProb: 0.07, ovs: 0.12, footerProb: 0.18,
        weights: { scroll: 0.34, read: 0.35, select: 0.08, link: 0.08, rove: 0.07, keyscroll: 0.05, idle: 0.03, scroll_back: 0.09 },
    },
    {
        name: 'Fast Skimmer / Scanner', dur: [45, 135], pause: [1.0, 3.2], down: 0.77, links: [2, 4], stay: [7, 14],
        speed: 1.40, keyProb: 0.22, idleProb: 0.02, ovs: 0.20, footerProb: 0.22,
        weights: { scroll: 0.47, read: 0.14, select: 0.02, link: 0.13, rove: 0.11, keyscroll: 0.11, idle: 0.01, scroll_back: 0.05 },
    },
    {
        name: 'Interactive Explorer', dur: [75, 175], pause: [2.0, 5.8], down: 0.71, links: [3, 5], stay: [11, 22],
        speed: 1.10, keyProb: 0.11, idleProb: 0.04, ovs: 0.15, footerProb: 0.13,
        weights: { scroll: 0.28, read: 0.18, select: 0.05, link: 0.20, rove: 0.16, keyscroll: 0.05, idle: 0.02, scroll_back: 0.06 },
    },
    {
        name: 'Downside & Footer Researcher', dur: [85, 180], pause: [2.5, 7.0], down: 0.88, links: [2, 3], stay: [11, 21],
        speed: 1.02, keyProb: 0.16, idleProb: 0.05, ovs: 0.13, footerProb: 0.70,
        weights: { scroll: 0.41, read: 0.22, select: 0.04, link: 0.11, rove: 0.07, keyscroll: 0.09, idle: 0.02, scroll_back: 0.05 },
    },
    {
        name: 'Casual Wandering Visitor', dur: [55, 160], pause: [1.6, 5.0], down: 0.68, links: [1, 3], stay: [9, 19],
        speed: 1.00, keyProb: 0.09, idleProb: 0.07, ovs: 0.16, footerProb: 0.14,
        weights: { scroll: 0.30, read: 0.22, select: 0.04, link: 0.11, rove: 0.18, keyscroll: 0.05, idle: 0.05, scroll_back: 0.07 },
    },
    {
        name: 'Distracted Multitasker', dur: [50, 150], pause: [1.5, 6.5], down: 0.66, links: [0, 2], stay: [8, 17],
        speed: 0.95, keyProb: 0.07, idleProb: 0.25, ovs: 0.10, footerProb: 0.08,
        weights: { scroll: 0.24, read: 0.24, select: 0.02, link: 0.06, rove: 0.13, keyscroll: 0.04, idle: 0.16, scroll_back: 0.06 },
    },
    {
        name: 'Methodical Top-to-Bottom Reader', dur: [100, 180], pause: [3.0, 7.5], down: 0.93, links: [1, 2], stay: [13, 24],
        speed: 0.87, keyProb: 0.40, idleProb: 0.04, ovs: 0.07, footerProb: 0.48,
        weights: { scroll: 0.34, read: 0.32, select: 0.05, link: 0.07, rove: 0.06, keyscroll: 0.16, idle: 0.02, scroll_back: 0.03 },
    },
    {
        name: 'Quick Bounce Visitor', dur: [35, 95], pause: [0.9, 2.5], down: 0.75, links: [0, 1], stay: [6, 11],
        speed: 1.45, keyProb: 0.17, idleProb: 0.01, ovs: 0.18, footerProb: 0.10,
        weights: { scroll: 0.52, read: 0.13, select: 0.01, link: 0.07, rove: 0.13, keyscroll: 0.09, idle: 0.01, scroll_back: 0.04 },
    },
];

function getProfile(profileTag) {
    const id = Math.max(1, Math.min(100, Number.parseInt(String(profileTag || '').replace(/\D+/g, ''), 10) || randInt(1, 100)));
    const arch = ARCHETYPES[Math.floor(((id - 1) * ARCHETYPES.length) / 100)];
    return {
        profileId: `P${id}`,
        ...arch,
        linkTarget: randInt(arch.links[0], arch.links[1]),
        subpageStay: randBetween(arch.stay[0], arch.stay[1]),
    };
}

function weightedPick(weights) {
    const entries = Object.entries(weights).filter(([, w]) => w > 0);
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let r = Math.random() * total;
    for (const [k, w] of entries) {
        r -= w;
        if (r <= 0) return k;
    }
    return entries[0]?.[0] || 'scroll';
}

async function naturalScroll(page, direction, intensity, speed = 1.0, overshootProb = 0.10) {
    const spec = { short: [2, 4, 90, 160], medium: [4, 7, 110, 220], long: [7, 12, 140, 280] }[intensity] || [4, 7, 110, 220];
    const ticks = randInt(spec[0], spec[1]);
    const sign = direction === 'down' ? 1 : -1;
    for (let i = 0; i < ticks; i++) {
        const pos = (i + 0.5) / ticks;
        const ease = 0.35 + 1.1 * Math.sin(Math.PI * pos);
        const amount = sign * Math.round(randBetween(spec[2], spec[3]) * ease);
        await page.mouse.wheel(0, amount).catch(() => {});
        await sleep(randBetween(40, 170) / Math.max(0.6, speed));
    }
    if (Math.random() < overshootProb) {
        await sleep(randBetween(200, 450));
        await page.mouse.wheel(0, -sign * randInt(40, 120)).catch(() => {});
    }
    await sleep(randBetween(250, 800));
}

async function keyScroll(page, direction) {
    const style = Math.random() < 0.5 ? 'page' : 'arrow';
    if (style === 'page') {
        const key = direction === 'down' ? 'PageDown' : 'PageUp';
        const presses = randInt(1, 3);
        for (let i = 0; i < presses; i++) {
            await page.keyboard.press(key).catch(() => {});
            await sleep(randBetween(300, 850));
        }
    } else {
        const key = direction === 'down' ? 'ArrowDown' : 'ArrowUp';
        const presses = randInt(3, 10);
        for (let i = 0; i < presses; i++) {
            await page.keyboard.press(key).catch(() => {});
            await sleep(randBetween(40, 130));
        }
    }
    return style;
}

async function ensureOnLockedHost(page, lockedHost, homeUrl, dbg, label) {
    if (!lockedHost) return true;
    const { host } = parseUrlHost(page.url());
    if (!host || host === '__internal__' || host === lockedHost) return true;
    dbg.log('SiteLock', `[${label}] Off-site '${host}' (locked '${lockedHost}') — recovering`);
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
    await sleep(1500);
    if (parseUrlHost(page.url()).host === lockedHost) return true;
    await page.goto(homeUrl, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
    await sleep(1500);
    return parseUrlHost(page.url()).host === lockedHost;
}

export async function runClickOnlySession({ page, dbg }) {
    const totalSec = 75;
    const reloadAt = randInt(20, 60);
    let reloaded = false;
    dbg.log('ClickOnly', `Starting 75s dwell (F5 reload scheduled at ${reloadAt}s)`);

    for (let elapsed = 0; elapsed < totalSec; elapsed += 5) {
        if (!reloaded && elapsed >= reloadAt) {
            dbg.log('ClickOnly', `Reload threshold ${elapsed}s reached — reloading page`);
            await page.reload({ waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
            await dbg.screenshot(page, 'click_reloaded');
            reloaded = true;
        }
        await sleep(5000);
    }
    dbg.log('ClickOnly', '75s dwell complete');
}

export async function runScrollSession({ page, mouseState, clearExtraReferer, dbg }) {
    await waitForPageReady(page, { minWaitMs: 3000, maxWaitMs: 25000, log: (t, m) => dbg.log(t, m) });
    const { host: lockedHost, full: homeUrl } = parseUrlHost(page.url());
    const idleDwellSec = randInt(10, 20);
    dbg.log('Scroll', `Locked host='${lockedHost}' — idle dwell ${idleDwellSec}s before scrolling`);
    await sleep(idleDwellSec * 1000);
    await clearExtraReferer();

    const totalSec = randInt(45, 95);
    const deadline = Date.now() + totalSec * 1000;
    const started = Date.now();
    dbg.log('Scroll', `Starting scroll session (${totalSec}s)`);

    let downs = 0;
    let ups = 0;
    let keys = 0;
    let nextSentinel = Date.now() + randBetween(8000, 14000);
    while (Date.now() < deadline) {
        const frac = (Date.now() - started) / (totalSec * 1000);
        if (Date.now() >= nextSentinel) {
            nextSentinel = Date.now() + randBetween(8000, 14000);
            await ensureOnLockedHost(page, lockedHost, homeUrl, dbg, 'ScrollSentinel');
        }
        const pDown = Math.max(0.2, 0.75 - 0.55 * frac);
        const dir = Math.random() < pDown ? 'down' : 'up';
        const roll = Math.random();
        if (roll < 0.68) {
            await naturalScroll(page, dir, ['short', 'medium', 'long'][randInt(0, 2)], randBetween(0.8, 1.3), 0.10);
            if (dir === 'down') downs += 1;
            else ups += 1;
        } else if (roll < 0.90) {
            await sleep(randBetween(1200, 4200));
            const vp = page.viewportSize() || { width: 1366, height: 768 };
            await humanMove(page, mouseState, randInt(200, vp.width - 200), randInt(220, vp.height - 160), { speed: 1.0 });
        } else {
            await keyScroll(page, dir);
            keys += 1;
        }
    }
    dbg.log('Scroll', `Complete: ${totalSec}s | down=${downs} up=${ups} keys=${keys}`);
}

export async function runSurfSession({ page, mouseState, profileTag, clearExtraReferer, dbg }) {
    const profile = getProfile(profileTag);
    await waitForPageReady(page, { minWaitMs: 3000, maxWaitMs: 25000, log: (t, m) => dbg.log(t, m) });
    const { host: lockedHost, full: homeUrl } = parseUrlHost(page.url());
    const idleDwellSec = randInt(10, 20);
    dbg.log('Surf', `Profile [${profile.profileId}] ${profile.name} | locked='${lockedHost}' | idle dwell ${idleDwellSec}s`);
    await sleep(idleDwellSec * 1000);
    await clearExtraReferer();

    const totalSec = Math.min(SURF_HARD_CAP_SEC - 5, Math.max(SURF_MIN_SEC, randInt(profile.dur[0], profile.dur[1])));
    const started = Date.now();
    const deadline = started + totalSec * 1000;
    const stats = { scroll: 0, read: 0, select: 0, link: 0, rove: 0, keyscroll: 0, idle: 0, scroll_back: 0, back_nav: 0 };
    const clickedHrefs = new Set();
    let subpageDepth = 0;
    let subpageEnteredAt = 0;
    let nextSentinel = Date.now() + randBetween(7000, 13000);

    dbg.log('Surf', `Session runtime assigned: ${totalSec}s | link target=${profile.linkTarget}`);

    while (Date.now() < deadline - 1000) {
        const remainingSec = (deadline - Date.now()) / 1000;
        const frac = (Date.now() - started) / (totalSec * 1000);
        const phase = frac < 0.25 ? 'early' : (frac > 0.75 ? 'late' : 'mid');

        if (Date.now() >= nextSentinel) {
            nextSentinel = Date.now() + randBetween(7000, 13000);
            if (!(await ensureOnLockedHost(page, lockedHost, homeUrl, dbg, 'SurfSentinel'))) {
                subpageDepth = 0;
            }
        }

        const w = { ...profile.weights };
        if (!lockedHost || stats.link >= profile.linkTarget || remainingSec < 35 || subpageDepth >= 2) w.link = 0;
        if (phase === 'early') {
            w.read *= 1.3;
            w.link *= 0.5;
        }
        if (remainingSec < 12) {
            w.idle = 0;
            w.select = 0;
        }

        const action = weightedPick(w);
        const vp = page.viewportSize() || { width: 1366, height: 768 };

        if (action === 'scroll') {
            const dir = Math.random() < profile.down ? 'down' : 'up';
            await naturalScroll(page, dir, ['short', 'medium', 'long'][randInt(0, 2)], profile.speed, profile.ovs);
            stats.scroll += 1;
        } else if (action === 'scroll_back') {
            await naturalScroll(page, 'up', 'short', profile.speed, profile.ovs);
            await sleep(randBetween(profile.pause[0] * 1000, profile.pause[1] * 1000));
            stats.scroll_back += 1;
        } else if (action === 'read') {
            await sleep(Math.min(remainingSec * 1000, randBetween(profile.pause[0] * 1000, profile.pause[1] * 1000)));
            stats.read += 1;
        } else if (action === 'keyscroll') {
            await keyScroll(page, Math.random() < profile.down ? 'down' : 'up');
            stats.keyscroll += 1;
        } else if (action === 'idle') {
            await sleep(Math.min(remainingSec * 1000, randBetween(3000, 9000)));
            stats.idle += 1;
        } else if (action === 'select') {
            const sx = randInt(Math.round(vp.width * 0.25), Math.round(vp.width * 0.65));
            const sy = randInt(Math.round(vp.height * 0.35), Math.round(vp.height * 0.72));
            await humanMove(page, mouseState, sx, sy, { speed: profile.speed });
            await page.mouse.down().catch(() => {});
            await page.mouse.move(sx + randInt(70, 200), sy + randInt(-5, 5), { steps: 10 }).catch(() => {});
            await page.mouse.up().catch(() => {});
            await sleep(randBetween(700, 1500));
            stats.select += 1;
        } else if (action === 'link') {
            const cand = await page.evaluate(({ host, badKws, goodKws, fileRe, seen }) => {
                const links = Array.from(document.querySelectorAll('a[href]'));
                const safe = [];
                const anySame = [];
                for (const a of links) {
                    const href = a.getAttribute('href') || '';
                    if (!href || seen.includes(href) || /^(javascript|mailto|tel|sms|blob|data|file|ftp):/i.test(href)) continue;
                    if (new RegExp(fileRe, 'i').test(href)) continue;
                    let resolvedHost = host;
                    try {
                        const u = new URL(href, location.href);
                        resolvedHost = u.hostname.toLowerCase().replace(/^www\./, '');
                    } catch { continue; }
                    if (resolvedHost !== host) continue;
                    const txt = (a.innerText || '').trim().toLowerCase();
                    if (!txt || txt.length > 70 || badKws.some((k) => txt.includes(k))) continue;
                    const r = a.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0 || r.top < 80 || r.top > window.innerHeight * 0.9) continue;
                    const entry = { x: r.left + r.width / 2, y: r.top + r.height / 2, href, text: txt.slice(0, 40) };
                    anySame.push(entry);
                    if (goodKws.some((k) => txt.includes(k))) safe.push(entry);
                }
                const pool = safe.length ? safe : anySame;
                return pool.length ? pool[Math.floor(Math.random() * Math.min(8, pool.length))] : null;
            }, {
                host: lockedHost,
                badKws: DANGEROUS_CLICK_KEYWORDS,
                goodKws: SAFE_SURF_KEYWORDS,
                fileRe: FILE_EXT_RE.source,
                seen: Array.from(clickedHrefs),
            }).catch(() => null);

            if (cand) {
                clickedHrefs.add(cand.href);
                dbg.log('Surf', `Clicking same-site link '${cand.text}'`);
                await humanMove(page, mouseState, cand.x, cand.y, { speed: profile.speed, overshootProb: profile.ovs });
                await page.mouse.click(cand.x, cand.y).catch(() => {});
                await sleep(2500);
                if (await ensureOnLockedHost(page, lockedHost, homeUrl, dbg, 'post-click')) {
                    subpageDepth += 1;
                    subpageEnteredAt = Date.now();
                    stats.link += 1;
                }
            }
        } else {
            await humanMove(page, mouseState, randInt(Math.round(vp.width * 0.15), Math.round(vp.width * 0.85)), randInt(Math.round(vp.height * 0.3), Math.round(vp.height * 0.8)), { speed: profile.speed, overshootProb: profile.ovs });
            await sleep(randBetween(500, 1200));
            stats.rove += 1;
        }

        if (subpageDepth > 0 && (Date.now() - subpageEnteredAt) > profile.subpageStay * 1000 && remainingSec > 10) {
            dbg.log('Surf', 'Subpage inspected — navigating back');
            await page.goBack({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
            subpageDepth = Math.max(0, subpageDepth - 1);
            stats.back_nav += 1;
            await sleep(1500);
        }
    }

    dbg.log('Surf', `Complete [${profile.profileId}] ${profile.name} | stats=${JSON.stringify(stats)}`);
    return { profileId: profile.profileId, archetype: profile.name, stats };
}
