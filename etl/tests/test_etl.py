"""Automated tests for the SiliconAIShock v2 Parquet ETL pipeline."""

from __future__ import annotations

import json
from pathlib import Path
import sys

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from etl.build_dataset import (  # noqa: E402
    ALLOWED_GENERATIONS,
    ALLOWED_PRICE_STATUSES,
    ALLOWED_SEGMENTS,
    ALLOWED_SEMESTERS,
    LISTING_ERROR_STATUS,
    LOG_SCALED_POSITIVE_COLS,
    MAX_EXCLUSIVE_TIMESTAMP,
    MANIFEST_FILENAME,
    PARQUET_FILENAME,
    PARQUET_SCHEMA,
    STRATIFIED_MIN_PER_GROUP,
    STRATIFIED_TARGET_ROWS,
    build_dataset,
)


@pytest.fixture(scope="module")
def etl_artifacts(tmp_path_factory: pytest.TempPathFactory) -> dict[str, object]:
    """Run build_dataset against the real 10k CSV into an isolated output dir."""
    out_dir = tmp_path_factory.mktemp("etl_out")
    manifest = build_dataset(out_dir=out_dir)
    parquet_path = out_dir / PARQUET_FILENAME
    manifest_path = out_dir / MANIFEST_FILENAME
    table = pq.read_table(parquet_path)
    df = table.to_pandas()
    return {
        "manifest": manifest,
        "manifest_path": manifest_path,
        "parquet_path": parquet_path,
        "table": table,
        "df": df,
    }


def test_no_listing_errors_or_post_2026_timestamps(etl_artifacts: dict[str, object]) -> None:
    df = etl_artifacts["df"]
    assert (df["price_status"] == LISTING_ERROR_STATUS).sum() == 0
    assert (df["timestamp"] >= MAX_EXCLUSIVE_TIMESTAMP).sum() == 0
    assert df["timestamp"].min() >= "2024-01-01"
    assert df["timestamp"].max() <= "2026-12-31"
    assert set(df["price_status"].unique()).issubset(set(ALLOWED_PRICE_STATUSES))


def test_schema_and_strict_arrow_dtypes(etl_artifacts: dict[str, object]) -> None:
    table: pa.Table = etl_artifacts["table"]
    assert table.schema.names == PARQUET_SCHEMA.names
    for expected_field in PARQUET_SCHEMA:
        actual_field = table.schema.field(expected_field.name)
        assert actual_field.type == expected_field.type, (
            f"Column {expected_field.name}: expected {expected_field.type}, got {actual_field.type}"
        )


def test_non_null_uniqueness_and_positive_log_columns(etl_artifacts: dict[str, object]) -> None:
    df = etl_artifacts["df"]
    assert int(df.isna().sum().sum()) == 0
    assert df["kit_id"].is_unique

    for col in LOG_SCALED_POSITIVE_COLS:
        assert (df[col] > 0).all(), f"Non-positive value found in log-scaled column {col}"

    float_cols = [
        f.name for f in PARQUET_SCHEMA if pa.types.is_floating(f.type)
    ]
    for col in float_cols:
        assert np.isfinite(df[col].to_numpy(dtype=np.float64)).all(), (
            f"Non-finite value found in {col}"
        )


def test_derived_year_and_semester_semantics(etl_artifacts: dict[str, object]) -> None:
    df = etl_artifacts["df"]
    expected_year = df["timestamp"].str.slice(0, 4).astype("int32")
    expected_half = np.where(df["timestamp"].str.slice(5, 7).astype(int) <= 6, "S1", "S2")
    expected_semester = expected_year.astype(str) + "-" + expected_half

    assert (df["year"] == expected_year).all()
    assert (df["semester"] == expected_semester).all()
    assert set(df["semester"].unique()) == set(ALLOWED_SEMESTERS)
    assert set(df["generation"].unique()) == set(ALLOWED_GENERATIONS)
    assert set(df["market_segment"].unique()) == set(ALLOWED_SEGMENTS)


def test_stratified_sample_invariants(etl_artifacts: dict[str, object]) -> None:
    df = etl_artifacts["df"]
    sample = df[df["is_stratified_sample"]]

    assert len(sample) == STRATIFIED_TARGET_ROWS

    # Every (generation, market_segment) stratum must have >= 25 sampled rows.
    group_counts = sample.groupby(["generation", "market_segment"]).size()
    expected_strata = {(g, s) for g in ALLOWED_GENERATIONS for s in ALLOWED_SEGMENTS}
    assert set(group_counts.index) == expected_strata
    assert (group_counts >= STRATIFIED_MIN_PER_GROUP).all(), (
        f"Stratum below floor {STRATIFIED_MIN_PER_GROUP}: {group_counts.to_dict()}"
    )

    # Every (generation, market_segment, capacity_gb) present in clean data must have >= 1 sampled row.
    full_caps = set(
        df.groupby(["generation", "market_segment", "capacity_gb"]).groups.keys()
    )
    sample_caps = set(
        sample.groupby(["generation", "market_segment", "capacity_gb"]).groups.keys()
    )
    assert sample_caps == full_caps


def test_parquet_compact_and_zstd_compressed(etl_artifacts: dict[str, object]) -> None:
    parquet_path: Path = etl_artifacts["parquet_path"]
    size_bytes = parquet_path.stat().st_size
    assert 0 < size_bytes < 1_000_000, f"Parquet exceeds 1 MB limit: {size_bytes:,} bytes"

    metadata = pq.read_metadata(parquet_path)
    assert metadata.num_row_groups >= 1
    compression = metadata.row_group(0).column(0).compression
    assert compression == "ZSTD"


def test_manifest_matches_parquet(etl_artifacts: dict[str, object]) -> None:
    manifest_path: Path = etl_artifacts["manifest_path"]
    parquet_path: Path = etl_artifacts["parquet_path"]
    df = etl_artifacts["df"]

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest["clean_row_count"] == len(df)
    assert manifest["stratified_sample_count"] == STRATIFIED_TARGET_ROWS
    assert manifest["parquet_size_bytes"] == parquet_path.stat().st_size
    assert (
        manifest["raw_row_count"] - manifest["dropped"]["total"]
        == manifest["clean_row_count"]
    )
    assert manifest["dropped"]["listing_error"] > 0
    assert manifest["dropped"]["post_2026"] > 0
    assert manifest["semesters"] == list(ALLOWED_SEMESTERS)
    assert manifest["date_bounds"]["min"] == df["timestamp"].min()
    assert manifest["date_bounds"]["max"] == df["timestamp"].max()
    assert set(manifest["numeric_bounds"].keys()) >= {
        "year",
        "capacity_gb",
        "speed_mts",
        "price_per_gb",
        "bandwidth_per_dollar",
        "global_inventory_weeks",
        "fab_utilization_rate",
    }


def test_published_public_artifacts_are_up_to_date() -> None:
    """Verify public/data/dram_market.parquet & manifest exist and are valid."""
    parquet_path = ROOT / "public" / "data" / PARQUET_FILENAME
    manifest_path = ROOT / "public" / "data" / MANIFEST_FILENAME
    assert parquet_path.exists(), "Run `python etl/build_dataset.py` first"
    assert manifest_path.exists(), "Run `python etl/build_dataset.py` first"
    assert parquet_path.stat().st_size < 1_000_000
    table = pq.read_table(parquet_path)
    assert table.num_rows > 9000
    assert table.schema.names == PARQUET_SCHEMA.names
