"""Task C planner: scenario-based local search whose objective is the EXACT replay cost.

`batch_cost` is a vectorised twin of `replay.replay` for one station (C candidate plans x K demand scenarios at once);
tests/test_planner.py proves they agree to floating-point precision.  Critical feeders are never shed.
Rules 5 and 6 are priced (15 per extra hour), not forbidden: the search may choose them when cheaper than a breaker event.
"""
import numpy as np
from .replay import ReplayConfig

CFG = ReplayConfig()


def batch_cost(P, D, supply, w, crit, cfg: ReplayConfig = CFG):
    """P (C,F,H) 0/1 plans, D (K,F,H) demand scenarios, supply (H,) MW for this station -> costs (C,K)."""
    P = np.asarray(P).astype(bool); C, F, H = P.shape; K = D.shape[0]
    crit_b = np.asarray(crit).astype(bool)
    asked_crit = P & crit_b[None, :, None]
    planned = P & ~crit_b[None, :, None]                                       # (C,F,H)
    cost = np.zeros((C, K)); cost += cfg.critical_penalty * asked_crit.sum(axis=(1, 2))[:, None]
    run_pl = np.zeros((C, F))                                                  # planned run ending at previous hour (plan-only)
    run_off = np.zeros((C, K, F)); extra_consec = np.zeros((C, K, F)); off_total = np.zeros((C, K, F))
    wD = D * w[None, :, None]
    for h in range(H):
        pl = planned[:, :, h]                                                  # (C,F)
        back = (~pl) & (run_pl > 0)
        mult = np.where(back, 1.0 + cfg.pickup_per_hour * np.minimum(run_pl, cfg.pickup_cap_hours), 1.0)     # (C,F)
        draw = np.where(pl[:, None, :], 0.0, D[None, :, :, h] * mult[:, None, :])                            # (C,K,F)
        breaker = draw.sum(-1) > supply[h] + cfg.tolerance                                                  # (C,K)
        lost = breaker[:, :, None] & ~pl[:, None, :]
        cost += (wD[None, :, :, h] * pl[:, None, :]).sum(-1) + (wD[None, :, :, h] * lost).sum(-1)
        off = pl[:, None, :] | lost
        basis = off if cfg.overload_counts_as_off else np.broadcast_to(pl[:, None, :], off.shape)
        run_off = np.where(basis, run_off + 1, 0); extra_consec += run_off > cfg.consecutive_limit_hours
        off_total += basis
        run_pl = np.where(pl, run_pl + 1, 0.0)
    cost += cfg.daily_penalty * np.maximum(off_total - cfg.daily_limit_hours, 0).sum(-1)
    cost += cfg.consecutive_penalty * extra_consec.sum(-1)
    return cost


def _neighbors(P, free, order, hours):
    """All neighbour plans of P (F,H): single flips, 2-hour block flips, 'shed the j cheapest feeders in hour h', 'clear hour h'."""
    F, H = P.shape; out = []
    for f in free:
        for h in hours:
            Q = P.copy(); Q[f, h] ^= 1; out.append(Q)
            if h + 1 < H:
                Q = P.copy(); Q[f, h:h + 2] = 1 - Q[f, h:h + 2].max(); out.append(Q)       # set the pair to all-on or all-off
    for h in hours:
        for j in range(1, len(order) + 1):
            Q = P.copy(); Q[order[:j], h] = 1; out.append(Q)
        if P[:, h].any():
            Q = P.copy(); Q[:, h] = 0; out.append(Q)
    return np.array(out)


def beam_station(D_scen, supply, w, crit, cfg=CFG, width=64):
    """Beam search over hours.  Every replay cost term accrues hour by hour (rule 5/6 charges fall on the hour the limit is
    exceeded), so the exact expected cost of a partial plan is known after each hour.  Action = subset of free feeders shed
    in that hour (all 2^free subsets).  State per beam entry (exact): planned run, per-scenario off run and off count."""
    K, F, H = D_scen.shape; crit_b = np.asarray(crit).astype(bool); free = np.where(~crit_b)[0]; nf = len(free)
    acts = np.zeros((2 ** nf, F), bool)
    for a in range(2 ** nf):
        acts[a, free] = [(a >> j) & 1 for j in range(nf)]
    wD = D_scen * np.asarray(w)[None, :, None]
    # beam arrays: plans (B,F,H), run_pl (B,F), run_off (B,K,F), off_tot (B,K,F), cost (B,K)
    plans = np.zeros((1, F, H), bool); run_pl = np.zeros((1, F)); run_off = np.zeros((1, K, F)); off_tot = np.zeros((1, K, F)); cost = np.zeros((1, K))
    for h in range(H):
        B, A = plans.shape[0], acts.shape[0]
        pl = np.broadcast_to(acts[None], (B, A, F))                                           # (B,A,F)
        rp = np.broadcast_to(run_pl[:, None, :], (B, A, F))
        back = (~pl) & (rp > 0)
        mult = np.where(back, 1.0 + cfg.pickup_per_hour * np.minimum(rp, cfg.pickup_cap_hours), 1.0)
        draw = np.where(pl[:, :, None, :], 0.0, D_scen[None, None, :, :, h] * mult[:, :, None, :])    # (B,A,K,F)
        brk = draw.sum(-1) > supply[h] + cfg.tolerance                                         # (B,A,K)
        off = pl[:, :, None, :] | brk[..., None]                                               # (B,A,K,F)
        basis = off if cfg.overload_counts_as_off else np.broadcast_to(pl[:, :, None, :], off.shape)
        ro = np.where(basis, run_off[:, None] + 1, 0); ot = off_tot[:, None] + basis
        step = (wD[None, None, :, :, h] * off).sum(-1)
        step = step + cfg.consecutive_penalty * (ro > cfg.consecutive_limit_hours).sum(-1)
        step = step + cfg.daily_penalty * ((ot > cfg.daily_limit_hours) & basis).sum(-1)
        c = cost[:, None] + step                                                               # (B,A,K)
        flat = c.mean(-1).ravel(); keep = np.argsort(flat, kind="stable")[: min(width, flat.size)]
        bi, ai = np.unravel_index(keep, (B, A))
        plans = plans[bi].copy(); plans[:, :, h] = acts[ai]
        run_pl = np.where(acts[ai], run_pl[bi] + 1, 0.0)
        run_off, off_tot, cost = ro[bi, ai], ot[bi, ai], c[bi, ai]
    j = int(np.argmin(cost.mean(-1)))
    return plans[j].astype(int), float(cost[j].mean())


def optimize_station(D_scen, supply, w, crit, cfg=CFG, max_iter=60, starts=None, beam_width=0):
    """D_scen (K,F,H) planning scenarios; returns plan (F,H) minimising the mean exact replay cost over the scenarios."""
    K, F, H = D_scen.shape
    free = [i for i in range(F) if not crit[i]]
    mean_d = D_scen.mean(0)
    order = sorted(free, key=lambda i: (w[i], -mean_d[i].mean()))                  # cheapest per MW first (cost per MW = weight)
    inits = [np.zeros((F, H), int)] if starts is None else list(starts)
    # deterministic greedy start: shed cheapest feeders in hours where the scenario-mean demand exceeds supply
    G = np.zeros((F, H), int)
    for h in range(H):
        excess = mean_d[:, h].sum() - supply[h]
        for i in order:
            if excess <= 0:
                break
            G[i, h] = 1; excess -= mean_d[i, h]
    inits.append(G)
    if beam_width:
        inits.append(beam_station(D_scen, supply, w, crit, cfg, beam_width)[0])
    best_plan, best_cost = None, np.inf
    for P in inits:
        cur = batch_cost(P[None], D_scen, supply, w, crit, cfg).mean()
        for _ in range(max_iter):
            hours = [h for h in range(H) if P[:, h].any() or D_scen[:, :, h].sum(1).max() > supply[h] * 0.9]
            if not hours:
                break
            cand = _neighbors(P, free, order, hours)
            costs = batch_cost(cand, D_scen, supply, w, crit, cfg).mean(1)
            j = int(np.argmin(costs))
            if costs[j] < cur - 1e-9:
                cur, P = float(costs[j]), cand[j]
            else:
                break
        if cur < best_cost:
            best_cost, best_plan = cur, P
    return best_plan, best_cost


def plan_day(Dhat, supply, station_idx, w, crit, residual_library, n_scen=12, cfg=CFG, seed=0, max_iter=60, beam_width=0):
    """Dhat (F,H) point forecast, supply (S,H), residual_library (N,F,H) of real/forecast ratios from earlier days.
    Scenario = forecast x ratio matrix of a random historical day (keeps cross-feeder / cross-hour error correlation)."""
    rng = np.random.default_rng(seed)
    F, H = Dhat.shape; S = supply.shape[0]
    idx = rng.choice(len(residual_library), size=n_scen, replace=len(residual_library) < n_scen)
    scen = Dhat[None] * residual_library[idx]                                       # (K,F,H)
    from joblib import Parallel, delayed
    jobs = [np.where(station_idx == s)[0] for s in range(S)]
    res = Parallel(n_jobs=min(S, 8))(delayed(optimize_station)(scen[:, m, :], supply[s], np.asarray(w)[m], np.asarray(crit)[m], cfg, max_iter, None, beam_width) for s, m in enumerate(jobs))
    plan = np.zeros((F, H), int)
    for m, (P, _) in zip(jobs, res):
        plan[m] = P
    return plan
