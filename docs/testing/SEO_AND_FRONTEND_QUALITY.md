# LegalLens — SEO, Image Optimization, Loading & Empty States Report

**Categories Covered:** **AQ** (Image Optimization), **AS** (Loading States), **AT** (Empty States), **AX** (SEO Optimization)  
**Assessment Date:** 2026-12-21  

---

## 1. Category Summary

| Category | Status | Score (0–5) | Summary |
|---|---|---:|---|
| **AQ. Image Optimization** | **PARTIAL** | **3.0** | Zero raw `<img>` tags (all `next/image`). Gaps: 5 unused/duplicate brand assets (~494 KB), `BrandLogo` hardcodes `priority` everywhere, no AVIF format in `next.config.js`, 6 external Unsplash URLs, render-blocking Fontshare CSS (`LL-LOW-08`) |
| **AS. Loading States** | **PARTIAL** | **2.5** | `dashboard/loading.tsx` exists, **but** `drafting`, `agents`, `ask`, and `search` flash false empty states before initial fetch; `login` Suspense fallback is a blank div; zero `error.tsx`/`global-error.tsx`/`not-found.tsx` (`LL-MED-20`, `LL-HIGH-17`) |
| **AT. Empty States** | **PARTIAL** | **2.5** | `cases` and `rights` have helpful empty states; `matters` tabs render blank on closed matters; `agents` shows bare empty `<select>` pickers with no guidance/CTA (`LL-MED-20`) |
| **AX. SEO Optimization** | **FAIL** | **1.5** | Live probe confirmed **`/robots.txt` -> 404**, **`/sitemap.xml` -> 404**, zero `noindex` on `/auth/*` & `/dashboard/*`, zero canonical/OG/Twitter metadata, identical `<title>` on all routes, no `not-found.tsx` (`LL-MED-19`) |

---

## 2. Dynamic SEO Probe Evidence (`next start -H 127.0.0.1 -p 3198`)

| Route | HTTP | `<title>` | `robots` meta | `canonical` | OG / Twitter Tags |
|---|---:|---|---|---|---|
| `/` | `200` | `LegalLens AI \| Nigerian legal information` | `null` | `null` | `0` / `0` |
| `/auth/login` | `200` | `LegalLens AI \| Nigerian legal information` *(duplicate!)* | `null` *(missing `noindex`!)* | `null` | `0` / `0` |
| `/auth/register` | `200` | `LegalLens AI \| Nigerian legal information` *(duplicate!)* | `null` *(missing `noindex`!)* | `null` | `0` / `0` |
| `/auth/forgot-password` | `200` | `LegalLens AI \| Nigerian legal information` *(duplicate!)* | `null` *(missing `noindex`!)* | `null` | `0` / `0` |
| `/auth/reset-password` | `200` | `LegalLens AI \| Nigerian legal information` *(duplicate!)* | `null` *(missing `noindex`!)* | `null` | `0` / `0` |
| `/robots.txt` | **`404`** | — | — | — | Missing |
| `/sitemap.xml` | **`404`** | — | — | — | Missing |

---

## 3. Detailed Findings

### `LL-MED-19` — Missing `robots.ts`, `sitemap.ts`, Private-Route `noindex`, Social/Canonical Metadata & `not-found.tsx`
1. **Finding ID:** `LL-MED-19`
2. **Category:** AX (SEO Optimization)
3. **Test name:** Technical SEO, crawl hygiene, and private-route indexation protection
4. **Severity:** **MEDIUM**
5. **Confidence:** **CONFIRMED**
6. **Affected component:** Next.js App Router metadata & crawl routes
7. **Affected file or endpoint:** `apps/web/app/layout.tsx:18-25`, `apps/web/app/dashboard/layout.tsx`, missing `app/auth/layout.tsx`, `app/robots.ts`, `app/sitemap.ts`, `app/not-found.tsx`
8. **Description:** Only `app/layout.tsx` exports `metadata` (`title` + `description`). No `robots.ts`, `sitemap.ts`, `metadataBase`, `alternates.canonical`, `openGraph`, `twitter`, `not-found.tsx`, or per-route titles exist. Neither `/auth/*` nor `/dashboard/*` declares `robots: { index: false, follow: false }`.
9. **Technical evidence:** Dynamic `next start` probe table above (`404` on `/robots.txt` & `/sitemap.xml`; `robotsMeta: null`, `canonical: null`, `ogCount: 0`, `twitterCount: 0` on every route).
10. **Reproduction steps:** Request `/robots.txt`, `/sitemap.xml`, and inspect `<head>` of `/` and `/auth/login`.
11. **Expected behavior:** Valid `/robots.txt` disallowing `/dashboard/` & `/auth/`, `/sitemap.xml` listing public pages (`/`), `noindex, nofollow` on `/dashboard/*` & `/auth/*`, canonical + OG/Twitter tags + unique titles.
12. **Actual behavior:** 404 crawl endpoints, identical titles across all routes, zero `noindex` protection on auth/dashboard layouts.
13. **Security or business impact:** Potential indexation of auth/reset/private URLs; poor social sharing previews and search ranking; generic unbranded 404 page.
14. **Recommended remediation:** Create `app/robots.ts`, `app/sitemap.ts`, `app/not-found.tsx`, `app/auth/layout.tsx` (`noindex`), add `robots: { index: false, follow: false }` to `app/dashboard/layout.tsx`, and populate `metadataBase`, `canonical`, `openGraph`, `twitter`, and per-route titles.
15. **Verification criteria:** `/robots.txt` & `/sitemap.xml` return `200`; `/auth/*` & `/dashboard/*` emit `noindex, nofollow`; `/` emits valid canonical/OG/Twitter tags.

### `LL-LOW-08` — Image & Font Optimization Gaps
- **Finding ID:** `LL-LOW-08` | **Category:** AQ (Image Optimization) / AR | **Severity:** LOW | **Confidence:** CONFIRMED
- **Files:** `apps/web/public/brand/` (5 unused files ~494 KB, incl. duplicate `legalens-ai.png`/`legalens-original.png` `59,880 B` each), `apps/web/components/BrandLogo.tsx:24` (hardcoded `priority` even in footer & hidden mobile drawer), `apps/web/next.config.js:5-11` (no `formats: ['image/avif', 'image/webp']`), `apps/web/lib/legal-images.ts:14-39` (6 external `images.unsplash.com` URLs), `apps/web/app/layout.tsx:37-40` (external render-blocking Fontshare CSS alongside 10 `@fontsource` imports).
- **Remediation:** Delete unused/duplicate brand files; make `priority` optional (default `false`) on `BrandLogo`; enable AVIF/WebP; self-host editorial images; drop Fontshare in favor of bundled `Space Grotesk`.

*(Note: `LL-MED-20` covers loading/empty-state flashes and mobile UX gaps; see [ACCESSIBILITY_AND_COMPATIBILITY.md](file:///c:/Users/hp/Documents/legal_lens/docs/testing/ACCESSIBILITY_AND_COMPATIBILITY.md).)*
