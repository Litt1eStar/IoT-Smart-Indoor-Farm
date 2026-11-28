-- =============================================================================
-- Smart Indoor Farm (IoT-Final) — Seed Sunflower Profile & Historical Batches
-- =============================================================================

-- 1. Sunflower Microgreen Crop Profile
INSERT INTO plant_profiles (
    id,
    name_th,
    name_en,
    recommended_seed_g_min,
    recommended_seed_g_max,
    expected_yield_ratio_min,
    expected_yield_ratio_max,
    total_days_min,
    total_days_max,
    description
) VALUES (
    'sunflower-microgreen',
    'ต้นอ่อนทานตะวัน',
    'Sunflower Microgreens',
    120.0,
    150.0,
    3.50,
    4.50,
    7,
    10,
    'ต้นอ่อนทานตะวัน ถาด 50 ซม. (1020) รอบปลูก 7-9 วันในอุณหภูมิห้องไทย รดน้ำจากด้านล่างแบบกำหนดเวลา'
)
ON CONFLICT (id) DO NOTHING;

-- 2. Six Ordered Stages (matching docs/smart-farm-summary.md §3 & §4.2)
INSERT INTO plant_stages (
    profile_id, stage_order, stage_key, name_th, stage_type, duration_hours,
    instructions_th, light_hours_per_day, light_on_hour,
    watering_pulses_per_day, watering_hours, watering_duration_ms,
    pre_harvest_dry_hours, temp_min_c, temp_max_c, rh_min_pct, rh_max_pct,
    rh_hysteresis_pct, periodic_fan_minutes_per_hour
) VALUES
(
    'sunflower-microgreen', 1, 'soak', 'แช่เมล็ดและคัดเมล็ดลอย', 'human', 8.0,
    'แช่เมล็ดทานตะวันแห้ง 120-150 กรัมในน้ำสะอาด 6-8 ชั่วโมง (สูงสุดไม่เกิน 12 ชม.) ล้างน้ำและคัดเมล็ดลอยทิ้ง',
    0, 6, 0, '{}', 0, 0, 22.0, 30.0, 50.0, 80.0, 2.0, 0
),
(
    'sunflower-microgreen', 2, 'sow_cover', 'หว่านเมล็ดลงถาดและครอบถาดทึบ', 'human', 2.0,
    'โรยเมล็ดชั้นเดียวไม่ซ้อนทับบนวัสดุเพาะที่ชื้น พรมน้ำเล็กน้อย แล้ววางถาดทึบครอบ/ทับด้านบนพร้อมถ่วงน้ำหนัก 1-2 กก.',
    0, 6, 0, '{}', 0, 0, 22.0, 30.0, 60.0, 85.0, 2.0, 3
),
(
    'sunflower-microgreen', 3, 'blackout', 'งอกในที่มืด (Blackout)', 'auto', 72.0,
    'ปิดไฟสนิท 3 วัน งดรดน้ำจากด้านล่างเพื่อกันเมล็ดเน่า เปิดพัดลมระบายอากาศเป็นรอบสั้นๆ หากความชื้นสะสมเกิน 80%',
    0, 6, 0, '{}', 0, 0, 22.0, 30.0, 65.0, 80.0, 2.0, 3
),
(
    'sunflower-microgreen', 4, 'uncover', 'เปิดถาดครอบทึบแสง', 'human', 2.0,
    'เมื่อต้นอ่อนยืดดันถาดสูงประมาณ 3-5 ซม. ให้ยกถาดครอบทึบแสงออกแล้วกดยืนยันเพื่อเริ่มระยะรับแสง',
    0, 6, 0, '{}', 0, 0, 22.0, 30.0, 50.0, 75.0, 2.0, 3
),
(
    'sunflower-microgreen', 5, 'light_growth', 'เจริญเติบโตรับแสง', 'auto', 96.0,
    'เปิดไฟปลูกพืช 14 ชั่วโมง/วัน รดน้ำจากด้านล่างวันละ 2 ครั้ง (07:00 และ 17:00) คุมความชื้น 50-70% และงดน้ำล่วงหน้า 12 ชม. ก่อนเก็บเกี่ยว',
    14.0, 6, 2, '{7,17}', 10000, 12, 22.0, 29.0, 50.0, 70.0, 2.0, 5
),
(
    'sunflower-microgreen', 6, 'harvest', 'พร้อมเก็บเกี่ยวและชั่งน้ำหนัก', 'human', 6.0,
    'ตัดเมื่อใบเลี้ยงคู่แรกกางเต็มที่ (สูง 8-10 ซม.) ก่อนใบจริงงอก ชั่งน้ำหนักผลผลิตสด (กิโลกรัม) และบันทึกเพื่อปิดรอบ',
    14.0, 6, 0, '{}', 0, 12, 22.0, 29.0, 50.0, 70.0, 2.0, 5
)
ON CONFLICT (profile_id, stage_order) DO NOTHING;

-- 3. Seed 3 Realistic Historical Batches (idempotent guard on batch_number 1..3)
DO $$
DECLARE
    v_b1 INT;
    v_b2 INT;
    v_b3 INT;
    v_day INT;
    v_ts TIMESTAMPTZ;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM batches WHERE batch_number IN (1, 2, 3)) THEN

        -- Batch #1: Completed (150g -> 0.540kg, yield_ratio = 3.60)
        INSERT INTO batches (
            shelf_id, profile_id, batch_number, status, current_stage_order,
            stage_started_at, seed_weight_g, yield_kg, harvest_notes, started_at, ended_at
        ) VALUES (
            'shelf-1', 'sunflower-microgreen', 1, 'completed', 6,
            '2026-11-02 08:00:00+07', 150.0, 0.540,
            'ต้นอวบกรอบ มีเปลือกเมล็ดติดใบเลี้ยงเล็กน้อย',
            '2026-10-25 08:00:00+07', '2026-11-02 09:00:00+07'
        ) RETURNING id INTO v_b1;

        INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details, occurred_at) VALUES
            (v_b1, 1, 'started',        'user',   'เริ่มแช่เมล็ด 150 กรัม', '2026-10-25 08:00:00+07'),
            (v_b1, 1, 'confirmed',      'user',   'แช่ครบ 7 ชม. ล้างคัดเมล็ดลอยแล้ว', '2026-10-25 15:00:00+07'),
            (v_b1, 2, 'confirmed',      'user',   'หว่านลงถาดและวางถาดทึบครอบ', '2026-10-25 16:00:00+07'),
            (v_b1, 3, 'auto_completed', 'system', 'ครบระยะงอกในที่มืด 72 ชม.', '2026-10-28 16:00:00+07'),
            (v_b1, 4, 'confirmed',      'user',   'เปิดถาดครอบทึบแสงแล้ว', '2026-10-28 17:00:00+07'),
            (v_b1, 5, 'auto_completed', 'system', 'ครบระยะเจริญเติบโตรับแสง 96 ชม.', '2026-11-01 17:00:00+07'),
            (v_b1, 6, 'harvested',      'user',   'เก็บเกี่ยว 0.540 กก. (3.60x)', '2026-11-02 09:00:00+07');

        INSERT INTO batch_notes (batch_id, category, note, created_at) VALUES
            (v_b1, 'water_refill', 'เติมน้ำเต็มถัง 5 ลิตรก่อนเปิดถาด', '2026-10-28 17:05:00+07'),
            (v_b1, 'observation',  'วันที่ 6 เปลือกหลุดประมาณ 85%', '2026-10-31 10:00:00+07');

        INSERT INTO sensor_telemetry (
            recorded_at, shelf_id, batch_id, t1, h1, dht1_ok, t2, h2, dht2_ok,
            t_avg, h_avg, vpd_kpa, dew_point_c, mold_risk, water_present, in_optimal_range
        )
        SELECT
            gs,
            'shelf-1',
            v_b1,
            ROUND((27.6 + 1.1 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            ROUND((68.5 + 5.5 * COS(EXTRACT(EPOCH FROM gs) / 10800.0))::numeric, 2),
            TRUE,
            ROUND((28.0 + 1.0 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            ROUND((67.0 + 5.0 * COS(EXTRACT(EPOCH FROM gs) / 10800.0))::numeric, 2),
            TRUE,
            ROUND((27.8 + 1.05 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            ROUND((67.75 + 5.25 * COS(EXTRACT(EPOCH FROM gs) / 10800.0))::numeric, 2),
            1.210,
            21.30,
            'low',
            TRUE,
            (ROW_NUMBER() OVER (ORDER BY gs) % 5 <> 0) -- ~80% in optimal range
        FROM generate_series('2026-10-25 16:00:00+07'::timestamptz, '2026-11-02 08:00:00+07'::timestamptz, INTERVAL '1 hour') AS gs;

        FOR v_day IN 0..4 LOOP
            v_ts := '2026-10-29 06:00:00+07'::timestamptz + (v_day * INTERVAL '1 day');
            INSERT INTO actuator_events (recorded_at, shelf_id, batch_id, actuator, state, duration_ms, source, reason) VALUES
                (v_ts,                      'shelf-1', v_b1, 'light', TRUE,  NULL,  'auto', 'เปิดไฟตามตาราง 14 ชม./วัน'),
                (v_ts + INTERVAL '14 hour', 'shelf-1', v_b1, 'light', FALSE, NULL,  'auto', 'ปิดไฟครบ 14 ชม.');
            IF v_day < 4 THEN
                INSERT INTO actuator_events (recorded_at, shelf_id, batch_id, actuator, state, duration_ms, source, reason) VALUES
                    (v_ts + INTERVAL '1 hour',  'shelf-1', v_b1, 'pump1', TRUE, 10000, 'auto', 'รดน้ำโซนซ้ายรอบเช้า'),
                    (v_ts + INTERVAL '1 hour',  'shelf-1', v_b1, 'pump2', TRUE, 10000, 'auto', 'รดน้ำโซนขวารอบเช้า'),
                    (v_ts + INTERVAL '11 hour', 'shelf-1', v_b1, 'pump1', TRUE, 10000, 'auto', 'รดน้ำโซนซ้ายรอบเย็น'),
                    (v_ts + INTERVAL '11 hour', 'shelf-1', v_b1, 'pump2', TRUE, 10000, 'auto', 'รดน้ำโซนขวารอบเย็น');
            END IF;
        END LOOP;

        -- Batch #2: Cancelled due to dense seeding + high humidity mold
        INSERT INTO batches (
            shelf_id, profile_id, batch_number, status, current_stage_order,
            stage_started_at, seed_weight_g, yield_kg, cancel_reason, started_at, ended_at
        ) VALUES (
            'shelf-1', 'sunflower-microgreen', 2, 'cancelled', 4,
            '2026-11-09 09:00:00+07', 185.0, NULL,
            'หว่านเมล็ดแน่นเกินไป (185 กรัม) ร่วมกับความชื้นอากาศสะสมสูงเกิน 84% ช่วงวันที่ 3-4 ทำให้พบเชื้อราสีขาวบริเวณโคนต้นกลางถาด',
            '2026-11-05 09:00:00+07', '2026-11-09 18:00:00+07'
        ) RETURNING id INTO v_b2;

        INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details, occurred_at) VALUES
            (v_b2, 1, 'started',        'user',   'เริ่มแช่เมล็ด 185 กรัม', '2026-11-05 09:00:00+07'),
            (v_b2, 1, 'confirmed',      'user',   'แช่ครบ 8 ชม.', '2026-11-05 17:00:00+07'),
            (v_b2, 2, 'confirmed',      'user',   'หว่านเมล็ดหนาแน่นลงถาด', '2026-11-05 18:00:00+07'),
            (v_b2, 3, 'auto_completed', 'system', 'ครบระยะงอกในที่มืด 72 ชม.', '2026-11-08 18:00:00+07'),
            (v_b2, 4, 'cancelled',      'user',   'ยกเลิกรอบเนื่องจากพบเชื้อราสีขาวกลางถาด', '2026-11-09 18:00:00+07');

        INSERT INTO batch_notes (batch_id, category, note, created_at) VALUES
            (v_b2, 'anomaly', 'วันที่ 4 พบเส้นใยราสีขาวบริเวณโคนต้นกลางถาด จึงตัดสินใจยกเลิกรอบเพื่อทำความสะอาดถาด', '2026-11-09 17:45:00+07');

        INSERT INTO alerts (
            shelf_id, batch_id, alert_type, severity, title, message, is_read, line_sent, created_at, read_at
        ) VALUES (
            'shelf-1', v_b2, 'mold_risk_high', 'critical',
            'ความเสี่ยงเชื้อราสูง',
            'ความชื้นเฉลี่ย 84.5%RH และอุณหภูมิ 29.2°C ต่อเนื่องเกิน 2 ชั่วโมง เปิดพัดลมระบายอากาศอัตโนมัติแล้ว',
            TRUE, TRUE, '2026-11-09 11:00:00+07', '2026-11-09 11:15:00+07'
        );

        INSERT INTO sensor_telemetry (
            recorded_at, shelf_id, batch_id, t1, h1, dht1_ok, t2, h2, dht2_ok,
            t_avg, h_avg, vpd_kpa, dew_point_c, mold_risk, water_present, in_optimal_range
        )
        SELECT
            gs,
            'shelf-1',
            v_b2,
            ROUND((29.0 + 0.8 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            CASE WHEN gs >= '2026-11-08 06:00:00+07'::timestamptz THEN 84.50 ELSE 79.00 END,
            TRUE,
            ROUND((29.3 + 0.7 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            CASE WHEN gs >= '2026-11-08 06:00:00+07'::timestamptz THEN 83.50 ELSE 77.50 END,
            TRUE,
            ROUND((29.15 + 0.75 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            CASE WHEN gs >= '2026-11-08 06:00:00+07'::timestamptz THEN 84.00 ELSE 78.25 END,
            CASE WHEN gs >= '2026-11-08 06:00:00+07'::timestamptz THEN 0.640 ELSE 0.870 END,
            26.10,
            CASE WHEN gs >= '2026-11-08 06:00:00+07'::timestamptz THEN 'high' ELSE 'medium' END,
            TRUE,
            (gs < '2026-11-07 14:00:00+07'::timestamptz) -- ~42% in optimal range
        FROM generate_series('2026-11-05 18:00:00+07'::timestamptz, '2026-11-09 17:00:00+07'::timestamptz, INTERVAL '1 hour') AS gs;

        -- Batch #3: Completed Optimal (140g -> 0.595kg, yield_ratio = 4.25)
        INSERT INTO batches (
            shelf_id, profile_id, batch_number, status, current_stage_order,
            stage_started_at, seed_weight_g, yield_kg, harvest_notes, started_at, ended_at
        ) VALUES (
            'shelf-1', 'sunflower-microgreen', 3, 'completed', 6,
            '2026-11-21 16:00:00+07', 140.0, 0.595,
            'ใช้เมล็ด 140 กรัม ถ่วงน้ำหนัก 1.5 กก. เปลือกหลุดเกือบหมด ต้นเขียวสม่ำเสมอและกรอบมาก',
            '2026-11-14 08:00:00+07', '2026-11-21 17:00:00+07'
        ) RETURNING id INTO v_b3;

        INSERT INTO batch_stage_logs (batch_id, stage_order, action, actor, details, occurred_at) VALUES
            (v_b3, 1, 'started',        'user',   'เริ่มแช่เมล็ด 140 กรัม', '2026-11-14 08:00:00+07'),
            (v_b3, 1, 'confirmed',      'user',   'แช่ครบ 6.5 ชม. ล้างคัดเมล็ดลอย', '2026-11-14 14:30:00+07'),
            (v_b3, 2, 'confirmed',      'user',   'หว่านเมล็ด 140 กรัมและถ่วงน้ำหนัก 1.5 กก.', '2026-11-14 15:00:00+07'),
            (v_b3, 3, 'auto_completed', 'system', 'ครบระยะงอกในที่มืด 72 ชม.', '2026-11-17 15:00:00+07'),
            (v_b3, 4, 'confirmed',      'user',   'เปิดถาดครอบทึบแสง ต้นสูง 4 ซม.', '2026-11-17 16:00:00+07'),
            (v_b3, 5, 'auto_completed', 'system', 'ครบระยะรับแสง 96 ชม. (งดน้ำ 12 ชม. สุดท้าย)', '2026-11-21 16:00:00+07'),
            (v_b3, 6, 'harvested',      'user',   'เก็บเกี่ยว 0.595 กก. (4.25x)', '2026-11-21 17:00:00+07');

        INSERT INTO batch_notes (batch_id, category, note, created_at) VALUES
            (v_b3, 'water_refill', 'เติมน้ำเต็มถัง 5 ลิตร', '2026-11-17 16:10:00+07'),
            (v_b3, 'observation',  'ใบเลี้ยงเขียวเข้มเสมอกันทั้งถาด ไม่มีเชื้อรา', '2026-11-20 09:00:00+07');

        INSERT INTO sensor_telemetry (
            recorded_at, shelf_id, batch_id, t1, h1, dht1_ok, t2, h2, dht2_ok,
            t_avg, h_avg, vpd_kpa, dew_point_c, mold_risk, water_present, in_optimal_range
        )
        SELECT
            gs,
            'shelf-1',
            v_b3,
            ROUND((26.2 + 0.9 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            ROUND((63.0 + 4.0 * COS(EXTRACT(EPOCH FROM gs) / 10800.0))::numeric, 2),
            TRUE,
            ROUND((26.6 + 0.8 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            ROUND((62.0 + 3.8 * COS(EXTRACT(EPOCH FROM gs) / 10800.0))::numeric, 2),
            TRUE,
            ROUND((26.4 + 0.85 * SIN(EXTRACT(EPOCH FROM gs) / 14400.0))::numeric, 2),
            ROUND((62.5 + 3.9 * COS(EXTRACT(EPOCH FROM gs) / 10800.0))::numeric, 2),
            1.280,
            18.60,
            'low',
            TRUE,
            (ROW_NUMBER() OVER (ORDER BY gs) % 16 <> 0) -- ~94% in optimal range
        FROM generate_series('2026-11-14 15:00:00+07'::timestamptz, '2026-11-21 16:00:00+07'::timestamptz, INTERVAL '1 hour') AS gs;

        FOR v_day IN 0..3 LOOP
            v_ts := '2026-11-18 06:00:00+07'::timestamptz + (v_day * INTERVAL '1 day');
            INSERT INTO actuator_events (recorded_at, shelf_id, batch_id, actuator, state, duration_ms, source, reason) VALUES
                (v_ts,                      'shelf-1', v_b3, 'light', TRUE,  NULL,  'auto', 'เปิดไฟตามตาราง 14 ชม./วัน'),
                (v_ts + INTERVAL '14 hour', 'shelf-1', v_b3, 'light', FALSE, NULL,  'auto', 'ปิดไฟครบ 14 ชม.'),
                (v_ts + INTERVAL '1 hour',  'shelf-1', v_b3, 'pump1', TRUE, 10000, 'auto', 'รดน้ำโซนซ้ายรอบเช้า'),
                (v_ts + INTERVAL '1 hour',  'shelf-1', v_b3, 'pump2', TRUE, 10000, 'auto', 'รดน้ำโซนขวารอบเช้า'),
                (v_ts + INTERVAL '11 hour', 'shelf-1', v_b3, 'pump1', TRUE, 10000, 'auto', 'รดน้ำโซนซ้ายรอบเย็น'),
                (v_ts + INTERVAL '11 hour', 'shelf-1', v_b3, 'pump2', TRUE, 10000, 'auto', 'รดน้ำโซนขวารอบเย็น');
        END LOOP;

    END IF;
END $$;

-- 4. Populate Continuous Aggregates for Seeded Telemetry
CALL refresh_continuous_aggregate('telemetry_15min', NULL, NULL);
CALL refresh_continuous_aggregate('telemetry_hourly', NULL, NULL);
