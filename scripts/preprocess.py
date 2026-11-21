"""
Pré-processamento da base de dados do projeto SiliconAIShock.

Lê o CSV bruto (10.000 linhas) usando apenas a biblioteca padrão do Python
e gera data/processed_data.json com 300 registros estratificados:
  1. remove linhas com price_status == "Listing-Error" e datas fora de 2024-2026
  2. amostragem estratificada em dois níveis:
     - cota mínima por grupo (generation, market_segment) para manter DDR6 legível
     - distribuição por capacity_gb com espaçamento temporal uniforme
"""

import csv
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_FILE = ROOT / "data" / "raw" / "Ultimate_Memory_Shortage_Crisis_Dataset_10k.csv"
OUT_FILE = ROOT / "data" / "processed_data.json"

MAX_RECORDS = 300
MIN_PER_GROUP = 25

COLUMNS = [
    "kit_id", "brand", "model_name", "timestamp", "region", "generation",
    "market_segment", "recommended_usage", "die_manufacturer",
    "capacity_gb", "speed_mts", "true_latency_ns",
    "price_per_gb", "price_usd", "bandwidth_per_dollar", "speed_premium_ratio",
    "global_inventory_weeks", "fab_utilization_rate", "gpu_hbm_trend_gb",
    "price_status",
]
INT_COLS = {"capacity_gb", "speed_mts"}
FLOAT_COLS = {
    "true_latency_ns", "price_per_gb", "price_usd", "bandwidth_per_dollar",
    "speed_premium_ratio", "global_inventory_weeks", "fab_utilization_rate",
    "gpu_hbm_trend_gb",
}


def allocate(sizes, total, floor):
    """Divide `total` registros entre os estratos garantindo o piso `floor`."""
    keys = sorted(sizes)
    quota = {k: min(floor, sizes[k]) for k in keys}
    while sum(quota.values()) < total:
        room = {k: sizes[k] - quota[k] for k in keys}
        room_sum = sum(room.values())
        if room_sum == 0:
            break
        spare = total - sum(quota.values())
        shares = {k: room[k] / room_sum * spare for k in keys}
        add = {k: min(int(shares[k]), room[k]) for k in keys}
        rem = int(spare - sum(add.values()))
        order = sorted(keys, key=lambda k: shares[k] - int(shares[k]), reverse=True)
        for k in order[:rem]:
            if add[k] < room[k]:
                add[k] += 1
        if sum(add.values()) == 0:
            break
        for k in keys:
            quota[k] += add[k]
    return quota


def sample_evenly_in_time(rows, k):
    """Seleciona k registros igualmente espaçados ao longo do tempo."""
    if k <= 0 or not rows:
        return []
    ordered = sorted(rows, key=lambda r: r["timestamp"])
    n = len(ordered)
    if k == 1 or n == 1:
        return [ordered[0]]
    positions = sorted({round(i * (n - 1) / (k - 1)) for i in range(k)})
    return [ordered[i] for i in positions]


def parse_row(raw):
    row = {}
    for col in COLUMNS:
        val = raw[col]
        if col in INT_COLS:
            row[col] = int(float(val))
        elif col in FLOAT_COLS:
            row[col] = float(val)
        else:
            row[col] = val
    return row


def main():
    with open(RAW_FILE, mode="r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        rows = [
            parse_row(r)
            for r in reader
            if r["price_status"] != "Listing-Error" and r["timestamp"] < "2027-01-01"
        ]

    by_group = defaultdict(list)
    for r in rows:
        by_group[(r["generation"], r["market_segment"])].append(r)

    group_sizes = {k: len(v) for k, v in by_group.items()}
    group_quota = allocate(group_sizes, MAX_RECORDS, MIN_PER_GROUP)

    sample = []
    for key in sorted(by_group):
        group_rows = by_group[key]
        by_cap = defaultdict(list)
        for r in group_rows:
            by_cap[r["capacity_gb"]].append(r)
        cap_sizes = {c: len(v) for c, v in by_cap.items()}
        cap_quota = allocate(cap_sizes, group_quota[key], floor=1)
        for cap in sorted(by_cap):
            sample.extend(sample_evenly_in_time(by_cap[cap], cap_quota[cap]))

    sample.sort(key=lambda r: r["timestamp"])

    with open(OUT_FILE, mode="w", encoding="utf-8") as f:
        json.dump(sample, f, separators=(",", ":"), allow_nan=False)
    print(f"Gerado {OUT_FILE.name}: {len(sample)} registros ({OUT_FILE.stat().st_size / 1e3:.0f} KB)")


if __name__ == "__main__":
    main()
