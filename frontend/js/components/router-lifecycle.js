/**
 * ADCO Field Operations System - SPA Router Lifecycle & View Swapper
 * Single Responsibility: DOM view swapping, modal outside-click dismissal, slide-up animations,
 * smooth link interception, cache cleanup, and Service Worker registration.
 */

(function (global) {
  let _outsideDismissalInit = false;
  let _transitionsInitialized = false;

  const GLOBAL_SCRIPT_MAP = [
    ['master-branch-card.js', 'MasterBranchCard'],
    ['activity-card-item.js', 'ActivityCardItem'],
    ['filter-dropdown.js', 'ADCOFilterDropdown'],
    ['profile-modal.js', 'ProfileModal'],
    ['dashboard-branches.js', 'DashboardBranches'],
    ['branch-hero-card.js', 'BranchHeroCard'],
    ['analytics-charts.js', 'AnalyticsCharts'],
    ['evaluation-media.js', 'EvaluationMedia'],
    ['supervisor-branches.js', 'SupervisorBranches'],
    ['supervisor-feed.js', 'SupervisorFeed'],
    ['supervisor-review-modal.js', 'SupervisorReviewModal'],
    ['supervisor-audit-modal.js', 'SupervisorAuditModal'],
    ['activity-card-products.js', 'ActivityCardProducts'],
    ['activity-card-modals.js', 'ActivityCardModals'],
    ['activity-card-detail-view.js', 'ActivityCardDetailView'],
    ['activity-card-detail-actions.js', 'ActivityCardDetailActions'],
    ['activity-card-gps-camera.js', 'ActivityCardGpsCamera'],
    ['activity-card-submit.js', 'ActivityCardSubmit'],
    ['activity-details-hero.js', 'ActivityDetailsHero'],
    ['activity-details-timeline.js', 'ActivityDetailsTimeline'],
    ['activity-details-products.js', 'ActivityDetailsProducts'],
    ['activity-details-followup.js', 'ActivityDetailsFollowUp'],
    ['product-modal.js', 'ProductModal'],
    ['exif-parser.js', 'ExifParser'],
    ['camera-compressor.js', 'CameraCompressor'],
    ['report-export.service.js', 'ReportExportService'],
    ['supervisor.js', 'SupervisorEngine']
  ];

  function shouldSkipLoadedScript(src) {
    if (src.includes('.page.js')) return false;
    for (let i = 0; i < GLOBAL_SCRIPT_MAP.length; i++) {
      const [fileKey, globalKey] = GLOBAL_SCRIPT_MAP[i];
      if (src.includes(fileKey)) return Boolean(global[globalKey]);
    }
    return true;
  }

  function loadScriptSequentially(src) {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.async = false;
      s.dataset.spaScript = '1';
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => resolve();
      document.body.appendChild(s);
    });
  }

  function initDesktopOutsideModalDismissal() {
    if (_outsideDismissalInit) return;
    _outsideDismissalInit = true;

    document.addEventListener('click', (e) => {
      const overlay = e.target;
      if (!overlay || !overlay.classList) return;
      if (overlay.classList.contains('modal-overlay') || overlay.classList.contains('lightbox-overlay')) {
        overlay.classList.remove('active', 'open');
        if (overlay.classList.contains('custom-modal-backdrop') || overlay.id === 'product-picker-modal') {
          overlay.classList.add('is-hidden');
          overlay.style.display = 'none';
        }
      }
    });
  }

  function triggerSlideUpBoxes(rootEl) {
    try {
      if (typeof window === 'undefined') return;
      const batchFn = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame : ((fn) => setTimeout(fn, 16));
      batchFn(() => {
        const scope = rootEl || document.querySelector('.web-main-workspace') || document.body;
        if (!scope) return;
        const boxes = scope.querySelectorAll('.card, .kpi-card, .branch-master-card, .circular-ring-card, .chart-card, .activity-card-item, .top-card');
        boxes.forEach((box, idx) => {
          box.classList.add('slide-up-box-item');
          box.style.animationDelay = `${Math.min(idx * 0.015, 0.06).toFixed(3)}s`;
        });
      });
    } catch (_) {}
  }

  async function swapSpaPageContent(cleanUrl, options, router) {
    try {
      document.querySelectorAll('.custom-filter-dropdown.open, .combobox-container.open').forEach((el) => el.classList.remove('open'));
      const currentMain = document.querySelector('main') || document.querySelector('.web-main-workspace') || document.querySelector('#app-view');
      if (currentMain) {
        currentMain.style.transition = 'opacity 0.12s ease';
        currentMain.style.opacity = '0.35';
      }

      const resp = await fetch(cleanUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const newDoc = new DOMParser().parseFromString(html, 'text/html');
      const newMain = newDoc.querySelector('main') || newDoc.querySelector('.web-main-workspace') || newDoc.querySelector('#app-view');
      if (!newMain) throw new Error('Target document lacks a main view container');

      if (newDoc.title) document.title = newDoc.title;

      if (currentMain && currentMain.parentNode) {
        newMain.style.opacity = '0';
        newMain.style.transition = 'opacity 0.14s ease';
        currentMain.parentNode.replaceChild(newMain, currentMain);
        requestAnimationFrame(() => { newMain.style.opacity = '1'; });
      } else {
        document.body.appendChild(newMain);
      }

      document.querySelectorAll('.modal-overlay:not(#adco-profile-modal), .fullscreen-eval-view, .lightbox-overlay').forEach((el) => el.remove());
      const appendedModals = [];
      newDoc.querySelectorAll('.modal-overlay:not(#adco-profile-modal), .fullscreen-eval-view, .lightbox-overlay').forEach((modalEl) => {
        const clone = modalEl.cloneNode(true);
        document.body.appendChild(clone);
        appendedModals.push(clone);
      });

      if (!options.isPopState) {
        window.history.pushState({ url: cleanUrl }, newDoc.title || document.title, cleanUrl);
      }

      document.querySelectorAll('script[data-spa-script="1"]').forEach((el) => el.remove());

      const scriptsToLoad = [];
      const inlineScripts = [];
      newDoc.querySelectorAll('script').forEach((s) => {
        const src = s.getAttribute('src');
        if (src) {
          if (!shouldSkipLoadedScript(src)) {
            scriptsToLoad.push(src.replace(/\?v=\d+/, '') + '?v=11');
          }
        } else if (s.textContent && !s.textContent.includes('scrollRestoration')) {
          inlineScripts.push(s.textContent);
        }
      });

      for (let i = 0; i < scriptsToLoad.length; i++) {
        await loadScriptSequentially(scriptsToLoad[i]);
      }
      inlineScripts.forEach((code) => {
        const inlineScript = document.createElement('script');
        inlineScript.dataset.spaScript = '1';
        inlineScript.textContent = code;
        document.body.appendChild(inlineScript);
      });

      if (typeof global.refreshIcons === 'function') {
        global.refreshIcons(newMain);
        appendedModals.forEach((m) => global.refreshIcons(m));
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      triggerSlideUpBoxes(newMain);
      router.updateActiveNavLink(cleanUrl);
      router.updatePendingReviewBadge();
    } catch (err) {
      console.warn('SPA view swap fallback to standard navigation:', err);
      window.location.href = cleanUrl;
    }
  }

  function initSmoothPageTransitions(router) {
    if (_transitionsInitialized) return;
    _transitionsInitialized = true;

    try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (_) {}
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    }

    window.addEventListener('pageshow', () => {
      if (document.body) document.body.classList.remove('page-is-leaving');
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });

    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = e.target.closest('a[href]');
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download') || anchor.classList.contains('branch-gps-map-link')) return;

      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) return;
      if (/^https?:\/\//i.test(rawHref) && !rawHref.startsWith(window.location.origin)) return;

      e.preventDefault();
      router.navigateTo(anchor.href || rawHref);
    });
  }

  function cleanupLegacyCaches() {
    if ('caches' in global) {
      caches.keys().then((keys) => {
        keys.forEach((key) => {
          if (key !== 'adco-field-cache-v30') caches.delete(key).catch(() => {});
        });
      }).catch(() => {});
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
      window.addEventListener('load', () => {
        const swPath = window.location.pathname.includes('/pages/') ? '../sw.js' : './sw.js';
        navigator.serviceWorker.register(swPath).then((reg) => { reg.update().catch(() => {}); }).catch(() => {});
      });
    }
  }

  function resolveActiveNavId(rawUrl) {
    const raw = String(rawUrl || (typeof window !== 'undefined' ? window.location.href : ''));
    let pathname = raw.split('?')[0].split('#')[0];
    let searchStr = raw.includes('?') ? raw.split('?')[1].split('#')[0] : '';
    try {
      const u = new URL(raw, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
      pathname = u.pathname;
      searchStr = u.search;
    } catch (_) {}

    if (pathname.includes('supervisor-panel') || pathname.includes('supervisor') || pathname.includes('evaluation')) return 'supervisor';
    if (pathname.includes('sheets-view') || pathname.includes('sheets')) return 'sheets';
    if (pathname.includes('analytics')) return 'analytics';
    if (pathname.includes('leaderboard')) return 'leaderboard';
    if (pathname.includes('activity-card')) return 'activity-card';
    if (pathname.includes('branch-details') || pathname.includes('activity-details')) {
      const sp = new URLSearchParams(searchStr);
      return sp.get('from') === 'supervisor' ? 'supervisor' : 'dashboard';
    }
    return 'dashboard';
  }

  let _sliderResizeBound = false;
  function syncMobileNavSlider() {
    const mobileNav = document.getElementById('web-mobile-icon-nav');
    const slider = document.getElementById('mobile-nav-slider');
    if (!mobileNav || !slider) return;
    if (!_sliderResizeBound && typeof window !== 'undefined') {
      _sliderResizeBound = true;
      window.addEventListener('resize', () => {
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(syncMobileNavSlider);
      });
    }
    const activeBtn = mobileNav.querySelector('.mobile-nav-icon-btn.active');
    if (!activeBtn || mobileNav.offsetParent === null) {
      slider.style.opacity = '0';
      return;
    }
    slider.style.width = `${activeBtn.offsetWidth}px`;
    slider.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
    slider.style.opacity = '1';
  }

  function updateActiveNavLink(currentPath, router) {
    const activeId = resolveActiveNavId(currentPath);
    const navbar = document.getElementById('app-navbar') || document.querySelector('.web-top-navbar') || document.querySelector('.top-navbar');
    if (navbar) {
      navbar.querySelectorAll('.web-nav-item, .nav-link, .mobile-nav-icon-btn').forEach((link) => {
        const navId = link.dataset.navId || '';
        const href = link.getAttribute('href') || '';
        const isActive = navId === activeId || (navId === 'dashboard' && activeId === 'dashboard' && href.includes('dashboard'));
        link.classList.toggle('active', isActive);
        if (isActive) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
    }

    if (router && typeof router.getPageTitle === 'function') {
      const pageTitle = router.getPageTitle(currentPath);
      const mobileNav = document.getElementById('web-mobile-icon-nav');
      if (mobileNav) mobileNav.setAttribute('data-active-title', pageTitle);
    }

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(syncMobileNavSlider);
    } else {
      syncMobileNavSlider();
    }
  }

  function updatePendingReviewBadge() {
    const user = global.AuthManager ? global.AuthManager.getCurrentUser() : null;
    if (!user || user.role !== 'marketing_manager') return;
    const Activity = global.ActivityManager || global.ActivityService;
    if (!Activity || typeof Activity.getAllActivities !== 'function') return;

    try {
      const pendingCount = Activity.getAllActivities().filter((a) => !a.isClosed && a.status === 'Under Review').length;
      document.querySelectorAll('[data-nav-id="supervisor"]').forEach((supLink) => {
        const isMobile = supLink.classList.contains('mobile-nav-icon-btn');
        const badgeCls = isMobile ? 'mobile-nav-badge' : 'nav-pending-badge glowing-under-review';
        let badge = supLink.querySelector(isMobile ? '.mobile-nav-badge' : '.nav-pending-badge');
        if (pendingCount > 0) {
          if (!badge) {
            badge = document.createElement('span');
            badge.className = badgeCls;
            supLink.appendChild(badge);
          }
          badge.textContent = pendingCount;
          badge.title = `${pendingCount} أنشطة بانتظار التقييم`;
        } else if (badge) {
          badge.remove();
        }
      });
    } catch (_) {}
  }

  function openProfileModal(appScriptSrc) {
    const user = global.AuthManager ? global.AuthManager.getCurrentUser() : null;
    if (!user) return;
    if (global.ProfileModal && typeof global.ProfileModal.open === 'function') {
      return global.ProfileModal.open(user);
    }
    const scriptUrl = appScriptSrc
      ? new URL('./components/profile-modal.js?v=11', appScriptSrc).href
      : (window.location.pathname.includes('/pages/') ? '../js/components/profile-modal.js?v=11' : './js/components/profile-modal.js?v=11');
    const s = document.createElement('script');
    s.src = scriptUrl;
    s.onload = () => {
      if (global.ProfileModal && typeof global.ProfileModal.open === 'function') global.ProfileModal.open(user);
    };
    document.head.appendChild(s);
  }

  global.RouterLifecycle = {
    initDesktopOutsideModalDismissal,
    triggerSlideUpBoxes,
    swapSpaPageContent,
    initSmoothPageTransitions,
    cleanupLegacyCaches,
    registerServiceWorker,
    updateActiveNavLink,
    updatePendingReviewBadge,
    openProfileModal
  };
})(typeof window !== 'undefined' ? window : globalThis);
