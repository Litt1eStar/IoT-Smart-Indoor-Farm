import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import { config } from './config.js';
import {
  advanceBatchStage,
  createAlertWithDedup,
  ensureSystemState,
  getActiveBatchAndStage,
  getSystemState,
  pool,
  setManualOverride,
} from './db.js';
import { publishStageConfig, startMqttBridge } from './mqttClient.js';
import { registerSafeJsonParser } from './jsonParser.js';
import { registerApiRoutes } from './routes/api.js';
import { broadcastWs, registerWsRoute } from './routes/ws.js';

const app = Fastify({ logger: true });

await app.register(cors, { origin: true });
await app.register(websocket);
registerSafeJsonParser(app);
await registerWsRoute(app);
await registerApiRoutes(app);

async function runStageAndOverrideScheduler(): Promise<void> {
  try {
    const sys = await getSystemState();
    if (sys.manualOverrideUntil && Date.now() >= sys.manualOverrideUntil.getTime()) {
      await setManualOverride(null);
      broadcastWs('actuator_state', { manualOverrideUntil: null, revertedToAuto: true });
    }

    const active = await getActiveBatchAndStage();
    if (!active.batch || !active.stage) return;

    const stage = active.stage;
    const elapsedHours =
      (Date.now() - new Date(active.batch.stage_started_at).getTime()) / 3600000;
    const targetHours = stage.durationHours + Number(active.batch.stage_extended_hours || 0);

    if (stage.stageType === 'auto' && targetHours > 0 && elapsedHours >= targetHours) {
      const updated = await advanceBatchStage(Number(active.batch.id), 'auto_completed', 'system');
      if (updated) {
        const nextActive = await getActiveBatchAndStage();
        if (nextActive.stage) {
          publishStageConfig(nextActive.stage);
          const alert = await createAlertWithDedup({
            batchId: Number(active.batch.id),
            alertType: `stage_due_${nextActive.stage.stageKey}`,
            severity: 'info',
            title: `ถึงขั้นตอน: ${nextActive.stage.nameTh}`,
            message: `เข้าสู่ขั้นตอน "${nextActive.stage.nameTh}" แล้ว`,
            cooldownMinutes: 120,
            sendLine: true,
          });
          if (alert) broadcastWs('alert', alert);
        }
        broadcastWs('batch_updated', { batchId: active.batch.id, action: 'auto_advanced' });
      }
    } else if (stage.stageType === 'human' && targetHours > 0 && elapsedHours >= targetHours) {
      // Repeat reminder every 2 hours for overdue human confirmation steps (Spec §4.3)
      const alert = await createAlertWithDedup({
        batchId: Number(active.batch.id),
        alertType: `human_reminder_${stage.stageKey}`,
        severity: 'warning',
        title: `แจ้งเตือนทำขั้นตอน: ${stage.nameTh}`,
        message: `เลยเวลาที่กำหนดแล้ว กรุณาดำเนินการและกดยืนยันในหน้าเว็บ`,
        cooldownMinutes: 120,
        sendLine: true,
      });
      if (alert) broadcastWs('alert', alert);
    }
  } catch (err) {
    console.error('[SCHEDULER] Error:', err);
  }
}

async function start(): Promise<void> {
  await pool.query('SELECT 1');
  await ensureSystemState();
  startMqttBridge();
  setInterval(runStageAndOverrideScheduler, 30000);

  await app.listen({ port: config.port, host: '0.0.0.0' });
  console.log(`[BACKEND] Listening on http://0.0.0.0:${config.port}`);
}

start().catch((err) => {
  console.error('[BACKEND] Fatal startup error:', err);
  process.exit(1);
});
