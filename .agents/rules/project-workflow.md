---
trigger: always_on
description: Mandatory project context, plan checking, and task tracking rules for all agents working on the Smart Indoor Farm (IoT-Final) project.
---

# Smart Indoor Farm (IoT-Final) — Agent Operating Rules

Every agent and subagent working in this repository MUST follow these rules on every task.

## 1. Project Overview & Deadlines

- **Project:** Smart Indoor Farm (ระบบปลูกพืชในร่มอัจฉริยะ — ต้นอ่อนทานตะวัน 1 ชั้นวาง)
- **Hard Presentation Deadline:** **Friday, 4 December 2026 at 13:30**
- **Deployment Strategy:**
  - **Weekend (Sat 28 Nov – Sun 29 Nov):** Run Docker Compose stack (`mosquitto`, `timescaledb`, `backend`, `frontend`) on the user's **DigitalOcean Droplet** connected to the physical ESP32 + circuit.
  - **Monday (30 Nov onward):** Migrate the exact Docker Compose stack and TimescaleDB data to the **Raspberry Pi 5** at the university lab (with Tailscale installed).

## 2. Mandatory Pre-Work Checklist (Read Before Acting)

Before writing code, modifying configuration, or answering implementation questions, you MUST:

1. **Read the System Specification:**
   - [docs/smart-farm-summary.md](file:///C:/Users/krittin%20pragopdee/OneDrive/Desktop/University/IoT-Final/docs/smart-farm-summary.md) — The authoritative specification for hardware wiring, sunflower microgreen growth stages (7–10 day cycle), MQTT topics, TimescaleDB architecture, agronomic formulas (VPD, Dew Point, Mold Risk, Water Estimation), and dashboard features.
2. **Read the Master Implementation Plan & Task Tracker:**
   - [docs/superpowers/plans/2026-11-28-smart-farm-implementation-plan.md](file:///C:/Users/krittin%20pragopdee/OneDrive/Desktop/University/IoT-Final/docs/superpowers/plans/2026-11-28-smart-farm-implementation-plan.md) — Check which tasks/steps are already completed (`- [x]`) and which task/step (`- [ ]`) is currently in progress.
   - Follow the exact file structure, function signatures, MQTT JSON schemas, and verification commands defined in the plan.

## 3. Mandatory Workflow: Plan → Build → Test → Approval → Commit

Every task and step, whatever its size (firmware, infra, backend, frontend, scripts, docs that change behavior), MUST go through these five gates in order. Do not skip a gate or merge two together.

1. **Plan**
   - Find the step in the implementation plan and restate in a few lines what you will build, which files you will touch, and how you will test it.
   - If the step conflicts with the spec, the hardware constraints (Section 4), or reality (e.g. a library known to fail), stop and raise it before building.
2. **Build**
   - Implement only what that step covers, following the plan's file structure, function signatures, and MQTT JSON schemas.
   - Do not start the next step while the current one has not passed Test.
3. **Test**
   - Run the verification command the plan gives for the step. Where the step has none, write and run a concrete check (unit test, `docker compose` health check, `curl`, MQTT publish/subscribe, simulator run, or a Serial Monitor check on real hardware).
   - Test how the step works with the parts already built (e.g. firmware ↔ Mosquitto ↔ backend ↔ dashboard), not just the new part on its own.
   - Safety paths must be exercised, not assumed: pump `duration_ms` timeout, dry-tank cutoff, DHT22 `NaN` failover, MQTT disconnect, manual-override expiry.
   - If a test fails, fix it and re-run. Never move on with a failing or skipped test, and report any skipped check plainly.
4. **Approval**
   - Show the user the evidence: commands run, actual output, and what passed, failed, or was skipped.
   - Wait for explicit user approval. A passing test is not approval.
5. **Commit**
   - Only after approval:
     1. Change the completed checkboxes in `docs/superpowers/plans/2026-11-28-smart-farm-implementation-plan.md` from `- [ ]` to `- [x]`.
     2. When a major milestone is completed, also update the status table in **Section 8 (`## 8. ความคืบหน้า`)** of `docs/smart-farm-summary.md`.
     3. Commit the code plus the updated plan/docs together, using the commit message given in the plan where one exists.
     4. Push the commit to GitHub right away (`git push origin main`, remote `origin` = `https://github.com/Litt1eStar/IoT-Smart-Indoor-Farm`) so the Droplet and Raspberry Pi 5 can `git pull` the latest approved code. Confirm the push succeeded (local `main` matches `origin/main`) and report it.
   - Never commit or push unapproved or untested work, and never mark a checkbox done before approval.

## 4. Non-Negotiable Technical Constraints

- **No Soil Moisture Sensor:** The capacitive soil moisture sensor has been permanently removed. All watering is bottom-watering driven by schedule and timed pulses (`duration_ms`).
- **ESP32 Pinout (Active Low Relays):**
  - `GPIO 4`: DHT22 #1 (Canopy / Tray level, 3.3V)
  - `GPIO 18`: DHT22 #2 (Top / Exhaust level, 3.3V)
  - `GPIO 23`: XKC-Y25-V Water Level Sensor (`HIGH` = water present, `LOW` = empty cutoff)
  - `GPIO 33`: 4-ch Relay IN1 → Pump #1 (Left Tray Zone, Active `LOW`)
  - `GPIO 25`: 4-ch Relay IN2 → Pump #2 (Right Tray Zone, Active `LOW`)
  - `GPIO 26`: 4-ch Relay IN3 → Fan #1 (Intake, Active `LOW`)
  - `GPIO 27`: 4-ch Relay IN4 → Fan #2 (Exhaust, Active `LOW`)
  - `GPIO 21`: 1-ch Mechanical Relay → Grow Lights (Active `LOW`)
- **Pump Safety:** Every pump command must use `duration_ms` (hard ceiling `PUMP_MAX_MS = 30000`) and immediately cut off on the ESP32 if `WATER_PIN` reads empty (`LOW`).
- **Database:** Always use **PostgreSQL 16 + TimescaleDB** (`sensor_telemetry` and `actuator_events` as hypertables, `telemetry_15min` and `telemetry_hourly` continuous aggregates).
