/**
 * Painel de detalhes: exibe barras comparativas e tabela técnica do kit em foco
 * (hover ou fixado por clique), ou o resumo estatístico dos kits selecionados.
 */
import { state, GEN_COLORS, INFLATED, CRITICAL_WEEKS, genShort } from "./state.js";
import { statusBadge, fmtNum, fmtPct } from "./common.js";

const clamp01 = (v) => Math.max(0, Math.min(1, v));

function metricBar(label, valText, ratio, color, subText = "") {
  const pct = (clamp01(ratio) * 100).toFixed(1);
  return `
    <div class="insp-metric">
      <div class="insp-metric-head">
        <span>${label}</span>
        <strong>${valText}</strong>
      </div>
      <div class="insp-bar-track">
        <div class="insp-bar-fill" style="width:${pct}%;background:${color}"></div>
      </div>
      ${subText ? `<div class="insp-metric-sub">${subText}</div>` : ""}
    </div>`;
}

export function initInspector(container) {
  const root = d3.select(container);
  const [pMin, pMax] = d3.extent(state.data, (d) => d.price_per_gb);
  const [bMin, bMax] = d3.extent(state.data, (d) => d.bandwidth_per_dollar);
  const logRatio = (v, lo, hi) => Math.log(v / lo) / Math.log(hi / lo);

  const render = () => {
    const id = state.inspectedId();
    const d = id ? state.byId.get(id) : null;

    if (!d) {
      const active = state.data.filter((r) => state.selected.has(r.kit_id));
      if (!active.length) {
        root.html(`<p class="empty-msg">Nenhum kit corresponde aos filtros atuais.</p>`);
        return;
      }
      const medPrice = d3.median(active, (r) => r.price_per_gb);
      const medInv = d3.median(active, (r) => r.global_inventory_weeks);
      const medFab = d3.median(active, (r) => r.fab_utilization_rate);
      const medBw = d3.median(active, (r) => r.bandwidth_per_dollar);
      const medUsd = d3.median(active, (r) => r.price_usd);
      const medHbm = d3.median(active, (r) => r.gpu_hbm_trend_gb);
      const infShare = d3.mean(active, (r) => (r.price_status === INFLATED ? 1 : 0));

      const p24 = active.filter((r) => r.timestamp.startsWith("2024"));
      const p26 = active.filter((r) => r.timestamp.startsWith("2026"));
      const jump =
        p24.length && p26.length
          ? `${fmtNum(1)(d3.median(p26, (r) => r.price_per_gb) / d3.median(p24, (r) => r.price_per_gb))}×`
          : "—";
      const invCrit = medInv < CRITICAL_WEEKS;
      const medCap = d3.median(active, (r) => r.capacity_gb);
      const medSpd = d3.median(active, (r) => r.speed_mts);
      const medLat = d3.median(active, (r) => r.true_latency_ns);
      const medPrem = d3.median(active, (r) => r.speed_premium_ratio);
      const byGen = d3.rollup(active, (v) => v.length, (r) => genShort(r.generation));
      const genText = ["DDR4", "DDR5", "DDR6"].map((g) => `${g}: ${byGen.get(g) || 0}`).join(" · ");
      const nCons = active.filter((r) => r.market_segment === "Consumer").length;
      const nEnt = active.length - nCons;

      root.html(`
        <div class="card-title" style="border-left-color:#2563eb">
          <div class="card-title-row">
            <strong>Resumo da Seleção (${active.length} kits)</strong>
            <span class="status-badge ${infShare > 0.5 ? "inflated" : "normal"}">${fmtPct(0)(infShare)} inflado</span>
          </div>
          <span>Passe o mouse ou clique em um kit (A ou B) para fixar</span>
        </div>
        <div class="insp-gauges">
          ${metricBar("Preço Mediano / GB", `US$ ${fmtNum(2)(medPrice)}`, logRatio(medPrice, pMin, pMax), "#2563eb", `Salto 2024→2026: ${jump}`)}
          ${metricBar("Estoque Global Mediano", `${fmtNum(1)(medInv)} sem.`, medInv / 16, invCrit ? "#dc2626" : "#0d9488", invCrit ? "Abaixo do limite crítico (8 sem.)" : "Acima do limite crítico (8 sem.)")}
          ${metricBar("Uso Mediano das Fabs", fmtPct(1)(medFab), (medFab - 0.5) / 0.5, "#6366f1", `HBM GPU med.: ${fmtNum(0)(medHbm)} GB`)}
          ${metricBar("Banda Mediana / US$", `${fmtNum(1)(medBw)} MB/s/$`, logRatio(medBw, bMin, bMax), "#0284c7", `Preço total med.: US$ ${fmtNum(0)(medUsd)}`)}
        </div>
        <table class="details-table">
          <tr><td>Kits por geração</td><td>${genText}</td></tr>
          <tr><td>Consumer · Enterprise</td><td>${nCons} · ${nEnt} kits</td></tr>
          <tr><td>Capacidade · Vel. med.</td><td>${fmtNum(0)(medCap)} GB · ${fmtNum(0)(medSpd)} MT/s</td></tr>
          <tr><td>Latência · Ágio med.</td><td>${fmtNum(1)(medLat)} ns · ${fmtNum(2)(medPrem)}×</td></tr>
          <tr><td>Salto mediano 24→26</td><td>${jump} (US$/GB)</td></tr>
        </table>`);
      return;
    }

    const pinned = state.pinnedId === d.kit_id;
    const genColor = GEN_COLORS[d.generation];
    const invCrit = d.global_inventory_weeks < CRITICAL_WEEKS;

    root.html(`
      <div class="card-title" style="border-left-color:${genColor}">
        <div class="card-title-row">
          <strong>${d.model_name}</strong>
          ${statusBadge(d.price_status)}
        </div>
        <span><b style="color:${genColor}">${genShort(d.generation)}</b> · ${d.timestamp}${pinned ? " · fixado" : ""}</span>
      </div>
      <div class="insp-gauges">
        ${metricBar("Preço por GB", `US$ ${fmtNum(2)(d.price_per_gb)}`, logRatio(d.price_per_gb, pMin, pMax), genColor, `Total kit: US$ ${fmtNum(2)(d.price_usd)} · Ágio: ${fmtNum(2)(d.speed_premium_ratio)}×`)}
        ${metricBar("Estoque Global", `${fmtNum(1)(d.global_inventory_weeks)} sem.`, d.global_inventory_weeks / 16, invCrit ? "#dc2626" : "#0d9488", invCrit ? "Zona Crítica (< 8 semanas)" : "Estoque normal (≥ 8 semanas)")}
        ${metricBar("Uso das Fabs", fmtPct(1)(d.fab_utilization_rate), (d.fab_utilization_rate - 0.5) / 0.5, "#6366f1", `Demanda HBM GPU: ${fmtNum(0)(d.gpu_hbm_trend_gb)} GB`)}
        ${metricBar("Banda por US$", `${fmtNum(1)(d.bandwidth_per_dollar)} MB/s/$`, logRatio(d.bandwidth_per_dollar, bMin, bMax), "#0284c7")}
      </div>
      <table class="details-table">
        <tr><td>ID · Marca</td><td>${d.kit_id} · ${d.brand}</td></tr>
        <tr><td>Capacidade · Vel.</td><td>${d.capacity_gb} GB · ${fmtNum(0)(d.speed_mts)} MT/s</td></tr>
        <tr><td>Latência · Die</td><td>${fmtNum(1)(d.true_latency_ns)} ns · ${d.die_manufacturer}</td></tr>
        <tr><td>Segmento · Região</td><td>${d.market_segment} · ${d.region}</td></tr>
        <tr><td>Uso recomendado</td><td>${d.recommended_usage}</td></tr>
      </table>`);
  };

  state.on("hover", render);
  state.on("filter", render);
  render();
}
