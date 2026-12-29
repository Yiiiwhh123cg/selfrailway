import fs from 'node:fs/promises';
import path from 'node:path';

export async function captureFastScreenshot(page, { type = 'png', quality = undefined, timeout = 8000 } = {}) {
    if (!page || page.isClosed()) return null;
    try {
        const opts = { timeout, animations: 'disabled', type };
        if (type === 'jpeg' && quality) opts.quality = quality;
        return await page.screenshot(opts);
    } catch {
        try {
            const cdp = await page.context().newCDPSession(page);
            try {
                const res = await cdp.send('Page.captureScreenshot', {
                    format: type === 'jpeg' ? 'jpeg' : 'png',
                    ...(type === 'jpeg' && quality ? { quality } : {}),
                });
                return res?.data ? Buffer.from(res.data, 'base64') : null;
            } finally {
                await cdp.detach().catch(() => {});
            }
        } catch {
            return null;
        }
    }
}

export class TaskDebugger {
    constructor({ taskIndex, displayName, outDir = 'artifacts', recordTrace = 'on_failure' }) {
        this.taskIndex = taskIndex;
        this.displayName = displayName;
        this.outDir = outDir;
        this.recordTrace = recordTrace || 'on_failure';
        this.steps = [];
        this.screenshotKeys = [];
        this.shotCounter = 0;
        this.traceKey = null;
        this.startedAt = Date.now();
    }

    log(tag, message) {
        const elapsed = ((Date.now() - this.startedAt) / 1000).toFixed(1);
        const line = `[T${this.taskIndex} +${elapsed}s][${tag}] ${message}`;
        console.log(line);
        this.steps.push({ t: Number(elapsed), tag, message });
    }

    async attachOverlay(page) {
        await page.addInitScript(() => {
            const ensure = () => {
                if (document.getElementById('__pw_debug_cursor')) return;
                const dot = document.createElement('div');
                dot.id = '__pw_debug_cursor';
                Object.assign(dot.style, {
                    position: 'fixed', width: '14px', height: '14px', borderRadius: '50%',
                    background: 'rgba(255, 45, 85, 0.85)', border: '2px solid #fff',
                    boxShadow: '0 0 6px rgba(0,0,0,0.45)', pointerEvents: 'none',
                    zIndex: '2147483647', transform: 'translate(-50%, -50%)',
                    left: '-20px', top: '-20px',
                });
                document.documentElement.appendChild(dot);
                document.addEventListener('mousemove', (e) => {
                    dot.style.left = `${e.clientX}px`;
                    dot.style.top = `${e.clientY}px`;
                }, true);
            };
            if (document.documentElement) ensure();
            else document.addEventListener('DOMContentLoaded', ensure);
        });
    }

    async screenshot(page, label) {
        if (!page || page.isClosed()) return null;
        await fs.mkdir(this.outDir, { recursive: true }).catch(() => {});
        this.shotCounter += 1;
        const safeLabel = String(label || 'step').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
        const key = `task-${this.taskIndex}-${String(this.shotCounter).padStart(2, '0')}_${safeLabel}.png`;
        const buf = await captureFastScreenshot(page, { type: 'png', timeout: 8000 });
        if (!buf) {
            this.log('Screenshot', `Skipped ${label}: could not capture frame`);
            return null;
        }
        await fs.writeFile(path.join(this.outDir, key), buf);
        this.screenshotKeys.push(key);
        this.log('Screenshot', `Saved artifact ${key} (${buf.length} bytes)`);
        return key;
    }

    async startTracing(context) {
        if (this.recordTrace === 'never') return;
        try {
            await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
            this.log('Trace', `Tracing started (mode=${this.recordTrace})`);
        } catch (err) {
            this.log('Trace', `Could not start tracing: ${err.message}`);
        }
    }

    async finishTracing(context, failed) {
        if (this.recordTrace === 'never') return null;
        const shouldSave = this.recordTrace === 'always' || (this.recordTrace === 'on_failure' && failed);
        if (!shouldSave) {
            await context.tracing.stop().catch(() => {});
            return null;
        }
        await fs.mkdir(this.outDir, { recursive: true }).catch(() => {});
        const key = `trace-task-${this.taskIndex}.zip`;
        try {
            await context.tracing.stop({ path: path.join(this.outDir, key) });
            this.traceKey = key;
            this.log('Trace', `Saved artifact ${key}`);
            return key;
        } catch (err) {
            this.log('Trace', `Failed to save trace: ${err.message}`);
            await context.tracing.stop().catch(() => {});
            return null;
        }
    }
}
