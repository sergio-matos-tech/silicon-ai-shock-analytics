# SiliconAIShock — Análise Visual da Crise de Memória DRAM (2024–2026)

Sistema interativo de visualização de dados desenvolvido com **D3.js v7** para explorar o impacto da alocação de wafers em memórias HBM sobre estoques globais e preços de kits DDR4, DDR5 e DDR6.

## Estrutura do Projeto

- `index.html` e `css/style.css`: estrutura da página e layout em CSS Grid
- `js/`: módulos ES6 das quatro visões coordenadas (`pcp.js`, `scatter.js`, `heatmap.js`, `glyphs.js`), painel de detalhes (`inspector.js`) e estado compartilhado (`state.js`, `common.js`, `main.js`)
- `data/processed_data.json`: base pré-processada (300 kits estratificados) gerada por `scripts/preprocess.py`
- `lib/d3.v7.min.js`: biblioteca D3.js v7 local

## Execução Local

Na raiz do projeto, inicie um servidor HTTP simples e acesse `http://localhost:8000`:

```bash
python -m http.server 8000
```
