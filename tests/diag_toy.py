"""Is optimize_station near-optimal on the toy case?  Compare with exhaustive DP-free brute force over a restricted family + random restarts."""
import sys, itertools
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from feeder24.optimization.planner import batch_cost, optimize_station

D = np.tile(np.array([[3.0], [3.0], [2.0]]), (1, 24))[None]
sup = np.full(24, 5.2); w = np.array([1.0, 1.0, 10.0]); crit = np.array([0, 0, 1])
P, cost = optimize_station(D, sup, w, crit)
print("optimizer cost", round(cost, 1), "| A hours", P[0].sum(), "B hours", P[1].sum())
print("zeros cost", round(batch_cost(np.zeros((1, 3, 24), int), D, sup, w, crit).mean(), 1))
# brute force over period-p patterns for A and B (each hour: 0 none,1 A,2 B,3 both) built from short repeating cycles
best = (1e18, None)
cands = []
for L in range(1, 7):
    for pat in itertools.product(range(4), repeat=L):
        seq = np.array([pat[h % L] for h in range(24)]); Q = np.zeros((3, 24), int)
        Q[0] = (seq & 1); Q[1] = (seq >> 1) & 1; cands.append(Q)
cands = np.array(cands); costs = batch_cost(cands, D, sup, w, crit).mean(1)
j = int(np.argmin(costs)); print("best periodic pattern cost", round(costs[j], 1), "| A", cands[j][0].sum(), "B", cands[j][1].sum(), "| patterns tried", len(cands))
rng = np.random.default_rng(0); R = (rng.random((20000, 3, 24)) < 0.5).astype(int); R[:, 2] = 0
rc = batch_cost(R, D, sup, w, crit).mean(1); print("best of 20000 random plans", round(rc.min(), 1))
