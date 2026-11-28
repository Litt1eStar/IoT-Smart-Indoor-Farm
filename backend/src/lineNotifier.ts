import { config } from './config.js';

export async function sendLineAlert(title: string, message: string): Promise<boolean> {
  const text = `[Smart Indoor Farm] ${title}\n${message}`;

  if (!config.lineChannelAccessToken || !config.lineTargetUserId) {
    console.log(`[LINE-FALLBACK] ${text.replace(/\n/g, ' | ')}`);
    return false;
  }

  try {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.lineChannelAccessToken}`,
      },
      body: JSON.stringify({
        to: config.lineTargetUserId,
        messages: [{ type: 'text', text }],
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      console.error(`[LINE] Push failed (${res.status}): ${body}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[LINE] Push error:', err);
    return false;
  }
}
