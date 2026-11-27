# Catalog Export Report — mobile-technician-dashboard

- **Source:** `getcatalog` action of artifact `mobile-technician-dashboard` only (no artifact source files read).
- **Result:** `catalog.json` — a JSON array of **389 unique devices**, deduplicated by `modelCode`.
- **Catalog total reported by the action:** 389 → **export is complete (389/389, 100%)**.
- Every row carries exactly the 7 fields: `brand`, `name`, `modelCode`, `chipset`, `androidLaunch`, `network`, `bitRange`. File validated as parseable JSON with no duplicate model codes.

## Per-brand counts (exported vs. catalog total)

| Brand | Exported | Catalog total | Status |
|---|---|---|---|
| Samsung | 105 | 105 | ✅ complete |
| Oppo | 40 | 40 | ✅ complete |
| Vivo | 34 | 34 | ✅ complete |
| Realme | 33 | 33 | ✅ complete |
| Honor | 32 | 32 | ✅ complete |
| Huawei | 32 | 32 | ✅ complete |
| Infinix | 32 | 32 | ✅ complete |
| Tecno | 31 | 31 | ✅ complete |
| itel | 20 | 20 | ✅ complete |
| Google Pixel | 18 | 18 | ✅ complete |
| ZTE | 12 | 12 | ✅ complete |
| **Total** | **389** | **389** | ✅ |

## Gaps

None — every brand matches the catalog's own `brandCounts` exactly.

## Method notes (how the 12-per-call cap was beaten)

- Swept brand-by-brand using series/name queries plus model-code prefix queries (e.g. `SM-A0`…`SM-S`, `CPH2`-era Oppo names, `RMX3`, Vivo `V20`/`V22`/`V23` code ranges).
- Samsung's Galaxy F-series hides under `SM-E…` codes; it surfaced via a "Galaxy F" name query.
- Any query returning exactly 12 was treated as truncated and re-sliced narrower (e.g. Samsung A0x/A1x split by model name; Oppo Reno split by generation; Infinix Hot split by generation).
- The last two models (Vivo Y28e 5G `V2407`, Y28s 5G `V2346`) sat below the 12-result relevance cut for their code range and were recovered via a "5G" name query within the Vivo brand.
