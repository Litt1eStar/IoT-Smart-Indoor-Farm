import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import mqtt from 'mqtt';

type SimMode = 'normal' | 'mold' | 'dry' | 'dht2_nan';

function loadRootEnv(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadRootEnv();

const args = process.argv.slice(2);
const runOnce = args.includes('--once');
const modeArg = args.find((a) => a.startsWith('--mode='))?.split('=')[1] as SimMode | undefined;
const intervalArg = args.find((a) => a.startsWith('--interval-ms='))?.split('=')[1];
const intervalMs = intervalArg ? Math.max(500, Number(intervalArg)) : 60000;

const SHELF_ID = process.env.SHELF_ID || 'shelf-1';
const MQTT_HOST = process.env.MQTT_HOST || '127.0.0.1';
const MQTT_PORT = process.env.MQTT_PORT || '1883';
const MQTT_USER = process.env.MQTT_USER || 'farm_device';
const MQTT_PASSWORD = process.env.MQTT_PASSWORD || '';

const TOPIC_TELEMETRY = `farm/${SHELF_ID}/telemetry`;
const TOPIC_ACTUATORS = `farm/${SHELF_ID}/actuators`;
const TOPIC_CONFIG = `farm/${SHELF_ID}/config`;
const TOPIC_STATUS = `farm/${SHELF_ID}/status`;
const TOPIC_STATE = `farm/${SHELF_ID}/state`;

const PUMP_DEFAULT_MS = 10000;
const PUMP_MAX_MS = 30000;

let mode: SimMode = modeArg ?? 'normal';
let waterPresent = mode !== 'dry';
let pumpTimers: Record<'pump1' | 'pump2', NodeJS.Timeout | null> = { pump1: null, pump2: null };

const state = {
  pump1: false,
  pump2: false,
  fan1: false,
  fan2: false,
  light: false,
  water_present: waterPresent,
  source: 'boot',
};

const startTime = Date.now();

function buildTelemetry() {
  let t1: number | null = 27.4;
  let h1: number | null = 68.2;
  let dht1_ok = true;
  let t2: number | null = 27.8;
  let h2: number | null = 66.5;
  let dht2_ok = true;

  if (mode === 'mold') {
    t1 = 29.5;
    h1 = 84.5;
    t2 = 29.3;
    h2 = 83.5;
  } else if (mode === 'dht2_nan') {
    t2 = null;
    h2 = null;
    dht2_ok = false;
  }

  const tVals = [dht1_ok ? t1 : null, dht2_ok ? t2 : null].filter((v): v is number => v !== null);
  const hVals = [dht1_ok ? h1 : null, dht2_ok ? h2 : null].filter((v): v is number => v !== null);
  const t_avg = tVals.length ? Number((tVals.reduce((a, b) => a + b, 0) / tVals.length).toFixed(2)) : null;
  const h_avg = hVals.length ? Number((hVals.reduce((a, b) => a + b, 0) / hVals.length).toFixed(2)) : null;

  return {
    t1,
    h1,
    dht1_ok,
    t2,
    h2,
    dht2_ok,
    t_avg,
    h_avg,
    water_present: waterPresent,
    uptime_s: Math.floor((Date.now() - startTime) / 1000),
  };
}

const client = mqtt.connect(`mqtt://${MQTT_HOST}:${MQTT_PORT}`, {
  username: MQTT_USER,
  password: MQTT_PASSWORD,
  clientId: `sim-esp32-${SHELF_ID}-${Math.random().toString(16).slice(2, 8)}`,
  will: {
    topic: TOPIC_STATUS,
    payload: 'offline',
    qos: 1,
    retain: true,
  },
});

function publishState(source: string) {
  state.water_present = waterPresent;
  state.source = source;
  const payload = JSON.stringify(state);
  client.publish(TOPIC_STATE, payload, { qos: 1, retain: true });
}

function publishTelemetry() {
  const payload = JSON.stringify(buildTelemetry());
  client.publish(TOPIC_TELEMETRY, payload, { qos: 0, retain: false });
  console.log(`[SIM] Published telemetry (${mode}): ${payload}`);
}

function setPump(key: 'pump1' | 'pump2', on: boolean, durationMs: number, source: string) {
  if (pumpTimers[key]) {
    clearTimeout(pumpTimers[key]!);
    pumpTimers[key] = null;
  }

  if (on && !waterPresent) {
    state[key] = false;
    console.log(`[SIM][SAFETY] Refused ${key} ON: water_present=false`);
    publishState('safety');
    return;
  }

  state[key] = on;
  if (on) {
    const clamped = Math.min(Math.max(durationMs || PUMP_DEFAULT_MS, 100), PUMP_MAX_MS);
    console.log(`[SIM] ${key} ON for ${clamped} ms (source=${source})`);
    pumpTimers[key] = setTimeout(() => {
      state[key] = false;
      pumpTimers[key] = null;
      console.log(`[SIM][SAFETY] ${key} auto-OFF after ${clamped} ms`);
      publishState('safety');
    }, clamped);
  }
}

client.on('connect', () => {
  console.log(`[SIM] Connected to mqtt://${MQTT_HOST}:${MQTT_PORT} as ${MQTT_USER}`);
  client.publish(TOPIC_STATUS, 'online', { qos: 1, retain: true });
  publishState('boot');
  client.subscribe([TOPIC_ACTUATORS, TOPIC_CONFIG], { qos: 1 });

  publishTelemetry();

  if (runOnce) {
    setTimeout(() => {
      client.end(false, () => process.exit(0));
    }, 300);
    return;
  }

  setInterval(publishTelemetry, intervalMs);

  if (process.stdin.isTTY) {
    readline.emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    console.log('[SIM] Interactive keys: [n] normal | [m] mold | [w] toggle water | [d] dht2 NaN | [p] publish | [q] quit');
    process.stdin.on('keypress', (_str, key) => {
      if (key.ctrl && key.name === 'c' || key.name === 'q') {
        client.publish(TOPIC_STATUS, 'offline', { qos: 1, retain: true }, () => {
          client.end(false, () => process.exit(0));
        });
      } else if (key.name === 'n') {
        mode = 'normal';
        waterPresent = true;
        publishState('manual');
        publishTelemetry();
      } else if (key.name === 'm') {
        mode = 'mold';
        publishTelemetry();
      } else if (key.name === 'd') {
        mode = 'dht2_nan';
        publishTelemetry();
      } else if (key.name === 'w') {
        waterPresent = !waterPresent;
        if (!waterPresent) {
          setPump('pump1', false, 0, 'safety');
          setPump('pump2', false, 0, 'safety');
          publishState('safety');
        } else {
          publishState('manual');
        }
        publishTelemetry();
      } else if (key.name === 'p') {
        publishTelemetry();
      }
    });
  }
});

client.on('message', (topic, message) => {
  const raw = message.toString();
  if (topic === TOPIC_CONFIG) {
    console.log(`[SIM] Received config update: ${raw}`);
    return;
  }
  if (topic === TOPIC_ACTUATORS) {
    try {
      const cmd = JSON.parse(raw);
      const source = typeof cmd.source === 'string' ? cmd.source : 'auto';
      const durationMs = typeof cmd.duration_ms === 'number' ? cmd.duration_ms : PUMP_DEFAULT_MS;

      if (typeof cmd.pump1 === 'boolean') setPump('pump1', cmd.pump1, durationMs, source);
      if (typeof cmd.pump2 === 'boolean') setPump('pump2', cmd.pump2, durationMs, source);
      if (typeof cmd.fan1 === 'boolean') state.fan1 = cmd.fan1;
      if (typeof cmd.fan2 === 'boolean') state.fan2 = cmd.fan2;
      if (typeof cmd.light === 'boolean') state.light = cmd.light;

      if (!waterPresent && (cmd.pump1 === true || cmd.pump2 === true)) {
        publishState('safety');
      } else {
        publishState(source);
      }
    } catch (err) {
      console.error('[SIM] Invalid actuator JSON:', err);
    }
  }
});

client.on('error', (err) => {
  console.error('[SIM] MQTT error:', err.message);
  process.exit(1);
});
