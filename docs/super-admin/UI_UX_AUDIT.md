# LegaLens Super Admin Console — UI/UX Audit

**Date:** 2026-12-29  
**Scope:** `apps/web/components/admin/{AdminShell,AdminUi,AdminContext}.tsx` and all 21 routes under `apps/web/app/admin/*/page.tsx`.  
**Method:** Static source review of every component and page, plus ESLint analysis. Authenticated live visual inspection of `/admin/*` is pending staging credentials and documented transparently in `RESPONSIVE_TEST_REPORT.md`.

---

## 1. Branding Inconsistencies Found
| Location | Current Text | Required |
|---|---|---|
| `apps/web/app/admin/layout.tsx:7` | `Super Admin Console — LegalLens` | `Super Admin Console — LegaLens` (fixed in Step 1) |
| `apps/web/components/admin/AdminShell.tsx:265` | `LegalLens Super Admin Console` | `LegaLens Super Admin Console` |
| `apps/web/components/admin/AdminShell.tsx:318` | `LegalLens Super Admin Console` | `LegaLens Super Admin Console` |
| `apps/web/app/admin/dashboard/page.tsx:60` | `LegalLens databases` | `LegaLens databases` |
| `apps/web/app/admin/ai-agents/page.tsx:81` | `10 LegalLens agents` | `10 LegaLens agents` |
| `apps/web/app/admin/legal-knowledge/page.tsx:184` | `all LegalLens users` | `all LegaLens users` |
| `apps/web/app/admin/subscriptions/page.tsx:21` | `this LegalLens repository` | `this LegaLens repository` |
| `apps/web/app/admin/transactions/page.tsx:21` | `LegalLens has not yet integrated` | `LegaLens has not yet integrated` |

*(Note: CSV export filename `legallens-users-*.csv` in `admin/users/page.tsx` is preserved as a lowercase filename convention.)*

---

## 2. Layout, Navigation & Responsive Issues

1. **Sidebar group alignment (`AdminShell.tsx`):** Existing groups (`Overview`, `Identity & Access`, `AI & Knowledge`, `Operations & Billing`, `Security & Governance`) do not match the standardized 5-group SaaS taxonomy (`OVERVIEW`, `PLATFORM MANAGEMENT`, `BUSINESS OPERATIONS`, `SECURITY & GOVERNANCE`, `SYSTEM`). `Analytics` was grouped with `System Health`, and `Integrations`/`Platform Settings` were grouped under `Security & Governance`.
2. **Missing desktop sidebar collapse (`AdminShell.tsx`):** Fixed `w-64` sidebar cannot collapse on compact desktop widths (`1024×768`, `1366×768`), reducing horizontal space for wide data tables (`Permissions`, `Users`, `Audit Logs`, `Security Centre`).
3. **Mobile drawer accessibility (`AdminShell.tsx`):** Drawer lacked `Escape` key closing, `aria-modal="true"` / `role="dialog"`, and background body scroll lock while open.
4. **Top bar context & profile menu (`AdminShell.tsx`):** Top bar showed only a static console title and MFA pill without the active page breadcrumb or an Administrator Profile dropdown.
5. **Horizontal overflow guard (`AdminShell.tsx`):** Outer flex container lacked `overflow-x-clip`, and `<main>` used `max-w-7xl` without `min-w-0` explicit containment.
6. **Table wrapper standardization (multiple pages):** Tables used raw `overflow-x-auto` containers without a shared `AdminTableWrap` (`w-full max-w-full overflow-x-auto`). Long emails, UUIDs, filenames, target resources, and request IDs lacked `[overflow-wrap:anywhere]`.

---

## 3. Data Presentation, Status Semantics & Form Controls

1. **Uneven KPI card heights (`AdminUi.tsx`):** `AdminKpiCard` lacked `h-full min-h-[104px] flex flex-col justify-between`, `tabular-nums`, and an optional icon slot, causing misaligned rows when subtitles wrap.
2. **Misleading green status badge for unprobed integrations (`dashboard/page.tsx`, `integrations/page.tsx`):** Provider configuration rows rendered green `ok` pills based solely on secret presence (`configured: boolean`), NOT an actual live connectivity probe. Per the audit policy, green **Operational** status must only be used when an endpoint or database is actively verified (e.g., `health.database.status === 'ok'` round-trip check). Unprobed configured services should use neutral/amber (`Configured` / `Unchecked` / `Unknown`) rather than green `Operational`.
3. **Modal UX & keyboard support (`AdminUi.tsx`):** `AdminConfirmDialog` lacked `Escape` key dismissal, `max-h-[90vh] overflow-y-auto` viewport safety on short screens (`375×667`, `1366×768`), click-outside dismissal, and consistent `focus-visible` outlines.
4. **Inconsistent form/button heights across pages:** Inputs, selects, and action buttons varied between `py-1`, `py-1.5`, and `py-2` without standardized `h-9` control tokens or visible keyboard focus rings.
5. **Action button wrapping:** Compact inline table actions (`Inspect`, `Suspend`, `Reactivate`, `Verify`, `Reject`) lacked `whitespace-nowrap`, risking awkward two-line button wraps on tablets.
6. **Dialog-less inline labels & missing `<label>` associations:** Several quick-add forms (`Roles`, `Approvals`, `Support`, `Notifications`, `Privacy`, `Backup`, `Platform Settings`) relied solely on `placeholder` text instead of accessible `<label>` elements.

---

## 4. Code Quality / React Hook Warnings

- Prior ESLint run flagged **`20` `react-hooks/set-state-in-effect` warnings** across `AdminShell.tsx` and the `/admin/*/page.tsx` pages because `void load()` or `setLoading(false)` was called synchronously inside `useEffect`. Refactoring effects to schedule via `Promise.resolve().then(...)` with an `active` cancellation flag removes all warnings cleanly without altering data-fetching behavior.

---

## 5. Planned Refinements (Summary)

- Upgrade `AdminUi.tsx` with `AdminKpiCard` (`tabular-nums`, uniform height, icon slot), 4-state `AdminStatusBadge` (`operational`, `degraded`, `unavailable`, `unknown`), `AdminTableWrap`, accessible `AdminConfirmDialog`, and shared `ADMIN_*` control classes.
- Upgrade `AdminShell.tsx` with the exact 5 sidebar groups, collapsible desktop sidebar, accessible mobile drawer, active route header, compact Admin Profile menu, `overflow-x-clip`, `max-w-[1360px] min-w-0`, and `LegaLens` branding.
- Update all 21 `/admin/*/page.tsx` pages to eliminate every ESLint warning, standardize `LegaLens` copy, wrap all tables in `AdminTableWrap`, enforce `[overflow-wrap:anywhere]` on long identifiers, apply `h-9` uniform form controls + `<label>`s + focus rings, and switch unprobed integration indicators away from green `Operational`.
