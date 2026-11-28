import mqtt, { type MqttClient } from 'mqtt';
import {
  calculateDewPointC,
  calculateVpdKpa,
  estimateWaterRemainingPercent,
  evaluateMoldRisk,
  mergeDualDht,
  shouldPersistTelemetry,
  updateHighHumidityStreakMinutes,
} from './agronomic.js';
import { evaluateAutomationTick } from './automationEngine.js';
import { config } from './config.js';
import {
  addWaterUsage,
  createAlertWithDedup,
  getActiveBatchAndStage,
  getSystemState,
  recordActuatorEvent,
  recordTelemetry,
  setEsp32Status,
  setLiveTelemetry,
  updateSystemActuators,
} from './db.js';
import { broadcastWs } from './routes/ws.js';
import type {
  ActuatorCommandPayload,
  ActuatorName,
  IncomingStatePayload,
  IncomingTelemetryPayload,
  PlantStageConfig,
} from './types.js';

let client: MqttClient | null = null;
let fanHysteresisLatched = false;
let lastWateredSlotKey: string | null = null;
let lastDbPersistAtMs: number | null = null;
let lastSampleAtMs: number | null = null;
let liveStreakMinutes: number | null = null;
let prevWaterPresent: boolean | null = null;
let prevMoldRisk: string | null = null;
let prevDegraded: string | null = null;

const TOPIC_TELEMETRY = `farm/${config.shelfId}/telemetry`;
const TOPIC_ACTUATORS = `farm/${config.shelfId}/actuators`;
const TOPIC_CONFIG = `farm/${config.shelfId}/config`;
const TOPIC_STATUS = `farm/${config.shelfId}/status`;
const TOPIC_STATE = `farm/${config.shelfId}/state`;

export function publishActuatorCommand(cmd: ActuatorCommandPayload): void {
  if (!client || !client.connected) return;
  client.publish(TOPIC_ACTUATORS, JSON.stringify(cmd), { qos: 1, retain: false });
}

export function publishStageConfig(stage: PlantStageConfig | null): void {
  if (!client || !client.connected || !stage) return;
  const payload = {
    stage_key: stage.stageKey,
    light_hours_per_day: stage.lightHoursPerDay,
    light_on_hour: stage.lightOnHour,
    watering_hours: stage.wateringHours,
    watering_duration_ms: stage.wateringDurationMs,
    temp_max_c: stage.tempMaxC,
    rh_max_pct: stage.rhMaxPct,
    rh_hysteresis_pct: stage.rhHysteresisPct,
    periodic_fan_minutes_per_hour: stage.periodicFanMinutesPerHour,
  };
  client.publish(TOPIC_CONFIG, JSON.stringify(payload), { qos: 1, retain: true });
}

async function handleTelemetry(raw: string): Promise<void> {
  const nowMs = Date.now();
  const recordedAtIso = new Date(nowMs).toISOString();
  const msg = JSON.parse(raw) as IncomingTelemetryPayload;
  const t1 = msg.dht1_ok && msg.t1 !== null ? Number(msg.t1) : null;
  const h1 = msg.dht1_ok && msg.h1 !== null ? Number(msg.h1) : null;
  const t2 = msg.dht2_ok && msg.t2 !== null ? Number(msg.t2) : null;
  const h2 = msg.dht2_ok && msg.h2 !== null ? Number(msg.h2) : null;

  const merged = mergeDualDht(t1, h1, t2, h2);
  const sys = await getSystemState();
  const active = await getActiveBatchAndStage();
  const batchId = active.batch ? Number(active.batch.id) : null;

  let vpdKpa: number | null = null;
  let dewPointC: number | null = null;
  let streakMin = liveStreakMinutes ?? sys.highHumidityStreakMinutes;
  let moldRisk: 'low' | 'medium' | 'high' = 'low';
  let inOptimalRange: boolean | null = null;

  if (merged.tAvg !== null && merged.hAvg !== null) {
    vpdKpa = calculateVpdKpa(merged.tAvg, merged.hAvg);
    dewPointC = calculateDewPointC(merged.tAvg, merged.hAvg);
    const isHigh = merged.hAvg > 80 && merged.tAvg > 28;
    streakMin = updateHighHumidityStreakMinutes(isHigh, streakMin, lastSampleAtMs, nowMs);
    moldRisk = evaluateMoldRisk(merged.tAvg, merged.hAvg, streakMin);

    if (active.stage) {
      inOptimalRange =
        merged.tAvg >= active.stage.tempMinC &&
        merged.tAvg <= active.stage.tempMaxC &&
        merged.hAvg >= active.stage.rhMinPct &&
        merged.hAvg <= active.stage.rhMaxPct;
    }
  }
  liveStreakMinutes = streakMin;
  lastSampleAtMs = nowMs;

  const waterPresent = Boolean(msg.water_present);
  setLiveTelemetry({
    recordedAt: recordedAtIso,
    t1,
    h1,
    dht1Ok: msg.dht1_ok,
    t2,
    h2,
    dht2Ok: msg.dht2_ok,
    tAvg: merged.tAvg,
    hAvg: merged.hAvg,
    vpdKpa,
    dewPointC,
    moldRisk,
    inOptimalRange,
    waterPresent,
    uptimeS: Number(msg.uptime_s || 0),
  });

  const forcePersist =
    (prevWaterPresent !== null && prevWaterPresent !== waterPresent) ||
    (moldRisk === 'high' && prevMoldRisk !== 'high') ||
    merged.degradedSensor !== prevDegraded;

  prevWaterPresent = waterPresent;
  prevMoldRisk = moldRisk;
  prevDegraded = merged.degradedSensor;

  if (shouldPersistTelemetry(nowMs, lastDbPersistAtMs, 60000, forcePersist)) {
    lastDbPersistAtMs = nowMs;
    await recordTelemetry({
      batchId,
      t1,
      h1,
      dht1Ok: msg.dht1_ok,
      t2,
      h2,
      dht2Ok: msg.dht2_ok,
      tAvg: merged.tAvg,
      hAvg: merged.hAvg,
      vpdKpa,
      dewPointC,
      moldRisk,
      waterPresent,
      inOptimalRange,
      highHumidityStreakMinutes: Math.round(streakMin),
      uptimeS: Number(msg.uptime_s || 0),
      hasSensorError: merged.degradedSensor !== null,
    });
  }

  // Alerts: sensor degraded / divergence / mold risk / water level
  if (merged.degradedSensor) {
    const alert = await createAlertWithDedup({
      batchId,
      alertType: `sensor_degraded_${merged.degradedSensor}`,
      severity: merged.degradedSensor === 'both' ? 'critical' : 'warning',
      title: 'เซนเซอร์ DHT22 อ่านค่าไม่ได้',
      message:
        merged.degradedSensor === 'both'
          ? 'DHT22 ทั้ง 2 ตัวอ่านค่าไม่ได้ กรุณาตรวจสอบสายไฟทันที'
          : `เซนเซอร์ ${merged.degradedSensor.toUpperCase()} อ่านค่าไม่ได้ ระบบสลับใช้ค่าจากอีกตัวอัตโนมัติ`,
      cooldownMinutes: 30,
      sendLine: merged.degradedSensor === 'both',
    });
    if (alert) broadcastWs('alert', alert);
  }

  if (merged.divergenceAlert) {
    const alert = await createAlertWithDedup({
      batchId,
      alertType: 'sensor_divergence',
      severity: 'warning',
      title: 'ค่าเซนเซอร์สองจุดต่างกันผิดปกติ',
      message: `DHT1 (${t1}°C/${h1}%) และ DHT2 (${t2}°C/${h2}%) ต่างกันเกินเกณฑ์ ควรตรวจสอบการไหลเวียนอากาศ`,
      cooldownMinutes: 60,
    });
    if (alert) broadcastWs('alert', alert);
  }

  if (moldRisk === 'high') {
    const alert = await createAlertWithDedup({
      batchId,
      alertType: 'mold_risk_high',
      severity: 'critical',
      title: 'ความเสี่ยงเชื้อราสูง',
      message: `อุณหภูมิ ${merged.tAvg}°C ความชื้น ${merged.hAvg}%RH (จุดน้ำค้าง ${dewPointC}°C) เปิดพัดลมระบายอากาศแล้ว`,
      cooldownMinutes: 60,
      sendLine: true,
    });
    if (alert) broadcastWs('alert', alert);
  }

  const waterEst = estimateWaterRemainingPercent(
    sys.tankCapacityMl,
    sys.waterUsedMl,
    Boolean(msg.water_present)
  );
  if (waterEst.status === 'empty') {
    const alert = await createAlertWithDedup({
      batchId,
      alertType: 'water_empty',
      severity: 'critical',
      title: 'น้ำในถังหมด',
      message: 'เซนเซอร์ XKC-Y25-V ตรวจพบว่าน้ำหมดถัง ระบบตัดการทำงานปั๊มน้ำแล้ว กรุณาเติมน้ำ',
      cooldownMinutes: 60,
      sendLine: true,
    });
    if (alert) broadcastWs('alert', alert);
  } else if (waterEst.status === 'nearly_empty') {
    const alert = await createAlertWithDedup({
      batchId,
      alertType: 'water_nearly_empty',
      severity: 'warning',
      title: 'น้ำในถังใกล้หมด',
      message: `ปริมาณน้ำคงเหลือโดยประมาณ ${waterEst.remainingPercent}% กรุณาเตรียมเติมน้ำ`,
      cooldownMinutes: 180,
      sendLine: true,
    });
    if (alert) broadcastWs('alert', alert);
  }

  // Automation evaluation when an active stage exists
  if (active.batch && active.stage) {
    const decision = evaluateAutomationTick({
      now: new Date(),
      stage: active.stage,
      stageStartedAt: new Date(active.batch.stage_started_at),
      stageExtendedHours: Number(active.batch.stage_extended_hours || 0),
      tAvg: merged.tAvg,
      hAvg: merged.hAvg,
      moldRisk,
      state: sys,
      fanHysteresisLatched,
      lastWateredSlotKey,
    });
    fanHysteresisLatched = decision.nextFanHysteresisLatched;

    if (decision.emergencyStopPumps) {
      publishActuatorCommand({ pump1: false, pump2: false, source: 'safety' });
    } else if (!decision.suppressedByOverride) {
      const cmd: ActuatorCommandPayload = { source: 'auto' };
      let send = false;
      if (decision.desiredLightOn !== sys.lightOn) {
        cmd.light = decision.desiredLightOn;
        send = true;
      }
      if (decision.desiredFanOn !== sys.fan1On || decision.desiredFanOn !== sys.fan2On) {
        cmd.fan1 = decision.desiredFanOn;
        cmd.fan2 = decision.desiredFanOn;
        send = true;
      }
      if (decision.shouldWater && decision.wateringSlotKey) {
        lastWateredSlotKey = decision.wateringSlotKey;
        cmd.pump1 = true;
        cmd.pump2 = true;
        cmd.duration_ms = decision.wateringDurationMs;
        send = true;
      }
      if (send) publishActuatorCommand(cmd);
    }
  }

  broadcastWs('telemetry', {
    t1,
    h1,
    dht1Ok: msg.dht1_ok,
    t2,
    h2,
    dht2Ok: msg.dht2_ok,
    tAvg: merged.tAvg,
    hAvg: merged.hAvg,
    vpdKpa,
    dewPointC,
    moldRisk,
    waterPresent: Boolean(msg.water_present),
    waterRemainingPercent: waterEst.remainingPercent,
    waterStatus: waterEst.status,
    inOptimalRange,
    recordedAt: new Date().toISOString(),
  });
}

async function handleState(raw: string): Promise<void> {
  const msg = JSON.parse(raw) as IncomingStatePayload;
  const prev = await getSystemState();
  const active = await getActiveBatchAndStage();
  const batchId = active.batch ? Number(active.batch.id) : null;
  const source = msg.source === 'boot' ? 'auto' : msg.source;

  const pairs: Array<{ key: ActuatorName; next: boolean; prevVal: boolean }> = [
    { key: 'pump1', next: Boolean(msg.pump1), prevVal: prev.pump1On },
    { key: 'pump2', next: Boolean(msg.pump2), prevVal: prev.pump2On },
    { key: 'fan1', next: Boolean(msg.fan1), prevVal: prev.fan1On },
    { key: 'fan2', next: Boolean(msg.fan2), prevVal: prev.fan2On },
    { key: 'light', next: Boolean(msg.light), prevVal: prev.lightOn },
  ];

  let addedWaterMl = 0;
  for (const p of pairs) {
    if (p.next !== p.prevVal) {
      const durationMs =
        (p.key === 'pump1' || p.key === 'pump2') && p.next
          ? active.stage?.wateringDurationMs || 10000
          : null;
      await recordActuatorEvent({
        batchId,
        actuator: p.key,
        state: p.next,
        durationMs,
        source,
      });
      if ((p.key === 'pump1' || p.key === 'pump2') && p.next) {
        addedWaterMl += ((durationMs || 10000) / 1000) * config.pumpFlowMlPerSec;
      }
    }
  }

  await updateSystemActuators({
    pump1: Boolean(msg.pump1),
    pump2: Boolean(msg.pump2),
    fan1: Boolean(msg.fan1),
    fan2: Boolean(msg.fan2),
    light: Boolean(msg.light),
    waterPresent: Boolean(msg.water_present),
  });
  if (addedWaterMl > 0) await addWaterUsage(addedWaterMl);

  if (!msg.water_present) {
    const alert = await createAlertWithDedup({
      batchId,
      alertType: 'water_empty',
      severity: 'critical',
      title: 'น้ำในถังหมด',
      message: 'ระบบตัดปั๊มน้ำทันทีเนื่องจากไม่มีน้ำในถัง',
      cooldownMinutes: 60,
      sendLine: true,
    });
    if (alert) broadcastWs('alert', alert);
  }

  broadcastWs('actuator_state', {
    pump1: Boolean(msg.pump1),
    pump2: Boolean(msg.pump2),
    fan1: Boolean(msg.fan1),
    fan2: Boolean(msg.fan2),
    light: Boolean(msg.light),
    waterPresent: Boolean(msg.water_present),
    source: msg.source,
  });
}

export function startMqttBridge(): void {
  client = mqtt.connect(config.mqttUrl, {
    username: config.mqttUser,
    password: config.mqttPassword,
    clientId: `backend-${config.shelfId}-${Math.random().toString(16).slice(2, 8)}`,
  });

  client.on('connect', async () => {
    console.log(`[MQTT] Backend connected to ${config.mqttUrl}`);
    client?.subscribe([TOPIC_TELEMETRY, TOPIC_STATE, TOPIC_STATUS], { qos: 1 });
    const active = await getActiveBatchAndStage();
    if (active.stage) publishStageConfig(active.stage);
  });

  client.on('message', async (topic, payload) => {
    const raw = payload.toString();
    try {
      if (topic === TOPIC_TELEMETRY) {
        await handleTelemetry(raw);
      } else if (topic === TOPIC_STATE) {
        await handleState(raw);
      } else if (topic === TOPIC_STATUS) {
        const online = raw.trim() === 'online';
        await setEsp32Status(online);
        if (!online) {
          const active = await getActiveBatchAndStage();
          const alert = await createAlertWithDedup({
            batchId: active.batch ? Number(active.batch.id) : null,
            alertType: 'device_offline',
            severity: 'critical',
            title: 'ESP32 ขาดการเชื่อมต่อ',
            message: 'อุปกรณ์ ESP32 ออฟไลน์ (LWT) กรุณาตรวจสอบไฟฟ้าหรือ Wi-Fi',
            cooldownMinutes: 15,
            sendLine: true,
          });
          if (alert) broadcastWs('alert', alert);
        }
        broadcastWs('device_status', { online });
      }
    } catch (err) {
      console.error(`[MQTT] Error handling ${topic}:`, err);
    }
  });

  client.on('error', (err) => {
    console.error('[MQTT] Client error:', err.message);
  });
}
