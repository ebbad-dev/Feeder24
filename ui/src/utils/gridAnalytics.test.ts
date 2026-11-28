import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRiskBand,
  computeUtilizationPct,
  filterFeeders,
  referencePickupMultiplier,
  serializeToCsv,
  summarizeFeederDispatch,
  validateZipFile,
} from './gridAnalytics';
import type { FeederMetadata, TaskCRecord } from '../types/domain';

test('classifyRiskBand respects threshold 0.22 without conflating moderate vs elevated', () => {
  assert.equal(classifyRiskBand(0.22, 0.22), 'elevated');
  assert.equal(classifyRiskBand(0.45, 0.22), 'elevated');
  assert.equal(classifyRiskBand(0.15, 0.22), 'moderate');
  assert.equal(classifyRiskBand(0.05, 0.22), 'lower');
});

test('referencePickupMultiplier follows 1 + 0.12 * min(k, 3)', () => {
  assert.equal(referencePickupMultiplier(0), 1.0);
  assert.equal(referencePickupMultiplier(1), 1.12);
  assert.equal(referencePickupMultiplier(2), 1.24);
  assert.equal(referencePickupMultiplier(3), 1.36);
  assert.equal(referencePickupMultiplier(5), 1.36);
});

test('computeUtilizationPct calculates demand / rated_capacity * 100 accurately', () => {
  assert.equal(computeUtilizationPct(4.5, 6.0), 75.0);
  assert.equal(computeUtilizationPct(5.5, 5.0), 110.0);
  assert.equal(computeUtilizationPct(2.0, 0), 0);
});

test('summarizeFeederDispatch distinguishes planned_shed from breaker_outage accurately', () => {
  const sampleRecords: TaskCRecord[] = [
    {
      row_id: 1, feeder_id: 'F10', station_id: 'GS2', target_date: '2026-07-16', hour: 17,
      shed: 1, state: 'planned_shed', pickup_multiplier: 1, planned_streak_k: 0,
      forecast_demand_mw: 4.0, served_demand_mw: 0, unserved_weighted_cost: 6.0,
      optimizer_note: null, alternative_consequence: null,
    },
    {
      row_id: 2, feeder_id: 'F10', station_id: 'GS2', target_date: '2026-07-16', hour: 18,
      shed: 1, state: 'planned_shed', pickup_multiplier: 1, planned_streak_k: 1,
      forecast_demand_mw: 4.2, served_demand_mw: 0, unserved_weighted_cost: 6.3,
      optimizer_note: null, alternative_consequence: null,
    },
    {
      row_id: 3, feeder_id: 'F10', station_id: 'GS2', target_date: '2026-07-16', hour: 19,
      shed: 0, state: 'planned_on', pickup_multiplier: 1.24, planned_streak_k: 2,
      forecast_demand_mw: 4.5, served_demand_mw: 5.58, unserved_weighted_cost: 0,
      optimizer_note: null, alternative_consequence: null,
    },
    {
      row_id: 4, feeder_id: 'F10', station_id: 'GS2', target_date: '2026-07-16', hour: 20,
      shed: 0, state: 'breaker_outage', pickup_multiplier: 1, planned_streak_k: 0,
      forecast_demand_mw: 5.0, served_demand_mw: 0, unserved_weighted_cost: 7.5,
      optimizer_note: null, alternative_consequence: null,
    },
  ];
  const summary = summarizeFeederDispatch(sampleRecords);
  assert.equal(summary.plannedShedHours, 2);
  assert.equal(summary.breakerOutageHours, 1);
  assert.equal(summary.maxConsecutivePlannedShed, 2);
  assert.equal(summary.pickupEvents, 1);
  assert.equal(summary.totalUnservedWeightedCost, 19.8);
});

test('filterFeeders filters by station, criticality, and search query', () => {
  const feeders: FeederMetadata[] = [
    {
      feeder_id: 'F01', station_id: 'GS1', category: 'commercial', critical: true,
      rated_capacity_mw: 8.0, transformer_age_years: 12, loss_band: 'low',
      priority_weight: 10, commissioned_date: '2014-05-01',
    },
    {
      feeder_id: 'F02', station_id: 'GS1', category: 'residential', critical: false,
      rated_capacity_mw: 6.5, transformer_age_years: 18, loss_band: 'medium',
      priority_weight: 1.2, commissioned_date: '2008-03-15',
    },
    {
      feeder_id: 'F09', station_id: 'GS2', category: 'industrial', critical: false,
      rated_capacity_mw: 9.0, transformer_age_years: 9, loss_band: 'low',
      priority_weight: 2.5, commissioned_date: '2017-01-10',
    },
  ];

  assert.equal(filterFeeders(feeders, { stationId: 'GS1' }).length, 2);
  assert.equal(filterFeeders(feeders, { criticalFilter: 'critical' }).length, 1);
  assert.equal(filterFeeders(feeders, { search: 'f09' })[0]?.feeder_id, 'F09');
});

test('validateZipFile rejects non-zip and empty archives', () => {
  assert.equal(validateZipFile({ name: 'dataset.csv', size: 1024 }).valid, false);
  assert.equal(validateZipFile({ name: 'empty.zip', size: 0 }).valid, false);
  assert.equal(validateZipFile({ name: 'ldc_test_windows.zip', size: 14_200_000 }).valid, true);
});

test('serializeToCsv quotes commas and quotes safely', () => {
  const csv = serializeToCsv(['row_id', 'note'], [[0, 'GS2, "Peak"']]);
  assert.equal(csv, 'row_id,note\n0,"GS2, ""Peak"""');
});
