export type MoldRiskLevel = 'low' | 'medium' | 'high';
export type WaterStatus = 'ok' | 'nearly_empty' | 'empty';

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
  instructions_th?: string;
}

export interface PlantProfile {
  id: string;
  name_th: string;
  name_en: string;
  recommended_seed_g_min: number;
  recommended_seed_g_max: number;
  expected_yield_ratio_min: number;
  expected_yield_ratio_max: number;
  total_days_min: number;
  total_days_max: number;
  stages: Array<{
    stage_order: number;
    stage_key: string;
    name_th: string;
    stage_type: 'human' | 'auto';
    duration_hours: number;
    instructions_th: string;
  }>;
}

export interface AlertItem {
  id: number;
  alert_type: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface OverviewResponse {
  shelfId: string;
  telemetry: {
    recordedAt: string;
    t1: number | null;
    h1: number | null;
    dht1Ok: boolean;
    t2: number | null;
    h2: number | null;
    dht2Ok: boolean;
    tAvg: number | null;
    hAvg: number | null;
    vpdKpa: number | null;
    dewPointC: number | null;
    moldRisk: MoldRiskLevel;
    inOptimalRange: boolean | null;
  } | null;
  water: {
    remainingPercent: number;
    status: WaterStatus;
    waterPresent: boolean;
    tankCapacityMl: number;
    waterUsedMl: number;
  };
  actuators: {
    esp32Online: boolean;
    lastSeenAt: string | null;
    pump1: boolean;
    pump2: boolean;
    fan1: boolean;
    fan2: boolean;
    light: boolean;
    manualOverrideUntil: string | null;
  };
  activeBatch: {
    id: number;
    batchNumber: number;
    profileId: string;
    status: 'active' | 'completed' | 'cancelled';
    currentStageOrder: number;
    stageStartedAt: string;
    stageExtendedHours: number;
    plannedBlackoutHours?: number | null;
    seedWeightG: number;
    startedAt: string;
    currentStage: PlantStageConfig | null;
    allStages: PlantStageConfig[];
  } | null;
  todayStats: {
    lightOnEventsToday: number;
    lastWateredAt: string | null;
  };
  unreadAlerts: AlertItem[];
}

/** Stage 1 soak length a person may choose, in hours (the backend enforces the same range). */
export const SOAK_STAGE_KEY = 'soak';
export const SOAK_MIN_HOURS = 8;
export const SOAK_MAX_HOURS = 24;

/** Stage 3 blackout length a person may choose, in hours (8 to 72 h). */
export const BLACKOUT_STAGE_KEY = 'blackout';
export const BLACKOUT_MIN_HOURS = 8;
export const BLACKOUT_MAX_HOURS = 72;
export const BLACKOUT_DEFAULT_HOURS = 72;

/** About five minutes of the 2 s stream. */
export const TRACE_MAX_POINTS = 150;

/** One live sample kept in browser memory for the strip-chart traces (never persisted). */
export interface TracePoint {
  at: number;
  tAvg: number | null;
  hAvg: number | null;
  vpdKpa: number | null;
}

export interface TelemetryPoint {
  bucket: string;
  tAvg: number | null;
  hAvg: number | null;
  vpdAvg: number | null;
  dewPointAvg: number | null;
}

export interface BatchNote {
  id: number;
  batch_id: number;
  category: 'observation' | 'water_refill' | 'anomaly' | 'system';
  note: string;
  created_at: string;
}

export interface TelemetrySeriesResponse {
  range: '24h' | 'batch';
  batchId: number | null;
  percentTimeInRange: number | null;
  points: TelemetryPoint[];
  notes: BatchNote[];
}

export interface BatchStageLog {
  id: number;
  batch_id: number;
  stage_order: number;
  action: string;
  actor: string;
  details: string | null;
  occurred_at: string;
}

export interface BatchSummary {
  id: number;
  batch_number: number;
  profile_id: string;
  profile_name_th: string;
  status: 'active' | 'completed' | 'cancelled';
  current_stage_order: number;
  seed_weight_g: number;
  yield_kg: number | null;
  yield_ratio: number | null;
  cancel_reason: string | null;
  harvest_notes: string | null;
  started_at: string;
  ended_at: string | null;
  avg_temp_c: number | null;
  avg_rh_pct: number | null;
  percent_time_in_range: number | null;
  watering_pulses: number;
  stageLogs: BatchStageLog[];
  notes: BatchNote[];
}

export interface HealthStats {
  esp32Online: boolean;
  lastSeenAt: string | null;
  esp32UptimeS: number;
  disconnectCount: number;
  sensorErrorCount: number;
  dhtDeltaT: number | null;
  dhtDeltaH: number | null;
  totalPumpMinutes: number;
  totalPumpPulses: number;
  lightOnEvents: number;
  lineConfigured: boolean;
  lineHasToken: boolean;
  lineTargetMasked: string | null;
  lineUpcomingMinutes: number;
  lineLastSentAt: string | null;
  lineLastError: string | null;
}

export interface ActuatorCommandRequest {
  pump1?: boolean;
  pump2?: boolean;
  fan1?: boolean;
  fan2?: boolean;
  light?: boolean;
  duration_ms?: number;
  forceOverride?: boolean;
}

export interface ActuatorConflictError {
  conflict: true;
  waterEmpty?: boolean;
  warning: string;
}
