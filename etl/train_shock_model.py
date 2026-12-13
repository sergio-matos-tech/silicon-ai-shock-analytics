"""Train a compact, descriptive synthetic-data shock model for browser inference."""
from pathlib import Path
import json
import numpy as np
import pandas as pd
from scipy.optimize import lsq_linear
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, mean_absolute_error, r2_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
FEATURES = ['fab_utilization_rate', 'global_inventory_weeks', 'gpu_hbm_trend_gb']
TARGETS = ['price_per_gb', 'bandwidth_per_dollar', 'speed_premium_ratio']


def infer(group, values):
    z = (np.asarray(values) - np.asarray(group['mean'])) / np.asarray(group['scale'])
    output = {name: float(np.exp(model['intercept'] + z @ model['coef'])) for name, model in group['regressions'].items()}
    risk = group['classifier']['intercept'] + z @ group['classifier']['coef']
    output['shortage_prob'] = float(1 / (1 + np.exp(-np.clip(risk, -700, 700))))
    return output


def train(
    parquet_path: Path = ROOT / 'public/data/dram_market.parquet',
    out_path: Path = ROOT / 'public/data/shock_model.json',
):
    frame = pd.read_parquet(parquet_path)
    if (frame[TARGETS] <= 0).any().any():
        raise ValueError('Log targets must be strictly positive')
    strata = frame['generation'] + '|' + frame['market_segment']
    train_idx, test_idx = train_test_split(np.arange(len(frame)), test_size=.2, random_state=42, stratify=strata)
    train_df, test_df = frame.iloc[train_idx], frame.iloc[test_idx]
    artifact = {
        'version': 1, 'features': FEATURES, 'train_count': len(train_df), 'test_count': len(test_df),
        'bounds': {f: [float(frame[f].min()), float(frame[f].max())] for f in FEATURES},
        'baselines': {str(y): [float(frame.loc[frame.year == y, f].median()) for f in FEATURES] for y in [2024, 2026]},
        'strata': [],
    }
    for (generation, segment), subset in train_df.groupby(['generation', 'market_segment'], sort=True):
        test = test_df[(test_df.generation == generation) & (test_df.market_segment == segment)]
        scaler = StandardScaler().fit(subset[FEATURES])
        x, xt = scaler.transform(subset[FEATURES]), scaler.transform(test[FEATURES])
        group = {'generation': generation, 'market_segment': segment, 'train_count': len(subset), 'test_count': len(test),
                 'mean': scaler.mean_.tolist(), 'scale': scaler.scale_.tolist(), 'regressions': {}}
        # Ridge penalty on coefficients, with sign constraints on the two supply drivers.
        for name in TARGETS:
            y, yt = np.log(subset[name].to_numpy()), np.log(test[name].to_numpy())
            design = np.column_stack((np.ones(len(x)), x))
            regularizer = np.column_stack((np.zeros(3), np.eye(3)))
            lower, upper = np.full(4, -np.inf), np.full(4, np.inf)
            if name == 'price_per_gb': lower[1], upper[2] = 1e-9, -1e-9
            if name == 'bandwidth_per_dollar': upper[1], lower[2] = -1e-9, 1e-9
            coefs = lsq_linear(np.vstack((design, regularizer)), np.r_[y, np.zeros(3)], bounds=(lower, upper)).x
            predicted = np.exp(coefs[0] + xt @ coefs[1:])
            actual = test[name].to_numpy()
            group['regressions'][name] = {'intercept': float(coefs[0]), 'coef': coefs[1:].tolist(),
                'r2': float(r2_score(yt, np.log(predicted))), 'mae': float(mean_absolute_error(actual, predicted)),
                'mape': float(np.mean(np.abs((actual - predicted) / actual))),
                'elasticities': (coefs[1:] / scaler.scale_ * np.asarray(artifact['baselines']['2026'])).tolist()}
        labels = (subset.price_status == 'Shortage-Inflated').astype(int)
        actual_labels = (test.price_status == 'Shortage-Inflated').astype(int)
        classifier = LogisticRegression(max_iter=1000, random_state=42).fit(x, labels)
        probabilities = classifier.predict_proba(xt)[:, 1]
        group['classifier'] = {'intercept': float(classifier.intercept_[0]), 'coef': classifier.coef_[0].tolist(),
            'roc_auc': float(roc_auc_score(actual_labels, probabilities)), 'accuracy': float(accuracy_score(actual_labels, probabilities >= .5))}
        artifact['strata'].append(group)
    scenarios = [artifact['baselines']['2024'], artifact['baselines']['2026'], [0.95, 4, artifact['baselines']['2026'][2]],
                 [0.68, 14, artifact['baselines']['2026'][2]], [(artifact['bounds'][f][0]+artifact['bounds'][f][1])/2 for f in FEATURES]]
    scenarios = [[max(artifact['bounds'][f][0], min(artifact['bounds'][f][1], float(v))) for f, v in zip(FEATURES, values)] for values in scenarios]
    artifact['golden'] = [{'inputs': values, 'outputs': [infer(group, values) for group in artifact['strata']]} for values in scenarios]
    out_path.write_text(json.dumps(artifact, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf-8')
    for group in artifact['strata']:
        m = group['regressions']['price_per_gb']
        print(f"{group['generation']} / {group['market_segment']}: log-price R2={m['r2']:.4f} MAE={m['mae']:.4f} AUC={group['classifier']['roc_auc']:.4f}")
    print(f"Train {len(train_df)} / test {len(test_df)}; artifact {out_path.stat().st_size} bytes")
    return artifact


if __name__ == '__main__':
    train()
