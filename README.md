# SiliconAIShock

Explore a 9,787-record synthetic DRAM supply-shock dataset in a coordinated, client-side analytics workspace. Parquet, DuckDB-WASM, D3 Canvas/SVG and an offline-trained model power interactive filtering and what-if scenarios without an application backend.

![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![D3](https://img.shields.io/badge/D3.js-7-F9A03C?logo=d3.js&logoColor=white)
![DuckDB-WASM](https://img.shields.io/badge/DuckDB-WASM-FFF000)
![Python](https://img.shields.io/badge/Python-PyArrow%20%2B%20scikit--learn-3776AB?logo=python&logoColor=white)
![CI](https://github.com/sergio-matos-tech/silicon-ai-shock-analytics/actions/workflows/ci.yml/badge.svg)

[Academic v1 baseline (v1.0-academic)](https://github.com/sergio-matos-tech/silicon-ai-shock-analytics/tree/v1.0-academic)

![SiliconAIShock overview](docs/screenshots/overview.png)

## From academic prototype to client-side analytics

| | v1 academic baseline | v2 |
|---|---|---|
| Data | 300 stratified kits | 9,787 cleaned kits, with the 300-kit sample available |
| Storage and queries | JSON and JavaScript array scans | 327,683-byte ZSTD Parquet and in-browser DuckDB-WASM |
| Visualization | SVG | HiDPI Canvas and SVG, with a D3 quadtree for scatter interaction |
| Predictive layer | None | 12,728-byte offline-trained Ridge and logistic model |
| Exploration | Manual brushing | Guided stories, shareable filters, CSV and PNG export |
| Runtime | Local Python static server | Static client-side bundle, served over HTTP |
| Verification | Manual | pytest, Vitest and Playwright E2E; GitHub Actions workflow |

## Architecture

```mermaid
flowchart LR
  CSV[Raw synthetic CSV] --> ETL[Python validation and ETL]
  ETL --> PQ[ZSTD Parquet]
  PQ --> MODEL[Offline model training]
  MODEL --> JSON[shock_model.json]
  PQ --> DB[In-memory DuckDB-WASM worker]
  DB --> CACHE[Record cache]
  CACHE --> HOT[Hot path: Uint8Array mask and projected Canvas coordinates]
  DB --> SQL[Analytical path: asynchronous SQL and stale-result guards]
  JSON --> SIM[Simulation path: independent client-side inference]
  HOT --> VIEWS[Coordinated views and inspector]
  SQL --> VIEWS
  SIM --> OVERLAYS[Heatmap and glyph overlays]
```

The static application needs an HTTP server for browser module, worker and data loading. DuckDB workers and WASM are bundled locally. Google Fonts are requested for the editorial typography; system fallbacks remain available if they cannot load.

## Explore

**Critical shortage:** the guided story selects inventory at or below eight weeks. In the current dataset, this is 3,992 kits, all labeled shortage-inflated. The filter is inclusive of eight weeks despite the abbreviated button label.

![Critical shortage selection](docs/screenshots/critical-shortage.png)

**Supply-shock simulation:** change utilization, inventory and HBM demand to compare modeled prices, bandwidth per dollar and shortage risk across six strata. A simulated column and indigo polygons provide context alongside observed data.

![Shock simulator overlays](docs/screenshots/shock-simulator.png)

Share links serialize filters and simulation inputs. Numeric ranges are rounded to two decimals, so restoring a link may slightly shift a brush boundary. CSV export follows RFC 4180 quoting and neutralizes formula-like text; PNG export composes the visible dashboard at 2× resolution.

## Engineering notes and measurements

- The record cache evaluates selection masks synchronously; a separate throttled SQL path discards stale results. Discarding a result does not cancel work already queued on the DuckDB connection.
- Scatter points use capacity-ordered sprites and a quadtree. Preprojected coordinates and cached background layers reduce repeated work during filtering.
- Supply-direction-constrained Ridge models predict three log targets; logistic models estimate the dataset's shortage label. Five golden vectors check Python/TypeScript inference parity. Some inventory coefficients sit effectively at the constraint boundary.
- The interface uses a light editorial palette and self-contained SVG/Canvas charts.

| Measurement | Observed result | Context |
|---|---:|---|
| Parquet / model | 327,683 / 12,728 bytes | Published artifacts |
| App JS / lazy export JS | 84.68 / 13.36 kB | Vite production output, uncompressed |
| Selection mask | 0.4 ms median, 0.6 ms P95 | 32 Canvas samples, headless Chrome drag |
| Canvas render | 1.75 ms median, 38.9 ms P95 | Individual view samples, same run |
| SQL refresh | 68.3 ms median, 95.3 ms P95 | 11 accepted batches, same run |
| Six-stratum inference | 0.0050 ms median | 5,000 warmed Node.js calls, not a browser benchmark |
| Log-price holdout R² / risk AUC | 0.9367–0.9583 / 0.9996–1.0000 | Random split of synthetic data |
| Automated tests | 10 pytest, 40 Vitest, 6 Playwright | Local verification |

Measurements are machine- and workload-specific; the previous <25 ms SQL and <10 ms Canvas P95 goals have not been met in the documented headless run. The WASM bundles are also substantial: EH 34.24 MB and MVP 39.36 MB uncompressed.

## Data and model limitations

The Kaggle dataset is a **synthetic stress benchmark**, including 2024–2026 observations and a DDR6 Preview category. It should not be read as real market history. Holdout metrics measure fit to a random split of that synthetic data; the model is not a causal estimate or real-world forecast. Inputs are individually bounded, but combinations can lie outside the jointly observed distribution. The 2024/2026 model baselines are predictions at global feature medians, not observed group median prices.

The academic v1 foundation was developed by Sérgio Henrique Ribeiro Matos, Pedro Souza Ferreira and Mateus Gomes Costa. The frozen tag preserves that baseline.

## Run locally

```bash
npm install
npm run dev
```

For the production bundle:

```bash
npm run build
npm run preview
```

Rebuild and verify the data and model with Python 3.11+:

```bash
python -m pip install -r etl/requirements.txt
python etl/build_dataset.py
python etl/train_shock_model.py
python -m pytest -v etl/tests/
```

Run the frontend checks and capture the showcase images:

```bash
npx tsc --noEmit
npx vitest run
npm run build
npx playwright install chromium
npm run test:e2e
node scripts/capture_screenshots.mjs
```

The screenshot script uses a 1440 × 900 viewport at 2×, substitutes fallback fonts, and hides variable telemetry so captures are repeatable. See [developer context](docs/DEV_CONTEXT.md) for architecture, model metrics and measurement limitations.
