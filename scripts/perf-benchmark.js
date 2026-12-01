/**
 * ADCO Frontend Performance Benchmark (Desktop & Mobile Emulation)
 * Measures FCP, LCP, CLS, interaction latency (INP proxy), SPA route transitions,
 * transferred asset size, and DOM node counts.
 */
const fs = require('fs');
const path = require('path');
const { startStaticServer, CDPClient } = require('./lib/cdp-client');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outFile = outIdx !== -1 && args[outIdx + 1]
  ? path.resolve(process.cwd(), args[outIdx + 1])
  : path.resolve(__dirname, '../trash/visual-audit/perf-report.json');

const ROLES = {
  COORDINATOR: { id: 'ADCO-101', pass: 'Pass@1234' },
  MARKETING_MANAGER: { id: 'ADCO-901', pass: 'Admin@2026' }
};

async function injectObservers(cdp) {
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__adcoPerf = { lcp: 0, cls: 0 };
      try {
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          if (entries.length) window.__adcoPerf.lcp = entries[entries.length - 1].startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch (_) {}
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) window.__adcoPerf.cls += entry.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch (_) {}
    `
  });
}

async function loginAs(cdp, baseUrl, roleCreds) {
  await cdp.goto(`${baseUrl}/pages/login.html`, 250);
  await cdp.evaluate(`(async () => {
    localStorage.clear();
    sessionStorage.clear();
    if (window.AuthManager && typeof window.AuthManager.login === 'function') {
      await window.AuthManager.login('${roleCreds.id}', '${roleCreds.pass}');
    }
  })()`);
}

async function measurePage(cdp, url, interactionExpr) {
  cdp.resetDiagnostics();
  await cdp.goto(url, 600);

  const metrics = await cdp.evaluate(`(() => {
    const paints = performance.getEntriesByType('paint');
    const fcpEntry = paints.find((p) => p.name === 'first-contentful-paint');
    const nav = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource');
    const resBytes = resources.reduce((sum, r) => sum + (r.transferSize || r.encodedBodySize || 0), 0);
    const docBytes = nav ? (nav.transferSize || nav.encodedBodySize || 0) : 0;
    return {
      fcpMs: Math.round((fcpEntry ? fcpEntry.startTime : 0) * 10) / 10,
      lcpMs: Math.round(((window.__adcoPerf && window.__adcoPerf.lcp) || (fcpEntry ? fcpEntry.startTime : 0)) * 10) / 10,
      cls: Math.round(((window.__adcoPerf && window.__adcoPerf.cls) || 0) * 10000) / 10000,
      domNodes: document.getElementsByTagName('*').length,
      resourceCount: resources.length,
      totalKb: Math.round(((resBytes + docBytes) / 1024) * 10) / 10
    };
  })()`);

  let interactionMs = 0;
  if (interactionExpr) {
    interactionMs = await cdp.evaluate(`(async () => {
      const t0 = performance.now();
      ${interactionExpr}
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.round((performance.now() - t0) * 10) / 10;
    })()`);
  }

  return {
    ...metrics,
    cdpTransferredKb: Math.round((cdp.totalTransferredBytes / 1024) * 10) / 10,
    interactionMs,
    consoleErrors: cdp.consoleErrors.length,
    failedRequests: cdp.failedRequests.length
  };
}

async function measureSpaTransition(cdp, fromUrl, targetUrl) {
  await cdp.goto(fromUrl, 450);
  const spaMs = await cdp.evaluate(`(async () => {
    const t0 = performance.now();
    if (window.AppRouter && typeof window.AppRouter.navigateTo === 'function') {
      await window.AppRouter.navigateTo('${targetUrl}');
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return Math.round((performance.now() - t0) * 10) / 10;
  })()`);
  return spaMs;
}

async function runSuiteForProfile(cdp, baseUrl, profileName, viewport, throttled) {
  await cdp.setViewport(viewport.w, viewport.h, viewport.mobile);
  await cdp.setThrottling(throttled);

  const pages = {};
  pages.login = await measurePage(cdp, `${baseUrl}/pages/login.html`, `
    const btn = document.getElementById('open-reset-btn');
    if (btn) btn.click();
  `);

  await loginAs(cdp, baseUrl, ROLES.COORDINATOR);
  pages.dashboard = await measurePage(cdp, `${baseUrl}/pages/dashboard.html`, `
    const chip = document.querySelector('.filter-chip[data-filter="Accepted"]');
    if (chip) chip.click();
  `);
  pages.leaderboard = await measurePage(cdp, `${baseUrl}/pages/leaderboard.html`, `
    const tab = document.querySelector('.lb-period-btn[data-period="week"]');
    if (tab) tab.click();
  `);
  const spaCoordMs = await measureSpaTransition(cdp, `${baseUrl}/pages/dashboard.html`, `${baseUrl}/pages/leaderboard.html`);

  await loginAs(cdp, baseUrl, ROLES.MARKETING_MANAGER);
  pages.supervisor = await measurePage(cdp, `${baseUrl}/pages/supervisor-panel.html`, `
    const chip = document.querySelector('.filter-chip[data-st="Under Review"]');
    if (chip) chip.click();
  `);
  pages.analytics = await measurePage(cdp, `${baseUrl}/pages/analytics.html`, `
    const sel = document.getElementById('hist-brand-select');
    if (sel) { sel.value = 'فييا'; sel.dispatchEvent(new Event('change')); }
  `);
  pages.sheets = await measurePage(cdp, `${baseUrl}/pages/sheets-view.html`, `
    const sel = document.getElementById('flt-status');
    if (sel) { sel.value = 'Accepted'; sel.dispatchEvent(new Event('change')); }
  `);
  const spaMgrMs = await measureSpaTransition(cdp, `${baseUrl}/pages/supervisor-panel.html`, `${baseUrl}/pages/analytics.html`);

  return {
    profile: profileName,
    viewport,
    throttled,
    pages,
    spaTransitions: {
      dashboardToLeaderboardMs: spaCoordMs,
      supervisorToAnalyticsMs: spaMgrMs
    }
  };
}

async function main() {
  const srv = await startStaticServer(path.resolve(__dirname, '../frontend'));
  const cdp = new CDPClient();
  try {
    await cdp.launch();
    await injectObservers(cdp);

    const desktop = await runSuiteForProfile(cdp, srv.baseUrl, 'desktop', { w: 1440, h: 900, mobile: false }, false);
    const mobile = await runSuiteForProfile(cdp, srv.baseUrl, 'mobile', { w: 375, h: 812, mobile: true }, true);

    const report = { timestamp: new Date().toISOString(), desktop, mobile };
    const dir = path.dirname(outFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8');

    console.log('=== ADCO Performance Benchmark Complete ===');
    console.log('Saved to:', outFile);
    for (const prof of [desktop, mobile]) {
      console.log(`\n[${prof.profile.toUpperCase()} ${prof.viewport.w}x${prof.viewport.h}${prof.throttled ? ' 4xCPU+3G' : ''}]`);
      for (const [k, v] of Object.entries(prof.pages)) {
        console.log(`  ${k.padEnd(11)} FCP:${v.fcpMs}ms | LCP:${v.lcpMs}ms | CLS:${v.cls} | INP:${v.interactionMs}ms | DOM:${v.domNodes} | Size:${v.cdpTransferredKb}KB | Err:${v.consoleErrors} | 4xx:${v.failedRequests}`);
      }
      console.log(`  SPA nav: dash->lb ${prof.spaTransitions.dashboardToLeaderboardMs}ms | sup->an ${prof.spaTransitions.supervisorToAnalyticsMs}ms`);
    }
  } finally {
    await cdp.close();
    await srv.close();
  }
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});

