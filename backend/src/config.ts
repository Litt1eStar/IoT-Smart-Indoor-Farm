export const config = {
  port: Number(process.env.PORT || 3000),
  databaseUrl:
    process.env.DATABASE_URL || 'postgresql://farm:local_dev_pg_pass@127.0.0.1:15432/smartfarm',
  mqttUrl: process.env.MQTT_URL || 'mqtt://127.0.0.1:1883',
  mqttUser: process.env.MQTT_USER || 'farm_device',
  mqttPassword: process.env.MQTT_PASSWORD || '',
  shelfId: process.env.SHELF_ID || 'shelf-1',
  tankCapacityMl: Number(process.env.TANK_CAPACITY_ML || 5000),
  pumpFlowMlPerSec: Number(process.env.PUMP_FLOW_ML_PER_SEC || 25),
  manualOverrideMinutes: Number(process.env.MANUAL_OVERRIDE_MINUTES || 30),
  lineChannelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || '',
  lineTargetUserId: process.env.LINE_TARGET_USER_ID || '',
  lineChannelSecret: process.env.LINE_CHANNEL_SECRET || '',
  lineUpcomingMinutes: Math.max(5, Number(process.env.LINE_UPCOMING_MINUTES || 30)),
  lineApiBaseUrl: (process.env.LINE_API_BASE_URL || 'https://api.line.me/v2/bot').replace(/\/+$/, ''),
};
