import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import { config } from './config.js';
import { ensureSystemState, pool } from './db.js';
import { registerSafeJsonParser } from './jsonParser.js';
import { startMqttBridge } from './mqttClient.js';
import { registerApiRoutes } from './routes/api.js';
import { registerWsRoute } from './routes/ws.js';
import { runStageAndOverrideScheduler } from './scheduler.js';

const app = Fastify({ logger: true });

await app.register(cors, { origin: true });
await app.register(websocket);
registerSafeJsonParser(app);
await registerWsRoute(app);
await registerApiRoutes(app);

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
