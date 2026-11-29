-- =============================================================================
-- Smart Indoor Farm (IoT-Final) — PostgreSQL 16 + TimescaleDB Schema
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS timescaledb;

-- 1. Plant Profiles (reusable crop definitions)
CREATE TABLE IF NOT EXISTS plant_profiles (
    id TEXT PRIMARY KEY,
    name_th TEXT NOT NULL,
    name_en TEXT NOT NULL,
    recommended_seed_g_min NUMERIC(6,1) NOT NULL DEFAULT 120.0,
    recommended_seed_g_max NUMERIC(6,1) NOT NULL DEFAULT 150.0,
    expected_yield_ratio_min NUMERIC(4,2) NOT NULL DEFAULT 3.50,
    expected_yield_ratio_max NUMERIC(4,2) NOT NULL DEFAULT 4.50,
    total_days_min INT NOT NULL DEFAULT 7,
    total_days_max INT NOT NULL DEFAULT 10,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Plant Stages (ordered human & automated stages per profile)
CREATE TABLE IF NOT EXISTS plant_stages (
    id SERIAL PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES plant_profiles(id) ON DELETE CASCADE,
    stage_order INT NOT NULL CHECK (stage_order >= 1),
    stage_key TEXT NOT NULL,
    name_th TEXT NOT NULL,
    stage_type TEXT NOT NULL CHECK (stage_type IN ('human', 'auto')),
    duration_hours NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (duration_hours >= 0),
    instructions_th TEXT NOT NULL,
    light_hours_per_day NUMERIC(4,2) NOT NULL DEFAULT 0 CHECK (light_hours_per_day BETWEEN 0 AND 24),
    light_on_hour INT NOT NULL DEFAULT 6 CHECK (light_on_hour BETWEEN 0 AND 23),
    watering_pulses_per_day INT NOT NULL DEFAULT 0 CHECK (watering_pulses_per_day >= 0),
    watering_hours INT[] NOT NULL DEFAULT '{}',
    watering_duration_ms INT NOT NULL DEFAULT 0 CHECK (watering_duration_ms BETWEEN 0 AND 30000),
    pre_harvest_dry_hours INT NOT NULL DEFAULT 0 CHECK (pre_harvest_dry_hours >= 0),
    temp_min_c NUMERIC(4,1) NOT NULL DEFAULT 20.0,
    temp_max_c NUMERIC(4,1) NOT NULL DEFAULT 30.0,
    rh_min_pct NUMERIC(4,1) NOT NULL DEFAULT 50.0,
    rh_max_pct NUMERIC(4,1) NOT NULL DEFAULT 80.0,
    rh_hysteresis_pct NUMERIC(4,1) NOT NULL DEFAULT 2.0 CHECK (rh_hysteresis_pct >= 0.5),
    periodic_fan_minutes_per_hour INT NOT NULL DEFAULT 3 CHECK (periodic_fan_minutes_per_hour BETWEEN 0 AND 60),
    UNIQUE (profile_id, stage_order)
);

-- 3. Growing Batches (active, completed, cancelled)
CREATE TABLE IF NOT EXISTS batches (
    id SERIAL PRIMARY KEY,
    shelf_id TEXT NOT NULL DEFAULT 'shelf-1',
    profile_id TEXT NOT NULL REFERENCES plant_profiles(id),
    batch_number INT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'completed', 'cancelled')),
    current_stage_order INT NOT NULL DEFAULT 1,
    stage_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    stage_extended_hours NUMERIC(6,2) NOT NULL DEFAULT 0,
    planned_blackout_hours NUMERIC(6,2),
    last_reminder_sent_at TIMESTAMPTZ,
    seed_weight_g NUMERIC(7,2) NOT NULL CHECK (seed_weight_g > 0),
    yield_kg NUMERIC(7,3) CHECK (yield_kg IS NULL OR yield_kg >= 0),
    yield_ratio NUMERIC(6,2) GENERATED ALWAYS AS (
        CASE
            WHEN yield_kg IS NOT NULL AND seed_weight_g > 0
            THEN ROUND(((yield_kg * 1000.0) / seed_weight_g)::numeric, 2)
            ELSE NULL
        END
    ) STORED,
    cancel_reason TEXT,
    harvest_notes TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_batches_single_active
    ON batches (shelf_id) WHERE status = 'active';

-- 4. Batch Stage Transition Audit Logs
CREATE TABLE IF NOT EXISTS batch_stage_logs (
    id SERIAL PRIMARY KEY,
    batch_id INT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
    stage_order INT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('started', 'confirmed', 'auto_completed', 'extended', 'harvested', 'cancelled')),
    actor TEXT NOT NULL CHECK (actor IN ('user', 'system')),
    details TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_batch_stage_logs_batch_time
    ON batch_stage_logs (batch_id, occurred_at ASC);

-- 5. Batch Timeline Observation & Event Notes
CREATE TABLE IF NOT EXISTS batch_notes (
    id SERIAL PRIMARY KEY,
    batch_id INT REFERENCES batches(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'observation' CHECK (category IN ('observation', 'water_refill', 'anomaly', 'system')),
    note TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_batch_notes_batch_time
    ON batch_notes (batch_id, created_at ASC);

-- 6. Alerts & Notifications (Web UI + LINE Messaging API)
CREATE TABLE IF NOT EXISTS alerts (
    id SERIAL PRIMARY KEY,
    shelf_id TEXT NOT NULL DEFAULT 'shelf-1',
    batch_id INT REFERENCES batches(id) ON DELETE SET NULL,
    alert_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    line_sent BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_alerts_unread_time
    ON alerts (shelf_id, is_read, created_at DESC);

-- 7. Live Shelf & Tank State (1 row per shelf)
CREATE TABLE IF NOT EXISTS system_state (
    shelf_id TEXT PRIMARY KEY DEFAULT 'shelf-1',
    esp32_online BOOLEAN NOT NULL DEFAULT FALSE,
    last_seen_at TIMESTAMPTZ,
    esp32_uptime_s BIGINT NOT NULL DEFAULT 0,
    disconnect_count INT NOT NULL DEFAULT 0,
    sensor_error_count INT NOT NULL DEFAULT 0,
    tank_capacity_ml NUMERIC(8,1) NOT NULL DEFAULT 5000.0 CHECK (tank_capacity_ml > 0),
    water_used_ml NUMERIC(8,1) NOT NULL DEFAULT 0.0 CHECK (water_used_ml >= 0),
    water_present BOOLEAN NOT NULL DEFAULT TRUE,
    last_refill_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    manual_override_until TIMESTAMPTZ,
    pump1_on BOOLEAN NOT NULL DEFAULT FALSE,
    pump2_on BOOLEAN NOT NULL DEFAULT FALSE,
    fan1_on BOOLEAN NOT NULL DEFAULT FALSE,
    fan2_on BOOLEAN NOT NULL DEFAULT FALSE,
    light_on BOOLEAN NOT NULL DEFAULT FALSE,
    high_humidity_streak_minutes INT NOT NULL DEFAULT 0,
    line_target_id TEXT,
    line_last_sent_at TIMESTAMPTZ,
    line_last_error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_state (shelf_id)
VALUES ('shelf-1')
ON CONFLICT (shelf_id) DO NOTHING;

-- 8. Hypertable: Sensor Telemetry (1-minute intervals, 7-day chunks)
CREATE TABLE IF NOT EXISTS sensor_telemetry (
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    shelf_id TEXT NOT NULL DEFAULT 'shelf-1',
    batch_id INT REFERENCES batches(id),
    t1 NUMERIC(5,2),
    h1 NUMERIC(5,2),
    dht1_ok BOOLEAN NOT NULL DEFAULT TRUE,
    t2 NUMERIC(5,2),
    h2 NUMERIC(5,2),
    dht2_ok BOOLEAN NOT NULL DEFAULT TRUE,
    t_avg NUMERIC(5,2),
    h_avg NUMERIC(5,2),
    vpd_kpa NUMERIC(5,3),
    dew_point_c NUMERIC(5,2),
    mold_risk TEXT NOT NULL DEFAULT 'low' CHECK (mold_risk IN ('low', 'medium', 'high')),
    water_present BOOLEAN NOT NULL DEFAULT TRUE,
    in_optimal_range BOOLEAN
);

SELECT create_hypertable(
    'sensor_telemetry',
    'recorded_at',
    chunk_time_interval => INTERVAL '7 days',
    if_not_exists => TRUE
);

CREATE INDEX IF NOT EXISTS idx_sensor_telemetry_batch_time
    ON sensor_telemetry (batch_id, recorded_at DESC);

-- 9. Hypertable: Actuator Events (state changes & timed pulses, 7-day chunks)
CREATE TABLE IF NOT EXISTS actuator_events (
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    shelf_id TEXT NOT NULL DEFAULT 'shelf-1',
    batch_id INT REFERENCES batches(id),
    actuator TEXT NOT NULL CHECK (actuator IN ('pump1', 'pump2', 'fan1', 'fan2', 'light')),
    state BOOLEAN NOT NULL,
    duration_ms INT CHECK (duration_ms IS NULL OR (duration_ms >= 0 AND duration_ms <= 30000)),
    source TEXT NOT NULL CHECK (source IN ('auto', 'manual', 'safety', 'offline_fallback')),
    reason TEXT
);

SELECT create_hypertable(
    'actuator_events',
    'recorded_at',
    chunk_time_interval => INTERVAL '7 days',
    if_not_exists => TRUE
);

CREATE INDEX IF NOT EXISTS idx_actuator_events_batch_time
    ON actuator_events (batch_id, recorded_at DESC);

-- 10. Continuous Aggregate: 15-Minute Buckets (for 24h Dashboard Charts)
CREATE MATERIALIZED VIEW IF NOT EXISTS telemetry_15min
WITH (timescaledb.continuous) AS
SELECT
    time_bucket('15 minutes', recorded_at) AS bucket,
    shelf_id,
    batch_id,
    AVG(t_avg)::NUMERIC(5,2) AS t_avg,
    MIN(t_avg)::NUMERIC(5,2) AS t_min,
    MAX(t_avg)::NUMERIC(5,2) AS t_max,
    AVG(h_avg)::NUMERIC(5,2) AS h_avg,
    MIN(h_avg)::NUMERIC(5,2) AS h_min,
    MAX(h_avg)::NUMERIC(5,2) AS h_max,
    AVG(vpd_kpa)::NUMERIC(5,3) AS vpd_avg,
    AVG(dew_point_c)::NUMERIC(5,2) AS dew_point_avg,
    COUNT(*)::INT AS sample_count,
    COUNT(*) FILTER (WHERE in_optimal_range IS TRUE)::INT AS in_range_count,
    COUNT(*) FILTER (WHERE NOT dht1_ok OR NOT dht2_ok)::INT AS sensor_error_samples
FROM sensor_telemetry
GROUP BY bucket, shelf_id, batch_id
WITH NO DATA;

SELECT add_continuous_aggregate_policy(
    'telemetry_15min',
    start_offset => INTERVAL '3 days',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '5 minutes',
    if_not_exists => TRUE
);

-- 11. Continuous Aggregate: Hourly Buckets (for 7-10 Day Batch Charts)
CREATE MATERIALIZED VIEW IF NOT EXISTS telemetry_hourly
WITH (timescaledb.continuous) AS
SELECT
    time_bucket('1 hour', recorded_at) AS bucket,
    shelf_id,
    batch_id,
    AVG(t_avg)::NUMERIC(5,2) AS t_avg,
    MIN(t_avg)::NUMERIC(5,2) AS t_min,
    MAX(t_avg)::NUMERIC(5,2) AS t_max,
    AVG(h_avg)::NUMERIC(5,2) AS h_avg,
    MIN(h_avg)::NUMERIC(5,2) AS h_min,
    MAX(h_avg)::NUMERIC(5,2) AS h_max,
    AVG(vpd_kpa)::NUMERIC(5,3) AS vpd_avg,
    AVG(dew_point_c)::NUMERIC(5,2) AS dew_point_avg,
    COUNT(*)::INT AS sample_count,
    COUNT(*) FILTER (WHERE in_optimal_range IS TRUE)::INT AS in_range_count,
    COUNT(*) FILTER (WHERE NOT dht1_ok OR NOT dht2_ok)::INT AS sensor_error_samples
FROM sensor_telemetry
GROUP BY bucket, shelf_id, batch_id
WITH NO DATA;

SELECT add_continuous_aggregate_policy(
    'telemetry_hourly',
    start_offset => INTERVAL '14 days',
    end_offset => INTERVAL '5 minutes',
    schedule_interval => INTERVAL '15 minutes',
    if_not_exists => TRUE
);

-- 12. Compression Policies (compress chunks older than 14 days to protect Pi 5 SSD)
ALTER TABLE sensor_telemetry SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'shelf_id, batch_id',
    timescaledb.compress_orderby = 'recorded_at DESC'
);

SELECT add_compression_policy('sensor_telemetry', INTERVAL '14 days', if_not_exists => TRUE);

ALTER TABLE actuator_events SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'shelf_id, actuator',
    timescaledb.compress_orderby = 'recorded_at DESC'
);

SELECT add_compression_policy('actuator_events', INTERVAL '14 days', if_not_exists => TRUE);
