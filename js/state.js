/**
 * Estado compartilhado para brushing & linking entre as quatro visões.
 *
 * Filtros independentes combinados com AND:
 *   pcp     - faixa de valores por eixo nas coordenadas paralelas
 *   box     - retângulo 2D (estoque x preço/GB) no gráfico de dispersão
 *   cell    - célula selecionada no mapa de calor (geração + segmento + semestre)
 *   gen     - geração de memória selecionada na legenda, heatmap ou glifos
 *   segment - segmento de mercado selecionado nos glifos estelares
 */

export const GEN_COLORS = {
  DDR4: "#2563eb",
  DDR5: "#0d9488",
  "DDR6 (Preview)": "#d97706",
};

export const SEGMENTS = ["Consumer", "Enterprise/AI"];
export const HALVES = ["2024-H1", "2024-H2", "2025-H1", "2025-H2", "2026-H1", "2026-H2"];
export const CRITICAL_WEEKS = 8;
export const INFLATED = "Shortage-Inflated";

export const halfOf = (d) => `${d.timestamp.slice(0, 4)}-H${+d.timestamp.slice(5, 7) <= 6 ? 1 : 2}`;
export const halfLabel = (h) => h.replace("-H", "-S");
export const genShort = (g) => g.replace(" (Preview)", "");
export const segShort = (s) => (s === "Enterprise/AI" ? "Enterprise" : s);

const listeners = { filter: [], hover: [] };

export const state = {
  data: [],
  byId: new Map(),
  selected: new Set(),
  pcp: {},
  box: null,
  cell: null,
  gen: null,
  segment: null,
  hoverId: null,
  pinnedId: null,

  init(data) {
    this.data = data;
    this.byId = new Map(data.map((d) => [d.kit_id, d]));
    this.refresh();
  },

  on(type, fn) {
    listeners[type].push(fn);
  },


  matches(d, opts = {}) {
    const {
      ignoreCell = false,
      ignoreHalf = false,
      ignoreGen = false,
      ignoreSegment = false,
    } = opts === true ? { ignoreCell: true } : opts;

    for (const [key, [lo, hi]] of Object.entries(this.pcp)) {
      if (d[key] < lo || d[key] > hi) return false;
    }
    if (this.box) {
      const { x, y } = this.box;
      if (d.global_inventory_weeks < x[0] || d.global_inventory_weeks > x[1]) return false;
      if (d.price_per_gb < y[0] || d.price_per_gb > y[1]) return false;
    }
    if (this.cell && !ignoreCell) {
      const c = this.cell;
      if (!ignoreGen && d.generation !== c.generation) return false;
      if (!ignoreSegment && d.market_segment !== c.market_segment) return false;
      if (!ignoreHalf && halfOf(d) !== c.half) return false;
    }
    if (this.gen && !ignoreGen && d.generation !== this.gen) return false;
    if (this.segment && !ignoreSegment && d.market_segment !== this.segment) return false;
    return true;
  },

  refresh() {
    this.selected = new Set(this.data.filter((d) => this.matches(d)).map((d) => d.kit_id));
    listeners.filter.forEach((fn) => fn());
  },

  setPcp(key, range) {
    if (range) this.pcp[key] = range;
    else delete this.pcp[key];
    this.refresh();
  },

  setBox(box) {
    this.box = box;
    this.refresh();
  },

  toggleCell(cell) {
    const same = this.cell && Object.keys(cell).every((k) => this.cell[k] === cell[k]);
    this.gen = null;
    this.segment = null;
    this.cell = same ? null : cell;
    this.refresh();
  },

  toggleGen(gen) {
    const same = this.gen === gen || (this.gen === null && this.cell?.generation === gen);
    this.cell = null;
    this.gen = same ? null : gen;
    this.refresh();
  },

  toggleGroup(gen, segment) {
    const same =
      (this.gen === gen && this.segment === segment) ||
      (this.gen === null && this.cell?.generation === gen && this.cell?.market_segment === segment);
    this.cell = null;
    this.gen = same ? null : gen;
    this.segment = same ? null : segment;
    this.refresh();
  },

  reset() {
    this.pcp = {};
    this.box = null;
    this.cell = null;
    this.gen = null;
    this.segment = null;
    this.pinnedId = null;
    this.refresh();
    listeners.hover.forEach((fn) => fn());
  },

  hasFilters() {
    return (
      Object.keys(this.pcp).length > 0 ||
      this.box !== null ||
      this.cell !== null ||
      this.gen !== null ||
      this.segment !== null
    );
  },

  setHover(id) {
    if (this.hoverId === id) return;
    this.hoverId = id;
    listeners.hover.forEach((fn) => fn());
  },

  togglePin(id) {
    this.pinnedId = this.pinnedId === id ? null : id;
    listeners.hover.forEach((fn) => fn());
  },

  isHighlighted(id) {
    return id === this.hoverId || id === this.pinnedId;
  },

  inspectedId() {
    return this.pinnedId ?? this.hoverId;
  },
};
