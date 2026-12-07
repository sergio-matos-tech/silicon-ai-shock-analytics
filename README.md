# SiliconAIShock — Análise Visual da Crise Global de Memória DRAM (2024–2026)

Sistema web interativo de visualização de dados desenvolvido com **D3.js v7** para investigar o impacto da realocação de wafers para memórias HBM sobre estoques globais e preços de kits DDR4, DDR5 e DDR6 Preview entre 2024 e 2026.

## Integrantes

- Sérgio Henrique Ribeiro Matos
- Pedro Souza Ferreira
- Mateus Gomes Costa

## Estrutura de Pastas

```text
.
├── GrupoXX.pdf                                                 # Relatório técnico do projeto (formato SBC)
├── README.md                                                   # Instruções de execução local e estrutura
├── index.html                                                  # Página principal da aplicação
├── css/
│   └── style.css                                               # Layout em CSS Grid e estilos visuais
├── js/
│   ├── main.js                                                 # Inicialização, legenda interativa e chips de filtro
│   ├── state.js                                                # Estado compartilhado e coordenação (brushing & linking)
│   ├── common.js                                               # Montagem responsiva de SVG, tooltips e formatação pt-BR
│   ├── pcp.js                                                  # Visão A: Coordenadas Paralelas com medianas por geração
│   ├── scatter.js                                              # Visão B: Dispersão Contínua com zona crítica e trajetórias
│   ├── heatmap.js                                              # Visão C: Matriz de Impacto (Mapa de Calor semestral)
│   ├── glyphs.js                                               # Visão D: Glifos Estelares (2024 vs. 2026 / seleção)
│   └── inspector.js                                            # Painel lateral de detalhes sob demanda
├── lib/
│   └── d3.v7.min.js                                            # Biblioteca D3.js v7 local (execução 100% offline)
├── data/
│   ├── processed_data.json                                     # Base pré-processada (300 kits estratificados)
│   └── raw/
│       └── Ultimate_Memory_Shortage_Crisis_Dataset_10k.csv     # Base de dados original (10.000 registros)
└── scripts/
    └── preprocess.py                                           # Script de limpeza e amostragem estratificada
```

## Execução Local

Na raiz do projeto, inicie um servidor HTTP local com um único comando:

```bash
python -m http.server 8000
```

*(ou `python3 -m http.server 8000` em ambientes Linux/macOS)*

Em seguida, abra no navegador:

```text
http://localhost:8000
```

> **Por que usar um servidor HTTP local?** Navegadores modernos bloqueiam o carregamento direto via protocolo `file://` de módulos JavaScript ES6 (`<script type="module">`) e requisições assíncronas (`d3.json("data/processed_data.json")`) por políticas de segurança CORS.

## Reprodução do Pré-processamento (Opcional)

O arquivo `data/processed_data.json` já está incluído e pronto para uso. Caso deseje regerá-lo a partir do CSV bruto (`data/raw/Ultimate_Memory_Shortage_Crisis_Dataset_10k.csv`), execute na raiz do projeto:

```bash
python scripts/preprocess.py
```

O script utiliza exclusivamente a biblioteca padrão do Python (`csv`, `json`, `collections` e `pathlib`), sem necessidade de instalar pacotes externos.
