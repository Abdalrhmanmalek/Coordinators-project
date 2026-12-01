/**
 * ADCO Headless Chrome CDP Client & Local Static Server
 * Zero external dependencies — uses Node built-in http/fs/child_process + native WebSocket.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const CLEAN_ROUTE_MAP = {
  '/': '/index.html',
  '/dashboard': '/pages/dashboard.html',
  '/supervisor': '/pages/supervisor-panel.html',
  '/supervisor-panel': '/pages/supervisor-panel.html',
  '/evaluation': '/pages/evaluation.html',
  '/activity-card': '/pages/activity-card.html',
  '/activity-details': '/pages/activity-details.html',
  '/analytics': '/pages/analytics.html',
  '/leaderboard': '/pages/leaderboard.html',
  '/login': '/pages/login.html',
  '/signup': '/pages/signup-wizard.html',
  '/signup-wizard': '/pages/signup-wizard.html',
  '/sheets': '/pages/sheets-view.html',
  '/sheets-view': '/pages/sheets-view.html',
  '/branch-details': '/pages/branch-details.html'
};

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Chromium/Chrome/Edge executable found on this machine.');
}

function startStaticServer(frontendDir) {
  return new Promise((resolve, reject) => {
    const rootResolved = path.resolve(frontendDir);
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url, 'http://127.0.0.1');
        let pathname = decodeURIComponent(reqUrl.pathname);

        if (CLEAN_ROUTE_MAP[pathname]) {
          pathname = CLEAN_ROUTE_MAP[pathname];
        } else if (pathname.startsWith('/pages/') && !pathname.endsWith('.html')) {
          const candidate = pathname + '.html';
          if (fs.existsSync(path.join(rootResolved, candidate))) pathname = candidate;
        }

        let filePath = path.resolve(rootResolved, '.' + pathname);
        if (!filePath.startsWith(rootResolved)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          const fallback = path.join(filePath, 'index.html');
          if (fs.existsSync(fallback)) {
            filePath = fallback;
          } else {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`404 Not Found: ${pathname}`);
            return;
          }
        }

        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache'
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(err.message);
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r))
      });
    });
  });
}

class CDPClient {
  constructor() {
    this.proc = null;
    this.ws = null;
    this.userDataDir = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.consoleErrors = [];
    this.pageExceptions = [];
    this.failedRequests = [];
    this.requestBytes = new Map();
    this.totalTransferredBytes = 0;
  }

  async launch() {
    const chromePath = findChromeExecutable();
    this.userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adco-cdp-'));
    const args = [
      '--headless=new',
      '--remote-debugging-port=0',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--no-sandbox',
      `--user-data-dir=${this.userDataDir}`,
      'about:blank'
    ];

    const browserWsUrl = await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => reject(new Error('Timed out waiting for Chrome DevTools WS URL')), 15000);
      this.proc = spawn(chromePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      this.proc.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString();
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      this.proc.on('exit', (code) => {
        if (!this.ws) {
          clearTimeout(timer);
          reject(new Error(`Chrome exited early (${code}): ${stderrBuf}`));
        }
      });
    });

    const parsed = new URL(browserWsUrl);
    const listRes = await fetch(`http://${parsed.host}/json/list`);
    const targets = await listRes.json();
    let pageTarget = targets.find((t) => t.type === 'page');
    if (!pageTarget) {
      const newRes = await fetch(`http://${parsed.host}/json/new?about:blank`, { method: 'PUT' });
      pageTarget = await newRes.json();
    }

    await new Promise((resolve, reject) => {
      this.ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
      this.ws.addEventListener('message', (ev) => this._handleMessage(ev.data));
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Emulation.setGeolocationOverride', {
      latitude: 31.2156,
      longitude: 29.9553,
      accuracy: 8
    });

    this.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const msg = (params.args || []).map((a) => a.value || a.description || '').join(' ');
        this.consoleErrors.push(msg);
      }
    });
    this.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails || {};
      const msg = (details.exception && details.exception.description) || details.text || 'Uncaught exception';
      this.pageExceptions.push(msg);
    });
    this.on('Network.responseReceived', (params) => {
      if (params.response && params.response.status >= 400) {
        this.failedRequests.push({
          url: params.response.url,
          status: params.response.status
        });
      }
    });
    this.on('Network.loadingFailed', (params) => {
      if (!params.canceled) {
        this.failedRequests.push({
          url: params.requestId,
          status: 0,
          errorText: params.errorText
        });
      }
    });
    this.on('Network.loadingFinished', (params) => {
      this.totalTransferredBytes += params.encodedDataLength || 0;
    });
  }

  _handleMessage(raw) {
    const msg = JSON.parse(raw);
    if (msg.id) {
      const entry = this.pending.get(msg.id);
      if (entry) {
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
      }
      return;
    }
    if (msg.method) {
      const cbs = this.listeners.get(msg.method) || [];
      cbs.forEach((cb) => cb(msg.params));
    }
  }

  on(method, cb) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(cb);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  resetDiagnostics() {
    this.consoleErrors = [];
    this.pageExceptions = [];
    this.failedRequests = [];
    this.totalTransferredBytes = 0;
  }

  async setViewport(width, height, isMobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: isMobile ? 2 : 1,
      mobile: isMobile
    });
  }

  async setThrottling(enabled) {
    await this.send('Emulation.setCPUThrottlingRate', { rate: enabled ? 4 : 1 });
    await this.send('Network.emulateNetworkConditions', enabled
      ? { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }
      : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }
    );
  }

  async goto(url, waitMs = 450) {
    const loaded = new Promise((resolve) => {
      const handler = () => {
        const list = this.listeners.get('Page.loadEventFired') || [];
        const idx = list.indexOf(handler);
        if (idx !== -1) list.splice(idx, 1);
        resolve();
      };
      this.on('Page.loadEventFired', handler);
      setTimeout(resolve, 10000);
    });
    await this.send('Page.navigate', { url });
    await loaded;
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  }

  async evaluate(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true
    });
    if (res && res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception ? res.exceptionDetails.exception.description : res.exceptionDetails.text);
    }
    return res && res.result ? res.result.value : undefined;
  }

  async captureScreenshot(outPath) {
    const dir = path.dirname(outPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
  }

  async close() {
    try { if (this.ws) this.ws.close(); } catch (_) {}
    try { if (this.proc) this.proc.kill('SIGTERM'); } catch (_) {}
    if (this.userDataDir && fs.existsSync(this.userDataDir)) {
      try { fs.rmSync(this.userDataDir, { recursive: true, force: true }); } catch (_) {}
    }
  }
}

module.exports = { startStaticServer, CDPClient };

