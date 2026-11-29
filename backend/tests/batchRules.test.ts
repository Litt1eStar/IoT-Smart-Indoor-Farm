import { describe, expect, it } from 'vitest';
import {
  BLACKOUT_MAX_HOURS,
  BLACKOUT_MIN_HOURS,
  BLACKOUT_STAGE_KEY,
  blackoutExtensionHours,
  parseBlackoutHours,
  parseSoakHours,
  soakExtensionHours,
  SOAK_MAX_HOURS,
  SOAK_MIN_HOURS,
} from '../src/batchRules.js';

describe('parseSoakHours', () => {
  it('accepts the 8 to 24 hour range, ends included', () => {
    expect(parseSoakHours(SOAK_MIN_HOURS)).toBe(8);
    expect(parseSoakHours(12)).toBe(12);
    expect(parseSoakHours(SOAK_MAX_HOURS)).toBe(24);
    expect(parseSoakHours('16')).toBe(16);
  });

  it('rounds to the half hour', () => {
    expect(parseSoakHours(10.2)).toBe(10);
    expect(parseSoakHours(10.3)).toBe(10.5);
  });

  it('rejects values outside the range or not numbers', () => {
    expect(parseSoakHours(7.9)).toBeNull();
    expect(parseSoakHours(24.1)).toBeNull();
    expect(parseSoakHours(0)).toBeNull();
    expect(parseSoakHours(-8)).toBeNull();
    expect(parseSoakHours('abc')).toBeNull();
    expect(parseSoakHours(Number.NaN)).toBeNull();
    expect(parseSoakHours(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('treats a missing value as not given', () => {
    expect(parseSoakHours(undefined)).toBeNull();
    expect(parseSoakHours(null)).toBeNull();
    expect(parseSoakHours('')).toBeNull();
  });
});

describe('soakExtensionHours', () => {
  it('stores the soak length as hours beyond the recipe', () => {
    expect(soakExtensionHours(8, 8)).toBe(0);
    expect(soakExtensionHours(12, 8)).toBe(4);
    expect(soakExtensionHours(24, 8)).toBe(16);
  });

  it('never goes negative when the recipe is longer than the soak', () => {
    expect(soakExtensionHours(8, 10)).toBe(0);
  });
});

describe('parseBlackoutHours & blackoutExtensionHours', () => {
  it('accepts 8 to 72 hours and rounds to half hours', () => {
    expect(BLACKOUT_STAGE_KEY).toBe('blackout');
    expect(parseBlackoutHours(BLACKOUT_MIN_HOURS)).toBe(8);
    expect(parseBlackoutHours(24)).toBe(24);
    expect(parseBlackoutHours(48.5)).toBe(48.5);
    expect(parseBlackoutHours(BLACKOUT_MAX_HOURS)).toBe(72);
    expect(parseBlackoutHours('36')).toBe(36);
    expect(parseBlackoutHours(24.3)).toBe(24.5);
  });

  it('rejects values outside 8 to 72 or missing/invalid inputs', () => {
    expect(parseBlackoutHours(7.9)).toBeNull();
    expect(parseBlackoutHours(72.1)).toBeNull();
    expect(parseBlackoutHours(0)).toBeNull();
    expect(parseBlackoutHours(-12)).toBeNull();
    expect(parseBlackoutHours('abc')).toBeNull();
    expect(parseBlackoutHours(Number.NaN)).toBeNull();
    expect(parseBlackoutHours(undefined)).toBeNull();
    expect(parseBlackoutHours(null)).toBeNull();
    expect(parseBlackoutHours('')).toBeNull();
  });

  it('computes signed extension delta relative to 72h recipe', () => {
    expect(blackoutExtensionHours(8, 72)).toBe(-64);
    expect(blackoutExtensionHours(48, 72)).toBe(-24);
    expect(blackoutExtensionHours(72, 72)).toBe(0);
  });
});
