# LegalLens — Unresolved Items Requiring Founder Confirmation

**Status:** Pre-distribution sign-off checklist  
**Date:** 2026-12-25

Before sharing `LegalLens_Company_Blueprint_Investor_and_Partnership_Profile.pdf` externally with investors, banks, regulators, or institutional partners, the founder must confirm, supply, or approve the following items. **None of these values were fabricated in the blueprint.**

---

## 1. Corporate Identity & Brand Positioning
- [ ] **Registered legal entity name** (e.g., Limited Liability Company name vs. product name `LegalLens AI`).
- [ ] **CAC / RC registration number** and incorporation date (or confirmation of pre-incorporation status).
- [ ] **Registered office / operating city** (Nigeria).
- [ ] **Official brand tagline / slogan** — confirm whether *"Making Legal Knowledge More Accessible Through Technology."* (suggested positioning in the brief) or another line should be approved as official.
- [ ] **Official contact details:** corporate website domain (`legallens.ng` or alternative), general email, partnerships/investor email, phone number, and social handles.

## 2. Founder & Team Roster
- [ ] **Founder full name**, official **headshot photograph** (high-resolution PNG/JPEG), and confirmed **title**.
- [ ] **Founder biography**, academic **education**, relevant **career & leadership experience**, and personal **motivation** for building LegalLens (do not include unverified legal credentials).
- [ ] **Confirmed team members / co-founders** (names, roles, equity/full-time/part-time status).
- [ ] **Active technical/legal contributors** (vs. GitHub commit authors — not assumed to be employees).
- [ ] **Named external advisers** (especially qualified Nigerian legal practitioners, if engaged).

## 3. Live Deployment & Legal Corpus Verification
- [ ] **Hosted Supabase status:** Confirm whether `database/security_remediation_v3_migration.sql` has been applied to staging and production and whether all **9 Edge Functions** (including `analyze-document`, `run-agent`, and `delete-account`) are deployed live.
- [ ] **Exact live verified row counts:** Confirm in hosted Supabase SQL Editor which of the **9 local PDFs** in `legal corpus/` are currently ingested, embedded, and marked `verified = true AND status = 'current'` (e.g., note `Police-Act-2020-PLAC.pdf` vs `Police-Act-2020.pdf` duplicate copy).
- [ ] **Additional priority statutes:** Confirm acquisition/licensing status for **NDPA 2023**, **CAMA 2020**, **ACJA 2015**, and curated appellate case law.
- [ ] **OCR GPU hosting status:** Confirm whether a live GPU endpoint running Baidu Unlimited-OCR (or another OCR service) is currently provisioned behind `UNLIMITED_OCR_GATEWAY_URL`.

## 4. Commercial, Traction & Financial Inputs
- [ ] **Pilot traction (if any):** Verified registered user count, MAU, retention, query volume, or feedback quotes — currently marked *not yet disclosed / pre-commercial*.
- [ ] **Confirmed partnerships / LOIs (if any):** Law firms, universities, NGOs, or tech partners — currently none claimed as signed.
- [ ] **Validated pricing tiers:** Test proposed NGN monthly/annual pricing (`₦3.5k–₦6k` Individual, `₦10k–₦20k` Pro, `₦35k–₦85k` SME) with target segments and FX assumptions.
- [ ] **Formal funding ask & financial model:** Capital target, instrument/structure (SAFE, convertible note, equity, grant), runway months, 3-year P&L projections, unit economics (AI cost per active user), and valuation/cap table (if applicable).

## 5. Legal, Regulatory & Security Sign-Off
- [ ] **Qualified Nigerian legal counsel review** of `docs/legal/privacy-policy.md` (`/privacy`) and `docs/legal/terms-of-service.md` (`/terms`), including UPL / legal-information boundary disclaimer wording.
- [ ] **Named Data Protection Officer (DPO)** and official NDPC privacy contact email (NDPA 2023 compliance readiness).
- [ ] **Key rotation & spend cap (`LL-MED-21`):** Confirm previously exposed keys (noted in `DECISIONS.md`) are rotated and hard OpenRouter spend caps are enabled.
- [ ] **Copyright & licensing confirmation:** Confirm public-domain / statutory reproduction permissions and licensing status for third-party compendiums (`DCRMA-COMPENDIUM_2022.pdf`, `RC-COMPENDIUM-2024.pdf`, `Roles-Rights-Responsibilities-Under-New-Police-Act.pdf`).
- [ ] **Product screenshots:** Once the updated app is running cleanly in staging, capture approved live screenshots of `/`, `/dashboard`, `/dashboard/ask`, `/dashboard/documents`, and `/dashboard/search` for v2 of this deck.
