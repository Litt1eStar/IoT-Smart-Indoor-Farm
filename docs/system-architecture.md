# Smart Indoor Farm — System Architecture

Source of truth: `docs/smart-farm-summary.md` §4–§5, `docker-compose.yml`, `backend/src/*`, `db/01_schema.sql`, `frontend/nginx.conf`, `firmware/esp32_mqtt_farm/esp32_mqtt_farm.ino`.
For physical wiring see `docs/wiring.md`.

---

## 1. High-Level Overview

The system has four layers:

| Layer | Runs on | Role |
| --- | --- | --- |
| **Edge** | ESP32 (one board on an expansion board) | Reads 2× DHT22 and the XKC-Y25-V water sensor, drives 5 relays (2 pumps, 2 fans, lights), and enforces safety locally |
| **Messaging** | Eclipse Mosquitto 2 (Docker) | MQTT broker on port 1883 with username and password, connecting the ESP32 and the backend |
| **Server** | Node.js + TypeScript (Fastify) backend + PostgreSQL 16 / TimescaleDB (Docker) | Grow-stage logic, automation, agronomic calculations, storage, REST + WebSocket API, LINE alerts |
| **Presentation** | React (Vite + Tailwind) served by Nginx (Docker) | Real-time dashboard. Nginx also reverse-proxies `/api` and `/ws` to the backend |

**Hosting:** The production host is a **DigitalOcean Droplet**. The plan to move the stack to a Raspberry Pi 5 was cancelled on 30 Nov 2026, and the ESP32 at the university connects to the Droplet over the internet. The same Compose stack can still run on a Pi, and the migration script is `scripts/migrate-droplet-to-pi.sh`.

```
┌──────────────── Edge (Grow shelf) ─────────────────┐
│  DHT22 #1 ─┐                     ┌─► Pump #1 / #2    │
│  DHT22 #2 ─┼─► ESP32 (Wi-Fi) ───┼─► Fan #1 / #2     │
│  XKC-Y25-V ┘   LittleFS buffer   └─► Grow lights     │
└───────────────────┬────────────────────────────────┘
                    │ MQTT (TCP 1883, user/pass)
┌───────────────────▼──── Docker Compose host (Droplet) ───────────────────┐
│  mosquitto ◄──► backend (Fastify :3000) ◄──► timescaledb (PG16 :5432)     │
│                    ▲   │                                                  │
│          REST + WS │   ├──► LINE Messaging API (HTTPS, outbound)          │
│                    │   └ all 4 containers' stdout ─► Grafana Cloud Loki   │
│  frontend (Nginx :80) ── /api/* , /ws → backend ; / → React SPA          │
└───────────────────┬───────────────────────────────────────────────────────┘
                    │ HTTP / WebSocket
              Browser (desktop / tablet / mobile)       LINE app (user/group)
```

---

## 2. Docker Compose Services

| Service | Image / build | Container | Ports | Volumes | Health / depends |
| --- | --- | --- | --- | --- | --- |
| `mosquitto` | `eclipse-mosquitto:2` | `smartfarm-mosquitto` | `${MQTT_PORT:-1883}:1883` (public, so the ESP32 can reach it) | `mosquitto.conf`, `entrypoint.sh` (creates the password file from `MQTT_USER`/`MQTT_PASSWORD`), `mosquitto_data`, `mosquitto_log` | Health check subscribes to `$SYS/broker/uptime` |
| `timescaledb` | `timescale/timescaledb:latest-pg16` | `smartfarm-timescaledb` | `127.0.0.1:5432` (local only) | `./db` → init scripts, `timescaledb_data` | `pg_isready` |
| `backend` | `./backend` (Node.js/TS) | `smartfarm-backend` | `127.0.0.1:3000` (local only) | — | Waits for mosquitto + timescaledb to be healthy |
| `frontend` | `./frontend` (React build + Nginx) | `smartfarm-frontend` | `${HTTP_PORT:-80}:80` | — | Depends on backend |

All services use `restart: unless-stopped` and json-file logs capped at 10 MB × 3 files. `TZ` defaults to `Asia/Bangkok`.

**Droplet host ports:** the Droplet also hosts other sites behind a shared **Caddy** proxy that owns ports 80/443, so `.env` there maps the frontend to `8080`, Mosquitto to `1884` and the backend to `127.0.0.1:13000`.

**Central logging (optional override):** `docker-compose.logging.yml` switches the 4 services to the Docker `loki` logging driver, which ships their logs to **Grafana Cloud Loki**. See §9 and `docs/logging.md`.

**Configuration (`.env`):** `MQTT_USER`, `MQTT_PASSWORD`, `POSTGRES_*`, `SHELF_ID` (default `shelf-1`), `TANK_CAPACITY_ML`, `PUMP_FLOW_ML_PER_SEC`, `MANUAL_OVERRIDE_MINUTES` (default 30), `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_CHANNEL_SECRET`, `LINE_TARGET_USER_ID`, `LINE_UPCOMING_MINUTES`, `LINE_API_BASE_URL`, `LOCAL_BIND_IP`, `LOKI_URL` (logging override only).

---

## 3. Edge Layer — ESP32 Firmware

File: `firmware/esp32_mqtt_farm/esp32_mqtt_farm.ino` (credentials in `secrets.h`, which is not committed).

| Function | Detail |
| --- | --- |
| Scheduling | Non-blocking `millis()` loop with no `delay()` |
| Sensors | DHTesp library. The two DHT22s are read alternately every 1.25 s, so each sensor is read every 2.5 s (DHT22 needs ≥ 2 s). The last good value is kept when a read fails |
| Telemetry | Publishes every **2 s** to `farm/shelf-1/telemetry` |
| Actuators | Pumps and fans on Active LOW relays (GPIO 33/25/26/27). Lights on GPIO 21 (Active HIGH module) |
| Pump safety | Every pump run takes `duration_ms` (default 10 000, ceiling `PUMP_MAX_MS = 30000`). Both pumps cut off immediately if GPIO 23 reads `LOW` (tank empty) |
| Offline resilience | Stores the retained `config` in LittleFS (`/config.json`). After **3 min** without the server it switches to local fallback control (light schedule, watering schedule, fan hysteresis) using NTP time. Telemetry is buffered to `/offline_log.jsonl` (max 120 lines, one per 60 s) and replayed on reconnect |
| Reconnect | Wi-Fi retries every 10 s and MQTT every 5 s. LWT on `status` = `offline` |
| State persistence | Light state is remembered across a reset |

---

## 4. MQTT Contract

Prefix: `farm/{SHELF_ID}/`, with `shelf-1` by default.

| Topic | Direction | QoS / Retain | Payload |
| --- | --- | --- | --- |
| `farm/shelf-1/telemetry` | ESP32 → backend | 0 / no | `{"t1","h1","dht1_ok","t2","h2","dht2_ok","t_avg","h_avg","water_present","uptime_s"}` |
| `farm/shelf-1/state` | ESP32 → backend | retained | `{"pump1","pump2","fan1","fan2","light","water_present","source"}`, sent the moment any relay changes. `source` = `manual` / `auto` / `boot` … |
| `farm/shelf-1/status` | ESP32 → backend | retained (+ LWT) | `online` / `offline` |
| `farm/shelf-1/actuators` | backend → ESP32 | 1 / no | e.g. `{"pump1":true,"pump2":true,"duration_ms":10000}`, `{"fan1":true,"fan2":true}`, `{"light":true}` |
| `farm/shelf-1/config` | backend → ESP32 | 1 / **retained** | Current stage targets: `stage_key`, `light_hours_per_day`, `light_on_hour`, `watering_hours`, `watering_duration_ms`, `temp_max_c`, `rh_max_pct`, `rh_hysteresis_pct`, `periodic_fan_minutes_per_hour` |

---

## 5. Backend (Node.js + TypeScript, Fastify)

### 5.1 Modules

| File | Responsibility |
| --- | --- |
| `index.ts` | Bootstraps Fastify, DB, MQTT and WebSocket. Runs `runStageAndOverrideScheduler` every **30 s** |
| `config.ts` | Reads environment variables |
| `db.ts` | `pg` pool, `ensureSystemState()`, queries |
| `mqttClient.ts` | Subscribes to `telemetry`/`state`/`status` and handles each topic. Publishes `actuators` and the retained `config`. Detects state changes for alerts and broadcasts over WS |
| `agronomic.ts` | `calculateDewPointC`, `calculateVpdKpa`, `evaluateMoldRisk`, `mergeDualDht` (average + NaN failover + divergence check), `evaluateBinaryWaterStatus`, `shouldPersistTelemetry`, `updateHighHumidityStreakMinutes` |
| `automationEngine.ts` | `evaluateAutomationTick` decides light / fan / watering per stage (fan hysteresis, periodic air exchange, mold-risk fans on). `evaluateStageConflict` checks manual commands against the current stage |
| `batchRules.ts` | Batch lifecycle rules: soak 8–24 h, blackout hours, stage confirmation and extension, yield ratio |
| `scheduler.ts` | Stage transitions, manual-override expiry (`MANUAL_OVERRIDE_MINUTES`), and the automation tick |
| `stageNotifications.ts` | Upcoming-task reminders (30 min for short stages, 60 min for multi-day stages), a reminder every 2 h when overdue, and the 12 h no-water period before harvest |
| `lineNotifier.ts` | LINE Messaging API push (`/v2/bot/message/push`) |
| `routes/api.ts` | REST endpoints |
| `routes/ws.ts` | `/ws` WebSocket and `broadcastWs()` |
| `jsonParser.ts` | Accepts an empty JSON body on POST requests |

### 5.2 Telemetry pipeline

```
MQTT telemetry (every 2 s)
  → parse → mergeDualDht (avg / failover / |ΔT|>2°C or |ΔRH|>8% → alert)
  → VPD, Dew Point, Mold Risk, high-RH streak
  → in-memory "latest" cache
  → broadcastWs('telemetry', …)                (every message, real-time)
  → INSERT sensor_telemetry                    (once a minute, or right away on an event or alert)
  → alerts (water empty / restored, mold risk, sensor degraded, offline) → DB + WS + LINE
```

### 5.3 REST API (via Nginx at `/api/…`)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness check |
| GET | `/api/profiles` | Plant profiles and stages |
| GET | `/api/overview` | Live snapshot: latest sensors, derived metrics, actuator state, active batch, alerts |
| POST | `/api/actuators` | Manual command. Starts a manual override for `MANUAL_OVERRIDE_MINUTES` |
| POST | `/api/actuators/auto` | End the override and return to automatic control |
| POST | `/api/water/refill` | Log a tank refill |
| POST | `/api/alerts/:id/read`, `/api/alerts/read-all` | Mark alerts as read |
| GET / POST | `/api/batches` | Batch history / start a batch (seed weight in g) |
| — | `/api/batches/:id/soak-hours`, `/blackout-hours` | Change soak (8–24 h) or blackout duration |
| POST | `/api/batches/:id/confirm-stage`, `/extend` | Confirm moving to the next stage / extend the current stage |
| POST | `/api/batches/:id/harvest`, `/cancel` | Close a batch with the fresh yield (kg) → yield ratio / cancel with a reason |
| — | `/api/batches/:id/notes` | Batch notes |
| GET | `/api/health-stats` | ESP32 uptime, disconnect count, read failures, DHT divergence, pump and light runtime hours |
| POST | `/api/line/test` | Send a LINE test message |
| POST | `/api/line/webhook` | LINE webhook that records the Group/User ID |

### 5.4 WebSocket `/ws` events

`telemetry`, `actuator_state`, `device_status` (`{online}`), `alert`.

---

## 6. Database — PostgreSQL 16 + TimescaleDB

Initialised from `db/01_schema.sql` and `db/02_seed_profiles_and_history.sql`.

| Object | Type | Content |
| --- | --- | --- |
| `plant_profiles` | table | Crop profile (sunflower microgreens) |
| `plant_stages` | table | Per-stage targets: light hours / on-hour, watering hours and duration, temp/RH limits, hysteresis, periodic fan |
| `batches` | table | Grow cycle: seed weight, current stage, timestamps, yield, status (active / harvested / cancelled) |
| `batch_stage_logs` | table | Stage history: planned vs actual, confirmations, extensions |
| `batch_notes` | table | Free-text notes per batch |
| `alerts` | table | Every alert, with severity and read flag |
| `system_state` | table | Singleton runtime state (override expiry, counters, …) |
| `sensor_telemetry` | **hypertable** (7-day chunks) | t1/h1/t2/h2/avg, VPD, dew point, water status |
| `actuator_events` | **hypertable** | Each relay change with its source (manual / auto / safety) |
| `telemetry_15min` | continuous aggregate | avg/min/max per 15 min, used for 24 h charts |
| `telemetry_hourly` | continuous aggregate | avg/min/max per hour, used for full-cycle (7–10 day) charts |

Policies: refresh policies on both aggregates and **compression after 14 days** on both hypertables. Charts use `time_bucket_gapfill()` + `locf()`. `% time in range` is computed in SQL.

---

## 7. Frontend (React + Vite + Tailwind, served by Nginx)

`nginx.conf` routes: `/` → SPA static files, `/api/` → `backend:3000`, `/ws` → `backend:3000/ws` (WebSocket upgrade).

| Component | Shows |
| --- | --- |
| `App.tsx` / `api.ts` | Tab shell, REST client, WS subscription. "Console" lab-instrument theme with dark/light modes |
| `LiveOverview.tsx` | Current stage, next task, live sensors (per point + average), VPD / Dew Point / Mold Risk badges, tank status (water / empty), unread alerts |
| `TelemetryCharts.tsx` | Temp / RH / VPD charts (5 min live, 24 h, whole cycle) with target bands and event markers |
| `ActuatorControls.tsx` | 5-relay panel: manual control, override countdown, return to auto, stage-conflict bottom sheet |
| `BatchStepper.tsx`, `BatchTimelineRail.tsx` | Batch lifecycle: start, confirm, extend, harvest, cancel, plan vs actual timeline |
| `BatchComparison.tsx` | History: seed g, yield kg, yield ratio, days, average climate, % in range, light hours / pump time |
| `SystemHealth.tsx` | Device health stats + LINE test button |

---

## 8. Key End-to-End Flows

1. **Real-time monitoring:** ESP32 → `telemetry` → backend (calculate, cache) → WS → dashboard updates within about 2 s. Data is saved to the DB once a minute.
2. **Manual watering:** Dashboard → `POST /api/actuators {pump1,pump2,duration_ms}` → backend checks for a stage conflict, starts the override, logs the event → MQTT `actuators` → ESP32 runs the pumps for `duration_ms` (≤ 30 s) unless the tank is empty → `state` → WS `actuator_state`.
3. **Automation (every 30 s):** scheduler → `evaluateAutomationTick` (lights to schedule, fan hysteresis e.g. on at 77 % / off at 72 %, hourly air exchange, both fans on for mold risk) → MQTT commands. Skipped while a manual override is active.
4. **Stage change:** user confirms or the timer expires → batch stage updated → `publishStageConfig` sends the retained `config` → ESP32 saves it to LittleFS.
5. **Server outage:** after 3 min offline the ESP32 runs the stored config by itself and buffers telemetry. On reconnect it replays the buffer, and the LWT / `online` status reaches the dashboard and LINE.
6. **Safety / alerts:** tank empty → ESP32 cuts the pumps on the spot. Backend raises an alert → DB + WS + LINE push. This also covers mold risk, sensor fault or divergence, ESP32 offline and stage reminders.

---

## 9. Security & Operations

- MQTT requires a username and password (`allow_anonymous false`). Postgres and the backend bind to `127.0.0.1`, so only port 80 (web) and port 1883 (MQTT) are public.
- Secrets stay in `.env` / `secrets.h` and are never committed.
- LINE uses the free quota (200 messages/month), so only important events are pushed.
- Deployment: `git pull` on the host, then `docker compose -f docker-compose.yml -f docker-compose.logging.yml up -d --build`.
- **Central logging:** the Docker `loki` plugin runs inside `dockerd` (no extra container, because the Droplet has only 458 MiB of RAM). It pushes the stdout of all 4 containers over HTTPS to **Grafana Cloud Loki** (free tier, 14-day retention) in `non-blocking` mode, and a local copy is kept for `docker compose logs`. Logs are labelled `project=smartfarm` plus `compose_service`, `host`, `filename` and `source`, and are searched in Grafana Explore, e.g. `{compose_service="backend"} |= "error"`.

| External service | Direction | Protocol |
| --- | --- | --- |
| LINE Messaging API | backend → LINE (+ webhook back) | HTTPS |
| Grafana Cloud Loki | Docker host → Grafana Cloud | HTTPS |
