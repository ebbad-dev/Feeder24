"""Independent verification of the Task C simulator.

`reference_cost` is written directly from the rule text with plain Python loops / dicts and shares NO code with
feeder24.optimization.replay.  Tests: (1) property test on random instances (multi-station, critical instructions,
both rule-5/6 interpretations); (2) exhaustive enumeration on tiny instances proving the planner reaches the true optimum
or close to it; (3) station decomposition (cost of the day = sum of per-station costs).
"""
import itertools, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from feeder24.optimization.replay import replay, ReplayConfig  # noqa: E402
from feeder24.optimization.planner import optimize_station, batch_cost  # noqa: E402


def reference_cost(demand, plan, supply, station_of, weight, critical, breaker_counts_as_off=True):
    """Slow reference.  demand/plan: dict feeder -> list[H]; supply: dict station -> list[H]; station_of/weight/critical: dict feeder -> value."""
    feeders = list(demand); H = len(next(iter(demand.values()))); total = 0.0
    streak = {f: 0 for f in feeders}                                   # consecutive PLANNED shed hours ending last hour
    off_hist = {f: [] for f in feeders}
    for h in range(H):
        intends_off = {f: plan[f][h] == 1 and not critical[f] for f in feeders}
        for f in feeders:
            if plan[f][h] == 1 and critical[f]:
                total += 30.0                                          # rule 4: ignored + charged
        load = {}
        for f in feeders:
            if not intends_off[f]:
                k = streak[f]
                mult = 1 + 0.12 * min(k, 3) if k > 0 else 1.0          # rule 3
                load[f] = demand[f][h] * mult
        for s in supply:
            members = [f for f in feeders if station_of[f] == s]
            opened = sum(load.get(f, 0.0) for f in members) > supply[s][h] + 1e-9   # rule 2
            for f in members:
                lost_supply = intends_off[f] or opened
                if lost_supply:
                    total += demand[f][h] * weight[f]                  # rule 1, once per feeder-hour
                off_hist[f].append(lost_supply if breaker_counts_as_off else intends_off[f])
        for f in feeders:
            streak[f] = streak[f] + 1 if intends_off[f] else 0          # a breaker hour is not planned -> resets
    for f in feeders:
        total += 15.0 * max(sum(off_hist[f]) - 6, 0)                    # rule 5
        run = 0
        for o in off_hist[f]:
            run = run + 1 if o else 0
            if run > 2:
                total += 15.0                                          # rule 6
    return total


def _to_dicts(D, P, A, st, w, crit):
    F = D.shape[0]
    return ({i: list(D[i]) for i in range(F)}, {i: list(P[i]) for i in range(F)}, {s: list(A[s]) for s in range(A.shape[0])},
            {i: int(st[i]) for i in range(F)}, {i: float(w[i]) for i in range(F)}, {i: bool(crit[i]) for i in range(F)})


def test_reference_matches_replay_on_random_instances():
    rng = np.random.default_rng(7)
    for trial in range(300):
        F, H, S = int(rng.integers(2, 9)), int(rng.integers(3, 24)), int(rng.integers(1, 4))
        D = rng.uniform(0.0, 4.0, (F, H)); st = rng.integers(0, S, F)
        A = np.array([rng.uniform(0.3, 1.1, H) * max(D[st == s].sum(0).max(initial=0.0), 0.5) for s in range(S)])
        w = rng.choice([1.0, 1.5, 2.0, 5.0, 10.0], F); crit = (rng.random(F) < 0.25).astype(int)
        P = (rng.random((F, H)) < rng.uniform(0.0, 0.6)).astype(int)
        for flag in (True, False):
            exp = reference_cost(*_to_dicts(D, P, A, st, w, crit), breaker_counts_as_off=flag)
            got = replay(D, P, A, st, w, crit, ReplayConfig(overload_counts_as_off=flag)).total
            assert abs(exp - got) < 1e-7, (trial, flag, exp, got)


def test_station_decomposition_is_exact():
    rng = np.random.default_rng(3); F, H, S = 9, 24, 3
    D = rng.uniform(0.5, 3, (F, H)); st = np.repeat(np.arange(S), 3); A = rng.uniform(3, 7, (S, H))
    w = rng.choice([1.0, 2.0, 10.0], F); crit = (rng.random(F) < 0.2).astype(int); P = (rng.random((F, H)) < 0.3).astype(int)
    whole = replay(D, P, A, st, w, crit).total
    parts = sum(replay(D[st == s], P[st == s], A[s:s + 1], np.zeros((st == s).sum(), int), w[st == s], crit[st == s]).total for s in range(S))
    assert abs(whole - parts) < 1e-9


def _exhaustive_best(D, sup, w, crit):
    F, H = D.shape; free = [i for i in range(F) if not crit[i]]; best = (np.inf, None)
    for bits in itertools.product((0, 1), repeat=len(free) * H):
        P = np.zeros((F, H), int)
        for j, i in enumerate(free):
            P[i] = bits[j * H:(j + 1) * H]
        c = replay(D, P, sup[None, :], np.zeros(F, int), w, crit).total
        if c < best[0]:
            best = (c, P)
    return best


def test_planner_reaches_exhaustive_optimum_on_tiny_instances():
    rng = np.random.default_rng(11); gaps = []
    for trial in range(8):
        F, H = 3, 4                                                     # 2^(free*4) plans, <= 4096
        D = rng.uniform(0.5, 3.0, (F, H)); sup = rng.uniform(0.4, 0.95, H) * D.sum(0)
        w = rng.choice([1.0, 1.5, 2.0, 10.0], F); crit = np.array([0, 0, int(rng.random() < 0.5)])
        opt, _ = _exhaustive_best(D, sup, w, crit)
        P, c = optimize_station(D[None], sup, w, crit, max_iter=60, beam_width=64)
        exact = replay(D, P, sup[None, :], np.zeros(F, int), w, crit).total
        assert abs(exact - c) < 1e-8                                    # planner's own score is the exact replay cost
        assert exact >= opt - 1e-9
        gaps.append((exact - opt) / max(opt, 1e-9))
    assert max(gaps) < 1e-9, gaps                                     # beam + local search = exact optimum here


def test_named_rule_cases_by_hand():
    one = dict(station_idx=np.zeros(1, int), weight=np.array([2.0]), critical=np.array([0]))
    # exactly at supply -> no breaker; just above -> breaker
    assert replay(np.full((1, 1), 5.0), np.zeros((1, 1), int), np.full((1, 1), 5.0), **one).total == 0
    assert replay(np.full((1, 1), 5.0), np.zeros((1, 1), int), np.full((1, 1), 4.999), **one).total == 10.0
    # shed 3 planned hours then return: pickup 1.36 x 2 = 2.72 > 2.7 supply -> breaker in hour 3; cost 3*2*2 + 2*2 + rule6 15
    r = replay(np.full((1, 4), 2.0), np.array([[1, 1, 1, 0]]), np.full((1, 4), 2.7), **one)
    assert abs(r.pickup_mult[0, 3] - 1.36) < 1e-12 and r.breaker[0, 3] and abs(r.total - (12 + 4 + 15 + 15)) < 1e-9
