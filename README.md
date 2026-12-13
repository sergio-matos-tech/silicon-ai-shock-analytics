# SiliconAIShock

**Coordinated Client-Side Visual Analytics & Supply-Shock Simulation for the Global DRAM Crisis (2024–2026)**

Explore **9,787 cleaned DRAM kit listings** across `DDR4`, `DDR5`, and `DDR6 (Preview)` in a zero-backend browser workspace powered by **ZSTD Parquet**, **DuckDB-WASM**, **hybrid HiDPI Canvas + SVG (D3.js v7)**, and an **offline-trained constrained Ridge & logistic shock model**.

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-0C0C0E?logo=vercel&logoColor=white)](https://silicon-ai-shock-analytics.vercel.app)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![D3](https://img.shields.io/badge/D3.js-7-F9A03C?logo=d3.js&logoColor=white)
![DuckDB-WASM](https://img.shields.io/badge/DuckDB--WASM-In--Browser-FFF000?labelColor=18181B)
![Python](https://img.shields.io/badge/Python-PyArrow%20%2B%20scikit--learn-3776AB?logo=python&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-11%20pytest%20%7C%2050%20Vitest%20%7C%206%20Playwright-34D399?labelColor=18181B)
![CI](https://github.com/sergio-matos-tech/silicon-ai-shock-analytics/actions/workflows/ci.yml/badge.svg)

**[Launch Live App](https://silicon-ai-shock-analytics.vercel.app)** · [Academic v1 Baseline (`v1.0-academic`)](https://github.com/sergio-matos-tech/silicon-ai-shock-analytics/tree/v1.0-academic) · [Original Academic Report (PDF)](Relat%C3%B3rio%20Projeto%20Final%20%E2%80%94%20SiliconAIShock.pdf) · [Developer Context](docs/DEV_CONTEXT.md)

![SiliconAIShock v2 — Warm Graphite Studio Overview](docs/screenshots/overview.png)

---

## Background & Motivation

Between 2024 and 2026, the rapid build-out of Artificial Intelligence training and inference datacenters shifted a large share of semiconductor fab capacity toward **High Bandwidth Memory (HBM)**, pushing wafer utilization higher and compressing global DRAM inventories. Investigating how that supply crunch propagates into pricing and value-per-dollar across **DDR4**, **DDR5**, and **DDR6 (Preview)** in both **Consumer** and **Enterprise/AI** markets requires inspecting three groups of variables simultaneously:

- **Technical specifications:** capacity (`capacity_gb`), transfer rate (`speed_mts`), and real latency (`true_latency_ns`)
- **Supply-chain indicators:** fab utilization (`fab_utilization_rate`), global inventory (`global_inventory_weeks`), and GPU HBM demand (`gpu_hbm_trend_gb`)
- **Economic metrics:** kit price (`price_usd`), price per gigabyte (`price_per_gb`), speed premium (`speed_premium_ratio`), and bandwidth per dollar (`bandwidth_per_dollar`)

Isolated charts cannot expose these coupled dynamics (Munzner, 2014; Ward et al., 2015). **SiliconAIShock** began as an academic visual analytics project at **FACOM — Universidade Federal de Uberlândia (UFU)** built exclusively in vanilla D3.js v7 SVG (`v1.0-academic`), grounded in Shneiderman's Visual Information-Seeking Mantra (*overview first, zoom and filter, then details-on-demand*). Because pure SVG DOM rendering degraded over 10,000 polylines, v1 used a two-level 300-kit stratified sample and identified **hybrid HTML5 Canvas rendering for the full 10k dataset** as its primary future work.

**SiliconAIShock v2** directly fulfills that vision and evolves the prototype into a full-scale, client-side analytics platform deployed statically on Vercel—keeping the 300-kit stratified sample available alongside the complete **9,787 cleaned records**, adding in-browser **DuckDB-WASM** aggregations, a **Warm Graphite Studio** interface, an interactive **Supply Shock Simulator**, deep-link URL sharing, exports, and automated CI testing.

---

## From Academic Prototype (`v1`) to Client-Side Platform (`v2`)

| Dimension | `v1.0-academic` Baseline | `v2` (Current) |
|---|---|---|
| **Dataset Scale** | 300 stratified kits (`processed_data.json`) | **9,787 cleaned kits** (with one-click toggle to the exact 300-kit sample) |
| **Storage & Query Engine** | JSON + client JS array scans | **327.7 kB ZSTD Parquet** + in-browser **DuckDB-WASM** worker & typed `RecordCache` |
| **Rendering Pipeline** | Pure SVG DOM | **Hybrid HiDPI Canvas + SVG** (generation-batched PCP paths, capacity-sorted sprites, D3 quadtree) |
| **Workspace & Theme** | Single-viewport academic light grid | **Warm Graphite Studio** full-width layout with 5-tile Top KPI Strip & contextual floating inspector |
| **Predictive Analytics** | None (descriptive only) | **12.7 kB offline-trained constrained Ridge & logistic shock model** with live `SIM` overlays |
| **Exploration & Sharing** | Manual brushing & clicking | Guided stories, debounced URL deep-linking, RFC 4180 CSV & 2× HiDPI PNG exports |
| **Deployment & QA** | Local Python HTTP server, manual QA | Static **Vercel** deployment (`vercel.json`), `pytest` (11), `Vitest` (50), `Playwright` E2E (6), GitHub Actions CI |

---

## Coordinated Views & Visual Design System

All views are coordinated via bidirectional **AND-composed brushing & linking**: items outside the active filter remain visible in low-opacity neutral charcoal (`rgba(161, 161, 170, 0.13)`) to preserve global context, while categorical filters in the Impact Matrix and Star Glyphs keep neighboring cells/groups comparable.

| Component | Visual Metaphor | Encoded Attributes & Scales | Interactions |
|---|---|---|---|
| **Top KPI Strip** | 5-tile executive telemetry bar | Active count, shortage-inflated %, median `$/GB` & `2024→2026` jump, global inventory (crimson alert `≤ 8 wks`), fab utilization & HBM/GPU, `BW/$` & median kit specs | Live DuckDB-WASM reactive updates |
| **01 Parallel Coordinates** | 6-axis Canvas polylines + SVG generation median backbones | `Fab Util`, `Inventory`, `Speed`, `Latency` (linear); `Price/GB`, `BW/$` (log); generation hue | 1D `brushY` on any axis, closest-segment hover, click-to-pin |
| **02 Inventory × Price** | Continuous Canvas scatterplot + critical zone + `2024→2026` Bézier trajectories | Inverted `Inventory` (X, depletion left→right), `Price/GB` (log Y), `Capacity` (`scaleSqrt` area, 8–512 GB descending z-order) | 2D `brush`, quadtree hover, click-to-pin |
| **03 Impact Matrix** | 6×6 (+ separated `SIM`) temporal SVG heatmap + `2025-S2` inflection divider | Semester (`24-S1`–`26-S2`), `Generation × Segment`, globally fixed log median `$/GB` scale with automatic CIELAB ink contrast (`d3.lab(bg).l < 60`) | Click cell (`toggleCell`), click generation bar (`toggleGen`) |
| **04 Star Glyphs** | 6-card responsive small-multiples radar strip | 5 normalized axes (`$/GB`, `Prem`, `Fabs`, `Inv`, `BW/$`) comparing dashed `2024 Baseline` vs. active selection & optional cyan simulated shock | Click card (`toggleGroup`), rich comparison tooltip |
| **Floating Kit Inspector** | Contextual bottom-right details-on-demand card | Secondary kit telemetry (`kit_id`, `brand`, `die_manufacturer`, `region`, `recommended_usage`, specs, status) | Appears on hover/pin without shifting layout; `Unpin` action |

### Warm Graphite Studio Color Architecture

The interface uses neutral warm-graphite surfaces (`#0C0C0E` canvas, `#131316` panels & KPI tiles, `#18181C`/`#1B1B1F` inner cards & active pills, `#26262B` hairlines) paired with **Inter** and **JetBrains Mono** (`tabular-nums` enforced globally) and non-colliding semantic colors:

- **Generations:** `DDR4` Steel Blue (`#60A5FA`) · `DDR5` Terminal Emerald (`#34D399`) · `DDR6 (Preview)` Studio Violet (`#C084FC`)
- **Critical Shortage (`≤ 8 wks`):** Crimson (`#F43F5E`) with subtle `rgba(244, 63, 94, 0.08)` zone tint
- **Impact Matrix Log Ramp:** Custom CIELAB **Obsidian → Copper → Bloomberg Amber-Gold** (`#1D1A17` → `#5C2D0C` → `#B45309` → `#F59E0B` → `#FEF3C7`)
- **Shock Simulator Overlay:** Crisp Cyan (`#22D3EE`) for the active indicator, `SIM` column border, and ghost radar polygons

---

## Interactive Case Studies & Workflows

### 1. Critical Shortage Escalation (`≤ 8 Weeks Inventory`)

Activating the **Critical Shortage (`≤ 8 wks`)** story applies an inclusive `[0, 8]` weeks brush on Global Inventory in View 01. Across the full dataset, this isolates **3,992 kits**—**100.0% shortage-inflated**—where median inventory drops to **5.48 wks**, median fab utilization rises to **85.7%** (`238 GB` median HBM/GPU), median price more than doubles to **$44.58/GB** (`$3,598` median kit), and bandwidth-per-dollar falls from `27.8` to **12.5 MB/s/$**. On the Impact Matrix, 2024 columns clear completely while critical shortage intensifies sharply after the **2025-S2 inflection**.

![Critical Shortage Selection](docs/screenshots/critical-shortage.png)

### 2. Late-Crisis Slicing & Contextual Kit Telemetry (`DDR5 Enterprise · 2026-S2`)

Selecting **DDR5 Enterprise · 2026-S2** slices the matrix to **789 enterprise kits** (`100.0% shortage-inflated`, median **$69.22/GB**, **4.02 wks** inventory, **91.3%** fab utilization, **4.7 MB/s/$**) and deterministically pins a **512 GB** kit (`MPN-000093`, *Kingston DDR5 6800MT/s*, `$72.31/GB`, `11.8 ns`, Samsung die, EMEA) in the contextual **Floating Kit Inspector**—highlighting its exact polyline in View 01 and circle in View 02 without shifting the workspace grid.

![DDR5 Enterprise 2026-S2 & Floating Kit Inspector](docs/screenshots/kit-inspector.png)

### 3. What-If Supply Shock Simulation (`Extreme AI Crunch`)

Opening the **Shock Simulator** loads `shock_model.json` on demand and lets analysts vary **Fab Utilization**, **Global Inventory**, and **GPU HBM Demand** (clamped to observed bounds, or via presets such as *2024 Pre-Crisis*, *2026 Observed*, *Extreme AI Crunch*, and *Supply Relief*). Modeled outcomes render in real time as a separated cyan-bordered **`SIM` column** on the Impact Matrix and **cyan dashed ghost polygons** (`#22D3EE`) across all six Star Glyphs—without mutating active data filters or triggering DuckDB SQL queries.

![Supply Shock Simulator Overlays](docs/screenshots/shock-simulator.png)

### 4. Shareable Deep Links & Exports

- **Shareable URLs:** Active dataset mode, brushes, heatmap cell, generation/segment filters, pinned kit ID, and simulator inputs sync to query parameters (debounced `replaceState`) and hydrate cleanly on reload.
- **Data & Image Export:** Export the active filtered selection as **RFC 4180 CSV** (with spreadsheet formula-injection neutralization) or capture a **2× HiDPI Dashboard PNG** composited on `#0C0C0E` with UI menus automatically excluded.

---

## Architecture

```mermaid
flowchart LR
  CSV[Raw Synthetic CSV<br/>10,000 listings] --> ETL[Python Validation & ETL<br/>PyArrow + Stratified Sampler]
  ETL --> PQ[ZSTD Parquet<br/>9,787 rows · 327.7 kB]
  PQ --> MODEL[Offline Training<br/>Constrained Ridge + Logistic]
  MODEL --> JSON[shock_model.json<br/>12.7 kB + 5 Golden Vectors]

  PQ --> DB[DuckDB-WASM Worker<br/>In-Memory Table]
  DB --> CACHE[Typed RecordCache<br/>Pre-allocated Uint8Array]
  CACHE --> HOT[Hot Path · Synchronous<br/>Mask + Canvas Geometry]
  DB --> SQL[Analytical Path · Async<br/>Throttled SQL + Stale Guard]
  JSON --> SIM[Simulation Path · Client<br/>Validated 6-Stratum Inference]

  HOT --> VIEWS[Coordinated Canvas/SVG Views<br/>& Floating Inspector]
  SQL --> VIEWS
  SIM --> OVERLAYS[SIM Heatmap Column<br/>& Cyan Glyph Overlays]
```

- **Application Bootstrap & Resilience:** `src/application/bootstrap.ts` orchestrates DuckDB-WASM initialization (with automatic worker cleanup on boot failure), cache loading, URL state hydration, and reactive coordination; a React `ErrorBoundary` isolates visualization runtime errors.
- **Hot Path (`RecordCache`):** Evaluates bitmasks synchronously over pre-extracted typed columns during continuous brush drags so Canvas views redraw without waiting for SQL round-trips.
- **Analytical Path (`AnalyticsCoordinator` + `DuckDbRamRepository`):** Runs aggregate SQL queries on an ~80 ms trailing drag throttle (immediate on drag end / discrete clicks), using a monotonic `queryVersion` and pre-execution stale-query short-circuiting (`StaleQueryError`) to prevent out-of-order overwrites.
- **Runtime Model & Contract Validation:** `parseShockModel()` validates `shock_model.json` at runtime before inference, backed by ETL-to-frontend artifact contract tests (`src/domain/contract.test.ts`) and Python packaging in `pyproject.toml`.
- **Static Vercel Deployment:** DuckDB-WASM workers and WASM binaries are bundled locally in `dist/assets/`. [vercel.json](vercel.json) configures immutable caching (`max-age=31536000, immutable`) for `/assets/*` and `stale-while-revalidate` caching for `/data/*` without requiring COOP/COEP headers.

---

## Engineering Notes, Measurements & Limitations

| Measurement | Observed Result | Context |
|---|---|---|
| Parquet / shock model | `327,683` / `12,728` bytes | Published artifacts in `public/data/` |
| App JS / CSS / lazy export | `89.35` / `28.69` / `13.36` kB | Vite production build (uncompressed; zero chunk warnings) |
| Selection mask | `0.4 ms` median, `0.6 ms` P95 | 32 Canvas samples, headless Chrome PCP drag |
| Canvas render | `1.75 ms` median, `38.9 ms` P95 | Individual view samples, same run |
| SQL refresh | `68.3 ms` median, `95.3 ms` P95 | 11 accepted DuckDB-WASM batches, same run |
| Six-stratum inference | `0.0050 ms` median | 5,000 warmed Node.js calls |
| Holdout log-price R² / risk AUC | `0.9367–0.9583` / `0.9996–1.0000` | Deterministic 80/20 split of synthetic dataset |
| Automated test suite | **11 pytest, 50 Vitest, 6 Playwright E2E** | Verified locally against production `dist/` |

> **Data & Model Limitations**
>
> The source dataset (*Ultimate Memory Crisis: Hardware Market Dynamics 10k*, Kaggle 2026) is a **synthetic stress benchmark** covering 2024–2026 and includes a hypothetical `DDR6 (Preview)` category. It must not be read as historical market fact. Likewise, the Supply Shock Simulator fits constrained Ridge and logistic regressions to that synthetic benchmark for interactive sensitivity exploration—it is **not** a causal estimator or real-world price forecast. Inputs are individually bounded to observed minima/maxima, though arbitrary combinations can lie outside the joint observed distribution, and some inventory coefficients sit at the constraint boundary.

For architectural invariants, per-stratum holdout metrics, and performance profiling details, see [docs/DEV_CONTEXT.md](docs/DEV_CONTEXT.md).

---

## Quick Start

### 1. Run the Frontend Locally

```bash
npm install
npm run dev
```

Build and preview the production bundle:

```bash
npm run build
npm run preview
```

### 2. Rebuild Data & Shock Model Artifacts (Python 3.11+)

```bash
python -m pip install -r etl/requirements.txt
python etl/build_dataset.py
python etl/train_shock_model.py
python -m pytest -v etl/tests/
```

### 3. Run the Full Verification Suite & Regenerate Screenshots

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
node scripts/capture_screenshots.mjs
```

---

## Credits & References

**Original Academic Foundation (`v1.0-academic`, FACOM — Universidade Federal de Uberlândia / UFU):**
Developed by **Sérgio Henrique Ribeiro Matos**, **Pedro Souza Ferreira**, and **Mateus Gomes Costa** for the Data Visualization & D3.js coursework (*Relatório Projeto Final — SiliconAIShock*). The frozen `v1.0-academic` tag preserves the original pure-SVG deliverable.

**Key References:**
- Bostock, M., Ogievetsky, V., & Heer, J. (2011). *D³: Data-Driven Documents*. IEEE TVCG, 17(12), 2301–2309.
- Inselberg, A. (1985). *The Plane with Parallel Coordinates*. The Visual Computer, 1(2), 69–91.
- Kaggle (2026). *Ultimate Memory Crisis: Hardware Market Dynamics (10k Dataset)*.
- Munzner, T. (2014). *Visualization Analysis and Design*. CRC Press.
- Shneiderman, B. (1996). *The Eyes Have It: A Task by Data Type Taxonomy for Information Visualizations*. IEEE Symposium on Visual Languages, 336–343.
- Ward, M. O., Grinstein, G., & Keim, D. (2015). *Interactive Data Visualization: Foundations, Techniques, and Applications* (2nd ed.). CRC Press.
