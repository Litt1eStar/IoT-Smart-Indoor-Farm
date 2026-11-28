import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerSafeJsonParser } from '../src/jsonParser.js';

describe('Safe JSON Body Parser', () => {
  it('accepts empty body when Content-Type is application/json', async () => {
    const app = Fastify();
    registerSafeJsonParser(app);
    app.post('/test', async (req) => ({ body: req.body }));

    const emptyRes = await app.inject({
      method: 'POST',
      url: '/test',
      headers: { 'content-type': 'application/json' },
      payload: '',
    });
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.json()).toEqual({ body: {} });

    const validRes = await app.inject({
      method: 'POST',
      url: '/test',
      headers: { 'content-type': 'application/json' },
      payload: '{"ok":true}',
    });
    expect(validRes.statusCode).toBe(200);
    expect(validRes.json()).toEqual({ body: { ok: true } });

    const invalidRes = await app.inject({
      method: 'POST',
      url: '/test',
      headers: { 'content-type': 'application/json' },
      payload: '{bad',
    });
    expect(invalidRes.statusCode).toBe(400);
  });
});
