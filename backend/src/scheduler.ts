import { config } from './config.js';
import {
  advanceBatchStage,
  createAlertWithDedup,
  getActiveBatchAndStage,
  getSystemState,
  setManualOverride,
} from './db.js';
import { publishStageConfig } from './mqttClient.js';
import { broadcastWs } from './routes/ws.js';
import { evaluateStageScheduleNotifications } from './stageNotifications.js';

export async function runStageAndOverrideScheduler(): Promise<void> {
  try {
    const sys = await getSystemState();
    if (sys.manualOverrideUntil && Date.now() >= sys.manualOverrideUntil.getTime()) {
      await setManualOverride(null);
      broadcastWs('actuator_state', { manualOverrideUntil: null, revertedToAuto: true });
    }

    const active = await getActiveBatchAndStage();
    if (!active.batch || !active.stage) return;

    const batchId = Number(active.batch.id);
    const stage = active.stage;
    const nextStage =
      active.allStages.find((s) => s.stageOrder === stage.stageOrder + 1) ?? null;

    const evaluation = evaluateStageScheduleNotifications({
      now: new Date(),
      batchId,
      stage,
      nextStage,
      stageStartedAt: new Date(active.batch.stage_started_at),
      stageExtendedHours: Number(active.batch.stage_extended_hours || 0),
      upcomingShortMinutes: config.lineUpcomingMinutes,
      upcomingLongMinutes: Math.max(config.lineUpcomingMinutes, 60),
    });

    for (const notif of evaluation.notifications) {
      const alert = await createAlertWithDedup({
        batchId,
        alertType: notif.alertType,
        severity: notif.severity,
        title: notif.title,
        message: notif.message,
        cooldownMinutes: notif.cooldownMinutes,
        sendLine: notif.sendLine,
      });
      if (alert) broadcastWs('alert', alert);
    }

    if (evaluation.autoAdvanceNow) {
      const updated = await advanceBatchStage(batchId, 'auto_completed', 'system');
      if (updated) {
        const nextActive = await getActiveBatchAndStage();
        if (nextActive.stage) {
          publishStageConfig(nextActive.stage);
          const alert = await createAlertWithDedup({
            batchId,
            alertType: `stage_due_b${batchId}_s${nextActive.stage.stageOrder}`,
            severity: 'info',
            title: `ถึงขั้นตอน: ${nextActive.stage.nameTh}`,
            message: `ครบเวลา "${stage.nameTh}" แล้ว เข้าสู่ขั้นตอน "${nextActive.stage.nameTh}" กรุณาตรวจสอบในหน้าเว็บ`,
            cooldownMinutes: 120,
            sendLine: true,
          });
          if (alert) broadcastWs('alert', alert);
        }
        broadcastWs('batch_updated', { batchId, action: 'auto_advanced' });
      }
    }
  } catch (err) {
    console.error('[SCHEDULER] Error:', err);
  }
}
