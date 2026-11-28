import { describe, expect, it } from 'vitest';
import { evaluateAutomationTick, evaluateStageConflict } from '../src/automationEngine.js';
import type { PlantStageConfig, SystemStateSnapshot } from '../src/types.js';

const lightGrowthStage: PlantStageConfig = {
  stageOrder: 5,
  stageKey: 'light_growth',
  nameTh: 'เจริญเติบโตรับแสง',
  stageType: 'auto',
  durationHours: 96,
  lightHoursPerDay: 14,
  lightOnHour: 6,
  wateringPulsesPerDay: 2,
  wateringHours: [7, 17],
  wateringDurationMs: 10000,
  preHarvestDryHours: 12,
  tempMinC: 22,
  tempMaxC: 29,
  rhMinPct: 50,
  rhMaxPct: 70,
  rhHysteresisPct: 2,
  periodicFanMinutesPerHour: 5,
};

const blackoutStage: PlantStageConfig = {
  stageOrder: 3,
  stageKey: 'blackout',
  nameTh: 'งอกในที่มืด',
  stageType: 'auto',
  durationHours: 72,
  lightHoursPerDay: 0,
  lightOnHour: 6,
  wateringPulsesPerDay: 0,
  wateringHours: [],
  wateringDurationMs: 0,
  preHarvestDryHours: 0,
  tempMinC: 22,
  tempMaxC: 30,
  rhMinPct: 65,
  rhMaxPct: 80,
  rhHysteresisPct: 2,
  periodicFanMinutesPerHour: 3,
};

function makeState(overrides: Partial<SystemStateSnapshot> = {}): SystemStateSnapshot {
  return {
    waterPresent: true,
    pump1On: false,
    pump2On: false,
    fan1On: false,
    fan2On: false,
    lightOn: false,
    manualOverrideUntil: null,
    ...overrides,
  };
}

describe('Automation Engine', () => {
  it('applies RH hysteresis for fans without relay chattering', () => {
    const now = new Date('2026-11-28T10:20:00+07:00'); // outside periodic fan minutes (min=20 >= 5)

    // At 72% (rhMax 70 + hyst 2), fans turn ON
    const high = evaluateAutomationTick({
      now,
      stage: lightGrowthStage,
      stageStartedAt: new Date('2026-11-27T06:00:00+07:00'),
      stageExtendedHours: 0,
      tAvg: 26,
      hAvg: 72.0,
      moldRisk: 'low',
      state: makeState({ fan1On: false, fan2On: false }),
      fanHysteresisLatched: false,
      lastWateredSlotKey: null,
    });
    expect(high.desiredFanOn).toBe(true);
    expect(high.nextFanHysteresisLatched).toBe(true);

    // At 69.5% while latched, fans stay ON
    const mid = evaluateAutomationTick({
      now,
      stage: lightGrowthStage,
      stageStartedAt: new Date('2026-11-27T06:00:00+07:00'),
      stageExtendedHours: 0,
      tAvg: 26,
      hAvg: 69.5,
      moldRisk: 'low',
      state: makeState({ fan1On: true, fan2On: true }),
      fanHysteresisLatched: true,
      lastWateredSlotKey: null,
    });
    expect(mid.desiredFanOn).toBe(true);
    expect(mid.nextFanHysteresisLatched).toBe(true);

    // At 68.0% (rhMax 70 - hyst 2), fans turn OFF
    const low = evaluateAutomationTick({
      now,
      stage: lightGrowthStage,
      stageStartedAt: new Date('2026-11-27T06:00:00+07:00'),
      stageExtendedHours: 0,
      tAvg: 26,
      hAvg: 68.0,
      moldRisk: 'low',
      state: makeState({ fan1On: true, fan2On: true }),
      fanHysteresisLatched: true,
      lastWateredSlotKey: null,
    });
    expect(low.desiredFanOn).toBe(false);
    expect(low.nextFanHysteresisLatched).toBe(false);
  });

  it('enforces 12-hour pre-harvest watering lockout while allowing normal scheduled watering', () => {
    const stageStart = new Date('2026-11-24T06:00:00+07:00');

    // 49 hours elapsed -> at 07:00 on day 3 (47h remaining > 12h) -> shouldWater = true
    const normalWater = evaluateAutomationTick({
      now: new Date('2026-11-26T07:00:00+07:00'),
      stage: lightGrowthStage,
      stageStartedAt: stageStart,
      stageExtendedHours: 0,
      tAvg: 26,
      hAvg: 63,
      moldRisk: 'low',
      state: makeState(),
      fanHysteresisLatched: false,
      lastWateredSlotKey: null,
    });
    expect(normalWater.shouldWater).toBe(true);
    expect(normalWater.wateringDurationMs).toBe(10000);

    // 97h? Let's test 85h elapsed (11h remaining < 12h pre-harvest dry window) at 07:00 -> shouldWater = false
    const preHarvest = evaluateAutomationTick({
      now: new Date('2026-11-27T23:00:00+07:00'), // 89h elapsed (7h remaining)
      stage: lightGrowthStage,
      stageStartedAt: stageStart,
      stageExtendedHours: 0,
      tAvg: 26,
      hAvg: 63,
      moldRisk: 'low',
      state: makeState(),
      fanHysteresisLatched: false,
      lastWateredSlotKey: null,
    });
    expect(preHarvest.shouldWater).toBe(false);
  });

  it('suppresses automatic actuator changes during manual override except dry-tank pump cutoff', () => {
    const now = new Date('2026-11-28T10:00:00+07:00');
    const overrideUntil = new Date('2026-11-28T10:25:00+07:00');

    const res = evaluateAutomationTick({
      now,
      stage: lightGrowthStage,
      stageStartedAt: new Date('2026-11-27T06:00:00+07:00'),
      stageExtendedHours: 0,
      tAvg: 26,
      hAvg: 63,
      moldRisk: 'low',
      state: makeState({ waterPresent: false, pump1On: true, manualOverrideUntil: overrideUntil }),
      fanHysteresisLatched: false,
      lastWateredSlotKey: null,
    });

    expect(res.suppressedByOverride).toBe(true);
    expect(res.emergencyStopPumps).toBe(true);
    expect(res.shouldWater).toBe(false);
  });

  it('detects manual actuator commands that conflict with active stage rules', () => {
    expect(evaluateStageConflict(blackoutStage, { light: true })).toContain('ปิดไฟ');
    expect(evaluateStageConflict(blackoutStage, { pump1: true })).toContain('งดรดน้ำ');
    expect(evaluateStageConflict(lightGrowthStage, { light: true })).toBeNull();
  });
});
