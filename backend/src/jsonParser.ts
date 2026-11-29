import type { FastifyInstance } from 'fastify';

/**
 * Allows empty or whitespace-only bodies when Content-Type: application/json is sent,
 * preventing Fastify FST_ERR_CTP_EMPTY_JSON_BODY (400 Bad Request) on bodyless POST calls.
 */
export function registerSafeJsonParser(app: FastifyInstance): void {
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : '';
    (req as any).rawBody = raw;
    const text = raw.trim();
    if (!text) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch (err: any) {
      const parseErr = Object.assign(new Error(err?.message || 'Invalid JSON body'), {
        statusCode: 400,
      });
      done(parseErr, undefined);
    }
  });
}
