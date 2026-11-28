"""Build Task C artifacts: residual library (real/forecast ratio matrices, Apr-Jun 2026, out-of-sample) + planner config.
Usage: python -m feeder24.training.build_task_c [rolling_pickle] [n_scenarios]"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from feeder24.training import validate_c as v  # noqa: E402


def main(roll_name="b_rolling_task_b_baseline_v0_reproduction", n_scen=12, max_iter=40):
    ctx = v.context(); roll = pd.read_pickle(v.PROC / f"{roll_name}.pkl")
    days = sorted(roll["date_d"].unique()); pred, real = v.day_matrices(roll, ctx["fids"], days)
    lib = v.ratio_library(pred, real).astype(np.float32)
    np.save(ROOT / "models" / "task_c_residual_library.npy", lib)
    cfg = {"n_scenarios": int(n_scen), "max_iter": int(max_iter), "seed": 0, "library_days": len(days), "library_source": roll_name,
           "planner": "scenario-based local search on exact replay cost; rules 5/6 priced, critical never shed",
           "replay_interpretation": "off = planned or breaker hours count for rules 5/6; overload hour breaks the pickup streak"}
    (ROOT / "models" / "task_c_config.json").write_text(json.dumps(cfg, indent=1)); print("saved library", lib.shape, cfg)


if __name__ == "__main__":
    main(*sys.argv[1:2], *[int(a) for a in sys.argv[2:]])
