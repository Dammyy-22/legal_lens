# LegaLens — Nigerian Statutory Corpus Coverage Register (P4)

**Audit Date:** 2026-12-29  
**Source Inspected:** `scripts/ingestion/normalized-corpus/` (`normalized/`, `chunks/`, `chunks-v2/`, `chunks-v4/`, `audit/`, `police-comparison/`).  
**Important:** This register reflects files present in the local ingestion pipeline. **Hosted Supabase `legal_source_versions` verification status (`verified = true`) must be checked directly on the live database** via `/admin/legal-knowledge`.

---

## 1. Local Corpus Artifacts Present in Repository

| # | Document / Corpus File | Jurisdiction / Category | Normalization & Chunking Status | Verification / Quality Notes |
|---:|---|---|---|---|
| 1 | `Constitution-of-the-Federal-Republic-of-Nigeria-1999-Updated.json` | Federal — Constitutional | Normalized & chunked (`chunks/`) | Core constitutional reference; confirm latest Fifth Alteration coverage with legal reviewer before claiming current completeness |
| 2 | `Police-Act-2020.json` | Federal — Act | Normalized, audited (`audit-v3`), multi-pass chunked (`chunks/`, `chunks-v2/`, `chunks-v4/`), official vs. PLAC source comparison present | Highest pipeline maturity; OCR page dumps & `structure-report.json` retained; confirm live DB `verified=true` |
| 3 | `Roles-Rights-Responsibilities-Under-New-Police-Act.json` | Federal — Secondary Rights Guide | Normalized & chunked (`chunks/`) | Companion public-education guide (not primary statute; label secondary authority) |
| 4 | `FCCPA-2018.json` | Federal — Act (Consumer Protection) | Normalized & chunked (`chunks/`) | Consumer rights & competition statute; human verification against gazette recommended |
| 5 | `Labour Act.json` | Federal — Act (Employment) | Normalized & chunked (`chunks/`) | Check amendment status & currency against latest Federal enactments |
| 6 | `Lagos-State-Road-Traffic-Law.json` | **Lagos State Only** — State Law | Normalized & chunked (`chunks/`) | Must always be qualified as Lagos-only (not federal / nationwide) |
| 7 | `DCRMA-COMPENDIUM_2022.json` | Regulatory Compendium | Normalized & chunked (`chunks/`) | Verify issuing authority & currency in `/admin/legal-knowledge` |
| 8 | `RC-COMPENDIUM-2024.json` | Regulatory Compendium | Normalized & chunked (`chunks/`) | Verify issuing authority & currency in `/admin/legal-knowledge` |

---

## 2. Major Gaps & Missing Nigerian Legal Materials (Honest Disclosure)

LegaLens does **not** currently claim comprehensive coverage of Nigerian law. High-priority missing or unindexed primary sources include:

| Legal Area | Examples Not Yet Indexed in Local Corpus | Risk / Impact |
|---|---|---|
| Data Protection | Nigeria Data Protection Act (NDPA) 2023 (explicitly disclosed in `run-agent/index.ts`) | Compliance agent falls back to deterministic checklist + counsel notice |
| Corporate & Commercial | Companies and Allied Matters Act (CAMA) 2020, Finance Acts, Investment & Securities Act | SME/business queries may refuse or lack statutory grounding |
| Tenancy & Property | Lagos Tenancy Law 2011, Land Use Act, Recovery of Premises Acts (by state) | Tenancy queries rely on corpus hits or counsel escalation |
| Criminal & Procedure | Administration of Criminal Justice Act (ACJA) 2015, Criminal Code / Penal Code | Arrest/bail answers must avoid inventing unindexed sections |
| Case Law | Supreme Court / Court of Appeal / Federal High Court judgments | Handled via outbound NigeriaLII index link until human-verified judgment ingestion exists |
| Other 35 States + FCT | Non-Lagos state statutes & bye-laws | Lagos law must never be generalized nationwide |

---

## 3. Recommended Pre-Launch Corpus Actions
1. Confirm exact live `legal_source_versions` row counts and `verified = true` flags in `/admin/legal-knowledge`.
2. Engage qualified Nigerian legal reviewers to audit extraction fidelity for all 8 local sources (especially table/schedule formatting and effective dates).
3. Prioritize ingesting NDPA 2023, CAMA 2020, ACJA 2015, and Lagos Tenancy Law 2011 with checksums and provenance metadata.
