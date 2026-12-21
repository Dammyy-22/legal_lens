# LegalLens — Accessibility, Mobile Responsiveness & Browser Compatibility Report

**Categories Covered:** **AU** (Mobile Responsiveness), **AV** (Cross-Browser Compatibility), **AW** (Accessibility — WCAG 2.2 AA Target)  
**Assessment Date:** 2026-12-21  

---

## 1. Category Summary

| Category | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **AU. Mobile Responsiveness** | **PARTIAL** | **2.5** | Zero `<table>` overflow, consistent `min-w-0`/`overflow-x-clip`; **gaps:** closed drawer links remain tabbable, `<16px` inputs trigger iOS auto-zoom, scrollable tab strips lack fade indicators (`LL-MED-20`). Live viewport screenshots **NOT TESTED** (no Playwright) |
| **AV. Cross-Browser Compatibility** | **NOT TESTED** | **N/A** *(pending Playwright)* | Chrome, Edge, and Firefox binaries exist locally; Safari unavailable on Windows. Zero live automated cross-browser test runs executed (no Playwright package installed) |
| **AW. Accessibility (WCAG 2.2 AA)** | **FAIL** | **2.0** | Confirmed static & SSR violations: missing skip link, `<header>`/`<footer>` inside `<main>` on `/`, mobile drawer missing `role="dialog"`/focus trap/`inert`, 71 `focus:outline-none` controls (2 with zero focus style), unlabelled inputs across 5 pages, `brass-600` contrast `4.06–4.35:1`, `::selection` `3.12:1`, `<24px` icon/carousel targets, auto-advancing carousel ignoring reduced motion (`LL-HIGH-16`) |

---

## 2. Detailed Findings (15-Field Format)

### `LL-HIGH-16` — Confirmed WCAG 2.2 AA Accessibility Failures Across Navigation, Focus, Labels, Contrast & Targets
1. **Finding ID:** `LL-HIGH-16`
2. **Category:** AW (Accessibility — WCAG 2.2 AA)
3. **Test name:** Semantic landmarks, keyboard focus, form labels, color contrast, target sizes, reduced motion & ARIA dialogs/tabs
4. **Severity:** **HIGH**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Global layout, `DashboardShell`, Home page, Auth pages, 5 Dashboard forms, `LegalFactOfTheDay`
7. **Affected file or endpoint:** `apps/web/app/page.tsx:54-55,304`, `apps/web/components/DashboardShell.tsx:160-172,348-381,534`, `apps/web/app/globals.css:58-66`, `apps/web/app/dashboard/{ask,documents,constitution,matters,compliance,lawyers,search}/page.tsx`, `AdminCorpusReview.tsx`, `LegalFactOfTheDay.tsx:15-21,111-122`
8. **Description:** Multiple concrete WCAG 2.2 AA defects fail keyboard, screen-reader, and low-vision users:
   - **SC 2.4.1 Bypass Blocks:** Zero skip-to-main-content links on any page (confirmed via live SSR probe: `hasSkipLink: false` on all 5 public/auth routes).
   - **SC 1.3.1 Landmarks:** `app/page.tsx` nests `<header>` and `<footer>` inside `<main>` (confirmed live: `headerInMain: true, footerInMain: true`), stripping `banner` and `contentinfo` landmark roles.
   - **SC 2.4.3 / 4.1.2 Dialogs:** Mobile drawer in `DashboardShell.tsx` lacks `role="dialog"`, `aria-modal="true"`, focus trap, focus restoration, and `inert` on background content.
   - **SC 2.4.7 Focus Visible:** 71 controls apply `focus:outline-none`, overriding the global `:focus-visible` outline; `ask/page.tsx:858` and `documents/page.tsx:754` provide **zero** focus replacement style.
   - **SC 1.3.1 / 4.1.2 Labels & Auth Attributes:** Unlabelled inputs across `constitution` (1), `admin` (1), `matters` (10), `compliance` (3), and `lawyers` (4). Live SSR probe confirmed `autoCompleteCount: 0`, `ariaInvalidCount: 0`, `ariaDescribedByCount: 0` on all 4 auth pages.
   - **SC 1.4.3 Color Contrast:** `brass-600` (`#8F701F`) on `#F8F7F4` (`4.35:1`), `#F5F1E7` (`4.13:1`), and `#F2EFE8` (`4.06:1`) fails 4.5:1 AA normal text; `::selection` (`#FFFFFF` on `#B08D3E`) is **`3.12:1`**.
   - **SC 2.5.8 Target Size:** Carousel dots (`6×10px`), thread action icons (`20×20px`), and delete/dismiss icons (`22×22px`) are `<24×24px`.
   - **SC 2.2.2 / Reduced Motion:** `LegalFactOfTheDay.tsx` auto-advances every 6.5s even when `prefers-reduced-motion: reduce` is set.
   - **ARIA Tabs & Native Dialogs:** `search` & `documents` `role="tablist"` lack `role="tabpanel"`, `aria-controls`, and Arrow-key navigation; `window.confirm()` used in 3 places.
9. **Technical evidence:** Static source locations above + live SSR probe on `next start` (`headerInMain: true, footerInMain: true, hasSkipLink: false, autoCompleteCount: 0, ariaInvalidCount: 0, ariaDescribedByCount: 0`).
10. **Reproduction steps:** Fetch `/` HTML on `next start`; tab through `ask`/`documents`/`DashboardShell` drawer with keyboard; compute WCAG contrast ratios for `#8F701F` vs `#F8F7F4`/`#F5F1E7`/`#F2EFE8`.
11. **Expected behavior:** Full WCAG 2.2 AA compliance (skip link, valid landmarks, dialog focus traps, visible focus, associated labels, ≥4.5:1 contrast, ≥24×24px targets, reduced-motion respect).
12. **Actual behavior:** Multiple Level A and AA barriers confirmed.
13. **Security or business impact:** Excludes keyboard, screen-reader, motor-impaired, and low-vision Nigerian users; potential legal/procurement accessibility risk.
14. **Recommended remediation:** Add skip link; move `<header>`/`<footer>` outside `<main>`; add mobile drawer dialog focus trap + `inert`; replace `focus:outline-none` with visible focus ring; label all 19+ unlabelled inputs + auth `autoComplete`/`aria-invalid`/`aria-describedby`; darken `brass-600` to `#785D16` (≥5.4:1) & fix `::selection`; enlarge icon/dot hit targets to ≥24×24px; pause carousel on `prefers-reduced-motion`; wire ARIA tabpanels/arrow keys.
15. **Verification criteria:** `axe-core` reports 0 serious/critical issues on `/`, `/auth/*`, and key `/dashboard/*` routes + full manual keyboard walkthrough succeeds.

### `LL-MED-20` — Mobile Responsiveness & Loading/Empty-State Flashes
- **Finding ID:** `LL-MED-20` | **Category:** AU (Mobile) / AS (Loading) / AT (Empty States) | **Severity:** MEDIUM | **Confidence:** CONFIRMED
- **Files:** `DashboardShell.tsx:348-354`, `globals.css:140-144`, `drafting/page.tsx:345,763-767`, `agents/page.tsx:251,502-536,687-691`, `ask/page.tsx:507-512`, `search/page.tsx:316,603,658`, `matters/page.tsx:655,682-974`, `login/page.tsx:159`.
- **Evidence:** Closed mobile drawer uses `-translate-x-full pointer-events-none` without `invisible`/`inert` (off-screen links remain tabbable); `text-xs`/`text-sm` (`12–14px`) inputs trigger iOS Safari auto-zoom; horizontally scrollable tab bars lack scroll-fade indicators; `drafting`, `agents`, `ask`, and `search` flash false empty states before initial Supabase fetch resolves; closed `matters` Tasks tab renders blank; `agents` shows empty bare `<select>` with no CTA when user has 0 docs/matters.
- **Remediation:** Add `invisible lg:visible` / `inert` to closed drawer; use `text-base sm:text-sm` on mobile inputs; add scroll fade cues; add explicit `loading` skeletons before empty states; add empty-state CTAs in `matters` & `agents`.
