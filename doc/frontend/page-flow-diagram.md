# ADCO Field Operations — Frontend Page Flow & Navigation Diagram

> **Scope:** Complete user navigation architecture across all 12 static/SPA frontend views, 3 RBAC roles (`COORDINATOR`, `COORDINATOR_SUPERVISOR`, `MARKETING_MANAGER`), interactive modals/drawers, and Desktop vs. Mobile density adaptations.

---

## 1. Authentication & Role-Based Entry Flow

```mermaid
flowchart TD
  Start(["Entry: / or index.html"]) --> AuthCheck{"Session in AuthManager?"}
  AuthCheck -- No --> Landing["index.html - Landing Gateway"]
  Landing -- "تسجيل الدخول" --> Login["pages/login.html"]
  Landing -- "تفعيل حساب جديد" --> Signup["pages/signup-wizard.html"]

  Login -- "نسيت كلمة المرور؟" --> ResetModal["#reset-modal - OTP Password Reset"]
  ResetModal -- "إرسال الرمز -> تحديث" --> RoleRoute
  Login -- "Submit #login-form" --> RoleRoute{"User Role Redirect"}

  Signup -- "Step 1: Employee + Reg Code -> Step 2" --> RoleRoute

  AuthCheck -- Yes --> RoleRoute
  RoleRoute -- "coordinator" --> CoordDash["pages/dashboard.html"]
  RoleRoute -- "coordinator_supervisor" --> SupDash["pages/dashboard.html"]
  RoleRoute -- "marketing_manager" --> SupPanel["pages/supervisor-panel.html"]
```

---

## 2. Full Role-Scoped Navigation & Modal Graph

```mermaid
flowchart TD
  subgraph CoordNav ["Coordinator Role - Top Navbar"]
    CDash["pages/dashboard.html - الرئيسية"]
    CNew["pages/activity-card.html - نشاط جديد"]
    CLb["pages/leaderboard.html - المتصدرين"]
  end

  subgraph SupMgrNav ["Supervisor & Manager Role - Top Navbar"]
    SSup["pages/supervisor-panel.html - الإشراف"]
    SSheets["pages/sheets-view.html - التقارير"]
    SAnalytics["pages/analytics.html - التحليلات"]
    SDash["pages/dashboard.html - الأنشطة"]
    SLb["pages/leaderboard.html - المتصدرين"]
  end

  ProfileBtn(["Avatar Button: #profile-trigger-btn"]) --> ProfileModal["#adco-profile-modal - Profile & Password"]

  CDash -- "Click + نشاط جديد" --> CNew
  CDash -- "Click Master Branch Card / Status Counter" --> BranchDet["pages/branch-details.html?client=...&branch=..."]
  SDash -- "Click Master Branch Card" --> BranchDet
  SDash -- "Toggle #sup-filter-toolbar" --> DashFilters["Collapsible Multi-Client Filter Drawer"]

  BranchDet -- "Click Activity Card" --> ActDet["pages/activity-details.html?id=..."]
  BranchDet -- "Click Follow-Up Camera Action" --> ActCardFU["pages/activity-card.html?id=...&action=followup"]
  BranchDet -- "Click Card Edit / Detail Action" --> ActCardDet["pages/activity-card.html?id=..."]

  CNew -- "Click #btn-open-product-modal" --> ProdModal["#product-picker-modal - 4-Level SKU Picker"]
  CNew -- "Select فرشة مجلة" --> MagDates["#magazine-date-group - Magazine Date Range"]
  ActCardDet -- "Open Round History" --> TimelineModal["#timeline-modal - Multi-Round Review Log"]
  ActCardDet -- "Request Activity Closure" --> ClosureModal["#closure-request-modal - Closure Form"]
  ActCardDet -- "Click Thumbnail" --> Lightbox["#photo-lightbox / #adco-gallery-lightbox"]

  ActDet -- "Back (#ad-back-btn)" --> BranchDet
  ActDet -- "Back when ?from=supervisor" --> SSup
  ActDet -- "Submit Follow-Up Photo + GPS" --> ActDet

  SSup -- "Click #toggle-branch-filters-btn" --> SpFilterDrawer["#sp-filter-drawer - Parent Client & Branch"]
  SSup -- "Click #toggle-custom-search-btn" --> SpCustomSearch["Custom Search & Activity Filters"]
  SSup -- "Click Review Card" --> ReviewModal["#review-modal - 4-Criteria Score Review"]
  SSup -- "Open Full Evaluation" --> EvalPage["pages/evaluation.html?id=..."]
  SSup -- "Click Branch Card" --> AuditModal["#sup-audit-modal - Branch Audit Overview"]
  AuditModal -- "Open Activity Details" --> ActDet
  EvalPage -- "Back / Submit Score" --> SSup

  SSheets -- "Click Card Code Link" --> ActCardDet
  SSheets -- "Click Export Excel" --> XlsxDownload["ADCO Master Sheet Export"]
```

---

## 3. Navigation & Progressive Density: Desktop vs. Mobile (`< 768px`)

| Aspect | Desktop (`>= 1024px`, tested `1440x900`, `1280x800`) | Mobile (`< 768px`, tested `412x915`, `375x812`, `360x800`) |
| :--- | :--- | :--- |
| **Top Navbar Layout** | Symmetric 3-column grid (`1fr auto 1fr`) with full ADCO brand title on right, text+icon links centered, rank badge `#N` + profile avatar on left | Compact single-row pill (`auto 1fr auto`) with ADCO logo, centered **icon-only** navigation strip (`.web-mobile-icon-nav`) featuring active dot & badge count, circular profile icon |
| **SPA Transitions & History** | `AppRouter.navigateTo()` swaps `<main>`, preserves persistent `#app-navbar`, syncs active state, supports `popstate` (Back/Forward) & direct `F5` reload | Same SPA router + updates `.mobile-nav-icon-btn.active` and `.mobile-nav-badge` in place without full-page flicker |
| **Dashboard & Supervisor Branch Cards** | Multi-column `minmax(360px, 1fr)` grid; shows full geographic branch row + `.desktop-only.branch-desktop-preview` (display-type count & active brand count; excludes supplying branch and `1/N` share) | Single-column cards (`1fr`); hides secondary location repeat & `.desktop-only` preview chips for faster vertical scan |
| **Activity Cards & Feed Items** | Multi-column `minmax(380px, 1fr)` grid; includes coordinator, supervisor reviewer, GPS location, active brand count, and supervisor note preview (`.activity-desktop-note`) | Single-column card with lazy-loaded thumbnail (`loading="lazy"`), primary title, status badge, rating, and primary action |
| **Master Sheets Table (`sheets-view.html`)** | All 19 operational columns rendered in widescreen table | Streamlined high-priority columns (`كود البطاقة`, `الفرع`, `العلامة التجارية`, `النشاط`, `التقييم`, `الحالة`); 13 secondary columns hidden via `.col-desktop-only` |
| **Analytics & Leaderboard** | Side-by-side 4-ring KPI strip + 2-column chart panels; 3-card top podium side-by-side + full 6-column ranking table | 2x2 circular SVG ring grid; 2+1 KPI rows; stacked podium cards on `<= 540px` preventing name truncation; compact 3-column ranking list |

