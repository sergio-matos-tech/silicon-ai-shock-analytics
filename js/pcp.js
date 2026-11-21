/**
 * Visão A - Coordenadas Paralelas.
 * Uma polilinha por kit cruzando 6 eixos verticais, com linhas de mediana por geração
 * e filtros d3.brushY independentes em cada eixo.
 */
import { state, GEN_COLORS } from "./state.js";
import { mountSvg, showTooltip, hideTooltip, kitTooltip, ptBR, fmtNum, fmtPct } from "./common.js";

const AXES = [
  { key: "fab_utilization_rate", label: "Taxa de Uso das Fabs (%)", format: fmtPct(0) },
  { key: "global_inventory_weeks", label: "Estoque Global (semanas)", format: fmtNum(0) },
  { key: "speed_mts", label: "Velocidade (MT/s)", format: fmtNum(0) },
  { key: "true_latency_ns", label: "Latência Real (ns)", format: fmtNum(0) },
  { key: "price_per_gb", label: "Preço (US$/GB)", log: true },
  { key: "bandwidth_per_dollar", label: "Banda / US$ (MB/s)", log: true },
];

const MARGIN = { top: 36, right: 86, bottom: 16, left: 86 };

export function initPCP(container) {
  let update = () => {};
  let updateHover = () => {};

  mountSvg(container, (svg, W, H) => {
    const w = W - MARGIN.left - MARGIN.right;
    const h = H - MARGIN.top - MARGIN.bottom;
    if (w <= 40 || h <= 40) return;

    const g = svg.append("g").attr("transform", `translate(${MARGIN.left},${MARGIN.top})`);

    // Escala logarítmica nos dois últimos eixos devido à assimetria de preços e banda/US$
    const x = d3.scalePoint().domain(AXES.map((a) => a.key)).range([0, w]);
    const y = {};
    for (const a of AXES) {
      y[a.key] = (a.log ? d3.scaleLog() : d3.scaleLinear())
        .domain(d3.extent(state.data, (d) => d[a.key]))
        .range([h, 0]);
      if (!a.log) y[a.key].nice();
    }

    const line = d3.line();
    const pathOf = (d) => line(AXES.map((a) => [x(a.key), y[a.key](d[a.key])]));

    const lines = g
      .append("g")
      .attr("class", "pcp-lines")
      .selectAll("path")
      .data(state.data)
      .join("path")
      .attr("class", "pcp-line")
      .attr("d", pathOf)
      .attr("stroke", (d) => GEN_COLORS[d.generation]);

    const gens = Object.keys(GEN_COLORS);
    const backboneG = g.append("g").attr("class", "pcp-backbones");
    const backboneHalos = backboneG
      .selectAll("path.pcp-backbone-halo")
      .data(gens)
      .join("path")
      .attr("class", "pcp-backbone-halo");
    const backboneLines = backboneG
      .selectAll("path.pcp-backbone")
      .data(gens)
      .join("path")
      .attr("class", "pcp-backbone")
      .attr("stroke", (gen) => GEN_COLORS[gen]);

    const hits = g
      .append("g")
      .attr("class", "pcp-hits")
      .selectAll("path")
      .data(state.data)
      .join("path")
      .attr("class", "pcp-hit")
      .attr("d", pathOf)
      .on("mouseenter", (event, d) => {
        state.setHover(d.kit_id);
        showTooltip(event, kitTooltip(d));
      })
      .on("mousemove", (event, d) => showTooltip(event, kitTooltip(d)))
      .on("mouseleave", () => {
        state.setHover(null);
        hideTooltip();
      })
      .on("click", (_, d) => state.togglePin(d.kit_id));

    const axisG = g
      .selectAll(".axis")
      .data(AXES)
      .join("g")
      .attr("class", "axis")
      .attr("transform", (a) => `translate(${x(a.key)},0)`);

    axisG.each(function (a) {
      const axis = d3.axisLeft(y[a.key]);
      if (a.log) {
        const logFilter = y[a.key].tickFormat(5, "~g");
        axis.ticks(5).tickFormat((d) => (logFilter(d) ? ptBR.format(",~g")(d) : ""));
      } else {
        axis.ticks(6).tickFormat(a.format);
      }
      d3.select(this).call(axis);
    });

    axisG
      .append("text")
      .attr("class", "axis-title")
      .attr("y", -12)
      .attr("text-anchor", "middle")
      .text((a) => a.label);

    const brushes = {};
    const brushG = axisG
      .append("g")
      .attr("class", "axis-brush")
      .each(function (a) {
        brushes[a.key] = d3
          .brushY()
          .extent([[-12, 0], [12, h]])
          .on("brush end", ({ selection, sourceEvent }) => {
            if (!sourceEvent) return;
            if (!selection) state.setPcp(a.key, null);
            else state.setPcp(a.key, [y[a.key].invert(selection[1]), y[a.key].invert(selection[0])]);
          });
        d3.select(this).call(brushes[a.key]);
        const range = state.pcp[a.key];
        if (range) {
          d3.select(this).call(brushes[a.key].move, [y[a.key](range[1]), y[a.key](range[0])]);
        }
      });

    update = () => {
      const on = (d) => state.selected.has(d.kit_id);
      lines.classed("out", (d) => !on(d));
      hits.classed("out", (d) => !on(d));
      lines.filter(on).raise();

      const activeByGen = d3.group(state.data.filter(on), (d) => d.generation);
      const medianPath = (gen) => {
        const rows = activeByGen.get(gen);
        if (!rows || !rows.length) return null;
        return line(AXES.map((a) => [x(a.key), y[a.key](d3.median(rows, (d) => d[a.key]))]));
      };
      backboneHalos
        .attr("display", (gen) => (activeByGen.get(gen)?.length ? null : "none"))
        .attr("d", medianPath);
      backboneLines
        .attr("display", (gen) => (activeByGen.get(gen)?.length ? null : "none"))
        .attr("d", medianPath);

      brushG.each(function (a) {
        const range = state.pcp[a.key];
        const sel = d3.brushSelection(this);
        if (!range && sel) {
          d3.select(this).call(brushes[a.key].move, null);
        } else if (range && !sel) {
          d3.select(this).call(brushes[a.key].move, [y[a.key](range[1]), y[a.key](range[0])]);
        }
      });
      updateHover();
    };

    updateHover = () => {
      lines.classed("hover", (d) => state.isHighlighted(d.kit_id));
      lines.filter(".hover").raise();
    };

    update();
  });

  state.on("filter", () => update());
  state.on("hover", () => updateHover());
}
