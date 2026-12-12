"""Validated Parquet ETL pipeline for SiliconAIShock v2.

Reads the raw 10k DRAM shortage dataset CSV, applies deterministic v1-compatible
cleaning and two-level stratification, enforces strict Arrow/Parquet types, and
exports:
  - public/data/dram_market.parquet (ZSTD compressed single source of truth)
  - public/data/dataset_manifest.json (build metadata, audit counts, bounds)
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RAW_FILE = ROOT / "data" / "raw" / "Ultimate_Memory_Shortage_Crisis_Dataset_10k.csv"
DEFAULT_OUT_DIR = ROOT / "public" / "data"
PARQUET_FILENAME = "dram_market.parquet"
MANIFEST_FILENAME = "dataset_manifest.json"

STRATIFIED_TARGET_ROWS = 300
STRATIFIED_MIN_PER_GROUP = 25
STRATIFIED_MIN_PER_CAPACITY = 1
LISTING_ERROR_STATUS = "Listing-Error"
MAX_EXCLUSIVE_TIMESTAMP = "2027-01-01"

STRING_COLS = [
    "kit_id",
    "brand",
    "model_name",
    "timestamp",
    "region",
    "generation",
    "market_segment",
    "recommended_usage",
    "die_manufacturer",
    "price_status",
]

INT32_COLS = [
    "capacity_gb",
    "speed_mts",
]

FLOAT32_COLS = [
    "true_latency_ns",
    "price_per_gb",
    "price_usd",
    "bandwidth_per_dollar",
    "speed_premium_ratio",
    "global_inventory_weeks",
    "fab_utilization_rate",
    "gpu_hbm_trend_gb",
]

SOURCE_COLUMNS = [
    "kit_id",
    "brand",
    "model_name",
    "timestamp",
    "region",
    "generation",
    "market_segment",
    "recommended_usage",
    "die_manufacturer",
    "capacity_gb",
    "speed_mts",
    "true_latency_ns",
    "price_per_gb",
    "price_usd",
    "bandwidth_per_dollar",
    "speed_premium_ratio",
    "global_inventory_weeks",
    "fab_utilization_rate",
    "gpu_hbm_trend_gb",
    "price_status",
]

LOG_SCALED_POSITIVE_COLS = [
    "price_per_gb",
    "bandwidth_per_dollar",
    "capacity_gb",
]

ALLOWED_GENERATIONS = ("DDR4", "DDR5", "DDR6 (Preview)")
ALLOWED_SEGMENTS = ("Consumer", "Enterprise/AI")
ALLOWED_PRICE_STATUSES = ("Normal", "Shortage-Inflated")
ALLOWED_SEMESTERS = (
    "2024-S1",
    "2024-S2",
    "2025-S1",
    "2025-S2",
    "2026-S1",
    "2026-S2",
)

PARQUET_SCHEMA = pa.schema(
    [
        pa.field("kit_id", pa.string(), nullable=False),
        pa.field("brand", pa.string(), nullable=False),
        pa.field("model_name", pa.string(), nullable=False),
        pa.field("timestamp", pa.string(), nullable=False),
        pa.field("year", pa.int32(), nullable=False),
        pa.field("semester", pa.string(), nullable=False),
        pa.field("region", pa.string(), nullable=False),
        pa.field("generation", pa.string(), nullable=False),
        pa.field("market_segment", pa.string(), nullable=False),
        pa.field("recommended_usage", pa.string(), nullable=False),
        pa.field("die_manufacturer", pa.string(), nullable=False),
        pa.field("capacity_gb", pa.int32(), nullable=False),
        pa.field("speed_mts", pa.int32(), nullable=False),
        pa.field("true_latency_ns", pa.float32(), nullable=False),
        pa.field("price_per_gb", pa.float32(), nullable=False),
        pa.field("price_usd", pa.float32(), nullable=False),
        pa.field("bandwidth_per_dollar", pa.float32(), nullable=False),
        pa.field("speed_premium_ratio", pa.float32(), nullable=False),
        pa.field("global_inventory_weeks", pa.float32(), nullable=False),
        pa.field("fab_utilization_rate", pa.float32(), nullable=False),
        pa.field("gpu_hbm_trend_gb", pa.float32(), nullable=False),
        pa.field("price_status", pa.string(), nullable=False),
        pa.field("is_stratified_sample", pa.bool_(), nullable=False),
    ]
)


def allocate(sizes: dict[Any, int], total: int, floor: int) -> dict[Any, int]:
    """Allocate `total` records across strata while guaranteeing at least `floor`."""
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


def sample_evenly_in_time(rows: list[tuple[str, str]], k: int) -> list[str]:
    """Select `k` kit_ids evenly spaced by timestamp (preserving v1 tie ordering)."""
    if k <= 0 or not rows:
        return []
    ordered = sorted(rows, key=lambda r: r[1])
    n = len(ordered)
    if k == 1 or n == 1:
        return [ordered[0][0]]
    positions = sorted({round(i * (n - 1) / (k - 1)) for i in range(k)})
    return [ordered[i][0] for i in positions]


def compute_stratified_kit_ids(
    df: pd.DataFrame,
    target_rows: int = STRATIFIED_TARGET_ROWS,
    min_per_group: int = STRATIFIED_MIN_PER_GROUP,
    min_per_capacity: int = STRATIFIED_MIN_PER_CAPACITY,
) -> set[str]:
    """Replicate the exact v1 two-level stratified sampling logic."""
    by_group: dict[tuple[str, str], list[tuple[str, str, int]]] = defaultdict(list)
    for kit_id, gen, seg, cap, ts in zip(
        df["kit_id"],
        df["generation"],
        df["market_segment"],
        df["capacity_gb"],
        df["timestamp"],
        strict=True,
    ):
        by_group[(str(gen), str(seg))].append((str(kit_id), str(ts), int(cap)))

    group_sizes = {k: len(v) for k, v in by_group.items()}
    group_quota = allocate(group_sizes, target_rows, min_per_group)

    sampled_ids: list[str] = []
    for key in sorted(by_group):
        by_cap: dict[int, list[tuple[str, str]]] = defaultdict(list)
        for kit_id, ts, cap in by_group[key]:
            by_cap[cap].append((kit_id, ts))
        cap_sizes = {c: len(v) for c, v in by_cap.items()}
        cap_quota = allocate(cap_sizes, group_quota[key], floor=min_per_capacity)
        for cap in sorted(by_cap):
            sampled_ids.extend(sample_evenly_in_time(by_cap[cap], cap_quota[cap]))

    return set(sampled_ids)


def validate_clean_dataframe(df: pd.DataFrame) -> None:
    """Assert schema, non-null, finiteness, and domain invariants before export."""
    missing_cols = [c for c in PARQUET_SCHEMA.names if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Missing required columns: {missing_cols}")

    null_counts = df[PARQUET_SCHEMA.names].isna().sum()
    cols_with_nulls = null_counts[null_counts > 0].to_dict()
    if cols_with_nulls:
        raise ValueError(f"Null/NaN values detected in cleaned dataset: {cols_with_nulls}")

    for col in STRING_COLS + ["semester"]:
        empty_count = int((df[col].astype(str).str.strip() == "").sum())
        if empty_count > 0:
            raise ValueError(f"Empty strings detected in column '{col}': {empty_count}")

    if not df["kit_id"].is_unique:
        raise ValueError("Duplicate kit_id values found in cleaned dataset")

    if (df["price_status"] == LISTING_ERROR_STATUS).any():
        raise ValueError("Listing-Error rows leaked into cleaned dataset")

    if (df["timestamp"] >= MAX_EXCLUSIVE_TIMESTAMP).any():
        raise ValueError("Post-2026 timestamps leaked into cleaned dataset")

    for col in FLOAT32_COLS:
        values = df[col].to_numpy(dtype=np.float64)
        if not np.isfinite(values).all():
            raise ValueError(f"Non-finite values detected in float column '{col}'")

    for col in LOG_SCALED_POSITIVE_COLS:
        if (df[col] <= 0).any():
            raise ValueError(f"Non-positive values detected in log-scaled column '{col}'")

    unexpected_gens = set(df["generation"].unique()) - set(ALLOWED_GENERATIONS)
    if unexpected_gens:
        raise ValueError(f"Unexpected generations: {unexpected_gens}")

    unexpected_segs = set(df["market_segment"].unique()) - set(ALLOWED_SEGMENTS)
    if unexpected_segs:
        raise ValueError(f"Unexpected market segments: {unexpected_segs}")

    unexpected_semesters = set(df["semester"].unique()) - set(ALLOWED_SEMESTERS)
    if unexpected_semesters:
        raise ValueError(f"Unexpected semesters: {unexpected_semesters}")

    sample_count = int(df["is_stratified_sample"].sum())
    if sample_count != STRATIFIED_TARGET_ROWS:
        raise ValueError(
            f"Expected exactly {STRATIFIED_TARGET_ROWS} stratified rows, got {sample_count}"
        )


def build_dataset(
    raw_file: Path = DEFAULT_RAW_FILE,
    out_dir: Path = DEFAULT_OUT_DIR,
) -> dict[str, Any]:
    """Run the full ETL pipeline and return the generated manifest dictionary."""
    if not raw_file.exists():
        raise FileNotFoundError(f"Raw CSV dataset not found: {raw_file}")

    raw_df = pd.read_csv(raw_file, dtype={"timestamp": "string", "kit_id": "string"})
    raw_row_count = int(len(raw_df))

    missing_source = [c for c in SOURCE_COLUMNS if c not in raw_df.columns]
    if missing_source:
        raise ValueError(f"Raw CSV is missing expected columns: {missing_source}")

    is_listing_error = raw_df["price_status"] == LISTING_ERROR_STATUS
    is_post_2026 = raw_df["timestamp"].astype(str) >= MAX_EXCLUSIVE_TIMESTAMP
    drop_mask = is_listing_error | is_post_2026

    dropped_listing_error = int(is_listing_error.sum())
    dropped_post_2026 = int(is_post_2026.sum())
    dropped_overlap = int((is_listing_error & is_post_2026).sum())
    dropped_total = int(drop_mask.sum())

    clean_df = raw_df.loc[~drop_mask, SOURCE_COLUMNS].copy().reset_index(drop=True)

    # Check raw nulls before dtype casts so malformed rows fail loudly.
    raw_nulls = clean_df.isna().sum()
    if (raw_nulls > 0).any():
        raise ValueError(
            f"Null/NaN values found in required columns after filtering: {raw_nulls[raw_nulls > 0].to_dict()}"
        )

    # Enforce strict column dtypes.
    for col in STRING_COLS:
        clean_df[col] = clean_df[col].astype("string").str.strip()

    for col in INT32_COLS:
        numeric_vals = pd.to_numeric(clean_df[col], errors="raise")
        clean_df[col] = numeric_vals.astype("int32")

    for col in FLOAT32_COLS:
        numeric_vals = pd.to_numeric(clean_df[col], errors="raise")
        clean_df[col] = numeric_vals.astype("float32")

    # Derive temporal partitions (year + semester: 2024-S1 .. 2026-S2).
    parsed_dates = pd.to_datetime(clean_df["timestamp"], format="%Y-%m-%d", errors="raise")
    clean_df["year"] = parsed_dates.dt.year.astype("int32")
    half_num = np.where(parsed_dates.dt.month <= 6, "S1", "S2")
    clean_df["semester"] = (
        clean_df["year"].astype(str) + "-" + pd.Series(half_num, index=clean_df.index)
    ).astype("string")

    # Compute v1-identical two-level stratified sample flag before final sorting.
    stratified_ids = compute_stratified_kit_ids(clean_df)
    clean_df["is_stratified_sample"] = clean_df["kit_id"].isin(stratified_ids).astype(bool)

    # Deterministic chronological sort for optimal Parquet compression & reproducibility.
    clean_df = (
        clean_df[PARQUET_SCHEMA.names]
        .sort_values(["timestamp", "kit_id"], kind="mergesort")
        .reset_index(drop=True)
    )

    validate_clean_dataframe(clean_df)

    out_dir.mkdir(parents=True, exist_ok=True)
    parquet_path = out_dir / PARQUET_FILENAME
    manifest_path = out_dir / MANIFEST_FILENAME

    arrow_table = pa.Table.from_pandas(clean_df, schema=PARQUET_SCHEMA, preserve_index=False)
    pq.write_table(
        arrow_table,
        parquet_path,
        compression="zstd",
        compression_level=9,
        use_dictionary=True,
    )

    parquet_size_bytes = int(parquet_path.stat().st_size)

    numeric_cols = ["year", *INT32_COLS, *FLOAT32_COLS]
    numeric_bounds: dict[str, dict[str, int | float]] = {}
    for col in numeric_cols:
        if col in INT32_COLS or col == "year":
            numeric_bounds[col] = {
                "min": int(clean_df[col].min()),
                "max": int(clean_df[col].max()),
            }
        else:
            numeric_bounds[col] = {
                "min": round(float(clean_df[col].min()), 6),
                "max": round(float(clean_df[col].max()), 6),
            }

    gen_counts = {
        str(k): int(v)
        for k, v in clean_df["generation"].value_counts().sort_index().items()
    }
    seg_counts = {
        str(k): int(v)
        for k, v in clean_df["market_segment"].value_counts().sort_index().items()
    }
    full_strata = {
        f"{gen}|{seg}": int(cnt)
        for (gen, seg), cnt in clean_df.groupby(["generation", "market_segment"]).size().items()
    }
    sample_df = clean_df[clean_df["is_stratified_sample"]]
    sample_strata = {
        f"{gen}|{seg}": int(cnt)
        for (gen, seg), cnt in sample_df.groupby(["generation", "market_segment"]).size().items()
    }

    manifest: dict[str, Any] = {
        "schema_version": "2.0.0",
        "build_timestamp": datetime.now(timezone.utc).isoformat(),
        "source_file": str(raw_file.relative_to(ROOT)).replace("\\", "/")
        if raw_file.is_relative_to(ROOT)
        else str(raw_file),
        "parquet_file": f"data/{PARQUET_FILENAME}",
        "parquet_size_bytes": parquet_size_bytes,
        "raw_row_count": raw_row_count,
        "dropped": {
            "listing_error": dropped_listing_error,
            "post_2026": dropped_post_2026,
            "overlap": dropped_overlap,
            "total": dropped_total,
        },
        "clean_row_count": int(len(clean_df)),
        "stratified_sample_count": int(clean_df["is_stratified_sample"].sum()),
        "generations": gen_counts,
        "market_segments": seg_counts,
        "strata_breakdown": {
            "full": full_strata,
            "stratified": sample_strata,
        },
        "semesters": sorted(str(s) for s in clean_df["semester"].unique()),
        "date_bounds": {
            "min": str(clean_df["timestamp"].min()),
            "max": str(clean_df["timestamp"].max()),
        },
        "numeric_bounds": numeric_bounds,
    }

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    return manifest


def main() -> None:
    manifest = build_dataset()
    size_kb = manifest["parquet_size_bytes"] / 1024
    print(f"Built {manifest['parquet_file']} ({size_kb:.1f} KB, {manifest['parquet_size_bytes']:,} bytes)")
    print(
        f"Rows: {manifest['raw_row_count']:,} raw -> "
        f"-{manifest['dropped']['listing_error']} Listing-Error, "
        f"-{manifest['dropped']['post_2026']} >=2027-01-01 -> "
        f"{manifest['clean_row_count']:,} clean "
        f"({manifest['stratified_sample_count']} stratified sample)"
    )
    print(f"Generations: {manifest['generations']}")
    print(f"Segments: {manifest['market_segments']}")
    print(f"Stratified strata: {manifest['strata_breakdown']['stratified']}")
    print(f"Date range: {manifest['date_bounds']['min']} .. {manifest['date_bounds']['max']}")


if __name__ == "__main__":
    main()
