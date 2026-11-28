// =============================================================================
//  Smart Indoor Farm (IoT-Final) — ESP32 Production MQTT Firmware
//  Hardware pinout verified from test-sensor/test-sensor.ino
//  Uses DHTesp (sequential >= 3s reads) to avoid Interrupt WDT resets on ESP32.
// =============================================================================
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <DHTesp.h>
#include <time.h>
#include <math.h>

// ===================== 1) Wi-Fi & MQTT Configuration =====================
#if __has_include("secrets.h")
#include "secrets.h"
#endif

#ifndef SECRET_WIFI_SSID
#define SECRET_WIFI_SSID "YOUR_2.4GHZ_WIFI_SSID"
#endif
#ifndef SECRET_WIFI_PASSWORD
#define SECRET_WIFI_PASSWORD "YOUR_WIFI_PASSWORD"
#endif
#ifndef SECRET_MQTT_HOST
#define SECRET_MQTT_HOST "192.168.1.100"
#endif
#ifndef SECRET_MQTT_PORT
#define SECRET_MQTT_PORT 1884
#endif
#ifndef SECRET_MQTT_USER
#define SECRET_MQTT_USER "farm_device"
#endif
#ifndef SECRET_MQTT_PASSWORD
#define SECRET_MQTT_PASSWORD "CHANGE_ME_STRONG_MQTT_PASSWORD"
#endif

const char* WIFI_SSID     = SECRET_WIFI_SSID;
const char* WIFI_PASSWORD = SECRET_WIFI_PASSWORD;

// Weekend: DigitalOcean Droplet (139.59.100.44)
// Monday : Switch to Raspberry Pi 5 LAN / Tailscale IP in lab
const char* MQTT_HOST     = SECRET_MQTT_HOST;
const uint16_t MQTT_PORT  = SECRET_MQTT_PORT;
const char* MQTT_USER     = SECRET_MQTT_USER;
const char* MQTT_PASSWORD = SECRET_MQTT_PASSWORD;
const char* SHELF_ID      = "shelf-1";

// MQTT Topics
const char* TOPIC_TELEMETRY = "farm/shelf-1/telemetry";
const char* TOPIC_ACTUATORS = "farm/shelf-1/actuators";
const char* TOPIC_CONFIG    = "farm/shelf-1/config";
const char* TOPIC_STATUS    = "farm/shelf-1/status";
const char* TOPIC_STATE     = "farm/shelf-1/state";

// ===================== 2) Hardware Pinout & Safety =====================
#define DHT1_PIN      4     // DHT22 #1 (Canopy / Tray level, 3.3V)
#define DHT2_PIN      18    // DHT22 #2 (Top / Exhaust level, 3.3V)
#define WATER_PIN     23    // XKC-Y25-V (HIGH = water present, LOW = empty)
#define WATER_PRESENT HIGH

const unsigned long PUMP_DEFAULT_MS         = 10000UL;   // 10s default pulse
const unsigned long PUMP_MAX_MS             = 30000UL;   // 30s hard ceiling
const unsigned long TELEMETRY_INTERVAL_MS   = 2000UL;    // 2s real-time MQTT telemetry
const unsigned long OFFLINE_LOG_INTERVAL_MS = 60000UL;   // 60s LittleFS offline buffer throttle
const unsigned long DHT_POLL_GAP_MS         = 1250UL;    // 1.25s alternating -> 2.5s per DHT22 (>= 2s min)
const unsigned long MQTT_RECONNECT_MS     = 5000UL;
const unsigned long WIFI_RECONNECT_MS     = 10000UL;
const unsigned long OFFLINE_FALLBACK_MS   = 180000UL;  // 3 min offline -> local fallback
const unsigned long MONITOR_INTERVAL_MS   = 2500UL;

const char* CONFIG_FILE      = "/config.json";
const char* OFFLINE_LOG_FILE = "/offline_log.jsonl";
const int   MAX_OFFLINE_LINES = 120;

// Active-Low Relays
struct Relay {
  const char* key;
  const char* label;
  int pin;
  int onLevel;
  bool isPump;
  bool on;
  unsigned long since;
  unsigned long targetMs;
};

Relay relays[] = {
  {"pump1", "ปั๊ม #1 (ซ้าย)",  33, LOW, true,  false, 0, 0},
  {"pump2", "ปั๊ม #2 (ขวา)",   25, LOW, true,  false, 0, 0},
  {"fan1",  "พัดลม #1 (เข้า)", 26, LOW, false, false, 0, 0},
  {"fan2",  "พัดลม #2 (ออก)",  27, LOW,  false, false, 0, 0},
  {"light", "หลอดไฟปลูกพืช",    21, HIGH, false, false, 0, 0}
};
const int RELAY_COUNT = sizeof(relays) / sizeof(relays[0]);

// ===================== 3) Stage Config (Persisted in LittleFS) =====================
struct StageConfig {
  char stageKey[32];
  float lightHoursPerDay;
  int lightOnHour;
  int wateringHours[4];
  int wateringHoursCount;
  unsigned long wateringDurationMs;
  float tempMaxC;
  float rhMaxPct;
  float rhHysteresisPct;
  int periodicFanMinutesPerHour;
  bool valid;
};

StageConfig stageCfg = {
  "blackout",
  0.0f,
  6,
  {7, 17, -1, -1},
  0,
  10000UL,
  30.0f,
  80.0f,
  2.0f,
  3,
  false
};

// ===================== 4) Global State =====================
WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);
DHTesp dht1;
DHTesp dht2;

float lastT1 = NAN, lastH1 = NAN;
float lastT2 = NAN, lastH2 = NAN;
bool dht1Ok = false, dht2Ok = false;
int nextDhtToRead = 1;

bool lastWaterPresent = true;
bool monitorOn = false;
bool fsReady = false;
bool fanHysteresisActive = false;
int lastWateredHour = -1;
String lastStateSource = "boot";

unsigned long lastDhtPollMs = 0;
unsigned long lastTelemetryMs = 0;
unsigned long lastOfflineLogMs = 0;
unsigned long lastMqttAttemptMs = 0;
unsigned long lastWifiAttemptMs = 0;
unsigned long lastMonitorMs = 0;
unsigned long mqttDisconnectedAtMs = 0;
unsigned long lastFallbackEvalMs = 0;

// ===================== 5) Helpers =====================
int offLevel(const Relay& r) { return r.onLevel == LOW ? HIGH : LOW; }
bool hasWater() { return digitalRead(WATER_PIN) == WATER_PRESENT; }

int findRelayIndex(const char* key) {
  for (int i = 0; i < RELAY_COUNT; i++) {
    if (strcmp(relays[i].key, key) == 0) return i;
  }
  return -1;
}

void computeSensorAverages(float& tAvg, bool& tOk, float& hAvg, bool& hOk) {
  tOk = false;
  hOk = false;
  if (dht1Ok && dht2Ok) {
    tAvg = (lastT1 + lastT2) * 0.5f;
    hAvg = (lastH1 + lastH2) * 0.5f;
    tOk = true;
    hOk = true;
  } else if (dht1Ok) {
    tAvg = lastT1;
    hAvg = lastH1;
    tOk = true;
    hOk = true;
  } else if (dht2Ok) {
    tAvg = lastT2;
    hAvg = lastH2;
    tOk = true;
    hOk = true;
  }
}

void buildTelemetryJson(String& out) {
  JsonDocument doc;
  if (dht1Ok && !isnan(lastT1) && !isnan(lastH1)) {
    doc["t1"] = roundf(lastT1 * 100.0f) / 100.0f;
    doc["h1"] = roundf(lastH1 * 100.0f) / 100.0f;
  } else {
    doc["t1"] = nullptr;
    doc["h1"] = nullptr;
  }
  doc["dht1_ok"] = dht1Ok;

  if (dht2Ok && !isnan(lastT2) && !isnan(lastH2)) {
    doc["t2"] = roundf(lastT2 * 100.0f) / 100.0f;
    doc["h2"] = roundf(lastH2 * 100.0f) / 100.0f;
  } else {
    doc["t2"] = nullptr;
    doc["h2"] = nullptr;
  }
  doc["dht2_ok"] = dht2Ok;

  float tAvg = 0.0f, hAvg = 0.0f;
  bool tOk = false, hOk = false;
  computeSensorAverages(tAvg, tOk, hAvg, hOk);
  if (tOk && hOk) {
    doc["t_avg"] = roundf(tAvg * 100.0f) / 100.0f;
    doc["h_avg"] = roundf(hAvg * 100.0f) / 100.0f;
  } else {
    doc["t_avg"] = nullptr;
    doc["h_avg"] = nullptr;
  }

  doc["water_present"] = hasWater();
  doc["uptime_s"] = millis() / 1000UL;
  serializeJson(doc, out);
}

void publishState(const char* source) {
  lastStateSource = source;
  if (!mqtt.connected()) return;

  JsonDocument doc;
  doc["pump1"] = relays[0].on;
  doc["pump2"] = relays[1].on;
  doc["fan1"]  = relays[2].on;
  doc["fan2"]  = relays[3].on;
  doc["light"] = relays[4].on;
  doc["water_present"] = hasWater();
  doc["source"] = source;

  String payload;
  serializeJson(doc, payload);
  mqtt.publish(TOPIC_STATE, payload.c_str(), true);
}

bool setRelay(int idx, bool on, unsigned long durationMs, const char* source) {
  if (idx < 0 || idx >= RELAY_COUNT) return false;
  Relay& r = relays[idx];

  if (on && r.isPump && !hasWater()) {
    Serial.printf("[SAFETY] Refused %s ON: water tank is EMPTY\n", r.key);
    if (r.on) {
      r.on = false;
      r.targetMs = 0;
      digitalWrite(r.pin, offLevel(r));
    }
    publishState("safety");
    return false;
  }

  unsigned long clampedMs = 0;
  if (on && r.isPump) {
    clampedMs = (durationMs == 0) ? PUMP_DEFAULT_MS : durationMs;
    if (clampedMs > PUMP_MAX_MS) clampedMs = PUMP_MAX_MS;
  }

  bool changed = (r.on != on);
  r.on = on;
  r.since = millis();
  r.targetMs = clampedMs;
  digitalWrite(r.pin, on ? r.onLevel : offLevel(r));

  if (changed) {
    if (r.isPump && on) {
      Serial.printf("[RELAY] %s -> ON (%lu ms, source=%s)\n", r.key, clampedMs, source);
    } else {
      Serial.printf("[RELAY] %s -> %s (source=%s)\n", r.key, on ? "ON" : "OFF", source);
    }
  }
  return changed;
}

void allOff(const char* source) {
  bool anyChanged = false;
  for (int i = 0; i < RELAY_COUNT; i++) {
    if (relays[i].on) {
      if (setRelay(i, false, 0, source)) anyChanged = true;
    }
  }
  if (anyChanged) publishState(source);
  Serial.printf("[RELAY] All relays OFF (source=%s)\n", source);
}

// Non-blocking pump safety: runs every loop() tick even if Wi-Fi/MQTT is down
void pumpSafety() {
  bool wet = hasWater();
  bool stateChanged = false;

  if (wet != lastWaterPresent) {
    lastWaterPresent = wet;
    Serial.printf("[WATER] Sensor changed -> %s\n", wet ? "PRESENT" : "EMPTY");
    stateChanged = true;
  }

  for (int i = 0; i < RELAY_COUNT; i++) {
    Relay& r = relays[i];
    if (!r.on || !r.isPump) continue;

    unsigned long limit = (r.targetMs > 0 && r.targetMs <= PUMP_MAX_MS) ? r.targetMs : PUMP_MAX_MS;
    bool timeUp = (millis() - r.since) >= limit;
    bool dry = !wet;

    if (dry || timeUp) {
      Serial.printf("[SAFETY] Stopping %s (%s)\n", r.key, dry ? "DRY TANK" : "DURATION COMPLETE");
      r.on = false;
      r.targetMs = 0;
      digitalWrite(r.pin, offLevel(r));
      stateChanged = true;
    }
  }

  if (stateChanged) {
    publishState(wet ? lastStateSource.c_str() : "safety");
  }
}

// ===================== 6) LittleFS Config & Offline Buffer =====================
bool applyConfigJson(const char* jsonStr, bool saveToFlash) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, jsonStr);
  if (err) {
    Serial.printf("[CONFIG] JSON parse error: %s\n", err.c_str());
    return false;
  }

  const char* sk = doc["stage_key"] | "blackout";
  strlcpy(stageCfg.stageKey, sk, sizeof(stageCfg.stageKey));
  stageCfg.lightHoursPerDay = doc["light_hours_per_day"] | 0.0f;
  stageCfg.lightOnHour = doc["light_on_hour"] | 6;
  stageCfg.wateringDurationMs = doc["watering_duration_ms"] | PUMP_DEFAULT_MS;
  if (stageCfg.wateringDurationMs > PUMP_MAX_MS) stageCfg.wateringDurationMs = PUMP_MAX_MS;
  stageCfg.tempMaxC = doc["temp_max_c"] | 30.0f;
  stageCfg.rhMaxPct = doc["rh_max_pct"] | 80.0f;
  stageCfg.rhHysteresisPct = doc["rh_hysteresis_pct"] | 2.0f;
  stageCfg.periodicFanMinutesPerHour = doc["periodic_fan_minutes_per_hour"] | 3;

  stageCfg.wateringHoursCount = 0;
  if (doc["watering_hours"].is<JsonArray>()) {
    for (JsonVariant v : doc["watering_hours"].as<JsonArray>()) {
      if (stageCfg.wateringHoursCount < 4) {
        stageCfg.wateringHours[stageCfg.wateringHoursCount++] = v.as<int>();
      }
    }
  }
  stageCfg.valid = true;

  if (saveToFlash && fsReady) {
    File f = LittleFS.open(CONFIG_FILE, "w");
    if (f) {
      f.print(jsonStr);
      f.close();
      Serial.printf("[CONFIG] Saved stage '%s' to LittleFS\n", stageCfg.stageKey);
    }
  }
  return true;
}

void loadConfigFromFlash() {
  if (!fsReady || !LittleFS.exists(CONFIG_FILE)) return;
  File f = LittleFS.open(CONFIG_FILE, "r");
  if (!f) return;
  String content = f.readString();
  f.close();
  if (applyConfigJson(content.c_str(), false)) {
    Serial.printf("[CONFIG] Loaded stage '%s' from LittleFS\n", stageCfg.stageKey);
  }
}

void appendOfflineTelemetry(const String& jsonLine) {
  if (!fsReady) return;
  int lineCount = 0;
  if (LittleFS.exists(OFFLINE_LOG_FILE)) {
    File rf = LittleFS.open(OFFLINE_LOG_FILE, "r");
    if (rf) {
      while (rf.available()) {
        if (rf.read() == '\n') lineCount++;
      }
      rf.close();
    }
    if (lineCount >= MAX_OFFLINE_LINES) {
      LittleFS.remove(OFFLINE_LOG_FILE);
    }
  }
  File wf = LittleFS.open(OFFLINE_LOG_FILE, "a");
  if (wf) {
    wf.println(jsonLine);
    wf.close();
  }
}

void flushOfflineTelemetry() {
  if (!fsReady || !mqtt.connected() || !LittleFS.exists(OFFLINE_LOG_FILE)) return;
  File f = LittleFS.open(OFFLINE_LOG_FILE, "r");
  if (!f) return;
  int sent = 0;
  while (f.available()) {
    String line = f.readStringUntil('\n');
    line.trim();
    if (line.length() > 0) {
      if (mqtt.publish(TOPIC_TELEMETRY, line.c_str(), false)) {
        sent++;
      }
      mqtt.loop();
    }
  }
  f.close();
  LittleFS.remove(OFFLINE_LOG_FILE);
  if (sent > 0) Serial.printf("[OFFLINE] Flushed %d buffered telemetry records\n", sent);
}

// ===================== 7) Sequential DHTesp Polling =====================
void pollNextDht() {
  if (millis() - lastDhtPollMs < DHT_POLL_GAP_MS) return;
  lastDhtPollMs = millis();

  if (nextDhtToRead == 1) {
    TempAndHumidity th = dht1.getTempAndHumidity();
    if (dht1.getStatus() == DHTesp::ERROR_NONE && !isnan(th.temperature) && !isnan(th.humidity)) {
      lastT1 = th.temperature;
      lastH1 = th.humidity;
      dht1Ok = true;
    } else {
      dht1Ok = false;
      Serial.printf("[DHT1] Read error: %s\n", dht1.getStatusString());
    }
    nextDhtToRead = 2;
  } else {
    TempAndHumidity th = dht2.getTempAndHumidity();
    if (dht2.getStatus() == DHTesp::ERROR_NONE && !isnan(th.temperature) && !isnan(th.humidity)) {
      lastT2 = th.temperature;
      lastH2 = th.humidity;
      dht2Ok = true;
    } else {
      dht2Ok = false;
      Serial.printf("[DHT2] Read error: %s\n", dht2.getStatusString());
    }
    nextDhtToRead = 1;
  }
}

// ===================== 8) MQTT Callback & Reconnect =====================
void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String msg;
  msg.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    msg += (char)payload[i];
  }

  if (strcmp(topic, TOPIC_CONFIG) == 0) {
    applyConfigJson(msg.c_str(), true);
    return;
  }

  if (strcmp(topic, TOPIC_ACTUATORS) == 0) {
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, msg);
    if (err) {
      Serial.printf("[MQTT] Invalid actuator JSON: %s\n", err.c_str());
      return;
    }

    const char* source = doc["source"] | "auto";
    unsigned long durationMs = doc["duration_ms"] | PUMP_DEFAULT_MS;
    bool changed = false;

    const char* keys[] = {"pump1", "pump2", "fan1", "fan2", "light"};
    for (int i = 0; i < 5; i++) {
      const char* k = keys[i];
      if (!doc[k].isNull()) {
        int idx = findRelayIndex(k);
        if (setRelay(idx, doc[k].as<bool>(), durationMs, source)) {
          changed = true;
        }
      }
    }
    if (changed) publishState(source);
  }
}

void ensureWifiAndMqtt() {
  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - lastWifiAttemptMs >= WIFI_RECONNECT_MS) {
      lastWifiAttemptMs = millis();
      Serial.printf("[WIFI] Connecting to %s...\n", WIFI_SSID);
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }
    if (mqttDisconnectedAtMs == 0) mqttDisconnectedAtMs = millis();
    return;
  }

  if (!mqtt.connected()) {
    if (mqttDisconnectedAtMs == 0) mqttDisconnectedAtMs = millis();
    if (millis() - lastMqttAttemptMs >= MQTT_RECONNECT_MS) {
      lastMqttAttemptMs = millis();
      String clientId = String("esp32-") + SHELF_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
      Serial.printf("[MQTT] Connecting to %s:%u...\n", MQTT_HOST, MQTT_PORT);
      if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASSWORD, TOPIC_STATUS, 1, true, "offline")) {
        mqttDisconnectedAtMs = 0;
        Serial.println("[MQTT] Connected");
        mqtt.publish(TOPIC_STATUS, "online", true);
        mqtt.subscribe(TOPIC_ACTUATORS);
        mqtt.subscribe(TOPIC_CONFIG);
        publishState("boot");
        flushOfflineTelemetry();
      } else {
        Serial.printf("[MQTT] Connect failed, rc=%d\n", mqtt.state());
      }
    }
  } else {
    mqttDisconnectedAtMs = 0;
    mqtt.loop();
  }
}

// ===================== 9) Offline Fallback Automation =====================
void evaluateOfflineFallback() {
  if (mqtt.connected() || !stageCfg.valid) return;
  if (mqttDisconnectedAtMs == 0 || (millis() - mqttDisconnectedAtMs) < OFFLINE_FALLBACK_MS) return;
  if (millis() - lastFallbackEvalMs < 15000UL) return;
  lastFallbackEvalMs = millis();

  struct tm timeinfo;
  if (!getLocalTime(&timeinfo, 10)) return;
  int hour = timeinfo.tm_hour;
  int minute = timeinfo.tm_min;

  bool changed = false;

  // 1. Photoperiod light schedule
  bool lightShouldBeOn = false;
  if (stageCfg.lightHoursPerDay > 0.0f) {
    int endHour = (stageCfg.lightOnHour + (int)roundf(stageCfg.lightHoursPerDay)) % 24;
    if (stageCfg.lightOnHour < endHour) {
      lightShouldBeOn = (hour >= stageCfg.lightOnHour && hour < endHour);
    } else {
      lightShouldBeOn = (hour >= stageCfg.lightOnHour || hour < endHour);
    }
  }
  if (setRelay(findRelayIndex("light"), lightShouldBeOn, 0, "offline_fallback")) changed = true;

  // 2. Fan hysteresis + periodic hourly air exchange
  float tAvg = 0.0f, hAvg = 0.0f;
  bool tOk = false, hOk = false;
  computeSensorAverages(tAvg, tOk, hAvg, hOk);
  if (hOk) {
    if (hAvg >= (stageCfg.rhMaxPct + stageCfg.rhHysteresisPct)) fanHysteresisActive = true;
    else if (hAvg <= (stageCfg.rhMaxPct - stageCfg.rhHysteresisPct)) fanHysteresisActive = false;
  }
  bool periodicFan = (stageCfg.periodicFanMinutesPerHour > 0 && minute < stageCfg.periodicFanMinutesPerHour);
  bool fanShouldBeOn = fanHysteresisActive || periodicFan || (tOk && tAvg > stageCfg.tempMaxC);
  if (setRelay(findRelayIndex("fan1"), fanShouldBeOn, 0, "offline_fallback")) changed = true;
  if (setRelay(findRelayIndex("fan2"), fanShouldBeOn, 0, "offline_fallback")) changed = true;

  // 3. Scheduled watering pulses (minute == 0, once per matching hour)
  if (stageCfg.wateringHoursCount > 0 && stageCfg.wateringDurationMs > 0 && minute == 0 && lastWateredHour != hour) {
    for (int i = 0; i < stageCfg.wateringHoursCount; i++) {
      if (stageCfg.wateringHours[i] == hour) {
        lastWateredHour = hour;
        setRelay(findRelayIndex("pump1"), true, stageCfg.wateringDurationMs, "offline_fallback");
        setRelay(findRelayIndex("pump2"), true, stageCfg.wateringDurationMs, "offline_fallback");
        changed = true;
        break;
      }
    }
  }

  if (changed) Serial.println("[OFFLINE] Applied local LittleFS fallback rules");
}

// ===================== 10) Serial Monitor CLI =====================
void printStatus() {
  Serial.println("\n---------- ESP32 MQTT FARM STATUS ----------");
  Serial.printf("Wi-Fi : %s (%s)\n", WiFi.status() == WL_CONNECTED ? "CONNECTED" : "DISCONNECTED", WiFi.localIP().toString().c_str());
  Serial.printf("MQTT  : %s (%s:%u)\n", mqtt.connected() ? "CONNECTED" : "DISCONNECTED", MQTT_HOST, MQTT_PORT);
  Serial.printf("DHT1  : %s (%.1fC, %.1f%%)\n", dht1Ok ? "OK" : "ERR", lastT1, lastH1);
  Serial.printf("DHT2  : %s (%.1fC, %.1f%%)\n", dht2Ok ? "OK" : "ERR", lastT2, lastH2);
  Serial.printf("Water : %s (GPIO %d)\n", hasWater() ? "PRESENT" : "EMPTY", WATER_PIN);
  Serial.printf("Stage : %s (valid=%s)\n", stageCfg.stageKey, stageCfg.valid ? "true" : "false");
  for (int i = 0; i < RELAY_COUNT; i++) {
    Serial.printf("  [%d] %-6s (GPIO %d): %s\n", i + 1, relays[i].key, relays[i].pin, relays[i].on ? "ON" : "OFF");
  }
  Serial.println("--------------------------------------------");
}

void printHelp() {
  Serial.println("\nCommands: 1-5 toggle relay | 0 all OFF | S status | P publish now | M monitor | H help");
}

void handleSerial() {
  if (!Serial.available()) return;
  char c = toupper(Serial.read());
  if (c >= '1' && c < '1' + RELAY_COUNT) {
    int idx = c - '1';
    if (setRelay(idx, !relays[idx].on, PUMP_DEFAULT_MS, "manual")) publishState("manual");
    return;
  }
  switch (c) {
    case '0': allOff("manual"); break;
    case 'S': printStatus(); break;
    case 'P': {
      String payload;
      buildTelemetryJson(payload);
      Serial.printf("[TELEMETRY] %s\n", payload.c_str());
      if (mqtt.connected()) mqtt.publish(TOPIC_TELEMETRY, payload.c_str(), false);
      break;
    }
    case 'M':
      monitorOn = !monitorOn;
      Serial.printf("[MONITOR] %s\n", monitorOn ? "ON" : "OFF");
      break;
    case 'H': printHelp(); break;
    default: break;
  }
}

// ===================== 11) setup / loop =====================
void setup() {
  for (int i = 0; i < RELAY_COUNT; i++) {
    pinMode(relays[i].pin, OUTPUT);
    digitalWrite(relays[i].pin, offLevel(relays[i]));
  }
  pinMode(WATER_PIN, INPUT_PULLDOWN);
  lastWaterPresent = hasWater();

  Serial.begin(115200);
  delay(1500);
  Serial.println("\n===== Smart Indoor Farm : ESP32 MQTT Firmware =====");

  fsReady = LittleFS.begin(true);
  if (fsReady) loadConfigFromFlash();
  else Serial.println("[FS] LittleFS mount failed");

  dht1.setup(DHT1_PIN, DHTesp::DHT22);
  dht2.setup(DHT2_PIN, DHTesp::DHT22);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(7 * 3600, 0, "pool.ntp.org", "time.nist.gov");

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1024);
  mqtt.setCallback(onMqttMessage);

  printHelp();
}

void loop() {
  handleSerial();
  pumpSafety();
  pollNextDht();
  ensureWifiAndMqtt();
  evaluateOfflineFallback();

  if (millis() - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryMs = millis();
    String payload;
    buildTelemetryJson(payload);
    if (mqtt.connected()) {
      mqtt.publish(TOPIC_TELEMETRY, payload.c_str(), false);
    } else if (millis() - lastOfflineLogMs >= OFFLINE_LOG_INTERVAL_MS) {
      lastOfflineLogMs = millis();
      appendOfflineTelemetry(payload);
    }
  }

  if (monitorOn && (millis() - lastMonitorMs >= MONITOR_INTERVAL_MS)) {
    lastMonitorMs = millis();
    printStatus();
  }

  delay(10);
}
