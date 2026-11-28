import { describe, expect, it } from 'vitest';
import {
  calculateDewPointC,
  calculateVpdKpa,
  estimateWaterRemainingPercent,
  evaluateMoldRisk,
  mergeDualDht,
} from '../src/agronomic.js';

describe('Agronomic Calculations', () => {
  it('computes Dew Point (°C) and VPD (kPa) accurately from temp and RH', () => {
    const dewPoint = calculateDewPointC(28, 80);
    const vpd = calculateVpdKpa(28, 80);
    expect(dewPoint).toBeCloseTo(24.2, 1);
    expect(vpd).toBeCloseTo(0.76, 2);
  });

  it('evaluates Mold Risk as high after >120 min at RH > 80% and Temp > 28°C', () => {
    expect(evaluateMoldRisk(29, 82, 125)).toBe('high');
    expect(evaluateMoldRisk(29, 82, 60)).toBe('medium');
    expect(evaluateMoldRisk(26, 62, 0)).toBe('low');
  });

  it('handles single DHT22 NaN failover and detects sensor divergence', () => {
    const failover = mergeDualDht(27.0, 68.0, null, null);
    expect(failover).toEqual({
      tAvg: 27.0,
      hAvg: 68.0,
      divergenceAlert: false,
      degradedSensor: 'dht2',
    });

    const diverged = mergeDualDht(26.0, 65.0, 29.0, 75.0);
    expect(diverged.divergenceAlert).toBe(true);
    expect(diverged.degradedSensor).toBeNull();
    expect(diverged.tAvg).toBe(27.5);
    expect(diverged.hAvg).toBe(70.0);
  });

  it('estimates remaining water percent and flags nearly_empty or empty cutoff', () => {
    expect(estimateWaterRemainingPercent(5000, 4200, true)).toEqual({
      remainingPercent: 16,
      status: 'nearly_empty',
    });

    expect(estimateWaterRemainingPercent(5000, 1000, false)).toEqual({
      remainingPercent: 0,
      status: 'empty',
    });

    expect(estimateWaterRemainingPercent(5000, 1000, true)).toEqual({
      remainingPercent: 80,
      status: 'ok',
    });
  });
});
