"""Authoritative replay simulator for FEEDER-24 Task C (the six official rules).

Every planner, validation report and dashboard number must come from `replay()` so that they cannot drift apart.

Rules (ML Problem Statement, section Task C), and how they are implemented here
-------------------------------------------------------------------------------
1. Unserved load: every hour a feeder is off costs  real_demand x priority_weight  (charged once per feeder-hour).
2. Overload: if the feeders left ON at a station draw more than available_mw in an hour, the breaker opens and EVERY feeder on
   that station loses the hour (critical ones included), charged as in rule 1.  Feeders already shed are not charged twice.
3. Pickup: a feeder that returns after k consecutive PLANNED shed hours draws demand x (1 + 0.12 x min(k, 3)) in its first
   hour back.  The extra load counts towards the overload check only; the cost still uses the base real demand.
   Interpretation: k is the length of the planned-shed run that ends in the previous hour.  An hour lost to a breaker is not
   a planned hour, so it neither extends the run nor receives pickup afterwards (it breaks the run).
4. Critical feeders cannot be shed: the instruction is ignored (the feeder stays on and draws load) and costs 30 per hour.
5. Daily limit: each off-hour beyond 6 per feeder per day costs 15.   (a charge, not a ban)
6. Long outages: each off-hour beyond 2 in a row costs 15.            (a charge, not a ban)
   Interpretation (flag `overload_counts_as_off`, default True): "off" means any hour the feeder is not supplied, whether it
   was planned or lost to a breaker.  Set False to count planned shed hours only.
"""
from dataclasses import dataclass, field
import numpy as np


@dataclass(frozen=True)
class ReplayConfig:
    pickup_per_hour: float = 0.12
    pickup_cap_hours: int = 3
    critical_penalty: float = 30.0
    daily_limit_hours: int = 6
    daily_penalty: float = 15.0
    consecutive_limit_hours: int = 2
    consecutive_penalty: float = 15.0
    overload_counts_as_off: bool = True
    tolerance: float = 1e-9


@dataclass
class ReplayResult:
    total: float
    parts: dict                  # unserved_planned, unserved_overload, critical_penalty, daily_penalty, consecutive_penalty
    off: np.ndarray              # (F,H) bool: feeder not supplied (planned shed or breaker)
    planned_off: np.ndarray      # (F,H) bool: effective planned shed (critical instructions removed)
    breaker: np.ndarray          # (S,H) bool: station breaker opened
    draw: np.ndarray             # (S,H) MW drawn by feeders left on (incl. pickup) when the check was made
    supply: np.ndarray           # (S,H)
    pickup_mult: np.ndarray      # (F,H) multiplier applied to a returning feeder (1.0 otherwise)
    critical_ignored: np.ndarray  # (F,H) bool: invalid instruction to shed a critical feeder
    counts: dict = field(default_factory=dict)


def replay(demand, plan, supply, station_idx, weight, critical, config: ReplayConfig = ReplayConfig()) -> ReplayResult:
    """Replay one day.

    demand : (F,H) real demand in MW (what the feeder would draw if on for the whole hour)
    plan   : (F,H) 0/1 shed instructions
    supply : (S,H) available MW per station and hour
    station_idx : (F,) station index of each feeder (0..S-1)
    weight : (F,) priority_weight       critical : (F,) 0/1 critical flag
    """
    D = np.asarray(demand, float); P = np.asarray(plan)
    A = np.asarray(supply, float); st = np.asarray(station_idx, int)
    w = np.asarray(weight, float); crit = np.asarray(critical).astype(bool)
    F, H = D.shape
    if P.shape != (F, H):
        raise ValueError(f"plan shape {P.shape} != demand shape {D.shape}")
    if not np.isin(P, (0, 1)).all():
        raise ValueError("plan must be binary")
    if not np.isfinite(D).all() or (D < 0).any():
        raise ValueError("demand must be finite and non-negative")
    S = A.shape[0]
    if A.shape[1] != H or st.shape != (F,) or st.min() < 0 or st.max() >= S:
        raise ValueError("inconsistent station/supply shapes")
    c = config

    asked = P == 1
    critical_ignored = asked & crit[:, None]                        # rule 4: ignored, charged below
    planned = asked & ~crit[:, None]                                 # effective planned shed

    off = np.zeros((F, H), bool)
    pickup_mult = np.ones((F, H))
    draw_s = np.zeros((S, H)); breaker = np.zeros((S, H), bool)
    run_planned = np.zeros(F)                                        # planned-shed run length ending at the previous hour
    cost_planned = cost_overload = 0.0
    for h in range(H):
        back = (~planned[:, h]) & (run_planned > 0)                  # first hour back after a planned run (rule 3)
        mult = np.where(back, 1.0 + c.pickup_per_hour * np.minimum(run_planned, c.pickup_cap_hours), 1.0)
        pickup_mult[:, h] = mult
        draw_f = np.where(planned[:, h], 0.0, D[:, h] * mult)        # shed feeders draw nothing
        draw_s[:, h] = np.bincount(st, weights=draw_f, minlength=S)
        breaker[:, h] = draw_s[:, h] > A[:, h] + c.tolerance         # rule 2
        lost = breaker[st, h] & ~planned[:, h]
        off[:, h] = planned[:, h] | lost
        cost_planned += float((D[:, h] * w * planned[:, h]).sum())  # rule 1 (planned)
        cost_overload += float((D[:, h] * w * lost).sum())           # rules 1+2 (breaker), no double charge
        run_planned = np.where(planned[:, h], run_planned + 1, 0.0)  # breaker hours break the run

    crit_pen = c.critical_penalty * int(critical_ignored.sum())
    basis = off if c.overload_counts_as_off else planned
    daily_extra = np.maximum(basis.sum(axis=1) - c.daily_limit_hours, 0)
    run = np.zeros(F); consec_extra = np.zeros(F)
    for h in range(H):
        run = np.where(basis[:, h], run + 1, 0)
        consec_extra += run > c.consecutive_limit_hours
    daily_pen = c.daily_penalty * float(daily_extra.sum())
    consec_pen = c.consecutive_penalty * float(consec_extra.sum())

    parts = {"unserved_planned": cost_planned, "unserved_overload": cost_overload, "critical_penalty": float(crit_pen),
             "daily_penalty": daily_pen, "consecutive_penalty": consec_pen}
    total = float(sum(parts.values()))
    counts = {"overload_station_hours": int(breaker.sum()), "planned_shed_hours": int(planned.sum()),
              "overload_lost_feeder_hours": int((off & ~planned).sum()), "critical_ignored": int(critical_ignored.sum()),
              "critical_lost_to_breaker": int((off & ~planned & crit[:, None]).sum()),
              "pickup_feeder_hours": int((pickup_mult > 1).sum()), "daily_extra_hours": int(daily_extra.sum()),
              "consecutive_extra_hours": int(consec_extra.sum()),
              "unserved_weighted_mw": float((D * w[:, None] * off).sum())}
    return ReplayResult(total, parts, off, planned, breaker, draw_s, A, pickup_mult, critical_ignored, counts)
