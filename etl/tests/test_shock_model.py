import json
from pathlib import Path
import numpy as np
import pandas as pd
import pytest
from etl.train_shock_model import FEATURES, infer, train

ROOT = Path(__file__).resolve().parents[2]
PARQUET_PATH = ROOT / 'public/data/dram_market.parquet'
PATH = ROOT / 'public/data/shock_model.json'

@pytest.fixture(scope='module')
def model():
    assert PATH.exists() and PATH.stat().st_size < 25_000
    return json.loads(PATH.read_text(encoding='utf-8'))

def test_artifact_schema_and_holdout(model):
    expected_rows = len(pd.read_parquet(PARQUET_PATH))
    assert model['features'] == FEATURES
    assert model['train_count'] + model['test_count'] == expected_rows
    assert len(model['strata']) == 6 and len(model['golden']) == 5
    for group in model['strata']:
        assert np.isfinite(group['regressions']['price_per_gb']['r2'])
        assert group['regressions']['price_per_gb']['r2'] > .8
        assert 0 <= group['classifier']['roc_auc'] <= 1

def test_supply_direction(model):
    base = model['baselines']['2026']
    for group in model['strata']:
        initial = infer(group, base)
        for change in ([base[0] + .01, base[1], base[2]], [base[0], base[1] - .1, base[2]]):
            predicted = infer(group, change)
            assert predicted['price_per_gb'] > initial['price_per_gb']
            assert predicted['bandwidth_per_dollar'] < initial['bandwidth_per_dollar']

def test_train_pipeline_reproduces_valid_artifact(tmp_path):
    out_file = tmp_path / 'shock_model.json'
    artifact = train(parquet_path=PARQUET_PATH, out_path=out_file)
    assert out_file.exists() and out_file.stat().st_size < 25_000
    loaded = json.loads(out_file.read_text(encoding='utf-8'))
    assert loaded['version'] == 1
    assert loaded['features'] == FEATURES
    assert len(loaded['strata']) == 6
    assert artifact['train_count'] == loaded['train_count']
