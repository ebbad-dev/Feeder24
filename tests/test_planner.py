import sys, time
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from feeder24.optimization.replay import replay, ReplayConfig  # noqa: E402
from feeder24.optimization.planner import batch_cost, optimize_station  # noqa: E402


def _case(seed, F=8, H=24, K=5):
    rng = np.random.default_rng(seed)
    D = rng.uniform(0.5, 4.0, (K, F, H)); sup = rng.uniform(0.35, 0.8, H) * D.mean(0).sum(0)
    w = rng.choice([1.0, 1.5, 2.0, 10.0], F); crit = (rng.random(F) < 0.2).astype(int)
    return D, sup, w, crit


def test_batch_cost_equals_exact_replay_for_random_plans_and_both_interpretations():
    for seed in range(6):
        D, sup, w, crit = _case(seed)
        for cfg in (ReplayConfig(), ReplayConfig(overload_counts_as_off=False)):
            rng = np.random.default_rng(100 + seed)
            P = (rng.random((20, D.shape[1], D.shape[2])) < rng.uniform(0.05, 0.5)).astype(int)      # includes critical-shed instructions
            got = batch_cost(P, D, sup, w, crit, cfg)
            for c in range(P.shape[0]):
                for k in range(D.shape[0]):
                    exp = replay(D[k], P[c], sup[None, :], np.zeros(D.shape[1], int), w, crit, cfg).total
                    assert abs(got[c, k] - exp) < 1e-8, (seed, c, k, got[c, k], exp)


def test_optimizer_never_sheds_critical_and_beats_no_shed():
    D, sup, w, crit = _case(3)
    P, cost = optimize_station(D, sup, w, crit)
    assert P[crit.astype(bool)].sum() == 0
    base = batch_cost(np.zeros((1,) + P.shape, int), D, sup, w, crit).mean()
    assert cost < base


def test_optimizer_prefers_paying_a_penalty_over_a_breaker_event():
    # one expensive-to-lose station: 3 feeders (A,B non-critical cheap, C critical heavy). Supply allows only C + one other.
    D = np.tile(np.array([[3.0], [3.0], [2.0]]), (1, 24))[None]             # (1,3,24)
    sup = np.full(24, 5.2); w = np.array([1.0, 1.0, 10.0]); crit = np.array([0, 0, 1])
    P, cost = optimize_station(D, sup, w, crit)
    assert P[2].sum() == 0                                                  # critical never shed
    # Every hour overloads unless a non-critical feeder is off, and pickup surges make a perfectly clean day impossible here.
    # The plan therefore pays penalties (>6 h/day, >2 h in a row) on purpose: far cheaper than 24 breaker hours (cost 2424).
    zeros = batch_cost(np.zeros((1, 3, 24), int), D, sup, w, crit).mean()
    assert zeros == 2424.0 and cost < 0.4 * zeros
    assert P[0].sum() + P[1].sum() > 6                                      # exceeds the daily limit deliberately (a charge, not a ban)
