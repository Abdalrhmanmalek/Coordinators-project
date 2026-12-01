/**
 * ADCO Comprehensive Visual, Layout & Interactive Frontend Audit (Phase 1-6)
 * Uses headless Chrome CDP across all 3 roles, 12 routes, and Desktop/Mobile viewports.
 */
const fs = require('fs');
const path = require('path');
const { startStaticServer, CDPClient } = require('./lib/cdp-client');

const SCREENSHOT_DIR = path.resolve(__dirname, '../trash/visual-audit/screenshots');
const REPORT_JSON = path.resolve(__dirname, '../trash/visual-audit/visual-audit-report.json');

const ROLES = {
  COORDINATOR: { id: 'ADCO-101', pass: 'Pass@1234' },
  COORDINATOR_SUPERVISOR: { id: 'ADCO-501', pass: 'Super@2026' },
  MARKETING_MANAGER: { id: 'ADCO-901', pass: 'Admin@2026' }
};

const VIEWPORTS = [
  { name: 'desktop-1440', w: 1440, h: 900, mobile: false },
  { name: 'desktop-1280', w: 1280, h: 800, mobile: false },
  { name: 'mobile-375', w: 375, h: 812, mobile: true },
  { name: 'mobile-412', w: 412, h: 915, mobile: true },
  { name: 'mobile-360', w: 360, h: 800, mobile: true }
];

const results = { passed: 0, failed: 0, failures: [], snapshots: [], density: {} };

function record(label, ok, detail = '') {
  if (ok) {
    results.passed++;
  } else {
    results.failed++;
    results.failures.push({ label, detail });
    console.error(`  FAIL: ${label} -> ${detail}`);
  }
}

async function loginAs(cdp, baseUrl, creds) {
  await cdp.goto(`${baseUrl}/pages/login.html`, 250);
  await cdp.evaluate(`(async () => {
    localStorage.clear();
    sessionStorage.clear();
    if (window.AuthManager && typeof window.AuthManager.login === 'function') {
      await window.AuthManager.login('${creds.id}', '${creds.pass}');
    }
  })()`);
}

async function auditLayout(cdp, label, viewport, hasNavbar = true, checkDensity = false) {
  const data = await cdp.evaluate(`(() => {
    const vw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const issues = [];
    if (sw > vw + 1) issues.push('Horizontal overflow: scrollWidth=' + sw + ' > innerWidth=' + vw);

    let navReport = null;
    if (${hasNavbar}) {
      const desktopNav = document.querySelector('.web-nav-links');
      const mobileNav = document.querySelector('.web-mobile-icon-nav');
      const desktopVisible = desktopNav && getComputedStyle(desktopNav).display !== 'none';
      const mobileVisible = mobileNav && getComputedStyle(mobileNav).display !== 'none';
      if (vw >= 992) {
        if (!desktopVisible) issues.push('Desktop .web-nav-links hidden at width ' + vw);
        if (mobileVisible) issues.push('Mobile .web-mobile-icon-nav visible on desktop ' + vw);
      } else if (vw <= 768) {
        if (desktopVisible) issues.push('Desktop .web-nav-links visible on mobile ' + vw);
        if (!mobileVisible) issues.push('Mobile .web-mobile-icon-nav hidden on mobile ' + vw);
        if (mobileNav) {
          const btns = [...mobileNav.querySelectorAll('.mobile-nav-icon-btn')];
          if (btns.length === 0) issues.push('Zero mobile icon buttons rendered');
          for (const b of btns) {
            const r = b.getBoundingClientRect();
            if (r.width < 32 || r.height < 32) issues.push('Tiny mobile nav icon button: ' + Math.round(r.width) + 'x' + Math.round(r.height));
            if (r.right > vw + 1 || r.left < -1) issues.push('Mobile nav btn out of bounds: ' + b.getAttribute('aria-label'));
            if (!b.getAttribute('aria-label') || !b.getAttribute('title')) issues.push('Missing aria-label/title on mobile nav btn');
          }
        }
      }
      navReport = { desktopVisible: !!desktopVisible, mobileVisible: !!mobileVisible };
    }

    const cards = document.querySelectorAll('.card, .branch-master-card, .activity-card-item, .supervisor-activity-card, .kpi-card');
    for (const c of cards) {
      const cr = c.getBoundingClientRect();
      if (cr.width === 0 || cr.height === 0) continue;
      if (cr.right > vw + 2 || cr.left < -2) {
        issues.push('Card exceeds viewport: ' + c.className + ' left=' + Math.round(cr.left) + ' right=' + Math.round(cr.right));
        break;
      }
    }

    const btns = document.querySelectorAll('main button, main .btn');
    for (const b of btns) {
      const cs = getComputedStyle(b);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 2 || r.left < -2) {
        issues.push('Button out of viewport: ' + (b.id || b.textContent.trim().slice(0, 20)));
        break;
      }
    }

    const visibleDesktopOnly = [...document.querySelectorAll('.desktop-only, .col-desktop-only')]
      .filter((el) => getComputedStyle(el).display !== 'none').length;

    return { vw, sw, issues, navReport, visibleDesktopOnly };
  })()`);

  const errs = [...cdp.consoleErrors, ...cdp.pageExceptions];
  record(`${label} [${viewport.name}] zero JS errors`, errs.length === 0, errs.join(' | '));
  record(`${label} [${viewport.name}] zero 4xx/failed`, cdp.failedRequests.length === 0, JSON.stringify(cdp.failedRequests));
  record(`${label} [${viewport.name}] layout & bounds`, data.issues.length === 0, data.issues.join(' ; '));

  if (checkDensity) {
    results.density[`${label}:${viewport.name}`] = data.visibleDesktopOnly;
    if (viewport.w >= 1024) {
      record(`${label} [${viewport.name}] desktop density > 0`, data.visibleDesktopOnly > 0, `visibleDesktopOnly=${data.visibleDesktopOnly}`);
    } else if (viewport.w < 768) {
      record(`${label} [${viewport.name}] mobile hides desktop-only`, data.visibleDesktopOnly === 0, `visibleDesktopOnly=${data.visibleDesktopOnly}`);
    }
  }
  return data;
}

async function runInteractiveChecks(cdp, baseUrl) {
  console.log('\n--- Running Phase 1 Interactive & Flow Tests ---');
  await cdp.setViewport(1440, 900, false);

  // 1. Login modal + Auth login flow
  cdp.resetDiagnostics();
  await cdp.goto(`${baseUrl}/pages/login.html`, 350);
  const loginFlow = await cdp.evaluate(`(async () => {
    document.getElementById('open-reset-btn').click();
    await new Promise(r => setTimeout(r, 80));
    const modalOpen = document.getElementById('reset-modal').classList.contains('active');
    document.getElementById('reset-contact').value = 'ahmed.m@adco.com.eg';
    document.getElementById('send-reset-otp-btn').click();
    await new Promise(r => setTimeout(r, 420));
    const otpShown = !document.getElementById('reset-otp-section').classList.contains('is-hidden');
    document.getElementById('close-reset-modal').click();
    return { modalOpen, otpShown };
  })()`);
  record('Login: Forgot Password modal & OTP reveal', loginFlow.modalOpen && loginFlow.otpShown, JSON.stringify(loginFlow));

  // 2. Signup Wizard validation + step transition
  await cdp.goto(`${baseUrl}/pages/signup-wizard.html`, 300);
  const wizFlow = await cdp.evaluate(`(async () => {
    document.getElementById('form-step-1').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await new Promise(r => setTimeout(r, 50));
    const stayed = document.getElementById('step-1').classList.contains('active');
    document.getElementById('wiz-empid').value = 'ADCO-104';
    document.getElementById('wiz-regcode').value = 'REG-2026-104';
    document.getElementById('form-step-1').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    const advanced = document.getElementById('step-2').classList.contains('active');
    return { stayed, advanced };
  })()`);
  record('Signup Wizard: step-1 validation & advance to step-2', wizFlow.stayed && wizFlow.advanced, JSON.stringify(wizFlow));

  // 3. Coordinator Dashboard -> Branch click -> SPA Nav -> Back -> F5 Reload -> Profile Modal
  await loginAs(cdp, baseUrl, ROLES.COORDINATOR);
  cdp.resetDiagnostics();
  await cdp.goto(`${baseUrl}/pages/dashboard.html`, 500);
  const actId = await cdp.evaluate(`(window.ActivityManager.getAllActivities()[0] || {}).id || 'ACT-1001'`);

  const profCheck = await cdp.evaluate(`(async () => {
    document.querySelector('.web-profile-avatar-btn, #profile-trigger-btn, [data-action="open-profile"]')?.click();
    await new Promise(r => setTimeout(r, 120));
    const modal = document.getElementById('adco-profile-modal');
    const opened = !!(modal && modal.classList.contains('active'));
    modal?.querySelector('#close-profile-modal')?.click();
    await new Promise(r => setTimeout(r, 100));
    return { opened, closed: !modal?.classList.contains('active') };
  })()`);
  record('Navbar: Profile modal open & close', profCheck.opened && profCheck.closed, JSON.stringify(profCheck));

  const spaFlow = await cdp.evaluate(`(async () => {
    const lbLink = document.querySelector('.web-nav-links a[href*="leaderboard"]');
    if (!lbLink) return { hasLink: false };
    lbLink.click();
    await new Promise(r => setTimeout(r, 450));
    const onLb = location.pathname.includes('leaderboard');
    history.back();
    await new Promise(r => setTimeout(r, 450));
    const backDash = location.pathname.includes('dashboard');
    return { hasLink: true, onLb, backDash };
  })()`);
  record('SPA Navigation & browser Back button', spaFlow.hasLink && spaFlow.onLb && spaFlow.backDash, JSON.stringify(spaFlow));

  await cdp.send('Page.reload', {});
  await new Promise((r) => setTimeout(r, 650));
  const reloadOk = await cdp.evaluate(`location.pathname.includes('dashboard') && !!document.getElementById('master-branches-mount')`);
  record('Dashboard F5 reload preserves route & DOM', reloadOk, `path=${await cdp.evaluate('location.pathname')}`);

  // 4. Activity Card: Magazine date toggle & Product Picker modal
  await cdp.goto(`${baseUrl}/pages/activity-card.html`, 450);
  const acFlow = await cdp.evaluate(`(async () => {
    const before = document.querySelectorAll('.btn-remove-prod').length;
    document.getElementById('btn-open-product-modal').click();
    await new Promise(r => setTimeout(r, 100));
    const modalOpen = document.getElementById('product-picker-modal').classList.contains('active');
    document.getElementById('btn-confirm-add-product').click();
    await new Promise(r => setTimeout(r, 100));
    const afterAdd = document.querySelectorAll('.btn-remove-prod').length;
    document.querySelector('.btn-remove-prod')?.click();
    await new Promise(r => setTimeout(r, 80));
    const afterRemove = document.querySelectorAll('.btn-remove-prod').length;
    return { modalOpen, before, afterAdd, afterRemove };
  })()`);
  record('Activity Card: Product modal add/remove', acFlow.modalOpen && acFlow.afterAdd === acFlow.before + 1 && acFlow.afterRemove === acFlow.before, JSON.stringify(acFlow));

  await cdp.goto(`${baseUrl}/pages/activity-card.html?id=${actId}`, 450);
  record('Activity Card detail mode zero JS errors', cdp.pageExceptions.length === 0 && cdp.consoleErrors.length === 0, cdp.pageExceptions.join(' | '));

  // 5. Supervisor Panel: filter chips, custom search toggle, review modal, audit modal, activity-details back
  await loginAs(cdp, baseUrl, ROLES.COORDINATOR_SUPERVISOR);
  cdp.resetDiagnostics();
  await cdp.goto(`${baseUrl}/pages/supervisor-panel.html`, 500);
  const supFlow = await cdp.evaluate(`(async () => {
    document.getElementById('toggle-branch-filters-btn').click();
    await new Promise(r => setTimeout(r, 120));
    const drawerOpen = document.getElementById('sp-filter-drawer').classList.contains('is-open');
    document.getElementById('toggle-custom-search-btn').click();
    await new Promise(r => setTimeout(r, 100));
    const acceptedChip = document.querySelector('.filter-chip[data-st="Accepted"]');
    acceptedChip?.click();
    await new Promise(r => setTimeout(r, 100));
    return { drawerOpen, chipActive: acceptedChip?.classList.contains('active') };
  })()`);
  record('Supervisor Panel: filter drawer & status chip', supFlow.drawerOpen && supFlow.chipActive, JSON.stringify(supFlow));

  await cdp.goto(`${baseUrl}/pages/activity-details.html?id=${actId}&from=supervisor`, 450);
  const backHref = await cdp.evaluate(`document.getElementById('ad-back-btn')?.getAttribute('href') || ''`);
  record('Activity Details: back link returns to supervisor-panel when from=supervisor', backHref.includes('supervisor-panel'), backHref);
}

async function runVisualSweep(cdp, baseUrl) {
  console.log('\n--- Running Phase 2/3/4/6 Multi-Viewport Visual Audit ---');
  if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  await loginAs(cdp, baseUrl, ROLES.COORDINATOR);
  await cdp.goto(`${baseUrl}/pages/dashboard.html`, 400);
  const actId = await cdp.evaluate(`(window.ActivityManager && window.ActivityManager.getAllActivities()[0] || {}).id || 'ACT-1001'`);
  const coordRoutes = [
    { name: 'dashboard-coord', url: `${baseUrl}/pages/dashboard.html`, density: true },
    { name: 'branch-details', url: `${baseUrl}/pages/branch-details.html?client=${encodeURIComponent('فتح الله')}`, density: false },
    { name: 'activity-card', url: `${baseUrl}/pages/activity-card.html`, density: false },
    { name: 'activity-details', url: `${baseUrl}/pages/activity-details.html?id=${actId}`, density: false },
    { name: 'leaderboard', url: `${baseUrl}/pages/leaderboard.html`, density: false }
  ];

  for (const vp of VIEWPORTS) {
    await cdp.setViewport(vp.w, vp.h, vp.mobile);
    // Public auth routes
    for (const pub of [
      { name: 'landing', url: `${baseUrl}/index.html` },
      { name: 'login', url: `${baseUrl}/pages/login.html` },
      { name: 'signup', url: `${baseUrl}/pages/signup-wizard.html` }
    ]) {
      cdp.resetDiagnostics();
      await cdp.goto(pub.url, 350);
      await auditLayout(cdp, pub.name, vp, false, false);
      if (pub.name === 'login' && (vp.name === 'desktop-1440' || vp.name === 'mobile-375')) {
        const shot = path.join(SCREENSHOT_DIR, `${vp.name}-${pub.name}.png`);
        await cdp.captureScreenshot(shot);
        results.snapshots.push(shot);
      }
    }

    for (const r of coordRoutes) {
      cdp.resetDiagnostics();
      await cdp.goto(r.url, 450);
      await auditLayout(cdp, r.name, vp, true, r.density);
      if (vp.name === 'desktop-1440' || vp.name === 'mobile-375') {
        const shot = path.join(SCREENSHOT_DIR, `${vp.name}-${r.name}.png`);
        await cdp.captureScreenshot(shot);
        results.snapshots.push(shot);
      }
    }
  }

  // Supervisor & Manager routes across all viewports
  await loginAs(cdp, baseUrl, ROLES.COORDINATOR_SUPERVISOR);
  const supRoutes = [
    { name: 'supervisor', url: `${baseUrl}/pages/supervisor-panel.html`, density: true },
    { name: 'evaluation', url: `${baseUrl}/pages/evaluation.html?id=${actId}`, density: false },
    { name: 'analytics', url: `${baseUrl}/pages/analytics.html`, density: false },
    { name: 'sheets', url: `${baseUrl}/pages/sheets-view.html`, density: true }
  ];
  for (const vp of VIEWPORTS) {
    await cdp.setViewport(vp.w, vp.h, vp.mobile);
    for (const r of supRoutes) {
      cdp.resetDiagnostics();
      await cdp.goto(r.url, 480);
      await auditLayout(cdp, r.name, vp, true, r.density);
      if ((vp.name === 'desktop-1440' || vp.name === 'mobile-375') && r.name !== 'evaluation') {
        const shot = path.join(SCREENSHOT_DIR, `${vp.name}-${r.name}.png`);
        await cdp.captureScreenshot(shot);
        results.snapshots.push(shot);
      }
    }
  }

  // Marketing Manager smoke check
  await loginAs(cdp, baseUrl, ROLES.MARKETING_MANAGER);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
    await cdp.setViewport(vp.w, vp.h, vp.mobile);
    for (const r of [
      { name: 'manager-dashboard', url: `${baseUrl}/pages/dashboard.html` },
      { name: 'manager-analytics', url: `${baseUrl}/pages/analytics.html` }
    ]) {
      cdp.resetDiagnostics();
      await cdp.goto(r.url, 420);
      await auditLayout(cdp, r.name, vp, true, false);
    }
  }
}

async function main() {
  const frontendDir = path.resolve(__dirname, '../frontend');
  const { server, baseUrl } = await startStaticServer(frontendDir);
  const cdp = new CDPClient();
  try {
    await cdp.launch();
    await runInteractiveChecks(cdp, baseUrl);
    await runVisualSweep(cdp, baseUrl);
    fs.mkdirSync(path.dirname(REPORT_JSON), { recursive: true });
    fs.writeFileSync(REPORT_JSON, JSON.stringify(results, null, 2));
    console.log(`\n=== ADCO Visual & Interactive Audit Complete: ${results.passed} Passed, ${results.failed} Failed ===`);
    if (results.failed > 0) process.exitCode = 1;
  } finally {
    await cdp.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
