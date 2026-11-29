import crypto from 'node:crypto';
import http from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  extractWebhookTargetId,
  maskLineTargetId,
  pushLineMessage,
  verifyLineSignature,
} from '../src/lineNotifier.js';

describe('LINE Notifier Helpers', () => {
  it('verifies LINE webhook HMAC-SHA256 signature', () => {
    const secret = 'test-channel-secret';
    const rawBody = JSON.stringify({ events: [{ type: 'message' }] });
    const sig = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');

    expect(verifyLineSignature(rawBody, sig, secret)).toBe(true);
    expect(verifyLineSignature(rawBody, 'invalid-signature', secret)).toBe(false);
    expect(verifyLineSignature(rawBody + ' ', sig, secret)).toBe(false);
  });

  it('extracts groupId, roomId, or userId in priority order and masks IDs', () => {
    expect(
      extractWebhookTargetId({
        source: { type: 'group', groupId: 'C1234567890abcdef', userId: 'U999' },
      })
    ).toBe('C1234567890abcdef');
    expect(
      extractWebhookTargetId({
        source: { type: 'room', roomId: 'R1234567890abcdef', userId: 'U999' },
      })
    ).toBe('R1234567890abcdef');
    expect(
      extractWebhookTargetId({
        source: { type: 'user', userId: 'U1234567890abcdef' },
      })
    ).toBe('U1234567890abcdef');
    expect(extractWebhookTargetId({})).toBeNull();
    expect(maskLineTargetId('U1234567890abcdef')).toBe('U1234…cdef');
  });

  it('pushes LINE text payload and reports success or HTTP error', async () => {
    const received: Array<{ auth?: string; body: any }> = [];
    const server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => {
        received.push({ auth: req.headers.authorization, body: JSON.parse(data) });
        if (req.headers.authorization === 'Bearer valid-token') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{}');
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end('{"message":"Authentication failed"}');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const apiBaseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const okRes = await pushLineMessage({
        title: 'ทดสอบ',
        message: 'ข้อความทดสอบ',
        token: 'valid-token',
        targetId: 'U123',
        apiBaseUrl,
      });
      expect(okRes).toEqual({ ok: true, error: null });
      expect(received[0]).toEqual({
        auth: 'Bearer valid-token',
        body: {
          to: 'U123',
          messages: [{ type: 'text', text: '[Smart Indoor Farm] ทดสอบ\nข้อความทดสอบ' }],
        },
      });

      const failRes = await pushLineMessage({
        title: 'ทดสอบ',
        message: 'ข้อความทดสอบ',
        token: 'bad-token',
        targetId: 'U123',
        apiBaseUrl,
      });
      expect(failRes.ok).toBe(false);
      expect(failRes.error).toContain('401');

      const missingRes = await pushLineMessage({
        title: 'ทดสอบ',
        message: 'ข้อความทดสอบ',
        token: '',
        targetId: '',
        apiBaseUrl,
      });
      expect(missingRes.ok).toBe(false);
    } finally {
      server.close();
    }
  });
});
