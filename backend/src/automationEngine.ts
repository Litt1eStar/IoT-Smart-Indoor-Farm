import type {
  ActuatorCommandPayload,
  AutomationTickDecision,
  AutomationTickInput,
  PlantStageConfig,
} from './types.js';

function getLocalHourMinute(date: Date): { hour: number; minute: number; dateKey: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const dateKey = `${map.year}-${map.month}-${map.day}`;
  return { hour, minute, dateKey };
}

/**
 * Checks whether a manual actuator command conflicts with the active growth stage.
 * Returns a Thai warning message if conflicting, or null if safe/consistent.
 */
export function evaluateStageConflict(
  stage: PlantStageConfig | null,
  cmd: ActuatorCommandPayload
): string | null {
  if (!stage) return null;

  if (cmd.light === true && stage.lightHoursPerDay <= 0) {
    return `ระยะ "${stage.nameTh}" ต้องปิดไฟสนิท (Blackout) การเปิดไฟอาจทำให้ต้นยืดไม่สม่ำเสมอหรือคายน้ำเร็วเกินไป`;
  }

  if ((cmd.pump1 === true || cmd.pump2 === true) && stage.wateringPulsesPerDay <= 0) {
    return `ระยะ "${stage.nameTh}" งดรดน้ำจากด้านล่างเพื่อป้องกันเมล็ดเน่าและเชื้อรา`;
  }

  return null;
}

/**
 * Evaluates one automation control tick for lights, fans (with RH hysteresis),
 * periodic air exchange, pre-harvest 12h watering lockout, and dry-tank safety.
 */
export function evaluateAutomationTick(input: AutomationTickInput): AutomationTickDecision {
  const { now, stage, stageStartedAt, stageExtendedHours, tAvg, hAvg, moldRisk, state } = input;
  const reasons: string[] = [];

  const emergencyStopPumps = !state.waterPresent && (state.pump1On || state.pump2On);
  if (emergencyStopPumps) {
    reasons.push('Safety cutoff: water tank empty while pump running');
  }

  // Update hysteresis latch even during manual override so state stays accurate
  let nextFanHysteresisLatched = input.fanHysteresisLatched;
  if (hAvg !== null) {
    if (hAvg >= stage.rhMaxPct + stage.rhHysteresisPct) {
      nextFanHysteresisLatched = true;
    } else if (hAvg <= stage.rhMaxPct - stage.rhHysteresisPct) {
      nextFanHysteresisLatched = false;
    }
  }

  const inManualOverride =
    state.manualOverrideUntil !== null && now.getTime() < state.manualOverrideUntil.getTime();

  if (inManualOverride) {
    return {
      suppressedByOverride: true,
      emergencyStopPumps,
      desiredLightOn: state.lightOn,
      desiredFanOn: state.fan1On || state.fan2On,
      nextFanHysteresisLatched,
      shouldWater: false,
      wateringDurationMs: 0,
      wateringSlotKey: null,
      reasons,
    };
  }

  const { hour, minute, dateKey } = getLocalHourMinute(now);

  // 1. Photoperiod light schedule
  let desiredLightOn = false;
  if (stage.lightHoursPerDay > 0) {
    const endHour = (stage.lightOnHour + Math.round(stage.lightHoursPerDay)) % 24;
    if (stage.lightOnHour < endHour) {
      desiredLightOn = hour >= stage.lightOnHour && hour < endHour;
    } else {
      desiredLightOn = hour >= stage.lightOnHour || hour < endHour;
    }
  }

  // 2. Fan control: RH hysteresis + Temp ceiling + High Mold Risk + Periodic air exchange
  const periodicAirExchange =
    stage.periodicFanMinutesPerHour > 0 && minute < stage.periodicFanMinutesPerHour;
  const tempTooHigh = tAvg !== null && tAvg > stage.tempMaxC;
  const desiredFanOn =
    nextFanHysteresisLatched || tempTooHigh || moldRisk === 'high' || periodicAirExchange;

  if (nextFanHysteresisLatched) reasons.push('RH hysteresis active');
  if (tempTooHigh) reasons.push('Temperature above stage max');
  if (moldRisk === 'high') reasons.push('High mold risk ventilation');
  if (periodicAirExchange) reasons.push('Periodic hourly air exchange');

  // 3. Bottom-watering schedule with 12-hour pre-harvest dry lockout
  let shouldWater = false;
  let wateringDurationMs = 0;
  let wateringSlotKey: string | null = null;

  if (
    state.waterPresent &&
    stage.wateringPulsesPerDay > 0 &&
    stage.wateringDurationMs > 0 &&
    stage.wateringHours.includes(hour) &&
    minute < 5
  ) {
    const totalStageHours = stage.durationHours + stageExtendedHours;
    const elapsedHours = (now.getTime() - stageStartedAt.getTime()) / 3600000;
    const remainingHours = totalStageHours - elapsedHours;

    const inPreHarvestLockout =
      stage.preHarvestDryHours > 0 && totalStageHours > 0 && remainingHours <= stage.preHarvestDryHours;

    const slotKey = `${dateKey}-${hour}`;
    if (!inPreHarvestLockout && input.lastWateredSlotKey !== slotKey) {
      shouldWater = true;
      wateringDurationMs = Math.min(stage.wateringDurationMs, 30000);
      wateringSlotKey = slotKey;
      reasons.push(`Scheduled bottom-watering (${wateringDurationMs}ms)`);
    } else if (inPreHarvestLockout) {
      reasons.push('Skipped watering: 12h pre-harvest dry lockout');
    }
  }

  return {
    suppressedByOverride: false,
    emergencyStopPumps,
    desiredLightOn,
    desiredFanOn,
    nextFanHysteresisLatched,
    shouldWater,
    wateringDurationMs,
    wateringSlotKey,
    reasons,
  };
}
