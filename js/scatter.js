/**
 * Visão B - Gráfico de Dispersão Contínua.
 * X = semanas de estoque global (16 → 0 da esquerda para a direita, alinhando o fluxo 2024 → 2026 com a Visão C),
 * Y = preço por GB (escala log), raio = capacidade (GB), cor = geração.
 * Ordem das camadas: zona crítica, eixos, brush 2D, círculos e setas de trajetória (pointer-events: none).
 */
import { state, GEN_COLORS, CRITICAL_WEEKS } from "./state.js";
import { mountSvg, showTooltip, hideTooltip, kitTooltip, ptBR, fmtNum } from "./common.js";

const MARGIN = { top: 24, right: 16, bottom: 38, left: 54 };

export function initScatter(container) {
  let update = () => {};
  let updateHover = () => {};

  mountSvg(container, (svg, W, H) => {
    const w = W - MARGIN.left - MARGIN.right;
    const h = H - MARGIN.top - MARGIN.bottom;
    if (w <= 40 || h <= 40) return;

    const g = svg.append("g").attr("transform", `translate(${MARGIN.left},${MARGIN.top})`);

    const x = d3.scaleLinear().domain([16, 0]).range([0, w]);
    const [pMin, pMax] = d3.extent(state.data, (d) => d.price_per_gb);
    const y = d3.scaleLog().domain([pMin * 0.8, pMax * 1.25]).range([h, 0]);
    const r = d3.scaleSqrt().domain([8, 512]).range([4, 11]);

    const critX = x(CRITICAL_WEEKS);
    g.append("rect")
      .attr("class", "critical-zone")
      .attr("x", critX)
      .attr("width", w - critX)
      .attr("height", h);
    g.append("line")
      .attr("class", "critical-line")
      .attr("x1", critX)
      .attr("x2", critX)
      .attr("y1", -4)
      .attr("y2", h);
    g.append("text")
      .attr("class", "critical-label")
      .attr("x", (critX + w) / 2)
      .attr("y", -7)
      .attr("text-anchor", "middle")
      .text("Zona Crítica de Escassez (< 8 semanas)");

    const logFilterY = y.tickFormat(6, "~g");
    g.append("g")
      .attr("class", "axis")
      .attr("transform", `translate(0,${h})`)
      .call(d3.axisBottom(x).ticks(8).tickFormat(fmtNum(0)));
    g.append("g")
      .attr("class", "axis")
      .call(d3.axisLeft(y).ticks(6).tickFormat((d) => (logFilterY(d) ? ptBR.format(",~g")(d) : "")));
    g.append("text")
      .attr("class", "axis-title")
      .attr("x", w / 2)
      .attr("y", h + 32)
      .attr("text-anchor", "middle")
      .text("Semanas de Estoque Global (queda de estoque →)");
    g.append("text")
      .attr("class", "axis-title")
      .attr("transform", "rotate(-90)")
      .attr("x", -h / 2)
      .attr("y", -40)
      .attr("text-anchor", "middle")
      .text("Preço por GB (US$, escala log)");

    const brush = d3
      .brush()
      .extent([[0, 0], [w, h]])
      .on("brush end", ({ selection, sourceEvent }) => {
        if (!sourceEvent) return;
        if (!selection) return state.setBox(null);
        const [[x0, y0], [x1, y1]] = selection;
        state.setBox({
          x: [x.invert(x1), x.invert(x0)],
          y: [y.invert(y1), y.invert(y0)],
        });
      });
    const brushG = g.append("g").attr("class", "brush").call(brush);
    if (state.box) {
      const { x: bx, y: by } = state.box;
      brushG.call(brush.move, [[x(bx[1]), y(by[1])], [x(bx[0]), y(by[0])]]);
    }

    const dots = g
      .append("g")
      .attr("class", "dots")
      .selectAll("circle")
      .data([...state.data].sort((a, b) => b.capacity_gb - a.capacity_gb))
      .join("circle")
      .attr("class", "dot")
      .attr("cx", (d) => x(d.global_inventory_weeks))
      .attr("cy", (d) => y(d.price_per_gb))
      .attr("r", (d) => r(d.capacity_gb))
      .attr("fill", (d) => GEN_COLORS[d.generation])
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

    const defs = svg.append("defs");
    Object.entries(GEN_COLORS).forEach(([, color], i) => {
      defs
        .append("marker")
        .attr("id", `sc-arrow-${i}`)
        .attr("viewBox", "0 -4 8 8")
        .attr("refX", 6)
        .attr("refY", 0)
        .attr("markerWidth", 5.5)
        .attr("markerHeight", 5.5)
        .attr("orient", "auto")
        .append("path")
        .attr("d", "M0,-3.5L7,0L0,3.5Z")
        .attr("fill", color);
    });

    const gens = Object.keys(GEN_COLORS);
    const trajG = g.append("g").attr("class", "sc-trajectories").style("pointer-events", "none");
    const trajHalos = trajG.selectAll("path.sc-traj-halo").data(gens).join("path").attr("class", "sc-traj-halo");
    const trajPaths = trajG
      .selectAll("path.sc-traj")
      .data(gens)
      .join("path")
      .attr("class", "sc-traj")
      .attr("stroke", (gen) => GEN_COLORS[gen])
      .attr("marker-end", (_, i) => `url(#sc-arrow-${i})`);

    g.append("text")
      .attr("class", "sc-flow-hint")
      .attr("x", 4)
      .attr("y", -7)
      .attr("text-anchor", "start")
      .text("Fluxo 2024 → 2026 (queda de estoque)");

    const trajPathOf = (gen, rows) => {
      const r24 = rows.filter((d) => d.generation === gen && d.timestamp.startsWith("2024"));
      const r26 = rows.filter((d) => d.generation === gen && d.timestamp.startsWith("2026"));
      if (!r24.length || !r26.length) return null;
      const x1 = x(d3.median(r24, (d) => d.global_inventory_weeks));
      const y1 = y(d3.median(r24, (d) => d.price_per_gb));
      const x2 = x(d3.median(r26, (d) => d.global_inventory_weeks));
      const y2 = y(d3.median(r26, (d) => d.price_per_gb));
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 12;
      return `M${x1},${y1} Q${mx},${my} ${x2},${y2}`;
    };

    update = () => {
      dots.classed("out", (d) => !state.selected.has(d.kit_id));
      dots.filter((d) => state.selected.has(d.kit_id)).raise();

      const trajSubset = state.data.filter((d) => state.matches(d, { ignoreHalf: true }));
      trajHalos
        .attr("display", (gen) => (trajPathOf(gen, trajSubset) ? null : "none"))
        .attr("d", (gen) => trajPathOf(gen, trajSubset));
      trajPaths
        .attr("display", (gen) => (trajPathOf(gen, trajSubset) ? null : "none"))
        .attr("d", (gen) => trajPathOf(gen, trajSubset));

      if (!state.box && d3.brushSelection(brushG.node())) {
        brushG.call(brush.move, null);
      }
      updateHover();
    };

    updateHover = () => {
      dots.classed("hover", (d) => state.isHighlighted(d.kit_id));
      dots.filter(".hover").raise();
    };

    update();
  });

  state.on("filter", () => update());
  state.on("hover", () => updateHover());
}
