import type { PlantStageConfig } from './types.js';

export interface StageScheduleNotification {
  alertType: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  cooldownMinutes: number;
  sendLine: boolean;
}

export interface EvaluateStageScheduleInput {
  now: Date;
  batchId: number;
  stage: PlantStageConfig;
  nextStage: PlantStageConfig | null;
  stageStartedAt: Date;
  stageExtendedHours: number;
  upcomingShortMinutes?: number;
  upcomingLongMinutes?: number;
}

export interface EvaluateStageScheduleResult {
  notifications: StageScheduleNotification[];
  autoAdvanceNow: boolean;
}

export function formatThaiTime(date: Date): string {
  return (
    date.toLocaleTimeString('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }) + ' น.'
  );
}

/**
 * Returns the "almost time" heads-up lead time:
 * - short stages (< 24h, e.g. soak/sow/uncover/harvest): 30 minutes
 * - multi-day stages (>= 24h, e.g. blackout/light_growth): 60 minutes
 */
export function getUpcomingLeadMinutes(
  stage: PlantStageConfig,
  shortMinutes = 30,
  longMinutes = 60
): number {
  return stage.durationHours >= 24 ? longMinutes : shortMinutes;
}

/**
 * Evaluates upcoming ("almost time"), pre-harvest dry-lockout, due, and 2-hour overdue reminders
 * without sending duplicate notifications on every 30s scheduler tick.
 */
export function evaluateStageScheduleNotifications(
  input: EvaluateStageScheduleInput
): EvaluateStageScheduleResult {
  const notifications: StageScheduleNotification[] = [];
  const targetHours = input.stage.durationHours + (input.stageExtendedHours || 0);
  if (targetHours <= 0) {
    return { notifications, autoAdvanceNow: false };
  }

  const targetMs = targetHours * 3600000;
  const elapsedMs = Math.max(0, input.now.getTime() - input.stageStartedAt.getTime());
  const remainingMs = targetMs - elapsedMs;
  const remainingMinutes = remainingMs / 60000;
  const targetEnd = new Date(input.stageStartedAt.getTime() + targetMs);
  const targetKey = Number.isInteger(targetHours)
    ? String(targetHours)
    : targetHours.toFixed(1);

  // 1. Auto-stage complete
  if (input.stage.stageType === 'auto' && remainingMs <= 0) {
    return { notifications, autoAdvanceNow: true };
  }

  // 2. 12-hour pre-harvest dry-lockout notice during light growth
  if (
    input.stage.stageType === 'auto' &&
    input.stage.preHarvestDryHours > 0 &&
    input.stage.wateringPulsesPerDay > 0 &&
    remainingMs > 0 &&
    remainingMs <= input.stage.preHarvestDryHours * 3600000
  ) {
    notifications.push({
      alertType: `pre_harvest_dry_b${input.batchId}_s${input.stage.stageOrder}`,
      severity: 'info',
      title: 'เริ่มงดรดน้ำก่อนเก็บเกี่ยว',
      message: `เหลืออีกประมาณ ${Math.max(1, Math.round(remainingMs / 3600000))} ชม. ก่อนเก็บเกี่ยว ระบบหยุดรดน้ำอัตโนมัติตามแผนแล้วเพื่อให้ต้นอ่อนแห้งกรอบ`,
      cooldownMinutes: 24 * 60,
      sendLine: true,
    });
  }

  // 3. "Almost time" heads-up before current stage finishes
  const leadMinutes =
    targetHours >= 24 ? (input.upcomingLongMinutes ?? 60) : (input.upcomingShortMinutes ?? 30);
  if (remainingMs > 0 && remainingMinutes <= leadMinutes) {
    const minsLeft = Math.max(1, Math.round(remainingMinutes));
    const endClock = formatThaiTime(targetEnd);
    const nextHint = input.nextStage
      ? ` ขั้นตอนถัดไป: "${input.nextStage.nameTh}"`
      : '';
    notifications.push({
      alertType: `stage_upcoming_b${input.batchId}_s${input.stage.stageOrder}_t${targetKey}`,
      severity: 'info',
      title: `ใกล้ครบเวลา: ${input.stage.nameTh}`,
      message:
        input.stage.stageType === 'human'
          ? `ขั้นตอน "${input.stage.nameTh}" จะครบกำหนดในอีก ~${minsLeft} นาที (เวลา ${endClock}) เตรียมดำเนินการและกดยืนยันในเว็บ${nextHint}`
          : `ขั้นตอน "${input.stage.nameTh}" จะครบเวลาในอีก ~${minsLeft} นาที (เวลา ${endClock})${nextHint}`,
      cooldownMinutes: Math.max(leadMinutes + 30, 120),
      sendLine: true,
    });
  }

  // 4. Human-stage due now (<120 min past target) vs. 2-hour repeat overdue reminder (>=120 min)
  if (input.stage.stageType === 'human' && remainingMs <= 0) {
    const pastMinutes = Math.abs(remainingMinutes);
    if (pastMinutes < 120) {
      const nextHint = input.nextStage
        ? ` เพื่อเข้าสู่ขั้นตอน "${input.nextStage.nameTh}"`
        : '';
      notifications.push({
        alertType: `stage_due_human_b${input.batchId}_s${input.stage.stageOrder}_t${targetKey}`,
        severity: 'warning',
        title: `ถึงเวลาทำขั้นตอน: ${input.stage.nameTh}`,
        message: `ครบกำหนดเวลาของขั้นตอน "${input.stage.nameTh}" แล้ว กรุณาดำเนินการและกดยืนยันในหน้าเว็บ${nextHint}`,
        cooldownMinutes: 180,
        sendLine: true,
      });
    } else {
      const overdueHours = (pastMinutes / 60).toFixed(1);
      notifications.push({
        alertType: `human_reminder_b${input.batchId}_s${input.stage.stageOrder}`,
        severity: 'warning',
        title: `เตือนซ้ำ: ${input.stage.nameTh}`,
        message: `เลยกำหนดมาแล้ว ${overdueHours} ชม. กรุณาดำเนินการและกดยืนยันในหน้าเว็บ`,
        cooldownMinutes: 120,
        sendLine: true,
      });
    }
  }

  return { notifications, autoAdvanceNow: false };
}
