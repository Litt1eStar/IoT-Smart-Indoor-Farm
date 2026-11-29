import pg from 'pg';
import {
  BLACKOUT_STAGE_KEY,
  blackoutExtensionHours,
  SOAK_STAGE_KEY,
  soakExtensionHours,
} from './batchRules.js';
import { evaluateBinaryWaterStatus } from './agronomic.js';
import { config } from './config.js';
import { sendLineAlert } from './lineNotifier.js';
import type {
  ActuatorName,
  ActuatorSource,
  MoldRiskLevel,
  PlantStageConfig,
  SystemStateSnapshot,
} from './types.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10,
});

export interface LiveTelemetrySnapshot {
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
  waterPresent: boolean;
  uptimeS: number;
}

let liveTelemetry: LiveTelemetrySnapshot | null = null;

export function setLiveTelemetry(snapshot: LiveTelemetrySnapshot): void {
  liveTelemetry = snapshot;
}

export function getLiveTelemetry(): LiveTelemetrySnapshot | null {
  return liveTelemetry;
}

function mapStageRow(row: any): PlantStageConfig {
  return {
    stageOrder: Number(row.stage_order),
    stageKey: row.stage_key,
    nameTh: row.name_th,
    stageType: row.stage_type,
    durationHours: Number(row.duration_hours),
    lightHoursPerDay: Number(row.light_hours_per_day),
    lightOnHour: Number(row.light_on_hour),
    wateringPulsesPerDay: Number(row.watering_pulses_per_day),
    wateringHours: Array.isArray(row.watering_hours) ? row.watering_hours.map(Number) : [],
    wateringDurationMs: Number(row.watering_duration_ms),
    preHarvestDryHours: Number(row.pre_harvest_dry_hours),
    tempMinC: Number(row.temp_min_c),
    tempMaxC: Number(row.temp_max_c),
    rhMinPct: Number(row.rh_min_pct),
    rhMaxPct: Number(row.rh_max_pct),
    rhHysteresisPct: Number(row.rh_hysteresis_pct),
    periodicFanMinutesPerHour: Number(row.periodic_fan_minutes_per_hour),
  };
}

let schemaMigrated = false;

export async function ensureSystemState(): Promise<void> {
  if (!schemaMigrated) {
    await pool.query(`
      ALTER TABLE system_state
        ADD COLUMN IF NOT EXISTS line_target_id TEXT,
        ADD COLUMN IF NOT EXISTS line_last_sent_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS line_last_error TEXT
    `);
    await pool.query(`
      ALTER TABLE batches
        ADD COLUMN IF NOT EXISTS planned_blackout_hours NUMERIC(6,2)
    `);
    schemaMigrated = true;
  }
  await pool.query(
    `INSERT INTO system_state (shelf_id, tank_capacity_ml)
     VALUES ($1, $2)
     ON CONFLICT (shelf_id) DO NOTHING`,
    [config.shelfId, config.tankCapacityMl]
  );
}

export async function getLineState(): Promise<{
  savedTargetId: string | null;
  lastSentAt: string | null;
  lastError: string | null;
}> {
  await ensureSystemState();
  const res = await pool.query(
    `SELECT line_target_id, line_last_sent_at, line_last_error FROM system_state WHERE shelf_id = $1`,
    [config.shelfId]
  );
  const r = res.rows[0];
  return {
    savedTargetId: r?.line_target_id ? String(r.line_target_id) : null,
    lastSentAt: r?.line_last_sent_at ? new Date(r.line_last_sent_at).toISOString() : null,
    lastError: r?.line_last_error ? String(r.line_last_error) : null,
  };
}

export async function saveLineTargetId(targetId: string): Promise<void> {
  await ensureSystemState();
  await pool.query(
    `UPDATE system_state SET line_target_id = $2, line_last_error = NULL, updated_at = NOW() WHERE shelf_id = $1`,
    [config.shelfId, targetId]
  );
}

export async function recordLineDeliveryStatus(ok: boolean, errorMsg?: string | null): Promise<void> {
  await ensureSystemState();
  if (ok) {
    await pool.query(
      `UPDATE system_state SET line_last_sent_at = NOW(), line_last_error = NULL, updated_at = NOW() WHERE shelf_id = $1`,
      [config.shelfId]
    );
  } else {
    await pool.query(
      `UPDATE system_state SET line_last_error = $2, updated_at = NOW() WHERE shelf_id = $1`,
      [config.shelfId, errorMsg || 'LINE push failed']
    );
  }
}

export async function getActiveBatchAndStage(): Promise<{
  batch: any | null;
  stage: PlantStageConfig | null;
  allStages: PlantStageConfig[];
}> {
  const bRes = await pool.query(
    `SELECT * FROM batches WHERE shelf_id = $1 AND status = 'active' LIMIT 1`,
    [config.shelfId]
  );
  if (bRes.rows.length === 0) {
    return { batch: null, stage: null, allStages: [] };
  }
  const batch = bRes.rows[0];
  const sRes = await pool.query(
    `SELECT * FROM plant_stages WHERE profile_id = $1 ORDER BY stage_order ASC`,
    [batch.profile_id]
  );
  const allStages = sRes.rows.map(mapStageRow);
  const stage = allStages.find((s) => s.stageOrder === Number(batch.current_stage_order)) || null;
  return { batch, stage, allStages };
}

export async function getSystemState(): Promise<SystemStateSnapshot & {
  esp32Online: boolean;
  lastSeenAt: string | null;
  tankCapacityMl: number;
  waterUsedMl: number;
  highHumidityStreakMinutes: number;
}> {
  await ensureSystemState();
  const res = await pool.query(`SELECT * FROM system_state WHERE shelf_id = $1`, [config.shelfId]);
  const r = res.rows[0];
  return {
    esp32Online: Boolean(r.esp32_online),
    lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
    tankCapacityMl: Number(r.tank_capacity_ml),
    waterUsedMl: Number(r.water_used_ml),
    waterPresent: Boolean(r.water_present),
    pump1On: Boolean(r.pump1_on),
    pump2On: Boolean(r.pump2_on),
    fan1On: Boolean(r.fan1_on),
    fan2On: Boolean(r.fan2_on),
    lightOn: Boolean(r.light_on),
    manualOverrideUntil: r.manual_override_until ? new Date(r.manual_override_until) : null,
    highHumidityStreakMinutes: Number(r.high_humidity_streak_minutes || 0),
  };
}

export async function getOverviewData() {
  const [sys, active] = await Promise.all([getSystemState(), getActiveBatchAndStage()]);

  const [latestTelRes, alertsRes, lightHoursRes, lastWaterRes] = await Promise.all([
    pool.query(
      `SELECT * FROM sensor_telemetry WHERE shelf_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
      [config.shelfId]
    ),
    pool.query(
      `SELECT * FROM alerts WHERE shelf_id = $1 AND is_read = FALSE ORDER BY created_at DESC LIMIT 20`,
      [config.shelfId]
    ),
    pool.query(
      `SELECT COALESCE(COUNT(*) FILTER (WHERE state = TRUE), 0)::INT AS on_count,
              MAX(recorded_at) FILTER (WHERE state = TRUE) AS last_on_at
       FROM actuator_events
       WHERE shelf_id = $1 AND actuator = 'light' AND recorded_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok'`,
      [config.shelfId]
    ),
    active.batch
      ? pool.query(
          `SELECT recorded_at, actuator, duration_ms
           FROM actuator_events
           WHERE shelf_id = $1 AND batch_id = $2 AND actuator IN ('pump1', 'pump2') AND state = TRUE
           ORDER BY recorded_at DESC LIMIT 1`,
          [config.shelfId, Number(active.batch.id)]
        )
      : Promise.resolve({ rows: [] as any[] }),
  ]);

  const dbLatest = latestTelRes.rows[0] || null;
  const useLive =
    liveTelemetry !== null &&
    (!dbLatest || new Date(liveTelemetry.recordedAt).getTime() >= new Date(dbLatest.recorded_at).getTime());

  const waterPresent = useLive ? liveTelemetry!.waterPresent : sys.waterPresent;
  const water = evaluateBinaryWaterStatus(waterPresent);

  const telemetry = useLive
    ? {
        recordedAt: liveTelemetry!.recordedAt,
        t1: liveTelemetry!.t1,
        h1: liveTelemetry!.h1,
        dht1Ok: liveTelemetry!.dht1Ok,
        t2: liveTelemetry!.t2,
        h2: liveTelemetry!.h2,
        dht2Ok: liveTelemetry!.dht2Ok,
        tAvg: liveTelemetry!.tAvg,
        hAvg: liveTelemetry!.hAvg,
        vpdKpa: liveTelemetry!.vpdKpa,
        dewPointC: liveTelemetry!.dewPointC,
        moldRisk: liveTelemetry!.moldRisk,
        inOptimalRange: liveTelemetry!.inOptimalRange,
      }
    : dbLatest
    ? {
        recordedAt: dbLatest.recorded_at,
        t1: dbLatest.t1 !== null ? Number(dbLatest.t1) : null,
        h1: dbLatest.h1 !== null ? Number(dbLatest.h1) : null,
        dht1Ok: Boolean(dbLatest.dht1_ok),
        t2: dbLatest.t2 !== null ? Number(dbLatest.t2) : null,
        h2: dbLatest.h2 !== null ? Number(dbLatest.h2) : null,
        dht2Ok: Boolean(dbLatest.dht2_ok),
        tAvg: dbLatest.t_avg !== null ? Number(dbLatest.t_avg) : null,
        hAvg: dbLatest.h_avg !== null ? Number(dbLatest.h_avg) : null,
        vpdKpa: dbLatest.vpd_kpa !== null ? Number(dbLatest.vpd_kpa) : null,
        dewPointC: dbLatest.dew_point_c !== null ? Number(dbLatest.dew_point_c) : null,
        moldRisk: dbLatest.mold_risk,
        inOptimalRange: dbLatest.in_optimal_range,
      }
    : null;

  return {
    shelfId: config.shelfId,
    telemetry,
    water: {
      ...water,
      waterPresent,
      tankCapacityMl: sys.tankCapacityMl,
      waterUsedMl: sys.waterUsedMl,
    },
    actuators: {
      esp32Online: sys.esp32Online,
      lastSeenAt: useLive ? liveTelemetry!.recordedAt : sys.lastSeenAt,
      pump1: sys.pump1On,
      pump2: sys.pump2On,
      fan1: sys.fan1On,
      fan2: sys.fan2On,
      light: sys.lightOn,
      manualOverrideUntil: sys.manualOverrideUntil ? sys.manualOverrideUntil.toISOString() : null,
    },
    activeBatch: active.batch
      ? {
          id: Number(active.batch.id),
          batchNumber: Number(active.batch.batch_number),
          profileId: active.batch.profile_id,
          status: active.batch.status,
          currentStageOrder: Number(active.batch.current_stage_order),
          stageStartedAt: active.batch.stage_started_at,
          stageExtendedHours: Number(active.batch.stage_extended_hours),
          plannedBlackoutHours:
            active.batch.planned_blackout_hours !== null &&
            active.batch.planned_blackout_hours !== undefined
              ? Number(active.batch.planned_blackout_hours)
              : null,
          seedWeightG: Number(active.batch.seed_weight_g),
          startedAt: active.batch.started_at,
          currentStage: active.stage,
          allStages: active.allStages,
        }
      : null,
    todayStats: {
      lightOnEventsToday: Number(lightHoursRes.rows[0]?.on_count || 0),
      lastWateredAt: lastWaterRes.rows[0]?.recorded_at || null,
    },
    unreadAlerts: alertsRes.rows,
  };
}

export async function recordTelemetry(params: {
  batchId: number | null;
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
  waterPresent: boolean;
  inOptimalRange: boolean | null;
  highHumidityStreakMinutes: number;
  uptimeS: number;
  hasSensorError: boolean;
}): Promise<void> {
  await pool.query(
    `INSERT INTO sensor_telemetry (
      shelf_id, batch_id, t1, h1, dht1_ok, t2, h2, dht2_ok,
      t_avg, h_avg, vpd_kpa, dew_point_c, mold_risk, water_present, in_optimal_range
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      config.shelfId,
      params.batchId,
      params.t1,
      params.h1,
      params.dht1Ok,
      params.t2,
      params.h2,
      params.dht2Ok,
      params.tAvg,
      params.hAvg,
      params.vpdKpa,
      params.dewPointC,
      params.moldRisk,
      params.waterPresent,
      params.inOptimalRange,
    ]
  );

  await pool.query(
    `UPDATE system_state
     SET esp32_online = TRUE,
         last_seen_at = NOW(),
         esp32_uptime_s = $2,
         water_present = $3,
         high_humidity_streak_minutes = $4,
         sensor_error_count = sensor_error_count + $5,
         updated_at = NOW()
     WHERE shelf_id = $1`,
    [
      config.shelfId,
      params.uptimeS,
      params.waterPresent,
      params.highHumidityStreakMinutes,
      params.hasSensorError ? 1 : 0,
    ]
  );
}

export async function recordActuatorEvent(params: {
  batchId: number | null;
  actuator: ActuatorName;
  state: boolean;
  durationMs: number | null;
  source: ActuatorSource;
  reason?: string;
}): Promise<void> {
  await pool.query(
    `INSERT INTO actuator_events (shelf_id, batch_id, actuator, state, duration_ms, source, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      config.shelfId,
      params.batchId,
      params.actuator,
      params.state,
      params.durationMs,
      params.source,
      params.reason || null,
    ]
  );
}

export async function updateSystemActuators(params: {
  pump1: boolean;
  pump2: boolean;
  fan1: boolean;
  fan2: boolean;
  light: boolean;
  waterPresent: boolean;
}): Promise<void> {
  await pool.query(
    `UPDATE system_state
     SET pump1_on = $2, pump2_on = $3, fan1_on = $4, fan2_on = $5, light_on = $6,
         water_present = $7, esp32_online = TRUE, last_seen_at = NOW(), updated_at = NOW()
     WHERE shelf_id = $1`,
    [
      config.shelfId,
      params.pump1,
      params.pump2,
      params.fan1,
      params.fan2,
      params.light,
      params.waterPresent,
    ]
  );
}

export async function setManualOverride(until: Date | null): Promise<void> {
  await pool.query(
    `UPDATE system_state SET manual_override_until = $2, updated_at = NOW() WHERE shelf_id = $1`,
    [config.shelfId, until]
  );
}

export async function addWaterUsage(ml: number): Promise<void> {
  if (ml <= 0) return;
  await pool.query(
    `UPDATE system_state SET water_used_ml = LEAST(tank_capacity_ml, water_used_ml + $2), updated_at = NOW() WHERE shelf_id = $1`,
    [config.shelfId, ml]
  );
}

export async function refillWaterTank(): Promise<void> {
  const active = await getActiveBatchAndStage();
  await pool.query(
    `UPDATE system_state SET water_used_ml = 0, last_refill_at = NOW(), updated_at = NOW() WHERE shelf_id = $1`,
    [config.shelfId]
  );
  if (active.batch) {
    await pool.query(
      `INSERT INTO batch_notes (batch_id, category, note) VALUES ($1, 'water_refill', 'เติมน้ำเต็มถัง')`,
      [active.batch.id]
    );
  }
}

export async function setEsp32Status(online: boolean): Promise<void> {
  await ensureSystemState();
  await pool.query(
    `UPDATE system_state
     SET esp32_online = $2,
         last_seen_at = CASE WHEN $2 THEN NOW() ELSE last_seen_at END,
         disconnect_count = disconnect_count + CASE WHEN $2 = FALSE THEN 1 ELSE 0 END,
         updated_at = NOW()
     WHERE shelf_id = $1`,
    [config.shelfId, online]
  );
}

export async function createAlertWithDedup(params: {
  batchId: number | null;
  alertType: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  cooldownMinutes?: number;
  sendLine?: boolean;
}): Promise<any | null> {
  const cooldown = params.cooldownMinutes ?? 30;
  const recent = await pool.query(
    `SELECT id FROM alerts
     WHERE shelf_id = $1 AND alert_type = $2
       AND created_at >= NOW() - ($3 * INTERVAL '1 minute')
     LIMIT 1`,
    [config.shelfId, params.alertType, cooldown]
  );
  if (recent.rows.length > 0) return null;

  let lineSent = false;
  if (params.sendLine) {
    lineSent = await sendLineAlert(params.title, params.message);
  }

  const ins = await pool.query(
    `INSERT INTO alerts (shelf_id, batch_id, alert_type, severity, title, message, line_sent)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      config.shelfId,
      params.batchId,
      params.alertType,
      params.severity,
      params.title,
      params.message,
      lineSent,
    ]
  );
  return ins.rows[0];
}

export async function getTelemetrySeries(range: '24h' | 'batch', batchId?: number) {
  let startTime: Date;
  let endTime: Date = new Date();
  let targetBatchId = batchId;

  if (range === 'batch') {
    if (!targetBatchId) {
      const active = await getActiveBatchAndStage();
      targetBatchId = active.batch ? Number(active.batch.id) : undefined;
    }
    if (targetBatchId) {
      const bRes = await pool.query(`SELECT started_at, ended_at FROM batches WHERE id = $1`, [
        targetBatchId,
      ]);
      if (bRes.rows.length > 0) {
        startTime = new Date(bRes.rows[0].started_at);
        endTime = bRes.rows[0].ended_at ? new Date(bRes.rows[0].ended_at) : new Date();
      } else {
        startTime = new Date(Date.now() - 24 * 3600 * 1000);
      }
    } else {
      startTime = new Date(Date.now() - 24 * 3600 * 1000);
    }
  } else {
    startTime = new Date(Date.now() - 24 * 3600 * 1000);
  }

  const bucketInterval = range === 'batch' ? '1 hour' : '15 minutes';
  const seriesRes = await pool.query(
    `SELECT
        time_bucket_gapfill($1::interval, recorded_at, $2::timestamptz, $3::timestamptz) AS bucket,
        locf(AVG(t_avg)::numeric(5,2)) AS t_avg,
        locf(AVG(h_avg)::numeric(5,2)) AS h_avg,
        locf(AVG(vpd_kpa)::numeric(5,3)) AS vpd_avg,
        locf(AVG(dew_point_c)::numeric(5,2)) AS dew_point_avg,
        COUNT(*)::INT AS sample_count,
        COUNT(*) FILTER (WHERE in_optimal_range IS TRUE)::INT AS in_range_count
     FROM sensor_telemetry
     WHERE shelf_id = $4
       AND recorded_at >= $2::timestamptz
       AND recorded_at <= $3::timestamptz
       AND ($5::int IS NULL OR batch_id = $5::int)
     GROUP BY bucket
     ORDER BY bucket ASC`,
    [bucketInterval, startTime.toISOString(), endTime.toISOString(), config.shelfId, targetBatchId ?? null]
  );

  const notesRes = targetBatchId
    ? await pool.query(`SELECT * FROM batch_notes WHERE batch_id = $1 ORDER BY created_at ASC`, [
        targetBatchId,
      ])
    : { rows: [] };

  let totalSamples = 0;
  let totalInRange = 0;
  const points = seriesRes.rows.map((r) => {
    totalSamples += Number(r.sample_count || 0);
    totalInRange += Number(r.in_range_count || 0);
    return {
      bucket: r.bucket,
      tAvg: r.t_avg !== null ? Number(r.t_avg) : null,
      hAvg: r.h_avg !== null ? Number(r.h_avg) : null,
      vpdAvg: r.vpd_avg !== null ? Number(r.vpd_avg) : null,
      dewPointAvg: r.dew_point_avg !== null ? Number(r.dew_point_avg) : null,
    };
  });

  const percentTimeInRange =
    totalSamples > 0 ? Math.round((totalInRange / totalSamples) * 1000) / 10 : null;

  return {
    range,
    batchId: targetBatchId ?? null,
    percentTimeInRange,
    points,
    notes: notesRes.rows,
  };
}

export async function getBatchesWithStats() {
  const res = await pool.query(
    `SELECT
        b.*,
        p.name_th AS profile_name_th,
        ROUND(AVG(th.t_avg), 2) AS avg_temp_c,
        ROUND(AVG(th.h_avg), 2) AS avg_rh_pct,
        CASE WHEN COALESCE(SUM(th.sample_count), 0) > 0
             THEN ROUND(100.0 * SUM(th.in_range_count) / SUM(th.sample_count), 1)
             ELSE NULL END AS percent_time_in_range,
        COALESCE((
          SELECT COUNT(*) FROM actuator_events ae
          WHERE ae.batch_id = b.id AND ae.actuator IN ('pump1', 'pump2') AND ae.state = TRUE
        ), 0)::INT AS watering_pulses
     FROM batches b
     JOIN plant_profiles p ON p.id = b.profile_id
     LEFT JOIN telemetry_hourly th ON th.batch_id = b.id
     WHERE b.shelf_id = $1
     GROUP BY b.id, p.name_th
     ORDER BY b.batch_number DESC`,
    [config.shelfId]
  );

  const logsRes = await pool.query(
    `SELECT * FROM batch_stage_logs ORDER BY occurred_at ASC`
  );
  const notesRes = await pool.query(
    `SELECT * FROM batch_notes ORDER BY created_at ASC`
  );

  return res.rows.map((b) => ({
    ...b,
    id: Number(b.id),
    batch_number: Number(b.batch_number),
    seed_weight_g: Number(b.seed_weight_g),
    yield_kg: b.yield_kg !== null ? Number(b.yield_kg) : null,
    yield_ratio: b.yield_ratio !== null ? Number(b.yield_ratio) : null,
    avg_temp_c: b.avg_temp_c !== null ? Number(b.avg_temp_c) : null,
    avg_rh_pct: b.avg_rh_pct !== null ? Number(b.avg_rh_pct) : null,
    percent_time_in_range: b.percent_time_in_range !== null ? Number(b.percent_time_in_range) : null,
    stageLogs: logsRes.rows.filter((l) => Number(l.batch_id) === Number(b.id)),
    notes: notesRes.rows.filter((n) => Number(n.batch_id) === Number(b.id)),
  }));
}

export async function getHealthStats() {
  const sys = await pool.query(`SELECT * FROM system_state WHERE shelf_id = $1`, [config.shelfId]);
  const tel = await pool.query(
    `SELECT t1, h1, t2, h2, dht1_ok, dht2_ok, recorded_at
     FROM sensor_telemetry WHERE shelf_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
    [config.shelfId]
  );
  const run = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE actuator IN ('pump1','pump2') AND state = TRUE)::INT AS pump_pulses,
       COALESCE(SUM(duration_ms) FILTER (WHERE actuator IN ('pump1','pump2') AND state = TRUE), 0)::BIGINT AS total_pump_ms,
       COUNT(*) FILTER (WHERE actuator = 'light' AND state = TRUE)::INT AS light_on_events
     FROM actuator_events WHERE shelf_id = $1`,
    [config.shelfId]
  );

  const s = sys.rows[0];
  const latest = tel.rows[0];
  const r = run.rows[0];

  const deltaT =
    latest && latest.t1 !== null && latest.t2 !== null
      ? Math.round(Math.abs(Number(latest.t1) - Number(latest.t2)) * 100) / 100
      : null;
  const deltaH =
    latest && latest.h1 !== null && latest.h2 !== null
      ? Math.round(Math.abs(Number(latest.h1) - Number(latest.h2)) * 100) / 100
      : null;

  const effectiveTarget = config.lineTargetUserId || (s.line_target_id ? String(s.line_target_id) : '');
  const lineTargetMasked =
    effectiveTarget.length <= 8
      ? effectiveTarget || null
      : `${effectiveTarget.slice(0, 5)}…${effectiveTarget.slice(-4)}`;

  return {
    esp32Online: Boolean(s.esp32_online),
    lastSeenAt: s.last_seen_at,
    esp32UptimeS: Number(s.esp32_uptime_s),
    disconnectCount: Number(s.disconnect_count),
    sensorErrorCount: Number(s.sensor_error_count),
    dhtDeltaT: deltaT,
    dhtDeltaH: deltaH,
    totalPumpMinutes: Math.round((Number(r.total_pump_ms) / 60000) * 10) / 10,
    totalPumpPulses: Number(r.pump_pulses),
    lightOnEvents: Number(r.light_on_events),
    lineConfigured: Boolean(config.lineChannelAccessToken && effectiveTarget),
    lineHasToken: Boolean(config.lineChannelAccessToken),
    lineTargetMasked,
    lineUpcomingMinutes: config.lineUpcomingMinutes,
    lineLastSentAt: s.line_last_sent_at ? new Date(s.line_last_sent_at).toISOString() : null,
    lineLastError: s.line_last_error ? String(s.line_last_error) : null,
  };
}

export async function createBatch(
  profileId: string,
  seedWeightG: number,
  soakHours?: number,
  blackoutHours?: number
) {
  const numRes = await pool.query(
    `SELECT COALESCE(MAX(batch_number), 0) + 1 AS next_num FROM batches WHERE shelf_id = $1`,
    [config.shelfId]
  );
  const nextNum = Number(numRes.rows[0].next_num);

  // a chosen soak length lengthens stage 1 through stage_extended_hours
  let extendedHours = 0;
  if (soakHours !== undefined) {
    const s1 = await pool.query(
      `SELECT stage_key, duration_hours FROM plant_stages WHERE profile_id = $1 AND stage_order = 1`,
      [profileId]
    );
    if (s1.rows[0]?.stage_key === SOAK_STAGE_KEY) {
      extendedHours = soakExtensionHours(soakHours, Number(s1.rows[0].duration_hours));
    }
  }

  const ins = await pool.query(
    `INSERT INTO batches (shelf_id, profile_id, batch_number, status, current_stage_order, seed_weight_g, stage_extended_hours, planned_blackout_hours)
     VALUES ($1, $2, $3, 'active', 1, $4, $5, $6)
     RETURNING *`,
    [config.shelfId, profileId, nextNum, seedWeightG, extendedHours, blackoutHours ?? null]
  );
  const batch = ins.rows[0];
  const parts = [`เริ่มรอบ #${nextNum} เมล็ดแห้ง ${seedWeightG} กรัม`];
  if (soakHours !== undefined) parts.push(`แช่เมล็ด ${soakHours} ชั่วโมง`);
  if (blackoutHours !== undefined) parts.push(`บ่มมืด ${blackoutHours} ชั่วโมง`);
  await pool.query(
    `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details)
     VALUES ($1, 1, 'started', 'user', $2)`,
    [batch.id, parts.join(' ')]
  );
  return batch;
}

/**
 * Change how long the active batch soaks. Only while the batch is still in the
 * soak stage; returns null when there is no active batch, or 'not_soaking'.
 */
export async function setSoakHours(batchId: number, soakHours: number) {
  const res = await pool.query(
    `SELECT b.id, b.current_stage_order, s.stage_key, s.duration_hours
     FROM batches b
     JOIN plant_stages s ON s.profile_id = b.profile_id AND s.stage_order = b.current_stage_order
     WHERE b.id = $1 AND b.status = 'active'`,
    [batchId]
  );
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  if (row.stage_key !== SOAK_STAGE_KEY) return 'not_soaking' as const;

  const extendedHours = soakExtensionHours(soakHours, Number(row.duration_hours));
  // a new length re-arms the overdue reminder for the new end time; logged as an
  // 'extended' action, the one batch_stage_logs already allows for a stage-length change
  const upd = await pool.query(
    `UPDATE batches SET stage_extended_hours = $2, last_reminder_sent_at = NULL
     WHERE id = $1 AND status = 'active' RETURNING *`,
    [batchId, extendedHours]
  );
  await pool.query(
    `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details)
     VALUES ($1, $2, 'extended', 'user', $3)`,
    [batchId, Number(row.current_stage_order), `ตั้งเวลาแช่เมล็ด ${soakHours} ชั่วโมง`]
  );
  return upd.rows[0];
}

/**
 * Sets the Blackout stage duration (8-72 h). Allowed before or during Blackout.
 */
export async function setBlackoutHours(batchId: number, blackoutHours: number) {
  const res = await pool.query(
    `SELECT b.id, b.batch_number, b.current_stage_order, s.stage_order AS blackout_order, s.duration_hours AS blackout_duration
     FROM batches b
     JOIN plant_stages s ON s.profile_id = b.profile_id AND s.stage_key = $2
     WHERE b.id = $1 AND b.status = 'active'`,
    [batchId, BLACKOUT_STAGE_KEY]
  );
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  const curOrder = Number(row.current_stage_order);
  const blackoutOrder = Number(row.blackout_order);
  if (curOrder > blackoutOrder) return 'past_blackout' as const;

  let upd;
  if (curOrder === blackoutOrder) {
    const ext = blackoutExtensionHours(blackoutHours, Number(row.blackout_duration));
    upd = await pool.query(
      `UPDATE batches SET planned_blackout_hours = $2, stage_extended_hours = $3, last_reminder_sent_at = NULL
       WHERE id = $1 AND status = 'active' RETURNING *`,
      [batchId, blackoutHours, ext]
    );
  } else {
    upd = await pool.query(
      `UPDATE batches SET planned_blackout_hours = $2
       WHERE id = $1 AND status = 'active' RETURNING *`,
      [batchId, blackoutHours]
    );
  }

  await pool.query(
    `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details)
     VALUES ($1, $2, 'extended', 'user', $3)`,
    [batchId, curOrder, `ตั้งเวลาบ่มมืด ${blackoutHours} ชั่วโมง`]
  );
  return upd.rows[0];
}

export async function advanceBatchStage(
  batchId: number,
  action: 'confirmed' | 'auto_completed',
  actor: 'user' | 'system'
) {
  const bRes = await pool.query(`SELECT * FROM batches WHERE id = $1 AND status = 'active'`, [
    batchId,
  ]);
  if (bRes.rows.length === 0) return null;
  const batch = bRes.rows[0];
  const curOrder = Number(batch.current_stage_order);

  await pool.query(
    `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor)
     VALUES ($1, $2, $3, $4)`,
    [batchId, curOrder, action, actor]
  );

  const nextOrder = curOrder + 1;
  const stageCheck = await pool.query(
    `SELECT stage_order, stage_key, duration_hours FROM plant_stages WHERE profile_id = $1 AND stage_order = $2`,
    [batch.profile_id, nextOrder]
  );
  if (stageCheck.rows.length === 0) return batch;

  const nextStage = stageCheck.rows[0];
  const nextExtended =
    nextStage.stage_key === BLACKOUT_STAGE_KEY &&
    batch.planned_blackout_hours !== null &&
    batch.planned_blackout_hours !== undefined
      ? blackoutExtensionHours(Number(batch.planned_blackout_hours), Number(nextStage.duration_hours))
      : 0;

  const upd = await pool.query(
    `UPDATE batches
     SET current_stage_order = $2, stage_started_at = NOW(), stage_extended_hours = $3, last_reminder_sent_at = NULL
     WHERE id = $1
     RETURNING *`,
    [batchId, nextOrder, nextExtended]
  );
  await pool.query(
    `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor)
     VALUES ($1, $2, 'started', $3)`,
    [batchId, nextOrder, actor]
  );
  return upd.rows[0];
}
