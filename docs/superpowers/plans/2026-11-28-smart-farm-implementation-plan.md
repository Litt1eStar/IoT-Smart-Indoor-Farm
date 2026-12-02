# Smart Indoor Farm Implementation Plan (Countdown to 4 Dec 2026, 13:30)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete Smart Indoor Farm system (ESP32 MQTT firmware, Mosquitto + TimescaleDB + Fastify backend + React dashboard, deployed first on DigitalOcean Droplet this weekend and migrated to Raspberry Pi 5 on Monday) with a live tray of sunflower microgreens ready for the presentation on **Friday, 4 December 2026 at 13:30**.

**Architecture:** An ESP32 edge controller reads 2× DHT22 sensors and 1× XKC-Y25-V water level sensor, drives 2 bottom-watering pumps (Left/Right tray zones with `duration_ms` pulses), 2 ventilation fans (Intake/Exhaust), and 1 mechanical grow-light relay, syncing active stage rules to LittleFS via MQTT (`farm/shelf-1/#`). A Docker Compose stack runs Eclipse Mosquitto, PostgreSQL 16 + TimescaleDB (hypertables + continuous aggregates), a Fastify TypeScript backend (automation engine, VPD/Dew Point/Mold Risk calculator, water dead-reckoning, WebSocket streaming, LINE Messaging API alerts), and a React + Vite + Tailwind dashboard served via Nginx.

**Tech Stack:** ESP32 (Arduino C++, `DHTesp`, `PubSubClient`, `ArduinoJson`, `LittleFS`), Docker Compose, Eclipse Mosquitto 2, TimescaleDB (`timescale/timescaledb:latest-pg16`), Node.js 20 + TypeScript + Fastify + `pg` + `mqtt` + `@fastify/websocket` + Vitest, React 18 + TypeScript + Vite + Tailwind CSS + Recharts.

**Spec:** `docs/smart-farm-summary.md`

---

## Timeline & Daily Milestone Tracker (28 Nov – 4 Dec 2026)

- [ ] **Day 1 — Sat 28 Nov (Today): Physical Seed Soak + Infra & ESP32 Firmware (Tasks 1–2)**
  - [ ] **[Physical]** Soak 140g dry sunflower seeds for 6–8 hours, rinse floating seeds, sow into 50 cm tray, mist medium, and cover with weighted blackout tray (1–2 kg).
  - [x] **[Software]** Complete Task 1 (Docker Compose + Mosquitto + TimescaleDB schema & seed data).
  - [x] **[Software]** Complete Task 2 (`esp32_mqtt_farm.ino` firmware + simulator script).
  - [x] **[Deploy]** Run Docker stack on **DigitalOcean Droplet** (`ports 80, 1883`), flash ESP32 with `MQTT_HOST = <DROPLET_IP>`, verify live telemetry logging every 1 minute.
- [ ] **Day 2 — Sun 29 Nov: Backend Engine & React Dashboard (Tasks 3–4)**
  - [ ] **[Physical]** Blackout Day 1 — keep covered, no bottom-watering, verify DHT22 #1 & #2 readings.
  - [x] **[Software]** Complete Task 3 (Fastify backend: agronomic formulas, MQTT bridge, automation loop, batch lifecycle API, manual override with 30-min auto-revert, WebSocket broadcast, LINE Messaging API).
  - [x] **[Software]** Complete Task 4 (React Dashboard: Live Overview, Batch Stepper & Override Modal, 24h/Batch Charts with Event Markers, Batch History Comparison, System Health).
  - [x] **[Deploy]** Update DigitalOcean Droplet stack and start **Batch #4 (Live Physical Batch)** in the web UI.
  - [x] **[Software]** Task 4b dashboard redesign (Console theme): all 4 tabs, light/dark mode.
- [ ] **Day 3 — Mon 30 Nov: Lab Migration to Raspberry Pi 5 (Task 5)**
  - [ ] **[Physical]** Blackout Day 2 — seedlings pushing against top tray.
  - [ ] **[Lab Ops]** Install Tailscale on Raspberry Pi 5 (`sudo tailscale up --ssh`) and record permanent Tailscale IP (`100.x.y.z`).
  - [ ] **[Lab Ops]** Clone repo on Raspberry Pi 5, run `docker compose up -d --build`, export Saturday–Monday TimescaleDB telemetry from Droplet to Pi, and update ESP32 `MQTT_HOST` to Pi IP.
- [ ] **Day 4 — Tue 1 Dec: Uncover Tray + Hardware Enclosure**
  - [ ] **[Physical / Web UI]** Blackout Day 3 complete (~3–5 cm tall) → Remove blackout cover tray and click **"ยืนยันขั้นตอน: เปิดถาดครอบ"** on the dashboard so the system transitions to the **Light & Bottom-Watering Phase (Days 4–7)**.
  - [ ] **[Hardware]** Mount PSU (with fuses), ESP32 expansion board, 4-ch relay, 1-ch relay, and Quick Connectors inside the waterproof box with cable glands.
- [ ] **Day 5 — Wed 2 Dec: End-to-End Stress Test & Demo Scenarios**
  - [ ] **[Physical]** Light Phase Day 5 — cotyledons greening rapidly under 12–16h grow lights + bottom-watering pulses.
  - [ ] **[Testing]** Verify all live presentation demo scenarios:
    1. Manual override warning modal & 30-min countdown timer.
    2. Timed pump pulse (`duration_ms: 10000`) + automatic dry-tank cutoff when XKC-Y25-V is removed from water.
    3. High humidity / Mold Risk alert pushing notification to LINE and turning on both fans.
    4. Historical batch comparison table & charts (3 seeded past batches vs. current live batch).
- [ ] **Day 6 — Thu 3 Dec: Pre-Harvest Cutoff & Presentation Prep**
  - [ ] **[Physical]** Light Phase Day 6 — lush green microgreens (~8 cm). System automatically disables bottom-watering 12 hours before planned harvest.
  - [ ] **[Presentation]** Record a 2-minute backup screen+hardware video in case of campus network issues, and finalize slides.
- [ ] **Day 7 — Fri 4 Dec (13:30 Deadline): Presentation Day**
  - [ ] **[Live Demo]** Present live green sunflower microgreen tray + real-time dashboard, trigger live actuator/alert demo, harvest & weigh yield (kg), enter weight into Web UI to compute **Yield Ratio (3.5–4.5x)** and close the batch live.

---

## Global Constraints

- **ESP32 Pinout (Active Low Relays):**
  - `DHT1_PIN = 4` (DHT22 #1, Canopy/Tray zone, 3.3V)
  - `DHT2_PIN = 18` (DHT22 #2, Top/Exhaust zone, 3.3V)
  - `WATER_PIN = 23` (XKC-Y25-V, `HIGH` = water present, `LOW` = empty)
  - `PUMP1_PIN = 33` (4-ch Relay IN1, Left Tray Zone, Active `LOW`)
  - `PUMP2_PIN = 25` (4-ch Relay IN2, Right Tray Zone, Active `LOW`)
  - `FAN1_PIN = 26` (4-ch Relay IN3, Intake Fan, Active `LOW`)
  - `FAN2_PIN = 27` (4-ch Relay IN4, Exhaust Fan, Active `LOW`)
  - `LIGHT_PIN = 21` (1-ch Mechanical Relay, Grow Lights, Active `HIGH` per physical relay wiring)
- **Pump Safety:** Hard maximum runtime per command `PUMP_MAX_MS = 30000` (default pulse `10000` ms). Pumps must refuse to start or stop immediately if `digitalRead(WATER_PIN) != HIGH`.
- **MQTT Topics:**
  - `farm/shelf-1/telemetry` (ESP32 → Broker, every 2s live via WebSocket, persisted to TimescaleDB every 60s, JSON)
  - `farm/shelf-1/actuators` (Server → ESP32, JSON with optional `duration_ms` and `source: "manual" | "auto"`)
  - `farm/shelf-1/config` (Server → ESP32, Retained JSON with current stage rules persisted to LittleFS)
  - `farm/shelf-1/status` (ESP32 LWT + Birth, Retained `"online"` or `"offline"`)
  - `farm/shelf-1/state` (ESP32 → Broker, Retained JSON on every relay state change)
- **Database:** PostgreSQL 16 + TimescaleDB (`sensor_telemetry` and `actuator_events` as hypertables with 7-day chunk intervals, `telemetry_15min` and `telemetry_hourly` continuous aggregates, 14-day compression policy).

## Review Focus

1. **Wi-Fi / MQTT Disconnect Mid-Watering:** If MQTT disconnects while `pump1` or `pump2` is `ON`, the ESP32 `loop()` must still turn off the pump when `duration_ms` (or `PUMP_MAX_MS`) expires using local `millis()`.
2. **Single DHT22 Failure (`NaN`):** If one DHT22 returns `NaN`, telemetry and control logic must compute averages using the remaining valid sensor and raise a `sensor_degraded` alert instead of crashing or storing `NaN` in TimescaleDB.
3. **Dry Tank Cutoff During Scheduled or Manual Pulse:** If `water_present` becomes `false` before `duration_ms` elapses, both ESP32 and backend must immediately set `pump1 = false, pump2 = false` and emit a `water_empty` critical alert.
4. **Manual Override Expiry & Stage Conflict Warning:** When the user toggles an actuator that conflicts with the current stage (e.g., turning light ON during Blackout stage), the API/UI must flag the conflict, apply `manual_override_until = NOW() + 30 min`, and automatically revert to stage rules once expired.
5. **Pre-Harvest 12-Hour Watering Lockout:** During the final 12 hours of the Light/Growing stage before harvest, automatic scheduled watering pulses must be skipped so the microgreen canopy is dry at harvest.

---

## File Structure

```text
IoT-Final/
├── docker-compose.yml
├── .env.example
├── mosquitto/
│   ├── mosquitto.conf
│   └── entrypoint.sh
├── db/
│   ├── 01_schema.sql
│   └── 02_seed_profiles_and_history.sql
├── firmware/
│   └── esp32_mqtt_farm/
│       └── esp32_mqtt_farm.ino
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── Dockerfile
│   ├── src/
│   │   ├── index.ts
│   │   ├── config.ts
│   │   ├── types.ts
│   │   ├── agronomic.ts
│   │   ├── db.ts
│   │   ├── mqttClient.ts
│   │   ├── automationEngine.ts
│   │   ├── lineNotifier.ts
│   │   └── routes/
│   │       ├── api.ts
│   │       └── ws.ts
│   └── tests/
│       ├── agronomic.test.ts
│       └── automationEngine.test.ts
├── frontend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── types.ts
│       ├── api.ts
│       └── components/
│           ├── LiveOverview.tsx
│           ├── BatchStepper.tsx
│           ├── ActuatorControls.tsx
│           ├── TelemetryCharts.tsx
│           ├── BatchComparison.tsx
│           └── SystemHealth.tsx
└── scripts/
    ├── simulate-esp32.ts
    └── migrate-droplet-to-pi.sh
```

---

### Task 1: Docker Infrastructure, Mosquitto & TimescaleDB Schema

**Files:**
- Create: `docker-compose.yml`
- Create: `.env.example`
- Create: `mosquitto/mosquitto.conf`
- Create: `mosquitto/entrypoint.sh`
- Create: `db/01_schema.sql`
- Create: `db/02_seed_profiles_and_history.sql`

**Interfaces:**
- Produces:
  - TimescaleDB tables: `plant_profiles`, `plant_stages`, `batches`, `batch_stage_logs`, `batch_notes`, `sensor_telemetry` (hypertable), `actuator_events` (hypertable), `alerts`, `system_state`.
  - Continuous aggregates: `telemetry_15min`, `telemetry_hourly`.
  - Seeded profile `'sunflower-microgreen'` (6 stages matching Section 3 of spec) and 3 historical batches (2 completed, 1 cancelled due to mold) for presentation comparison.

- [x] **Step 1: Create `.env.example` and `docker-compose.yml`**
  Define services `mosquitto` (port `1883`), `timescaledb` (`timescale/timescaledb:latest-pg16`, port `5432` bound to `127.0.0.1` via `${LOCAL_BIND_IP:-127.0.0.1}`), `backend` (port `3000` bound to `127.0.0.1`), and `frontend` (port `80`), all with `restart: unless-stopped`, JSON file log rotation (`max-size: "10m"`, `max-file: "3"`), `${VAR:?}` required-secret guards for `MQTT_USER`, `MQTT_PASSWORD`, and `POSTGRES_PASSWORD`, and DigitalOcean Cloud Firewall rules documented in `.env.example` for public ports `1883` and `80`.

- [x] **Step 2: Create `mosquitto/mosquitto.conf` and `mosquitto/entrypoint.sh`**
  Configure `listener 1883`, `allow_anonymous false`, `persistence true`, and generate `/mosquitto/config/passwd` from `MQTT_USER` and `MQTT_PASSWORD` environment variables on container startup.

- [x] **Step 3: Write `db/01_schema.sql` with TimescaleDB hypertables, continuous aggregates, and compression**
  Create `CREATE EXTENSION IF NOT EXISTS timescaledb;`, relational tables (`plant_profiles`, `plant_stages`, `batches` with `seed_weight_g` and `yield_kg`, `batch_stage_logs`, `batch_notes`, `alerts`, `system_state` with `tank_capacity_ml`, `water_used_ml`, `last_refill_at`, `manual_override_until`), hypertables `sensor_telemetry` and `actuator_events` (`chunk_time_interval => INTERVAL '7 days'`), continuous aggregates `telemetry_15min` and `telemetry_hourly`, and `add_compression_policy('sensor_telemetry', INTERVAL '14 days')`.

- [x] **Step 4: Write `db/02_seed_profiles_and_history.sql`**
  Insert the 6-stage Sunflower Microgreen profile (Soak 6–8h, Sow & Cover 120–150g, Blackout 3d with 0 watering and max RH 80%, Uncover tray, Light Growth 4d with 14h light / 2×10s bottom-watering / target RH 50–70% / hysteresis 2% / 12h pre-harvest dry lockout, Harvest Day 7–9) plus 3 realistic historical batches with hourly telemetry so the comparison dashboard works immediately.

- [x] **Step 5: Verify database & Mosquitto containers boot and initialize schema**
  Run: `docker compose up -d mosquitto timescaledb && docker compose exec timescaledb psql -U farm -d smartfarm -c "\dt" -c "SELECT count(*) FROM plant_stages;"`
  Expected: All tables listed and `count = 6` stages for sunflower microgreens.

- [x] **Step 6: Commit**
  ```bash
  git add docker-compose.yml .env.example mosquitto/ db/
  git commit -m "feat(infra): add Docker Compose, Mosquitto auth, and TimescaleDB schema with seed data"
  ```

---

### Task 2: ESP32 MQTT Firmware & Hardware Simulator

**Files:**
- Create: `firmware/esp32_mqtt_farm/esp32_mqtt_farm.ino`
- Create: `scripts/simulate-esp32.ts`

**Interfaces:**
- Consumes: MQTT topics `farm/shelf-1/actuators` and `farm/shelf-1/config`.
- Produces:
  - `farm/shelf-1/telemetry`:
    ```json
    {
      "t1": 27.4, "h1": 68.2, "dht1_ok": true,
      "t2": 27.8, "h2": 66.5, "dht2_ok": true,
      "t_avg": 27.6, "h_avg": 67.35,
      "water_present": true,
      "uptime_s": 3600
    }
    ```
  - `farm/shelf-1/state` (Retained):
    ```json
    {
      "pump1": false, "pump2": false,
      "fan1": true, "fan2": true,
      "light": true,
      "water_present": true,
      "source": "auto"
    }
    ```
  - `farm/shelf-1/status` (Retained LWT): `"online"` / `"offline"`

- [x] **Step 1: Implement `firmware/esp32_mqtt_farm/esp32_mqtt_farm.ino`**
  Build from the hardware-verified `test-sensor/test-sensor.ino` pinout and `pumpSafety()` logic, migrating from `DHT.h` to `DHTesp` (reading sensors sequentially ≥2.5s apart per Spec §9 to avoid `Interrupt wdt timeout` resets), since no prior `esp32_mqtt_farm.ino` exists in the repo (`DHT1=4`, `DHT2=18`, `WATER=23`, `PUMP1=33`, `PUMP2=25`, `FAN1=26`, `FAN2=27`, `LIGHT=21`, all relays Active Low). Add:
  - Non-blocking Wi-Fi + MQTT reconnect (`PubSubClient`) with LWT on `farm/shelf-1/status`.
  - NTP time sync (`configTime(7 * 3600, 0, "pool.ntp.org")`).
  - LittleFS persistence of `/config.json` received on `farm/shelf-1/config` and offline telemetry ring buffer (`/offline_log.jsonl`) flushed on reconnect.
  - Non-blocking `duration_ms` timer per pump (`PUMP_MAX_MS = 30000` ceiling) and immediate cutoff when `digitalRead(WATER_PIN) != HIGH`.
  - Local fallback automation loop (hysteresis fan control + photoperiod schedule) when MQTT has been disconnected for >3 minutes.
  - Serial Monitor commands (`S`, `1`-`5`, `0`) preserved so local USB debugging still works alongside MQTT.

- [x] **Step 2: Implement `scripts/simulate-esp32.ts` for testing edge cases & demo triggers**
  Write a Node/TypeScript CLI script that connects to Mosquitto and simulates normal 1-min telemetry plus interactive keypress triggers (`m` = high mold risk 29.5°C / 84% RH, `w` = water tank empty, `d` = DHT22 #2 `NaN` failure, `n` = normal conditions).

- [x] **Step 3: Verify simulator against local Mosquitto**
  Run: `npx tsx scripts/simulate-esp32.ts --once`
  Expected: Connects to `mqtt://localhost:1883`, publishes `"online"` to `farm/shelf-1/status` and valid JSON to `farm/shelf-1/telemetry` and `farm/shelf-1/state`.

- [x] **Step 4: Commit**
  ```bash
  git add firmware/ scripts/simulate-esp32.ts
  git commit -m "feat(edge): add ESP32 MQTT firmware with LittleFS fallback and simulator script"
  ```

---

### Task 3: Backend Core — Agronomic Formulas, Automation Engine, API & WebSocket

**Files:**
- Create: `backend/package.json`
- Create: `backend/tsconfig.json`
- Create: `backend/Dockerfile`
- Create: `backend/src/types.ts`
- Create: `backend/src/config.ts`
- Create: `backend/src/agronomic.ts`
- Create: `backend/src/db.ts`
- Create: `backend/src/lineNotifier.ts`
- Create: `backend/src/automationEngine.ts`
- Create: `backend/src/mqttClient.ts`
- Create: `backend/src/routes/api.ts`
- Create: `backend/src/routes/ws.ts`
- Create: `backend/src/index.ts`
- Test: `backend/tests/agronomic.test.ts`
- Test: `backend/tests/automationEngine.test.ts`

**Interfaces:**
- Produces functions in `backend/src/agronomic.ts`:
  - `calculateDewPointC(tempC: number, rhPercent: number): number`
  - `calculateVpdKpa(tempC: number, rhPercent: number): number`
  - `evaluateMoldRisk(tempC: number, rhPercent: number, highHumidityMinutes: number): 'low' | 'medium' | 'high'`
  - `mergeDualDht(t1: number | null, h1: number | null, t2: number | null, h2: number | null): { tAvg: number | null; hAvg: number | null; divergenceAlert: boolean; degradedSensor: 'dht1' | 'dht2' | 'both' | null }`
  - `estimateWaterRemainingPercent(capacityMl: number, usedMl: number, waterPresentSensor: boolean): { remainingPercent: number; status: 'ok' | 'nearly_empty' | 'empty' }`
- Produces REST & WebSocket endpoints:
  - `GET /api/overview` (live telemetry, VPD, Dew Point, Mold Risk, water remaining %, active batch & stage, actuator states, manual override countdown, unread alerts)
  - `GET /api/telemetry?range=24h|batch&batchId=<id>` (TimescaleDB `time_bucket_gapfill` + `locf()` series + `% time in range` + batch event notes)
  - `POST /api/actuators` (`{ pump1?, pump2?, fan1?, fan2?, light?, duration_ms?, forceOverride? }` — returns conflict warning if conflicting with active stage unless `forceOverride: true`, sets 30-min manual override timer)
  - `POST /api/water/refill` (resets `water_used_ml = 0`, logs `"เติมน้ำเต็มถัง"` note)
  - `GET /api/batches`, `POST /api/batches` (`{ profileId, seedWeightG }`), `POST /api/batches/:id/confirm-stage`, `POST /api/batches/:id/extend` (`{ hours }`), `POST /api/batches/:id/harvest` (`{ yieldKg, notes? }`), `POST /api/batches/:id/cancel` (`{ reason }`), `POST /api/batches/:id/notes` (`{ note }`)
  - `GET /api/health-stats` (ESP32 uptime, disconnect count, sensor error count, pump/light cumulative runtime hours)
  - `WS /ws` (pushes `telemetry`, `actuator_state`, `alert`, `batch_updated` events in real time)

- [x] **Step 1: Write failing unit tests in `backend/tests/agronomic.test.ts` and `backend/tests/automationEngine.test.ts`**
  Test:
  1. `calculateDewPointC(28, 80)` ≈ `24.2°C` and `calculateVpdKpa(28, 80)` ≈ `0.76 kPa`.
  2. `evaluateMoldRisk(29, 82, 125)` returns `'high'` after >120 minutes at `RH > 80%` and `Temp > 28°C`.
  3. `mergeDualDht(27.0, 68.0, null, null)` falls back cleanly to `{ tAvg: 27.0, hAvg: 68.0, degradedSensor: 'dht2' }`, and `mergeDualDht(26.0, 65.0, 29.0, 75.0)` sets `divergenceAlert: true` (`|T1-T2| > 2` and `|RH1-RH2| > 8`).
  4. `estimateWaterRemainingPercent(5000, 4200, true)` returns `{ remainingPercent: 16, status: 'nearly_empty' }`, and `estimateWaterRemainingPercent(5000, 1000, false)` returns `{ remainingPercent: 0, status: 'empty' }`.
  5. Automation engine hysteresis: when stage max RH is `70%` with hysteresis `2%`, fans turn ON at `>= 72%` and stay ON until `<= 68%`; during the final 12 hours before harvest, scheduled watering returns `shouldWater: false`; when manual override is active (`now < manualOverrideUntil`), automatic actuator changes are suppressed except dry-tank pump safety cutoff.

- [x] **Step 2: Run Vitest to verify tests fail**
  Run: `cd backend && npx vitest run`
  Expected: FAIL with missing modules `../src/agronomic` and `../src/automationEngine`.

- [x] **Step 3: Implement `backend/src/agronomic.ts` and `backend/src/automationEngine.ts`**
  Implement Magnus-Tetens dew point and saturation vapor pressure equations, dual-DHT failover & divergence detection, dead-reckoning water consumption tracker (`pump_runtime_s * flow_rate_ml_per_s`), hysteresis fan controller, periodic 3-min/hour air exchange, 2-hour repeat reminder for unconfirmed human stages, and 12-hour pre-harvest watering lockout.

- [x] **Step 4: Run Vitest to verify unit tests pass**
  Run: `cd backend && npx vitest run`
  Expected: PASS (all agronomic and automation engine tests green).

- [x] **Step 5: Implement `db.ts`, `mqttClient.ts`, `lineNotifier.ts`, `routes/api.ts`, `routes/ws.ts`, and `index.ts`**
  Connect Fastify to TimescaleDB and Mosquitto, broadcast all incoming telemetry/state/alert events over `@fastify/websocket`, publish retained `farm/shelf-1/config` whenever the active stage changes, and send critical alerts (water empty, water nearly empty, high mold risk, human stage due, ESP32 offline) via LINE Messaging API (with graceful console fallback when `LINE_CHANNEL_ACCESS_TOKEN` is unset).

- [x] **Step 6: Verify backend builds and passes all tests**
  Run: `cd backend && npm run build && npx vitest run`
  Expected: TypeScript compiles cleanly with 0 errors and all tests pass.

- [x] **Step 7: Commit**
  ```bash
  git add backend/
  git commit -m "feat(backend): add Fastify server, TimescaleDB queries, agronomic metrics, and automation engine"
  ```

---

### Task 4: React Dashboard Frontend

**Files:**
- Create: `frontend/package.json`
- Create: `frontend/tsconfig.json`
- Create: `frontend/vite.config.ts`
- Create: `frontend/Dockerfile`
- Create: `frontend/nginx.conf`
- Create: `frontend/index.html`
- Create: `frontend/src/types.ts`
- Create: `frontend/src/api.ts`
- Create: `frontend/src/components/LiveOverview.tsx`
- Create: `frontend/src/components/BatchStepper.tsx`
- Create: `frontend/src/components/ActuatorControls.tsx`
- Create: `frontend/src/components/TelemetryCharts.tsx`
- Create: `frontend/src/components/BatchComparison.tsx`
- Create: `frontend/src/components/SystemHealth.tsx`
- Create: `frontend/src/App.tsx`
- Create: `frontend/src/main.tsx`

**Interfaces:**
- Consumes: REST API (`/api/*`) and WebSocket (`/ws`) from Task 3.
- Produces: 4-tab responsive Thai-language dashboard matching Section 4.7 of `docs/smart-farm-summary.md`:
  1. **ภาพรวมและสั่งงาน (Live Overview & Controls):** Current stage card, countdown to next action/harvest, Dual DHT22 cards + average + status badges (`อยู่ในช่วง / สูงไป / ต่ำไป`), VPD (kPa), Dew Point (°C), Mold Risk badge, Water Tank gauge (`% คงเหลือ` + sensor status + `"เติมน้ำเต็มถัง"` button), Actuator toggles (Pump #1 Left, Pump #2 Right with duration selector `5s / 10s / 15s`, Fan #1 Intake, Fan #2 Exhaust, Grow Light) with conflict confirmation modal and 30-min override countdown, and unread alerts list.
  2. **รอบการปลูกปัจจุบัน (Current Batch & Charts):** Interactive 6-step sunflower microgreen stepper (confirm human steps, extend automated steps, add timeline observation note, harvest modal with `yield_kg` input & live Yield Ratio preview, cancel batch modal), Photoperiod daily progress bar, and 24h / Full-Batch Recharts graphs (Temperature, Humidity, VPD with optimal range reference bands and event note markers).
  3. **ประวัติและเปรียบเทียบรอบ (Batch History & Comparison):** Table and bar charts comparing Seed Weight (g), Fresh Yield (kg), **Yield Ratio (เท่า)**, Days, Avg Temp/RH, `% Time in Range`, Total Light Hours, and Total Water Used across completed and cancelled batches.
  4. **สุขภาพระบบ (System Health):** ESP32 online status & last seen timestamp, disconnect count, DHT1 vs DHT2 divergence (`Δ°C`, `Δ%RH`) & read failure count, and cumulative operating hours of pumps, fans, and grow lights.

- [x] **Step 1: Scaffold Vite + React + TypeScript + Tailwind + Recharts + Lucide icons in `frontend/`**
  Create `package.json`, `tsconfig.json`, `vite.config.ts`, `nginx.conf` (proxying `/api` and `/ws` to `http://backend:3000`), and `Dockerfile`.

- [x] **Step 2: Implement `types.ts`, `api.ts`, and WebSocket live-sync hook in `App.tsx`**
  Connect to `/ws` on mount, auto-reconnect on drop, and update overview state, actuator statuses, and alert badges in real time without page refresh.

- [x] **Step 3: Implement `LiveOverview.tsx`, `ActuatorControls.tsx`, and `BatchStepper.tsx`**
  Include the conflict-warning modal when a manual command contradicts active stage rules, the timed pulse button for Pump #1 (Left) and Pump #2 (Right), the `"เติมน้ำเต็มถัง"` button, and the human-step confirmation / harvest yield-ratio dialog.

- [x] **Step 4: Implement `TelemetryCharts.tsx`, `BatchComparison.tsx`, and `SystemHealth.tsx`**
  Render Recharts area/line charts with `<ReferenceArea />` for the active stage's optimal temperature & humidity band, `<ReferenceDot />` for observation notes, side-by-side batch Yield Ratio comparison, and hardware health diagnostics.

- [x] **Step 5: Build frontend and verify zero TypeScript / bundle errors**
  Run: `cd frontend && npm install && npm run build`
  Expected: Vite production build succeeds in `frontend/dist`.

- [x] **Step 6: Commit**
  ```bash
  git add frontend/
  git commit -m "feat(frontend): add React dashboard with live WebSocket telemetry, batch stepper, and comparison charts"
  ```

---

### Task 4b: Dashboard Redesign — Console Lab-Instrument Theme (for the 4 Dec presentation)

**Why:** The first dashboard read as a generic light admin template (pills everywhere, orange meaning both brand and alarm, alarms quieter than normal readings). It is projected for the professors on 4 Dec, so it is rebuilt as a lab instrument: a graphite ground, readings set large in a measuring face, and one rule for colour: **amber = a person** (manual override, a step waiting for confirmation, the one primary button), **cool blue = an instrument** (sensor readings, live traces, automatic actions), green/red = status only.

**Files:**
- Modify: `frontend/index.html` (fonts: Host Grotesk + Anuphan for Thai, Atkinson Hyperlegible Mono for measurements; no-flash light/dark script)
- Modify: `frontend/src/tokens.css`, `frontend/src/base.css`, `frontend/src/index.css`, `frontend/tailwind.config.js`
- Modify: `frontend/src/App.tsx`, `frontend/src/types.ts`, and the components under `frontend/src/components/`

**Constraints:** keep every API call, WebSocket handler, form field and tab URL; no backend change; old token names stay as aliases so nothing goes transparent.

- [x] **Step 1: Overview tab (`?tab=overview`)**
  - Red alarm band first when ESP32 is offline, the tank is empty, or a DHT22 fails.
  - Four live readings at display size, each with a strip-chart trace of the last ~5 min of the 2 s WebSocket stream (browser memory only, `TRACE_MAX_POINTS = 150`) over the stage's target band.
  - Water tank shown as binary **มีน้ำ / น้ำหมด** from the XKC-Y25-V (no percentage).
  - Batch timeline rebuilt as a growth program: the 6 stages, a day × 24-hour grid of blackout/light hours, watering pulses (with the pre-harvest dry lockout), the current hour and overdue hours, and the selected stage's recipe.
  - Device controls rebuilt as a relay board (IN1–IN4 on GPIO 33/25/26/27, light relay GPIO 21), each with a switch showing who switched it; pumps lock when the tank is empty.
  - Header shows the time of the last real reading instead of a fixed "สด 2 วินาที"; light/dark toggle saved in `localStorage` (`farm-mode`), dark by default.
  Verify: `cd frontend && npx tsc -b && npm run build`; Hallmark `sloplint --scope app --kept` 0 FAIL with links 1/1, fields 9/9, handlers kept; Playwright: theme toggle persists, relay switches POST `{fan1:true}` / `{light:true}` (intercepted), pump switches disabled with an empty tank, renders checked at 1280×720, 1440×900 and 1920×1080 in both modes.

- [x] **Step 2: Batch tab (`?tab=batch`)** — `BatchStepper.tsx` and `TelemetryCharts.tsx` in the Console system; Recharts restyled with tokens (readings in cool, observation notes as amber markers on all three charts, VPD target band drawn); empty state when every bucket is null.
  Verify: Playwright with all non-GET `/api/**` intercepted: add note → `POST /api/batches/7/notes`, confirm → `POST /api/batches/7/confirm-stage`, cancel → `POST /api/batches/7/cancel`; range and batch selectors fetch `?range=24h|batch&batchId=…`; batch #3 seed data renders all three charts.

- [x] **Step 3: History and health tabs** — `BatchComparison.tsx` and `SystemHealth.tsx` in the Console system (stat rows in the measuring face, yield bars in cool over the 3.5–4.5x band, Dual-DHT bars turn red past the alert ceiling).

- [x] **Step 4: Yield-ratio chart "renders no bars"** — investigated, not a bug: the DOM holds 3 bars with correct heights and they are visible 200 ms after load; the earlier empty screenshot was taken before the data arrived. No code change.
  Found instead (backend, not changed here): the local TimescaleDB's newest `sensor_telemetry` row is 21 Nov (seed data) although the live overview showed readings on 28 Nov, so live telemetry is not being persisted on this stack; check the 60 s persistence path on the Droplet.

- [x] **Step 5: Commit**
  ```bash
  git add frontend/ docs/
  git commit -m "feat(frontend): redesign dashboard as Console lab-instrument theme"
  ```

---

### Task 4c: Configurable Soak Time & Uncapped Seed Weight

**Why:** The soak length depends on the seed lot and the day; the operator needs to set stage 1 between 8 and 24 hours instead of the fixed 8 h recipe, and the start form's 20–500 g seed-weight limits blocked larger trays.

**Files:**
- Create: `backend/src/batchRules.ts` (`SOAK_MIN_HOURS = 8`, `SOAK_MAX_HOURS = 24`, `parseSoakHours`, `soakExtensionHours`), `backend/tests/batchRules.test.ts`
- Modify: `backend/src/db.ts` (`createBatch(profileId, seedWeightG, soakHours?)`, `setSoakHours`), `backend/src/routes/api.ts` (`POST /api/batches` accepts `soakHours`; new `POST /api/batches/:id/soak-hours`)
- Modify: `frontend/src/api.ts`, `frontend/src/types.ts`, `frontend/src/components/LiveOverview.tsx`, `BatchStepper.tsx`, `BatchTimelineRail.tsx`

**Design:** the chosen soak is stored as `batches.stage_extended_hours = soak − duration_hours` (no schema change), so the stage timer, overdue reminder and program grid read it unchanged. Changing it resets `last_reminder_sent_at`, is allowed only while the current stage key is `soak` (409 otherwise), and is logged as an `extended` stage-log action (the values the schema's CHECK allows).

- [x] **Step 1: Backend rules, routes and unit tests**
  Verify: `cd backend && npx tsc --noEmit && npx vitest run` → 18 tests pass (6 new).
- [x] **Step 2: Frontend start form (soak 8–24 h, seed weight > 0 with no upper limit) and stage 1 soak control on the batch tab**
  Verify: `cd frontend && npm run build`; Hallmark `sloplint --scope app --kept` 0 FAIL.
- [x] **Step 3: End-to-end against a throwaway database**
  A second backend on port 3099 with `DATABASE_URL=…/smartfarm_soaktest` (schema + seed loaded) and MQTT pointed at a closed port: soak 7 / 25 / "abc" → 400; create 1250.5 g + 12 h → stage 1 target 12 h; set 20 h then 8 h → target follows; unknown batch → 404; after confirm-stage → 409; create without `soakHours` → 8 h. UI driven through Playwright against the same backend. Test database dropped afterwards; the real batch untouched.
- [x] **Step 4: Commit**
  ```bash
  git add backend/ frontend/ docs/
  git commit -m "feat(batch): configurable 8-24 h soak time and uncapped seed weight"
  ```

---

### Task 4d: Mobile & Tablet Responsive Design + Stage-Conflict Bottom Sheet

- [x] **Step 1: Compact mobile/tablet sticky header, touch-action targets, and responsive layouts**
  - Modified `frontend/src/index.css`, `frontend/src/App.tsx`, `frontend/src/components/ActuatorControls.tsx`, `frontend/src/components/BatchTimelineRail.tsx`, `frontend/src/components/LiveOverview.tsx`, `frontend/src/components/BatchStepper.tsx`, `frontend/src/components/TelemetryCharts.tsx`, and `frontend/src/components/SystemHealth.tsx`.
  - Stage-conflict confirmation (`role="alertdialog"`) opens as a fixed bottom sheet (`>= 48px` mobile / `>= 44px` tablet buttons) below `1024px` and inline banner on desktop, and the relay board switches to 2 columns on tablet (`md:grid-cols-2`) with `ไฟปลูกพืช` spanning full width below.
- [x] **Step 2: Verify build, Hallmark `sloplint`, and 5-viewport headless browser checks**
  - `npx tsc -b && npm run build` passed (`0` errors); `sloplint --scope app src` reported `0 FAIL, 0 WARN`; headless Edge verified `0px` horizontal overflow across all 4 tabs at `360×800`, `375×812`, `768×1024`, `1024×768`, and `1440×900`, plus in-viewport conflict sheet & override flow at `375×812`, `768×1024`, and `1440×900`.

---

### Task 5: End-to-End Integration & Droplet-to-Pi Migration Script

**Files:**
- Create: `scripts/migrate-droplet-to-pi.sh`
- Modify: `docs/smart-farm-summary.md`

**Interfaces:**
- Consumes: Full Docker Compose stack (`mosquitto`, `timescaledb`, `backend`, `frontend`) and `scripts/simulate-esp32.ts`.
- Produces: Verified end-to-end stack and one-command database dump/restore script for Monday's move from DigitalOcean Droplet to Raspberry Pi 5.

- [x] **Step 1: Write `scripts/migrate-droplet-to-pi.sh`**
  Script that runs `pg_dump -U farm -d smartfarm --clean --if-exists` over SSH from the DigitalOcean Droplet and pipes it directly into the Raspberry Pi 5's `timescaledb` container so zero telemetry collected over Saturday/Sunday is lost on Monday.

- [x] **Step 2: Run full Docker Compose stack locally and test end-to-end with `simulate-esp32.ts`**
  Run: `docker compose up -d --build && npx tsx scripts/simulate-esp32.ts --once && curl -s http://localhost/api/overview`
  Expected: HTTP 200 JSON from `/api/overview` containing live `telemetry` (`t_avg`, `h_avg`, `vpd_kpa`, `dew_point_c`, `mold_risk`), `water` (`remaining_percent`), `activeBatch`, and `actuators`.

- [x] **Step 3: Update `docs/smart-farm-summary.md` Section 8 (ความคืบหน้า) & Section 11 (เอกสารที่เกี่ยวข้อง)**
  Link this implementation plan and add the 4 December 2026 (13:30) presentation countdown schedule.

- [x] **Step 4: Commit**
  ```bash
  git add scripts/migrate-droplet-to-pi.sh docs/smart-farm-summary.md
  git commit -m "chore(ops): add Droplet-to-Pi migration script and link implementation plan in summary"
  ```

---

### Task 6: Central Log Stack — Grafana Cloud (Loki) via Docker Loki Logging Driver

The Droplet has only 458 MiB of RAM (≈180 MiB available, swap in use), so Loki and Grafana are **not** self-hosted. Container stdout is shipped by the Docker `loki` logging plugin (it runs inside `dockerd`, so there is no extra container) to the Grafana Cloud free tier (Loki + Grafana, 14-day retention).

**Files:**
- Create: `docker-compose.logging.yml` (opt-in override that applies the `loki` driver to the 4 smartfarm services only)
- Create: `docs/logging.md` (setup, run, query and rollback guide)
- Modify: `.env.example` (`LOKI_URL`)

**Interfaces:**
- Consumes: stdout/stderr of `mosquitto`, `timescaledb`, `backend` (Fastify/Pino JSON) and `frontend` (Nginx access logs).
- Produces: log streams labelled `project=smartfarm`, plus automatic `compose_project`, `compose_service`, `host`, `filename`, `source` in Grafana Cloud Loki.

- [x] **Step 1: Write `docker-compose.logging.yml`, `.env.example` keys and `docs/logging.md`**
  The driver runs in `mode: non-blocking` with a 4 MB buffer, so the stack never stalls when Grafana Cloud is unreachable. Docker dual logging keeps `docker compose logs` working locally.

- [x] **Step 2: Validate the merged Compose config locally**
  Run: `docker compose -f docker-compose.yml -f docker-compose.logging.yml config`
  Expected: exit code 0, and every one of the 4 services shows `logging.driver: loki` with the resolved `loki-url`.

- [x] **Step 3: Deploy on the Droplet and verify end-to-end**
  Run: `docker plugin install grafana/loki-docker-driver:3.3.2-amd64 --alias loki --grant-all-permissions`, then `docker compose -f docker-compose.yml -f docker-compose.logging.yml up -d`.
  Expected: all 4 containers are healthy, `/api/health` returns 200 (Droplet: port 8080), `{project="smartfarm"}` in Grafana Explore shows lines from all 4 containers, `docker compose logs backend` still works, and `free -h` shows no meaningful RAM increase.

- [x] **Step 4: Commit**
  ```bash
  git add docker-compose.logging.yml docs/logging.md .env.example docs/superpowers/plans/2026-11-28-smart-farm-implementation-plan.md
  git commit -m "feat(ops): ship container logs to Grafana Cloud Loki via Docker logging driver"
  ```
