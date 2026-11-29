import type { FastifyInstance } from 'fastify';
import {
  BLACKOUT_MAX_HOURS,
  BLACKOUT_MIN_HOURS,
  parseBlackoutHours,
  parseSoakHours,
  SOAK_MAX_HOURS,
  SOAK_MIN_HOURS,
} from '../batchRules.js';
import { evaluateStageConflict } from '../automationEngine.js';
import { config } from '../config.js';
import {
  advanceBatchStage,
  createBatch,
  setBlackoutHours,
  setSoakHours,
  getActiveBatchAndStage,
  getBatchesWithStats,
  getHealthStats,
  getOverviewData,
  getSystemState,
  getTelemetrySeries,
  pool,
  refillWaterTank,
  saveLineTargetId,
  setManualOverride,
} from '../db.js';
import {
  extractWebhookTargetId,
  replyLineMessage,
  sendLineAlert,
  sendLineDetailed,
  verifyLineSignature,
} from '../lineNotifier.js';
import { publishActuatorCommand, publishStageConfig } from '../mqttClient.js';
import { formatThaiTime } from '../stageNotifications.js';
import type { ActuatorCommandPayload } from '../types.js';
import { broadcastWs } from './ws.js';

export async function registerApiRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async () => {
    await pool.query('SELECT 1');
    return { ok: true, shelfId: config.shelfId };
  });

  app.get('/api/profiles', async () => {
    const profiles = await pool.query(`SELECT * FROM plant_profiles ORDER BY id ASC`);
    const stages = await pool.query(`SELECT * FROM plant_stages ORDER BY profile_id, stage_order ASC`);
    return profiles.rows.map((p: any) => ({
      ...p,
      stages: stages.rows.filter((s: any) => s.profile_id === p.id),
    }));
  });

  app.get('/api/overview', async () => {
    return getOverviewData();
  });

  app.get<{ Querystring: { range?: string; batchId?: string } }>(
    '/api/telemetry',
    async (req) => {
      const range = req.query.range === 'batch' ? 'batch' : '24h';
      const batchId = req.query.batchId ? Number(req.query.batchId) : undefined;
      return getTelemetrySeries(range, batchId);
    }
  );

  app.post<{ Body: ActuatorCommandPayload }>('/api/actuators', async (req, reply) => {
    const body = req.body || {};
    const sys = await getSystemState();
    const active = await getActiveBatchAndStage();

    if ((body.pump1 === true || body.pump2 === true) && !sys.waterPresent) {
      return reply.status(409).send({
        conflict: true,
        waterEmpty: true,
        warning: 'ไม่สามารถเปิดปั๊มน้ำได้ เนื่องจากเซนเซอร์ตรวจพบว่าน้ำในถังหมด',
      });
    }

    const warning = evaluateStageConflict(active.stage, body);
    if (warning && !body.forceOverride) {
      return reply.status(409).send({
        conflict: true,
        warning,
      });
    }

    const overrideUntil = new Date(Date.now() + config.manualOverrideMinutes * 60 * 1000);
    await setManualOverride(overrideUntil);

    const cmd: ActuatorCommandPayload = {
      ...(typeof body.pump1 === 'boolean' ? { pump1: body.pump1 } : {}),
      ...(typeof body.pump2 === 'boolean' ? { pump2: body.pump2 } : {}),
      ...(typeof body.fan1 === 'boolean' ? { fan1: body.fan1 } : {}),
      ...(typeof body.fan2 === 'boolean' ? { fan2: body.fan2 } : {}),
      ...(typeof body.light === 'boolean' ? { light: body.light } : {}),
      ...(typeof body.duration_ms === 'number'
        ? { duration_ms: Math.min(Math.max(body.duration_ms, 500), 30000) }
        : {}),
      source: 'manual',
    };
    publishActuatorCommand(cmd);

    return {
      ok: true,
      manualOverrideUntil: overrideUntil.toISOString(),
      command: cmd,
    };
  });

  app.post('/api/actuators/auto', async () => {
    await setManualOverride(null);
    return { ok: true, manualOverrideUntil: null };
  });

  app.post('/api/water/refill', async () => {
    await refillWaterTank();
    broadcastWs('batch_updated', { action: 'water_refill' });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/alerts/:id/read', async (req) => {
    await pool.query(`UPDATE alerts SET is_read = TRUE, read_at = NOW() WHERE id = $1`, [
      Number(req.params.id),
    ]);
    broadcastWs('alerts_updated', { action: 'read', id: Number(req.params.id) });
    return { ok: true };
  });

  app.post('/api/alerts/read-all', async () => {
    await pool.query(
      `UPDATE alerts SET is_read = TRUE, read_at = NOW() WHERE shelf_id = $1 AND is_read = FALSE`,
      [config.shelfId]
    );
    broadcastWs('alerts_updated', { action: 'read_all' });
    return { ok: true };
  });

  app.get('/api/batches', async () => {
    return getBatchesWithStats();
  });

  app.post<{ Body: { profileId?: string; seedWeightG: number; soakHours?: number; blackoutHours?: number } }>(
    '/api/batches',
    async (req, reply) => {
      const profileId = req.body?.profileId || 'sunflower-microgreen';
      const seedWeightG = Number(req.body?.seedWeightG);
      if (!Number.isFinite(seedWeightG) || seedWeightG <= 0) {
        return reply.status(400).send({ error: 'seedWeightG must be > 0' });
      }
      const rawSoak = req.body?.soakHours;
      const soakGiven = rawSoak !== undefined && rawSoak !== null;
      const soakHours = soakGiven ? parseSoakHours(rawSoak) : null;
      if (soakGiven && soakHours === null) {
        return reply
          .status(400)
          .send({ error: `soakHours must be between ${SOAK_MIN_HOURS} and ${SOAK_MAX_HOURS}` });
      }
      const rawBlackout = req.body?.blackoutHours;
      const blackoutGiven = rawBlackout !== undefined && rawBlackout !== null;
      const blackoutHours = blackoutGiven ? parseBlackoutHours(rawBlackout) : null;
      if (blackoutGiven && blackoutHours === null) {
        return reply
          .status(400)
          .send({ error: `blackoutHours must be between ${BLACKOUT_MIN_HOURS} and ${BLACKOUT_MAX_HOURS}` });
      }
      try {
        const batch = await createBatch(profileId, seedWeightG, soakHours ?? undefined, blackoutHours ?? undefined);
        const active = await getActiveBatchAndStage();
        if (active.stage) publishStageConfig(active.stage);
        broadcastWs('batch_updated', { batchId: batch.id, action: 'created' });
        const targetHours = active.stage
          ? active.stage.durationHours + Number(batch.stage_extended_hours || 0)
          : 8;
        const expectedDone = new Date(new Date(batch.stage_started_at).getTime() + targetHours * 3600000);
        void sendLineAlert(
          `เริ่มรอบการปลูก #${batch.batch_number}`,
          `เมล็ดแห้ง ${seedWeightG} กรัม | แช่เมล็ด ${targetHours} ชม. (ครบกำหนด ${formatThaiTime(expectedDone)}) | บ่มมืด ${blackoutHours ?? 72} ชม.`
        );
        return batch;
      } catch (err: any) {
        if (err.code === '23505') {
          return reply.status(409).send({ error: 'มีรอบการปลูกที่กำลังทำงานอยู่แล้ว' });
        }
        throw err;
      }
    }
  );

  app.post<{ Params: { id: string }; Body: { hours?: number } }>(
    '/api/batches/:id/soak-hours',
    async (req, reply) => {
      const soakHours = parseSoakHours(req.body?.hours);
      if (soakHours === null) {
        return reply
          .status(400)
          .send({ error: `hours must be between ${SOAK_MIN_HOURS} and ${SOAK_MAX_HOURS}` });
      }
      const id = Number(req.params.id);
      const batch = await setSoakHours(id, soakHours);
      if (batch === null) return reply.status(404).send({ error: 'Active batch not found' });
      if (batch === 'not_soaking') {
        return reply.status(409).send({ error: 'ตั้งเวลาแช่เมล็ดได้เฉพาะระหว่างขั้นตอนแช่เมล็ด' });
      }
      broadcastWs('batch_updated', { batchId: id, action: 'soak_set' });
      void sendLineAlert(
        `ปรับเวลาแช่เมล็ดรอบ #${batch.batch_number}`,
        `ตั้งเวลาแช่เมล็ดใหม่เป็น ${soakHours} ชั่วโมง`
      );
      return batch;
    }
  );

  app.post<{ Params: { id: string }; Body: { hours?: number } }>(
    '/api/batches/:id/blackout-hours',
    async (req, reply) => {
      const blackoutHours = parseBlackoutHours(req.body?.hours);
      if (blackoutHours === null) {
        return reply
          .status(400)
          .send({ error: `hours must be between ${BLACKOUT_MIN_HOURS} and ${BLACKOUT_MAX_HOURS}` });
      }
      const id = Number(req.params.id);
      const batch = await setBlackoutHours(id, blackoutHours);
      if (batch === null) return reply.status(404).send({ error: 'Active batch not found' });
      if (batch === 'past_blackout') {
        return reply.status(409).send({ error: 'ตั้งเวลาบ่มมืดได้เฉพาะก่อนจบระยะงอกในที่มืด' });
      }
      broadcastWs('batch_updated', { batchId: id, action: 'blackout_set' });
      void sendLineAlert(
        `ปรับเวลาบ่มมืดรอบ #${batch.batch_number}`,
        `ตั้งเวลาบ่มมืดใหม่เป็น ${blackoutHours} ชั่วโมง`
      );
      return batch;
    }
  );

  app.post<{ Params: { id: string } }>('/api/batches/:id/confirm-stage', async (req, reply) => {
    const batch = await advanceBatchStage(Number(req.params.id), 'confirmed', 'user');
    if (!batch) return reply.status(404).send({ error: 'Active batch not found' });
    const active = await getActiveBatchAndStage();
    if (active.stage) publishStageConfig(active.stage);
    broadcastWs('batch_updated', { batchId: batch.id, action: 'confirm_stage' });
    if (active.stage) {
      void sendLineAlert(
        `ยืนยันขั้นตอนแล้ว (รอบ #${batch.batch_number})`,
        `เข้าสู่ขั้นตอนที่ ${active.stage.stageOrder}: ${active.stage.nameTh}`
      );
    }
    return batch;
  });

  app.post<{ Params: { id: string }; Body: { hours?: number; earlyHarvest?: boolean } }>(
    '/api/batches/:id/extend',
    async (req, reply) => {
      const id = Number(req.params.id);
      if (req.body?.earlyHarvest) {
        const bRes = await pool.query(`SELECT * FROM batches WHERE id = $1 AND status = 'active'`, [
          id,
        ]);
        if (bRes.rows.length === 0) return reply.status(404).send({ error: 'Active batch not found' });
        const maxStage = await pool.query(
          `SELECT MAX(stage_order) AS max_order FROM plant_stages WHERE profile_id = $1`,
          [bRes.rows[0].profile_id]
        );
        const harvestOrder = Number(maxStage.rows[0].max_order);
        const upd = await pool.query(
          `UPDATE batches SET current_stage_order = $2, stage_started_at = NOW(), stage_extended_hours = 0
           WHERE id = $1 RETURNING *`,
          [id, harvestOrder]
        );
        await pool.query(
          `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details)
           VALUES ($1, $2, 'started', 'user', 'ผู้ใช้เลือกเก็บเกี่ยวก่อนกำหนด')`,
          [id, harvestOrder]
        );
        const active = await getActiveBatchAndStage();
        if (active.stage) publishStageConfig(active.stage);
        broadcastWs('batch_updated', { batchId: id, action: 'early_harvest' });
        void sendLineAlert(
          `พร้อมเก็บเกี่ยวก่อนกำหนด (รอบ #${upd.rows[0].batch_number})`,
          'เข้าสู่ขั้นตอนเก็บเกี่ยวและชั่งน้ำหนักผลผลิตสด'
        );
        return upd.rows[0];
      }

      const hours = Number(req.body?.hours || 12);
      const upd = await pool.query(
        `UPDATE batches SET stage_extended_hours = stage_extended_hours + $2
         WHERE id = $1 AND status = 'active' RETURNING *`,
        [id, hours]
      );
      if (upd.rows.length === 0) return reply.status(404).send({ error: 'Active batch not found' });
      await pool.query(
        `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details)
         VALUES ($1, $2, 'extended', 'user', $3)`,
        [id, upd.rows[0].current_stage_order, `ขยายเวลา ${hours} ชั่วโมง`]
      );
      broadcastWs('batch_updated', { batchId: id, action: 'extended' });
      void sendLineAlert(
        `ขยายเวลาขั้นตอน (รอบ #${upd.rows[0].batch_number})`,
        `ขยายเวลาขั้นตอนปัจจุบันเพิ่ม +${hours} ชั่วโมง`
      );
      return upd.rows[0];
    }
  );

  app.post<{ Params: { id: string }; Body: { yieldKg: number; notes?: string } }>(
    '/api/batches/:id/harvest',
    async (req, reply) => {
      const id = Number(req.params.id);
      const yieldKg = Number(req.body?.yieldKg);
      if (!Number.isFinite(yieldKg) || yieldKg < 0) {
        return reply.status(400).send({ error: 'yieldKg must be >= 0' });
      }
      const upd = await pool.query(
        `UPDATE batches
         SET status = 'completed', yield_kg = $2, harvest_notes = $3, ended_at = NOW()
         WHERE id = $1 AND status = 'active'
         RETURNING *`,
        [id, yieldKg, req.body?.notes || null]
      );
      if (upd.rows.length === 0) return reply.status(404).send({ error: 'Active batch not found' });
      await pool.query(
        `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details)
         VALUES ($1, $2, 'harvested', 'user', $3)`,
        [id, upd.rows[0].current_stage_order, `เก็บเกี่ยว ${yieldKg} กก. (${upd.rows[0].yield_ratio}x)`]
      );
      publishActuatorCommand({ pump1: false, pump2: false, fan1: false, fan2: false, light: false, source: 'auto' });
      broadcastWs('batch_updated', { batchId: id, action: 'harvested' });
      void sendLineAlert(
        `เก็บเกี่ยวสำเร็จ รอบ #${upd.rows[0].batch_number}`,
        `ผลผลิตสด ${yieldKg} กก. (Yield Ratio ${upd.rows[0].yield_ratio}x)`
      );
      return upd.rows[0];
    }
  );

  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    '/api/batches/:id/cancel',
    async (req, reply) => {
      const id = Number(req.params.id);
      const reason = String(req.body?.reason || '').trim();
      if (!reason) return reply.status(400).send({ error: 'Cancel reason is required' });
      const upd = await pool.query(
        `UPDATE batches
         SET status = 'cancelled', cancel_reason = $2, ended_at = NOW()
         WHERE id = $1 AND status = 'active'
         RETURNING *`,
        [id, reason]
      );
      if (upd.rows.length === 0) return reply.status(404).send({ error: 'Active batch not found' });
      await pool.query(
        `INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details)
         VALUES ($1, $2, 'cancelled', 'user', $3)`,
        [id, upd.rows[0].current_stage_order, reason]
      );
      publishActuatorCommand({ pump1: false, pump2: false, fan1: false, fan2: false, light: false, source: 'auto' });
      broadcastWs('batch_updated', { batchId: id, action: 'cancelled' });
      void sendLineAlert(
        `ยกเลิกรอบการปลูก #${upd.rows[0].batch_number}`,
        `สาเหตุ: ${reason}`
      );
      return upd.rows[0];
    }
  );

  app.post<{ Params: { id: string }; Body: { note: string; category?: string } }>(
    '/api/batches/:id/notes',
    async (req, reply) => {
      const id = Number(req.params.id);
      const note = String(req.body?.note || '').trim();
      if (!note) return reply.status(400).send({ error: 'note is required' });
      const category = req.body?.category || 'observation';
      const ins = await pool.query(
        `INSERT INTO batch_notes (batch_id, category, note) VALUES ($1, $2, $3) RETURNING *`,
        [id, category, note]
      );
      broadcastWs('batch_updated', { batchId: id, action: 'note_added' });
      return ins.rows[0];
    }
  );

  app.get('/api/health-stats', async () => {
    return getHealthStats();
  });

  app.post('/api/line/test', async (_req, reply) => {
    const ov = await getOverviewData();
    const t = ov.telemetry?.tAvg !== null && ov.telemetry?.tAvg !== undefined ? `${ov.telemetry.tAvg.toFixed(1)}°C` : '--';
    const h = ov.telemetry?.hAvg !== null && ov.telemetry?.hAvg !== undefined ? `${ov.telemetry.hAvg.toFixed(1)}%` : '--';
    const vpd = ov.telemetry?.vpdKpa !== null && ov.telemetry?.vpdKpa !== undefined ? `${ov.telemetry.vpdKpa.toFixed(2)} kPa` : '--';
    const water = ov.water.waterPresent ? 'มีน้ำ' : 'น้ำหมด';
    const batchLine = ov.activeBatch
      ? `รอบ #${ov.activeBatch.batchNumber} (${ov.activeBatch.currentStage?.nameTh || '-'})`
      : 'ยังไม่มีรอบที่กำลังปลูก';

    const res = await sendLineDetailed(
      'ทดสอบการแจ้งเตือนสำเร็จ',
      `${batchLine}\nอุณหภูมิ ${t} | ความชื้น ${h} | VPD ${vpd} | ถังน้ำ: ${water}`
    );
    if (!res.ok) {
      return reply.status(res.missingConfig ? 400 : 502).send({ ok: false, error: res.error });
    }
    return { ok: true };
  });

  app.post<{ Body: { events?: any[] } }>('/api/line/webhook', async (req, reply) => {
    if (config.lineChannelSecret) {
      const sig = req.headers['x-line-signature'];
      const rawBody = typeof (req as any).rawBody === 'string' ? (req as any).rawBody : JSON.stringify(req.body || {});
      const valid = verifyLineSignature(rawBody, Array.isArray(sig) ? sig[0] : sig, config.lineChannelSecret);
      if (!valid) {
        return reply.status(401).send({ error: 'Invalid LINE signature' });
      }
    }

    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    let capturedId: string | null = null;
    for (const ev of events) {
      const targetId = extractWebhookTargetId(ev);
      if (targetId) {
        await saveLineTargetId(targetId);
        capturedId = targetId;
      }
      const msgText = typeof ev?.message?.text === 'string' ? ev.message.text.trim().toLowerCase() : '';
      if (
        typeof ev?.replyToken === 'string' &&
        ev.replyToken &&
        (ev.type === 'join' ||
          ev.type === 'follow' ||
          msgText.includes('สถานะ') ||
          msgText.includes('status') ||
          msgText === 'id')
      ) {
        const ov = await getOverviewData();
        const t = ov.telemetry?.tAvg !== null && ov.telemetry?.tAvg !== undefined ? `${ov.telemetry.tAvg.toFixed(1)}°C` : '--';
        const h = ov.telemetry?.hAvg !== null && ov.telemetry?.hAvg !== undefined ? `${ov.telemetry.hAvg.toFixed(1)}%` : '--';
        const water = ov.water.waterPresent ? 'มีน้ำ' : 'น้ำหมด';
        const stageText = ov.activeBatch
          ? `รอบ #${ov.activeBatch.batchNumber}: ${ov.activeBatch.currentStage?.nameTh || '-'}`
          : 'ยังไม่มีรอบที่กำลังปลูก';
        void replyLineMessage({
          replyToken: ev.replyToken,
          text: `[Smart Indoor Farm]\n${stageText}\nอุณหภูมิ ${t} | ความชื้น ${h} | น้ำ: ${water}${targetId ? `\nTarget ID: ${targetId}` : ''}`,
        });
      }
    }
    return { ok: true, capturedId };
  });
}
