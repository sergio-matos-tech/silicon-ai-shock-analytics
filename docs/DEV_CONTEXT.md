# Developer context

## Status

Phases 1–5 are complete, with CI (`python` + `frontend` jobs including Playwright E2E) configured in `.github/workflows/ci.yml` and static Vercel Hobby deployment headers configured in `vercel.json` (`/assets/*` immutable caching and `/data/*` stale-while-revalidate, without requiring COOP/COEP headers). Software engineering hardening (application layer extraction, DuckDB worker lifecycle & stale-query short-circuit, runtime shock-model validation, artifact contract tests, and `pyproject.toml`) and the Warm Graphite Studio UI redesign are verified; Phase 2 stretch performance targets remain transparently documented.

The interface is in English; there is no language switcher. The application is a static, client-side bundle.

## Map and data flow

- `etl/build_dataset.py` creates `public/data/dram_market.parquet` and `dataset_manifest.json`; `etl/tests/` checks the published artifacts. The ZSTD Parquet contains 9,787 clean rows, including 300 marked `is_stratified_sample`, with typed kit details, generation/segment/semester, price, speed, latency, inventory, fab utilization, and derived metrics. Preserve the v1 name `bandwidth_per_dollar`.
- `src/data/duckdbClient.ts` self-hosts both DuckDB-WASM worker and WASM variants, materializes Parquet into an in-memory table once and serializes queries on one connection. `sqlBuilder.ts` validates categorical values, axis names and finite bounds; `ramRepository.ts` supplies filtered rows and aggregates. Glyph baseline and active medians use conditional aggregation in one grouped scan.
- `recordCache.ts` loads the rows once and evaluates reusable `Uint8Array` masks synchronously, compiling bounds once per mask. `analyticsCoordinator.ts` runs aggregate batches on an approximately 80 ms trailing drag throttle, immediately on drag end or discrete change. A version invalidates stale batches as soon as a newer filter is scheduled.
- `src/state/useFilterStore.ts` owns mode, five AND-composed filters, hover, pin, and drag state. A cell and separate generation/segment selection are mutually exclusive; reset preserves dataset mode. `useAnalyticsStore.ts` holds aggregates and telemetry. Canvas views subscribe imperatively to filter changes.
- `ParallelCoordinatesView` uses HiDPI Canvas lines with SVG axes, brushes and median overlays; `ScatterView` uses Canvas points, a quadtree and SVG brush/trajectory overlays. `HeatmapView` renders a 6-by-6 SVG matrix with a fixed global log Obsidian → Copper → Amber-Gold color domain. `StarGlyphsView` renders six SVG baseline/selection comparisons in a responsive 6-card studio strip. `KpiStrip` displays the 5-tile aggregate summary across the top; `InspectorPanel` floats contextually when a kit is hovered or pinned; `HeaderBar` holds dataset/generation filters and actions.

## Commands

```sh
python etl/build_dataset.py
python etl/train_shock_model.py
pytest -v etl/tests/
pytest -v etl/tests/test_etl.py
npx vitest run
npx tsc --noEmit
npm run build
npm run preview
npx playwright install chromium
npm run test:e2e
node scripts/capture_screenshots.mjs
```

On this Windows PowerShell installation use `npx.cmd` / `npm.cmd` if script execution policy blocks the wrappers. `npm run build` runs `tsc -b && vite build`.

## Invariants and validation limits

- Brush callbacks must ignore events without `sourceEvent`, including programmatic reset/resize moves. Never sort shared cached records in place; scatter sorts a separate index array. Keep the heatmap domain fixed from the unfiltered full dataset.
- Unit tests cover mask/SQL predicate parity on fixtures; the browser diagnostic run below also compared full-dataset mask counts with actual DuckDB-WASM queries. Tests cover out-of-order queries, including a queued drag update, and opacity bounds. `?diagnostics` enables the opt-in `window.siliconDiagnostics.parity` API and per-frame/per-query events for local measurement.
- The HUD's render value is the latest reported single Canvas frame, not a combined frame time or proof of sustained FPS. The one-connection query queue can accumulate work during rapid interaction; profile under actual brush dragging.
- Scatter uses pre-rendered circle sprites in descending capacity order. Drawing one path per generation would group colors and change cross-generation overlap order; this requested optimization remains unresolved. PCP already batches strokes by generation. Inactive Canvas layers are cached and created lazily on the first filtered frame, which can cause a cold-frame spike.

## Warm Graphite Studio design

The UI uses a neutral Warm Graphite Studio palette: `#0C0C0E` app canvas, `#131316` chart panels and Top KPI Strip tiles, `#18181C`/`#1B1B1F` inner cards and active pills, `#26262B` hairlines (`#3A3A42` hover), 6 px panel radii, and `#F4F4F5` / `#A1A1AA` / `#71717A` inks. Inter and JetBrains Mono are loaded from Google Fonts with system fallbacks and global `tabular-nums`. Semantic colors are separated across charts: DDR4 `#60A5FA` (Steel Blue), DDR5 `#34D399` (Terminal Emerald), DDR6 `#C084FC` (Studio Violet), inactive Canvas marks `rgba(161, 161, 170, 0.13)`, critical shortage zone `#F43F5E` with `rgba(244, 63, 94, 0.08)` tint, simulator overlays `#22D3EE` (Crisp Cyan), and a custom CIELAB Obsidian → Copper → Bloomberg Amber-Gold (`#1D1A17` → `#5C2D0C` → `#B45309` → `#F59E0B` → `#FEF3C7`) log heatmap interpolator with automatic `d3.lab(bg).l < 60` ink selection (`#F4F4F5` vs `#0C0C0E`). The layout breaks out of the single-viewport lock into a scrollable 1680 px workspace with a 5-tile `KpiStrip`, full-width Row 1 PCP (`390 px`), 50/50 Row 2 Scatter + Heatmap (`380 px`), full-width Row 3 6-card Star Glyphs strip, and a contextual bottom-right floating `InspectorPanel` when a kit is hovered or pinned. `src/index.css` holds design tokens and layout styles; `src/viz/scales.ts` and chart SVG/Canvas components hold data colors. These visual changes do not resolve the performance limits below.

## Phase 3 shock model

`etl/train_shock_model.py` trains six constrained ridge regressions per target and six logistic classifiers from the synthetic Parquet, using a deterministic 80/20 stratum split and training-only standardization. The artifact `public/data/shock_model.json` contains bounds, feature baselines, coefficients, metrics and five golden vectors; `src/simulation/shockModel.ts` evaluates it and `useSimulationStore.ts` owns separate slider/overlay state. `ShockSimulatorDrawer` loads it on demand; heatmap and glyphs render simulation overlays without changing filter state. The 95% fab preset is clamped to the observed maximum, 94.96%.

The model is descriptive of a synthetic dataset, not a causal estimate or forecast. Inputs are individually bounded but combinations can be outside the joint observed distribution. Supply-direction constraints use a tiny strict coefficient bound; some inventory effects are effectively zero at that boundary, so strict monotonicity must not be interpreted as evidence of a meaningful learned effect. Model baselines are predictions at global 2024/2026 feature medians, not observed group median prices. Weighted macro delta is a dataset-count-weighted mean of group percentage changes.

Holdout log-price R² / original-price MAE / risk AUC: DDR4 Consumer .9583 / $0.99 / .9998; DDR4 Enterprise .9480 / $1.91 / .9998; DDR5 Consumer .9566 / $2.11 / .9996; DDR5 Enterprise .9536 / $4.13 / .9996; DDR6 Consumer .9557 / $6.55 / 1.0000; DDR6 Enterprise .9367 / $17.12 / 1.0000. Random holdout accuracy on synthetic data does not establish real-world validity. Artifact: 12,728 bytes, 7,829 train / 1,958 test.

On 2026-12-12, 5,000 warmed Node.js inference calls took median 0.0050 ms and P95 0.0074 ms (machine-specific, not browser timing). A headless Chrome test of the production build opened the drawer, selected Extreme AI Crunch and dragged an inventory slider: six SIM cells, six simulated glyphs, zero observed SQL completion events or Canvas frame events, and zero console/page errors. SQL completion events do not instrument the DuckDB connection itself.

## Phase 4 stories and exports

`src/state/storyPresets.ts` applies coordinated story state and resolves the largest 2026-S2 DDR5 Enterprise kit deterministically. The story label explicitly names 2026-S2: an earlier brief called it 2025-S2 but specified a 2026-S2 cell. The shortage story uses inclusive `[0, 8]`; avoid describing it as strictly below 8 when interpreting the count. `StoryBar.tsx` offers stories and clipboard sharing.

`src/state/urlSync.ts` validates `mode`, `gen`, `seg`, `cell`, `pcp`, `scatter`, `pin`, and `sim` query parameters; hydrates once after data and, when needed, model loading; and debounces `replaceState` by 250 ms. Default state is omitted. Numeric URL bounds are rounded to two decimal places, so restored brush boundaries can differ slightly from the original. Simulator utilization is encoded as a percentage; older fractional simulator links remain supported. The share button serializes current state directly so it does not copy a pending stale URL. `src/export/exporters.ts` exports selected cached rows as RFC 4180 CSV with formula-string neutralization, and lazily loads `html-to-image` to compose a 2× dashboard PNG. PNG export skips webfont embedding to avoid external network requests during export and may use a local fallback font.

Headless Chrome on the production build restored the DDR5 Enterprise 2026-S2 link to 789 kits; the shortage story selected 3,992 kits (100% shortage-inflated) and its CSV contained 3,992 data rows. The inflection story pinned a matching 512 GB kit; the simulation story showed six SIM cells and six simulated polygons. A 3,168 × 1,810 PNG contained nonuniform pixels and visually included both Canvas views and both SVG views. `npm audit --omit=dev` reported no production dependency vulnerabilities at verification time.

## Phase 5 release checks

`e2e/dashboard.spec.ts` covers boot, mode switches, stories, simulator/reset, deep-link hydration and CSV/PNG downloads against the production preview. `playwright.config.ts` runs Chromium with explicit assertions. `.github/workflows/ci.yml` defines independent Python and frontend jobs. `scripts/capture_screenshots.mjs` generates four full-page 1440 px wide, 2× showcase images (`overview.png`, `critical-shortage.png`, `kit-inspector.png`, `shock-simulator.png`) with Inter/JetBrains Mono and hidden variable telemetry. The live app is deployed statically on Vercel (`https://silicon-ai-shock-analytics.vercel.app`) using `vercel.json`. The simulation image closes the drawer to avoid obscuring View D. The actual shortage selection has some populated 2025-S1 heatmap cells; do not claim the entire semester is empty.

## Measurements (headless Chrome, 1600 x 1000, local static `dist`, 2026-12-12)

Initial full dataset: HUD SQL **101.2 ms**, latest Canvas render **28.3 ms**; after reset: **106.0 ms** and **23.9 ms**. These are individual observations, not representative benchmarks, and do not demonstrate 60 FPS or the <1 ms mask target. Mode toggling yielded 300/300; the DDR5 Enterprise/AI 2026-S2 cell yielded 789/9,787. All four views and inspector had nonzero bounds and the smoke run observed no console/page errors. The smoke test checked counts and panel bounds, not pixel changes or sustained drag performance.

After optimization, a separate headless run against Vite preview at the same viewport measured initial SQL 107.0 ms, mask 0.10 ms, Canvas 33.7 ms. During a 15-step PCP drag, 32 individual Canvas samples had mask median/P95 0.4/0.6 ms and render median/P95 1.75/38.9 ms; 11 accepted SQL batches had median/P95 68.3/95.3 ms. These event samples include both views and are not combined frame timings; the old and new initial values are individual observations, not controlled comparisons. Canvas pixels changed and no console/page errors occurred. Counts agreed with DuckDB for full 9,787, stratified 300, inventory below 8 weeks 3,981, DDR5 Enterprise/AI 2026-S2 789, and combined PCP/scatter 4,419. SQL under 25 ms and Canvas P95 under 10 ms were not met. The requested live Chrome visual check could not be completed because computer-use could not capture the Chrome window.

Production build output: app JS 79.13 kB, React 223.18 kB, D3 107.45 kB, DuckDB JS 191.80 kB, CSS 26.35 kB; EH worker 772.76 kB, MVP worker 844.64 kB, EH WASM 34,242.59 kB and MVP WASM 39,362.65 kB. Manual chunks remove the prior large-JS-chunk warning; WASM assets remain large.
