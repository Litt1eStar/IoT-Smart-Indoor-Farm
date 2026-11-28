export type MoldRiskLevel = 'low' | 'medium' | 'high';
export type WaterStatus = 'ok' | 'nearly_empty' | 'empty';
export type ActuatorName = 'pump1' | 'pump2' | 'fan1' | 'fan2' | 'light';
export type ActuatorSource = 'auto' | 'manual' | 'safety' | 'offline_fallback';

export interface PlantStageConfig {
  stageOrder: number;
  stageKey: string;
  nameTh: string;
  stageType: 'human' | 'auto';
  durationHours: number;
  lightHoursPerDay: number;
  lightOnHour: number;
  wateringPulsesPerDay: number;
  wateringHours: number[];
  wateringDurationMs: number;
  preHarvestDryHours: number;
  tempMinC: number;
  tempMaxC: number;
  rhMinPct: number;
  rhMaxPct: number;
  rhHysteresisPct: number;
  periodicFanMinutesPerHour: number;
}

export interface SystemStateSnapshot {
  waterPresent: boolean;
  pump1On: boolean;
  pump2On: boolean;
  fan1On: boolean;
  fan2On: boolean;
  lightOn: boolean;
  manualOverrideUntil: Date | null;
}

export interface DualDhtMergeResult {
  tAvg: number | null;
  hAvg: number | null;
  divergenceAlert: boolean;
  degradedSensor: 'dht1' | 'dht2' | 'both' | null;
}

export interface WaterEstimateResult {
  remainingPercent: number;
  status: WaterStatus;
}

export interface AutomationTickInput {
  now: Date;
  stage: PlantStageConfig;
  stageStartedAt: Date;
  stageExtendedHours: number;
  tAvg: number | null;
  hAvg: number | null;
  moldRisk: MoldRiskLevel;
  state: SystemStateSnapshot;
  fanHysteresisLatched: boolean;
  lastWateredSlotKey: string | null;
}

export interface AutomationTickDecision {
  suppressedByOverride: boolean;
  emergencyStopPumps: boolean;
  desiredLightOn: boolean;
  desiredFanOn: boolean;
  nextFanHysteresisLatched: boolean;
  shouldWater: boolean;
  wateringDurationMs: number;
  wateringSlotKey: string | null;
  reasons: string[];
}

export interface ActuatorCommandPayload {
  pump1?: boolean;
  pump2?: boolean;
  fan1?: boolean;
  fan2?: boolean;
  light?: boolean;
  duration_ms?: number;
  source?: ActuatorSource;
  forceOverride?: boolean;
}

export interface IncomingTelemetryPayload {
  t1: number | null;
  h1: number | null;
  dht1_ok: boolean;
  t2: number | null;
  h2: number | null;
  dht2_ok: boolean;
  t_avg: number | null;
  h_avg: number | null;
  water_present: boolean;
  uptime_s: number;
}

export interface IncomingStatePayload {
  pump1: boolean;
  pump2: boolean;
  fan1: boolean;
  fan2: boolean;
  light: boolean;
  water_present: boolean;
  source: ActuatorSource | 'boot';
}
