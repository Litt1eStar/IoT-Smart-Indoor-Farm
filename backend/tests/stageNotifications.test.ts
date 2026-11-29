import { describe, expect, it } from 'vitest';
import {
  evaluateStageScheduleNotifications,
  getUpcomingLeadMinutes,
} from '../src/stageNotifications.js';
import type { PlantStageConfig } from '../src/types.js';

const soakStage: PlantStageConfig = {
  stageOrder: 1,
  stageKey: 'soak',
  nameTh: 'แช่เมล็ดและคัดเมล็ดลอย',
  stageType: 'human',
  durationHours: 8,
  lightHoursPerDay: 0,
  lightOnHour: 6,
  wateringPulsesPerDay: 0,
  wateringHours: [],
  wateringDurationMs: 0,
  preHarvestDryHours: 0,
  tempMinC: 22,
  tempMaxC: 30,
  rhMinPct: 50,
  rhMaxPct: 80,
  rhHysteresisPct: 2,
  periodicFanMinutesPerHour: 0,
};

const sowStage: PlantStageConfig = {
  ...soakStage,
  stageOrder: 2,
  stageKey: 'sow_cover',
  nameTh: 'หว่านเมล็ดลงถาดและครอบถาดทึบ',
  durationHours: 2,
};

const blackoutStage: PlantStageConfig = {
  ...soakStage,
  stageOrder: 3,
  stageKey: 'blackout',
  nameTh: 'งอกในที่มืด (Blackout)',
  stageType: 'auto',
  durationHours: 72,
};

const uncoverStage: PlantStageConfig = {
  ...soakStage,
  stageOrder: 4,
  stageKey: 'uncover',
  nameTh: 'เปิดถาดครอบทึบแสง',
  stageType: 'human',
  durationHours: 2,
};

const lightStage: PlantStageConfig = {
  ...soakStage,
  stageOrder: 5,
  stageKey: 'light_growth',
  nameTh: 'เจริญเติบโตรับแสง',
  stageType: 'auto',
  durationHours: 96,
  lightHoursPerDay: 14,
  wateringPulsesPerDay: 2,
  wateringHours: [7, 17],
  wateringDurationMs: 10000,
  preHarvestDryHours: 12,
};

const allStages = [soakStage, sowStage, blackoutStage, uncoverStage, lightStage];

describe('Stage & LINE Schedule Notifications', () => {
  it('uses 30-min lead for short stages (<24h) and 60-min lead for multi-day stages (>=24h)', () => {
    expect(getUpcomingLeadMinutes(soakStage, 30, 60)).toBe(30);
    expect(getUpcomingLeadMinutes(sowStage, 30, 60)).toBe(30);
    expect(getUpcomingLeadMinutes(blackoutStage, 30, 60)).toBe(60);
    expect(getUpcomingLeadMinutes(lightStage, 30, 60)).toBe(60);
  });

  it('emits 30-min almost-time heads-up on soak stage and adapts to custom soak hours', () => {
    const startedAt = new Date('2026-11-29T08:00:00+07:00');

    const early = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (7 * 60 + 10) * 60000),
      batchId: 4,
      stage: soakStage,
      nextStage: sowStage,
      stageStartedAt: startedAt,
      stageExtendedHours: 0,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(early.notifications).toEqual([]);
    expect(early.autoAdvanceNow).toBe(false);

    const almost8h = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (7 * 60 + 35) * 60000),
      batchId: 4,
      stage: soakStage,
      nextStage: sowStage,
      stageStartedAt: startedAt,
      stageExtendedHours: 0,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(almost8h.autoAdvanceNow).toBe(false);
    expect(almost8h.notifications).toHaveLength(1);
    expect(almost8h.notifications[0].alertType).toBe('stage_upcoming_b4_s1_t8');
    expect(almost8h.notifications[0].sendLine).toBe(true);
    expect(almost8h.notifications[0].severity).toBe('info');
    expect(almost8h.notifications[0].message).toContain('แช่เมล็ดและคัดเมล็ดลอย');
    expect(almost8h.notifications[0].message).toContain('25 นาที');
    expect(almost8h.notifications[0].message).toContain('หว่านเมล็ดลงถาดและครอบถาดทึบ');

    // Extended soak to 12h produces distinct alertType key at 11h35m
    const almost12h = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (11 * 60 + 35) * 60000),
      batchId: 4,
      stage: soakStage,
      nextStage: sowStage,
      stageStartedAt: startedAt,
      stageExtendedHours: 4,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(almost12h.notifications).toHaveLength(1);
    expect(almost12h.notifications[0].alertType).toBe('stage_upcoming_b4_s1_t12');
  });

  it('emits 60-min almost-time heads-up on blackout stage and autoAdvanceNow after 72h', () => {
    const startedAt = new Date('2026-11-29T08:00:00+07:00');

    const almostDone = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (71 * 60 + 15) * 60000),
      batchId: 4,
      stage: blackoutStage,
      nextStage: uncoverStage,
      stageStartedAt: startedAt,
      stageExtendedHours: 0,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(almostDone.autoAdvanceNow).toBe(false);
    expect(almostDone.notifications).toHaveLength(1);
    expect(almostDone.notifications[0].alertType).toBe('stage_upcoming_b4_s3_t72');
    expect(almostDone.notifications[0].sendLine).toBe(true);
    expect(almostDone.notifications[0].message).toContain('เปิดถาดครอบทึบแสง');

    const done = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (72 * 60 + 1) * 60000),
      batchId: 4,
      stage: blackoutStage,
      nextStage: uncoverStage,
      stageStartedAt: startedAt,
      stageExtendedHours: 0,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(done.autoAdvanceNow).toBe(true);
  });

  it('emits 12-hour pre-harvest dry-lockout heads-up on light_growth stage', () => {
    const startedAt = new Date('2026-11-29T08:00:00+07:00');
    const res = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (84 * 60 + 30) * 60000),
      batchId: 4,
      stage: lightStage,
      nextStage: allStages[4],
      stageStartedAt: startedAt,
      stageExtendedHours: 0,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(res.autoAdvanceNow).toBe(false);
    expect(res.notifications.some((n) => n.alertType === 'pre_harvest_dry_b4_s5' && n.sendLine)).toBe(true);
  });

  it('distinguishes exact completion due notice (<120m past) from 2-hour overdue reminder', () => {
    const startedAt = new Date('2026-11-29T08:00:00+07:00');

    const justDue = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (8 * 60 + 5) * 60000),
      batchId: 4,
      stage: soakStage,
      nextStage: sowStage,
      stageStartedAt: startedAt,
      stageExtendedHours: 0,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(justDue.notifications).toHaveLength(1);
    expect(justDue.notifications[0].alertType).toBe('stage_due_human_b4_s1_t8');
    expect(justDue.notifications[0].sendLine).toBe(true);

    const overdue = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (10 * 60 + 15) * 60000),
      batchId: 4,
      stage: soakStage,
      nextStage: sowStage,
      stageStartedAt: startedAt,
      stageExtendedHours: 0,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(overdue.notifications).toHaveLength(1);
    expect(overdue.notifications[0].alertType).toBe('human_reminder_b4_s1');
    expect(overdue.notifications[0].cooldownMinutes).toBe(120);
    expect(overdue.notifications[0].sendLine).toBe(true);
  });

  it('uses 30-min short lead when blackout is shortened to 12 hours', () => {
    const startedAt = new Date('2026-11-29T08:00:00+07:00');
    const almostShort = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (11 * 60 + 35) * 60000),
      batchId: 4,
      stage: blackoutStage,
      nextStage: uncoverStage,
      stageStartedAt: startedAt,
      stageExtendedHours: -60,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(almostShort.autoAdvanceNow).toBe(false);
    expect(almostShort.notifications).toHaveLength(1);
    expect(almostShort.notifications[0].alertType).toBe('stage_upcoming_b4_s3_t12');
    expect(almostShort.notifications[0].sendLine).toBe(true);

    const doneShort = evaluateStageScheduleNotifications({
      now: new Date(startedAt.getTime() + (12 * 60 + 1) * 60000),
      batchId: 4,
      stage: blackoutStage,
      nextStage: uncoverStage,
      stageStartedAt: startedAt,
      stageExtendedHours: -60,
      upcomingShortMinutes: 30,
      upcomingLongMinutes: 60,
    });
    expect(doneShort.autoAdvanceNow).toBe(true);
  });
});
