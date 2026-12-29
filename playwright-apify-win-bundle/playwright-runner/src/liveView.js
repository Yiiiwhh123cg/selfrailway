import http from 'node:http';
import { captureFastScreenshot } from './debug.js';

const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ZT Playwright Live View</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px; background: #0f172a; border-bottom: 1px solid #1e293b; }
  header h1 { margin: 0; font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
  .dot { width: 8px; height: 8px; border-radius: 999px; background: #22c55e; box-shadow: 0 0 8px #22c55e; }
  .tabs { display: flex; gap: 6px; flex-wrap: wrap; }
  .tab { border: 1px solid #334155; background: #1e293b; color: #cbd5e1; border-radius: 6px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
  .tab.active { background: #2563eb; border-color: #3b82f6; color: #fff; }
  main { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(320px, 1fr); gap: 12px; padding: 12px; height: calc(100vh - 52px); }
  @media (max-width: 900px) { main { grid-template-columns: 1fr; height: auto; } }
  .panel { background: #0f172a; border: 1px solid #1e293b; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; min-height: 0; }
  .panel-head { padding: 8px 12px; border-bottom: 1px solid #1e293b; font-size: 12px; color: #94a3b8; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
  .badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: #1e293b; color: #cbd5e1; border: 1px solid #334155; }
  .badge.ok { color: #86efac; border-color: #166534; background: #052e16; }
  .badge.err { color: #fca5a5; border-color: #991b1b; background: #450a0a; }
  .screen-wrap { flex: 1; display: flex; align-items: center; justify-content: center; background: #020617; min-height: 260px; overflow: hidden; }
  .screen-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
  .placeholder { color: #64748b; font-size: 13px; text-align: center; padding: 20px; }
  .meta { padding: 8px 12px; font-size: 11px; color: #94a3b8; border-top: 1px solid #1e293b; word-break: break-all; display: grid; gap: 4px; }
  .meta strong { color: #cbd5e1; }
  .shots { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 12px; border-top: 1px solid #1e293b; background: #0a1020; max-height: 68px; overflow-y: auto; }
  .shot-link { font-size: 10.5px; color: #60a5fa; text-decoration: none; border: 1px solid #1e3a8a; background: rgba(37,99,235,0.14); padding: 2px 7px; border-radius: 5px; }
  .shot-link:hover { background: rgba(37,99,235,0.3); }
  .logs { flex: 1; overflow-y: auto; padding: 8px 10px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.2px; line-height: 1.45; }
  .log-line { padding: 2px 4px; border-bottom: 1px solid rgba(30,41,59,0.5); word-break: break-word; }
  .log-line a { color: #60a5fa; text-decoration: underline; }
  .t { color: #64748b; margin-right: 6px; }
  .tag { font-weight: 600; margin-right: 6px; color: #60a5fa; }
  .tag.Error, .tag.PageErr, .tag.NetFail { color: #f87171; }
  .tag.Download, .tag.Screenshot { color: #4ade80; }
  .tag.Proxy, .tag.LoaderDiag, .tag.LoaderJS { color: #fbbf24; }
  .tag.Navigate, .tag.Page, .tag.Net, .tag.Tab, .tag.LANDING-SEEN { color: #a78bfa; }
</style>
</head>
<body>
<header>
  <h1><span class="dot" id="liveDot"></span> ZT Playwright Live View <span id="summary" class="badge">Connecting…</span></h1>
  <div class="tabs" id="tabs"></div>
</header>
<main>
  <section class="panel">
    <div class="panel-head">
      <span id="taskTitle">Waiting for first task…</span>
      <span id="taskStatus" class="badge">IDLE</span>
    </div>
    <div class="screen-wrap">
      <img id="screen" alt="" hidden>
      <div id="placeholder" class="placeholder">Waiting for browser frame…</div>
    </div>
    <div class="shots" id="shots" hidden></div>
    <div class="meta">
      <div><strong>URL:</strong> <span id="curUrl">—</span></div>
      <div><strong>Title:</strong> <span id="curTitle">—</span></div>
      <div><strong>Proxy:</strong> <span id="curProxy">—</span> &nbsp;|&nbsp; <strong>Download:</strong> <span id="curDl">—</span></div>
    </div>
  </section>
  <section class="panel">
    <div class="panel-head"><span>Step Log</span><span id="logCount">0 lines</span></div>
    <div class="logs" id="logs"></div>
  </section>
</main>
<script>
let selected = null;
let lastFrameAt = 0;
function linkifyMessage(parent, text) {
  const parts = String(text || '').split(' ');
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) parent.append(document.createTextNode(' '));
    const tok = parts[i];
    if (tok.startsWith('https://') || tok.startsWith('http://')) {
      const a = document.createElement('a');
      a.href = tok;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = tok;
      parent.append(a);
    } else {
      parent.append(document.createTextNode(tok));
    }
  }
}
async function poll() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    const data = await res.json();
    const tasks = data.tasks || [];
    document.getElementById('summary').textContent = tasks.length
      ? tasks.length + ' task(s) · ' + (data.running ? 'RUNNING' : 'DONE')
      : 'Waiting…';
    document.getElementById('liveDot').style.background = data.running ? '#22c55e' : '#64748b';
    if (!tasks.length) return;
    if (!selected || !tasks.some(t => t.taskIndex === selected)) {
      selected = tasks[tasks.length - 1].taskIndex;
    }
    const tabsEl = document.getElementById('tabs');
    tabsEl.replaceChildren(...tasks.map(t => {
      const b = document.createElement('button');
      b.className = 'tab' + (t.taskIndex === selected ? ' active' : '');
      b.textContent = 'T' + t.taskIndex + ' (' + t.status + ')';
      b.onclick = () => { selected = t.taskIndex; lastFrameAt = 0; poll(); };
      return b;
    }));
    const cur = tasks.find(t => t.taskIndex === selected);
    if (!cur) return;
    document.getElementById('taskTitle').textContent = cur.displayName + ' · ' + cur.softwareType + ' (' + cur.actionMode + ')';
    const stEl = document.getElementById('taskStatus');
    stEl.textContent = cur.status.toUpperCase();
    stEl.className = 'badge' + (cur.status === 'success' ? ' ok' : (cur.status === 'error' ? ' err' : ''));
    document.getElementById('curUrl').textContent = cur.url || '—';
    document.getElementById('curTitle').textContent = cur.title || '—';
    document.getElementById('curProxy').textContent = cur.proxy || '—';
    document.getElementById('curDl').textContent = cur.download || 'none';
    if (cur.frameSeq && cur.frameSeq !== lastFrameAt) {
      lastFrameAt = cur.frameSeq;
      const img = document.getElementById('screen');
      img.src = '/api/frame/' + cur.taskIndex + '?s=' + cur.frameSeq;
      img.hidden = false;
      document.getElementById('placeholder').hidden = true;
    }
    const shotsEl = document.getElementById('shots');
    const shots = cur.screenshotUrls || [];
    if (shots.length) {
      shotsEl.hidden = false;
      shotsEl.replaceChildren(...shots.map(sh => {
        const a = document.createElement('a');
        a.className = 'shot-link';
        a.href = sh.url || '#';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = sh.label || sh.key;
        return a;
      }));
    } else {
      shotsEl.hidden = true;
    }
    const logsEl = document.getElementById('logs');
    const atBottom = logsEl.scrollHeight - logsEl.scrollTop - logsEl.clientHeight < 60;
    logsEl.replaceChildren(...(cur.steps || []).slice(-500).map(s => {
      const row = document.createElement('div');
      row.className = 'log-line';
      const t = document.createElement('span'); t.className = 't'; t.textContent = '+' + Number(s.t || 0).toFixed(1) + 's';
      const tag = document.createElement('span'); tag.className = 'tag ' + (s.tag || ''); tag.textContent = '[' + s.tag + ']';
      const msg = document.createElement('span');
      linkifyMessage(msg, s.message || '');
      row.append(t, tag, msg);
      return row;
    }));
    document.getElementById('logCount').textContent = (cur.steps || []).length + ' lines';
    if (atBottom) logsEl.scrollTop = logsEl.scrollHeight;
  } catch {}
}
setInterval(poll, 750);
poll();
</script>
</body>
</html>`;

export class LiveViewServer {
    constructor() {
        this.port = Number(process.env.APIFY_CONTAINER_PORT || process.env.ACTOR_WEB_SERVER_PORT || 4321);
        this.publicUrl = process.env.APIFY_CONTAINER_URL || process.env.ACTOR_WEB_SERVER_URL || `http://localhost:${this.port}`;
        this.tasks = new Map();
        this.frames = new Map();
        this.shots = new Map();
        this.running = true;
        this.server = null;
    }

    start() {
        if (this.server) return;
        this.server = http.createServer((req, res) => {
            const url = (req.url || '/').split('?')[0];
            if (url === '/api/state') {
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify({
                    running: this.running,
                    tasks: [...this.tasks.values()],
                }));
                return;
            }
            const shotMatch = /^\/api\/shot\/(.+)$/.exec(url);
            if (shotMatch) {
                const key = decodeURIComponent(shotMatch[1]);
                const buf = this.shots.get(key);
                if (!buf) {
                    res.writeHead(404);
                    res.end();
                    return;
                }
                res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
                res.end(buf);
                return;
            }
            const frameMatch = /^\/api\/frame\/(\d+)$/.exec(url);
            if (frameMatch) {
                const buf = this.frames.get(Number(frameMatch[1]));
                if (!buf) {
                    res.writeHead(404);
                    res.end();
                    return;
                }
                res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
                res.end(buf);
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(HTML_PAGE);
        });
        this.server.on('error', (err) => {
            console.log(`[LiveView] Server warning: ${err.message}`);
        });
        this.server.listen(this.port, '0.0.0.0', () => {
            console.log(`[LiveView] Ready on port ${this.port} -> ${this.publicUrl}`);
        });
    }

    updateTask(taskIndex, patch) {
        const cur = this.tasks.get(taskIndex) || {
            taskIndex,
            displayName: `Task ${taskIndex}`,
            softwareType: '',
            actionMode: '',
            status: 'starting',
            url: '',
            title: '',
            proxy: '',
            download: 'none',
            frameSeq: 0,
            steps: [],
            screenshotUrls: [],
        };
        Object.assign(cur, patch);
        this.tasks.set(taskIndex, cur);
    }

    setFrame(taskIndex, jpegBuf) {
        if (!jpegBuf) return;
        this.frames.set(taskIndex, jpegBuf);
        const cur = this.tasks.get(taskIndex);
        if (cur) cur.frameSeq = Date.now();
    }

    setShot(key, pngBuf) {
        if (!key || !pngBuf) return;
        this.shots.set(key, pngBuf);
    }

    attachPageLoop(taskIndex, page) {
        let stopped = false;
        const loop = async () => {
            while (!stopped && this.running && page && !page.isClosed()) {
                try {
                    const url = page.url();
                    const title = await page.title().catch(() => '');
                    const buf = await captureFastScreenshot(page, { type: 'jpeg', quality: 60, timeout: 3000 });
                    this.updateTask(taskIndex, { url, title });
                    if (buf) this.setFrame(taskIndex, buf);
                } catch {
                    // ignore transient frame error during navigation
                }
                await new Promise((r) => setTimeout(r, 800));
            }
        };
        loop();
        return () => { stopped = true; };
    }

    stop() {
        this.running = false;
        if (this.server) {
            this.server.close(() => {});
            this.server = null;
        }
    }
}
