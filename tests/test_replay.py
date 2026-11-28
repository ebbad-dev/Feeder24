"""Hand-calculated scenarios for every official Task C rule. Feeders: A (w=1, d=2 MW), B (w=2, d=3 MW), C (critical, w=10, d=1 MW)."""
import sys
from pathlib import Path
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from feeder24.optimization.replay import replay, ReplayConfig  # noqa: E402

H = 24
W = np.array([1.0, 2.0, 10.0]); CRIT = np.array([0, 0, 1]); ST1 = np.array([0, 0, 0])
D = np.tile(np.array([[2.0], [3.0], [1.0]]), (1, H))            # constant demand; total = 6 MW


def run(plan_cells, supply=100.0, station=ST1, demand=D, n_st=1, cfg=ReplayConfig()):
    P = np.zeros_like(demand, dtype=int)
    for f, hours in plan_cells.items():
        P[f, list(hours)] = 1
    A = np.full((n_st, H), supply) if np.isscalar(supply) else supply
    return replay(demand, P, A, station, W, CRIT, cfg)


def test_no_overload_no_cost():
    r = run({}); assert r.total == 0 and r.counts["overload_station_hours"] == 0


def test_one_hour_shed_and_pickup_112():
    r = run({0: [0]})
    assert r.parts["unserved_planned"] == pytest.approx(2.0)             # 2 MW x weight 1
    assert r.pickup_mult[0, 1] == pytest.approx(1.12)
    assert r.draw[0, 1] == pytest.approx(2 * 1.12 + 3 + 1)              # pickup counts towards station draw
    assert r.total == pytest.approx(2.0)


def test_two_hour_shed_pickup_124_and_cost_uses_base_demand():
    r = run({1: [3, 4]})
    assert r.pickup_mult[1, 5] == pytest.approx(1.24)
    assert r.total == pytest.approx(2 * 3 * 2.0)                         # 2 h x 3 MW x weight 2; pickup load is not billed


def test_three_and_five_hour_pickup_capped_136():
    r3 = run({0: [0, 1, 2]}); r5 = run({0: [0, 1, 2, 3, 4]})
    assert r3.pickup_mult[0, 3] == pytest.approx(1.36) and r5.pickup_mult[0, 5] == pytest.approx(1.36)


def test_overload_only_because_of_pickup_opens_breaker_for_everyone_incl_critical():
    sup = np.full((1, H), 100.0); sup[0, 1] = 6.0                        # base draw exactly 6.0 -> fine; pickup makes 6.24 > 6.0
    r = run({0: [0]}, supply=sup)
    assert r.breaker[0, 1] and not r.breaker[0, 0]
    assert r.off[:, 1].all()                                             # A, B and critical C all lose hour 1
    assert r.parts["unserved_planned"] == pytest.approx(2.0)             # hour 0 shed of A
    assert r.parts["unserved_overload"] == pytest.approx(2 * 1 + 3 * 2 + 1 * 10)   # hour 1: A + B + C at base demand
    assert r.total == pytest.approx(2 + 18)
    assert r.counts["critical_lost_to_breaker"] == 1


def test_no_breaker_when_draw_equals_supply():
    r = run({}, supply=6.0); assert r.total == 0


def test_shed_feeder_is_not_double_charged_when_station_also_overloads():
    sup = np.full((1, H), 100.0); sup[0, 0] = 1.0                        # B(3)+C(1) = 4 > 1 -> breaker at hour 0
    r = run({0: [0]}, supply=sup)
    assert r.parts["unserved_planned"] == pytest.approx(2.0)             # A already off
    assert r.parts["unserved_overload"] == pytest.approx(3 * 2 + 1 * 10)  # only B and C charged by the breaker


def test_critical_shed_instruction_is_ignored_and_costs_30_per_hour():
    r = run({2: [0, 1]})
    assert r.parts["critical_penalty"] == 60 and r.total == 60
    assert not r.off[2].any() and r.counts["critical_ignored"] == 2
    assert r.draw[0, 0] == pytest.approx(6.0)                            # the critical feeder kept drawing


def test_seventh_daily_hour_costs_15_and_is_not_forbidden():
    r = run({0: [0, 2, 4, 6, 8, 10, 12]})                                # 7 non-consecutive hours
    assert r.parts["daily_penalty"] == 15 and r.parts["consecutive_penalty"] == 0
    assert r.total == pytest.approx(7 * 2 * 1 + 15)


def test_third_consecutive_hour_costs_15_and_sixth_plus_each_extra():
    r = run({0: [0, 1, 2]})
    assert r.parts["consecutive_penalty"] == 15 and r.total == pytest.approx(3 * 2 + 15)
    r4 = run({0: [0, 1, 2, 3]}); assert r4.parts["consecutive_penalty"] == 30          # hours 3 and 4 of the run are both extra


def test_mixed_priorities_cost_is_demand_times_weight():
    a = run({0: [5]}); b = run({1: [5]})
    assert a.total == pytest.approx(2 * 1) and b.total == pytest.approx(3 * 2)


def test_multiple_stations_overload_is_per_station():
    st = np.array([0, 1, 1])                                              # A alone on station 0; B and C on station 1
    sup = np.full((2, H), 100.0); sup[1, 4] = 3.0                         # station 1 draw 4 > 3 at hour 4
    r = run({}, supply=sup, station=st, n_st=2)
    assert r.breaker[1, 4] and not r.breaker[0, 4]
    assert r.off[1, 4] and r.off[2, 4] and not r.off[0, 4]
    assert r.total == pytest.approx(3 * 2 + 1 * 10)


def test_overload_hour_does_not_count_towards_pickup_streak_and_breaks_it():
    sup = np.full((1, H), 100.0); sup[0, 1] = 0.5                         # breaker at hour 1 while A is "back"
    r = run({0: [0, 2]}, supply=sup)
    assert r.breaker[0, 1]
    assert r.pickup_mult[0, 2] == 1.0 or r.planned_off[0, 2]              # hour 2 is planned shed again
    assert r.pickup_mult[0, 3] == pytest.approx(1.12)                     # run is only hour 2 -> k = 1, not 2


def test_overload_lost_hours_count_as_off_for_penalties_by_default_and_not_when_flag_off():
    sup = np.full((1, H), 100.0); sup[0, 4:8] = 0.1                       # breaker 4 consecutive hours -> everyone off
    on = run({}, supply=sup); off = run({}, supply=sup, cfg=ReplayConfig(overload_counts_as_off=False))
    assert on.parts["consecutive_penalty"] == 3 * 2 * 15                  # 3 feeders x 2 extra hours each
    assert off.parts["consecutive_penalty"] == 0


def test_validation_errors():
    with pytest.raises(ValueError):
        replay(D, np.full(D.shape, 2), np.full((1, H), 1.0), ST1, W, CRIT)
    with pytest.raises(ValueError):
        replay(-D, np.zeros(D.shape, int), np.full((1, H), 1.0), ST1, W, CRIT)
