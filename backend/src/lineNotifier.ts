import crypto from 'node:crypto';
import { config } from './config.js';
import { getLineState, recordLineDeliveryStatus } from './db.js';

export function verifyLineSignature(
  rawBody: string,
  signature: string | undefined,
  channelSecret: string
): boolean {
  if (!signature || !channelSecret) return false;
  const expected = crypto
    .createHmac('sha256', channelSecret)
    .update(rawBody)
    .digest('base64');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function extractWebhookTargetId(event: any): string | null {
  const src = event?.source;
  if (!src || typeof src !== 'object') return null;
  if (typeof src.groupId === 'string' && src.groupId.trim()) return src.groupId.trim();
  if (typeof src.roomId === 'string' && src.roomId.trim()) return src.roomId.trim();
  if (typeof src.userId === 'string' && src.userId.trim()) return src.userId.trim();
  return null;
}

export function maskLineTargetId(id: string | null | undefined): string | null {
  if (!id) return null;
  const trimmed = id.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return trimmed;
  return `${trimmed.slice(0, 5)}…${trimmed.slice(-4)}`;
}

export async function pushLineMessage(params: {
  title: string;
  message: string;
  token: string;
  targetId: string;
  apiBaseUrl?: string;
}): Promise<{ ok: boolean; error: string | null }> {
  const text = `[Smart Indoor Farm] ${params.title}\n${params.message}`;
  if (!params.token || !params.targetId) {
    return { ok: false, error: 'Missing LINE channel token or target ID' };
  }

  const base = (params.apiBaseUrl || 'https://api.line.me/v2/bot').replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/message/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({
        to: params.targetId,
        messages: [{ type: 'text', text }],
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      return { ok: false, error: `HTTP ${res.status}: ${body}` };
    }
    return { ok: true, error: null };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'LINE push network error' };
  }
}

export async function replyLineMessage(params: {
  replyToken: string;
  text: string;
  token?: string;
  apiBaseUrl?: string;
}): Promise<boolean> {
  const token = params.token ?? config.lineChannelAccessToken;
  if (!token || !params.replyToken) return false;
  const base = (params.apiBaseUrl || config.lineApiBaseUrl).replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/message/reply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        replyToken: params.replyToken,
        messages: [{ type: 'text', text: params.text }],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendLineDetailed(
  title: string,
  message: string
): Promise<{ ok: boolean; error: string | null; missingConfig?: boolean }> {
  const token = config.lineChannelAccessToken;
  let targetId = config.lineTargetUserId;
  if (!targetId) {
    const state = await getLineState().catch(() => ({
      savedTargetId: null,
      lastSentAt: null,
      lastError: null,
    }));
    targetId = state.savedTargetId || '';
  }

  if (!token || !targetId) {
    console.log(`[LINE-FALLBACK] [Smart Indoor Farm] ${title} | ${message.replace(/\n/g, ' ')}`);
    return {
      ok: false,
      missingConfig: true,
      error: !token
        ? 'ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN ใน .env'
        : 'ยังไม่ได้ตั้งค่า LINE_TARGET_USER_ID ใน .env หรือส่งข้อความเข้าบอทผ่าน Webhook',
    };
  }

  const res = await pushLineMessage({
    title,
    message,
    token,
    targetId,
    apiBaseUrl: config.lineApiBaseUrl,
  });

  await recordLineDeliveryStatus(res.ok, res.error).catch(() => {});
  if (!res.ok) {
    console.error(`[LINE] Push failed: ${res.error}`);
  }
  return res;
}

export async function sendLineAlert(title: string, message: string): Promise<boolean> {
  const res = await sendLineDetailed(title, message);
  return res.ok;
}
