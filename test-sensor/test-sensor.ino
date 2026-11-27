// ===================================================================
//  IoT-Final : ชุดทดสอบฮาร์ดแวร์ (ESP32)
//  ทดสอบ DHT22 x2, เซนเซอร์ระดับน้ำ XKC-Y25, รีเลย์ 4 ช่อง, รีเลย์หลอดไฟ
//  สั่งงานผ่าน Serial Monitor (115200) — พิมพ์ H เพื่อดูเมนู
//  รายละเอียดการต่อสายและ Test Case ดูที่ README.md
// ===================================================================
#include <DHT.h>

// ===================== 1) ตั้งค่า =====================
#define DHT1_PIN      4
#define DHT2_PIN      18
#define WATER_PIN     23
#define WATER_PRESENT HIGH          // XKC-Y25 ให้ HIGH เมื่อมีน้ำ

const bool REQUIRE_WATER = false;   // true = ไม่ให้ปั๊มทำงานตอนไม่มีน้ำ (ใช้กับ TC-14)
const unsigned long PUMP_MAX_MS = 10000;   // ปั๊มเปิดได้นานสุด 10 วินาที

// เกณฑ์ทดสอบ DHT22
const int   DHT_ROUNDS = 5;                 // อ่านกี่รอบ
const unsigned long DHT_GAP_MS = 2500;      // DHT22 ต้องเว้นอย่างน้อย 2 วินาทีต่อการอ่าน
const float TEMP_MIN = 15, TEMP_MAX = 45;   // °C ที่ถือว่าสมเหตุสมผลในห้อง
const float HUM_MIN  = 20, HUM_MAX  = 95;   // %RH
const float MAX_DIFF_T = 1.0;               // DHT สองตัววางติดกัน ต่างกันได้ไม่เกิน ±1°C
const float MAX_DIFF_H = 5.0;               // และไม่เกิน ±5%RH

// เกณฑ์ทดสอบระดับน้ำ
const unsigned long WATER_TEST_MS = 20000;  // ทดสอบ 20 วินาที
const int WATER_MAX_FLIPS = 6;              // ค่าเปลี่ยนเกินนี้ = สัญญาณสั่น

// ทดสอบโหลดรวม
const unsigned long LOAD_TEST_MS = 8000;    // เปิด 4 ช่องพร้อมกัน 8 วินาที

const unsigned long MONITOR_MS = 2500;      // โหมดมอนิเตอร์พิมพ์ทุก 2.5 วินาที

// ===================== 2) ตารางอุปกรณ์ =====================
// onLevel = ระดับขาที่ทำให้รีเลย์ "เปิด" (โมดูล Active Low = LOW)
struct Relay { const char *name; int pin; int onLevel; bool isPump; bool on; unsigned long since; };

Relay relays[] = {
  {"ปั๊ม #1",  33, LOW, true,  false, 0},   // รีเลย์ 4ch IN1
  {"ปั๊ม #2",  25, LOW, true,  false, 0},   // รีเลย์ 4ch IN2
  {"พัดลม #1", 26, LOW, false, false, 0},   // รีเลย์ 4ch IN3
  {"พัดลม #2", 27, LOW, false, false, 0},   // รีเลย์ 4ch IN4
  {"หลอดไฟ",  21, LOW, false, false, 0},   // รีเลย์ 1ch (จัมเปอร์ L) ถ้าสั่งเปิดแล้วไฟดับ ให้เปลี่ยนเป็น HIGH
};
const int RELAY_COUNT = sizeof(relays) / sizeof(relays[0]);
const int MOTOR_COUNT = 4;   // 4 ช่องแรกคือปั๊ม/พัดลม

DHT dht1(DHT1_PIN, DHT22);
DHT dht2(DHT2_PIN, DHT22);

// ผลทดสอบล่าสุด (แสดงในคำสั่ง S และตอนจบ A)
enum Result { NOT_RUN, PASSED, FAILED };
struct Results {
  Result dht1 = NOT_RUN, dht2 = NOT_RUN, dhtCompare = NOT_RUN, water = NOT_RUN, load = NOT_RUN;
} results;

// เก็บสถิติการอ่านหลายรอบของ DHT หนึ่งตัว
// (ต้องประกาศก่อนฟังก์ชันทุกตัว เพราะ Arduino IDE สร้าง prototype ไว้ก่อนฟังก์ชันแรก)
struct DhtStats {
  int tries = 0, ok = 0;
  float tMin = 999, tMax = -999, hMin = 999, hMax = -999, tSum = 0, hSum = 0;

  void add(float t, float h) {
    tries++;
    if (isnan(t) || isnan(h)) return;
    ok++;
    tMin = fminf(tMin, t); tMax = fmaxf(tMax, t); tSum += t;
    hMin = fminf(hMin, h); hMax = fmaxf(hMax, h); hSum += h;
  }
  float tAvg() const { return tSum / ok; }
  float hAvg() const { return hSum / ok; }
  bool allRead() const { return tries > 0 && ok == tries; }
  bool inRange() const { return ok > 0 && tMin >= TEMP_MIN && tMax <= TEMP_MAX && hMin >= HUM_MIN && hMax <= HUM_MAX; }
};

bool monitorOn = false;
unsigned long lastMonitor = 0;

// ===================== 3) ฟังก์ชันพื้นฐาน =====================
const char *resultText(Result r) { return r == PASSED ? "PASS" : r == FAILED ? "FAIL" : "ยังไม่ได้ทดสอบ"; }
Result toResult(bool ok) { return ok ? PASSED : FAILED; }

int offLevel(const Relay &r) { return r.onLevel == LOW ? HIGH : LOW; }

bool hasWater() { return digitalRead(WATER_PIN) == WATER_PRESENT; }
const char *waterText(bool wet) { return wet ? "มีน้ำ" : "ไม่มีน้ำ"; }

void relaySet(int i, bool on) {
  Relay &r = relays[i];
  if (on && r.isPump && REQUIRE_WATER && !hasWater()) {
    Serial.printf("[รีเลย์] ไม่เปิด %s: ไม่มีน้ำในถัง\n", r.name);
    on = false;
  }
  r.on = on;
  r.since = millis();
  digitalWrite(r.pin, on ? r.onLevel : offLevel(r));
  Serial.printf("[รีเลย์] %s -> %s\n", r.name, on ? "เปิด" : "ปิด");
}

void allOff() {
  for (int i = 0; i < RELAY_COUNT; i++)
    if (relays[i].on) relaySet(i, false);
  Serial.println("[รีเลย์] ปิดทุกตัวแล้ว");
}

// ปิดปั๊มเองเมื่อเปิดนานเกิน หรือน้ำหมด (ถ้าเปิดการเช็กน้ำ)
void pumpSafety() {
  for (int i = 0; i < RELAY_COUNT; i++) {
    Relay &r = relays[i];
    if (!r.on || !r.isPump) continue;
    bool timeUp = millis() - r.since >= PUMP_MAX_MS;
    bool dry = REQUIRE_WATER && !hasWater();
    if (timeUp || dry) {
      Serial.printf("[ความปลอดภัย] ปิด %s อัตโนมัติ: %s\n", r.name,
                    dry ? "น้ำหมด" : "เปิดครบเวลาสูงสุด");
      relaySet(i, false);
    }
  }
}

// รอ ms มิลลิวินาที โดยที่ระบบตัดปั๊มยังทำงาน และกด 0 เพื่อยกเลิก test ได้
// คืนค่า false ถ้าผู้ใช้ยกเลิก
bool waitMs(unsigned long ms) {
  unsigned long start = millis();
  while (millis() - start < ms) {
    pumpSafety();
    while (Serial.available()) {
      if (Serial.read() == '0') {
        Serial.println("\n[ยกเลิก] หยุดการทดสอบ");
        allOff();
        return false;
      }
    }
    delay(10);
  }
  return true;
}

// ===================== 4) ตัวช่วย DHT22 =====================
void printTH(const char *name, float t, float h) {
  if (isnan(t) || isnan(h)) Serial.printf("%s อ่านไม่ได้", name);
  else                      Serial.printf("%s %.1f°C %.1f%%RH", name, t, h);
}

// อ่าน DHT ทั้งสองตัว เก็บสถิติ แล้วพิมพ์ค่าบรรทัดเดียว
void readBoth(DhtStats &s1, DhtStats &s2) {
  float t1 = dht1.readTemperature(), h1 = dht1.readHumidity();
  float t2 = dht2.readTemperature(), h2 = dht2.readHumidity();
  s1.add(t1, h1);
  s2.add(t2, h2);
  printTH("#1", t1, h1); Serial.print("  |  "); printTH("#2", t2, h2); Serial.println();
}

void printStats(const char *name, const DhtStats &s) {
  if (s.ok == 0) { Serial.printf("[DHT] %s อ่านไม่ได้เลย (0/%d)\n", name, s.tries); return; }
  Serial.printf("[DHT] %s อ่านได้ %d/%d  %.1f–%.1f°C  %.1f–%.1f%%RH\n",
                name, s.ok, s.tries, s.tMin, s.tMax, s.hMin, s.hMax);
}

// ===================== 5) ชุดทดสอบ =====================

// D : ทดสอบ DHT22 ทั้งสองตัว (TC-02 ถึง TC-04)
bool testDHT() {
  Serial.printf("\n[DHT] ทดสอบ %d รอบ รอบละ %.1f วินาที (กด 0 เพื่อยกเลิก)\n", DHT_ROUNDS, DHT_GAP_MS / 1000.0);
  DhtStats s1, s2;
  for (int i = 1; i <= DHT_ROUNDS; i++) {
    if (!waitMs(DHT_GAP_MS)) return false;
    Serial.printf("[DHT] รอบ %d/%d  ", i, DHT_ROUNDS);
    readBoth(s1, s2);
  }

  printStats("#1", s1);
  printStats("#2", s2);
  results.dht1 = toResult(s1.allRead() && s1.inRange());
  results.dht2 = toResult(s2.allRead() && s2.inRange());

  if (s1.ok > 0 && s2.ok > 0) {
    float dT = fabsf(s1.tAvg() - s2.tAvg());
    float dH = fabsf(s1.hAvg() - s2.hAvg());
    Serial.printf("[DHT] ค่าเฉลี่ยต่างกัน %.1f°C / %.1f%%RH (เกณฑ์ ±%.1f°C / ±%.0f%%RH)\n", dT, dH, MAX_DIFF_T, MAX_DIFF_H);
    results.dhtCompare = toResult(dT <= MAX_DIFF_T && dH <= MAX_DIFF_H);
  } else {
    Serial.println("[DHT] เทียบสองตัวไม่ได้ เพราะมีตัวที่อ่านไม่ได้");
    results.dhtCompare = FAILED;
  }

  Serial.printf("[ผล] DHT22 #1: %s | DHT22 #2: %s | เทียบกัน: %s\n",
                resultText(results.dht1), resultText(results.dht2), resultText(results.dhtCompare));
  if (!s1.allRead() || !s2.allRead())
    Serial.println("[คำแนะนำ] อ่านไม่ได้ → เช็กสาย DATA, ตัวต้านทาน pull-up 10kΩ, ไฟเลี้ยง 3.3V และ GND");
  else if (results.dhtCompare == FAILED)
    Serial.println("[คำแนะนำ] ค่าต่างกันมาก → วางสองตัวติดกันแล้วรอ 5 นาทีก่อนทดสอบใหม่");
  return true;
}

// W : ทดสอบระดับน้ำ (TC-06, TC-07)
bool testWater() {
  Serial.printf("\n[น้ำ] ทดสอบ %lu วินาที: ระหว่างนี้ให้เติมน้ำ/ลดน้ำผ่านระดับเซนเซอร์ (กด 0 เพื่อยกเลิก)\n",
                WATER_TEST_MS / 1000);
  bool last = hasWater();
  bool seenWet = last, seenDry = !last;
  int flips = 0;
  Serial.printf("[น้ำ] เริ่มต้น: %s\n", waterText(last));

  unsigned long start = millis(), lastCountdown = start;
  while (millis() - start < WATER_TEST_MS) {
    if (!waitMs(20)) return false;
    bool wet = hasWater();
    if (wet != last) {
      last = wet;
      flips++;
      if (wet) seenWet = true; else seenDry = true;
      Serial.printf("[น้ำ] %4.1f วิ -> %s\n", (millis() - start) / 1000.0, waterText(wet));
    }
    if (millis() - lastCountdown >= 5000) {
      lastCountdown = millis();
      Serial.printf("[น้ำ] เหลือ %lu วินาที\n", (WATER_TEST_MS - (millis() - start)) / 1000);
    }
  }

  if (flips > WATER_MAX_FLIPS) {
    results.water = FAILED;
    Serial.printf("[ผล] ระดับน้ำ: FAIL — ค่าเปลี่ยน %d ครั้ง (สัญญาณสั่น)\n", flips);
    Serial.println("[คำแนะนำ] เช็กตัวแบ่งแรงดัน, สาย GND และติดเซนเซอร์ให้แนบผนังถัง");
  } else if (!(seenWet && seenDry)) {
    results.water = FAILED;
    Serial.printf("[ผล] ระดับน้ำ: FAIL — เห็นแค่ \"%s\" ไม่เห็นค่าเปลี่ยน\n", waterText(last));
    Serial.println("[คำแนะนำ] เช็กสาย OUT → GPIO 23, ไฟเลี้ยง 5V และว่าได้เติม/ลดน้ำผ่านระดับเซนเซอร์จริง");
  } else {
    results.water = PASSED;
    Serial.printf("[ผล] ระดับน้ำ: PASS — เห็นทั้ง \"มีน้ำ\" และ \"ไม่มีน้ำ\" (เปลี่ยน %d ครั้ง)\n", flips);
  }
  return true;
}

// X : เปิดปั๊ม 2 + พัดลม 2 พร้อมกัน แล้วดูว่าเซนเซอร์ยังอ่านได้ปกติ (TC-15)
bool testLoad() {
  Serial.printf("\n[โหลดรวม] เปิด 4 ช่องพร้อมกัน %lu วินาที — จุ่มปั๊มในน้ำก่อน! (กด 0 เพื่อยกเลิก)\n", LOAD_TEST_MS / 1000);
  Serial.println("[โหลดรวม] ถ้าบอร์ดรีเซ็ตกลางคัน (เห็นข้อความบูตใหม่) = FAIL: ไฟเลี้ยงไม่พอ ให้แยกแหล่งจ่ายมอเตอร์");
  DhtStats s1, s2;
  bool lastWet = hasWater();
  int flips = 0;

  for (int i = 0; i < MOTOR_COUNT; i++) relaySet(i, true);
  unsigned long start = millis(), lastRead = start;
  while (millis() - start < LOAD_TEST_MS) {
    if (!waitMs(20)) return false;
    bool wet = hasWater();
    if (wet != lastWet) { lastWet = wet; flips++; }
    if (millis() - lastRead >= DHT_GAP_MS) {
      lastRead = millis();
      Serial.print("[โหลดรวม] ");
      readBoth(s1, s2);
    }
  }
  allOff();

  bool ok = s1.allRead() && s2.allRead() && flips == 0;
  results.load = toResult(ok);
  Serial.printf("[ผล] โหลดรวม: %s — DHT #1 %d/%d, DHT #2 %d/%d, ค่าน้ำเปลี่ยน %d ครั้ง\n",
                resultText(results.load), s1.ok, s1.tries, s2.ok, s2.tries, flips);
  if (!ok) Serial.println("[คำแนะนำ] ค่าเพี้ยนตอนมอเตอร์ทำงาน → แยกไฟมอเตอร์, เดินสายเซนเซอร์ให้ห่างสายมอเตอร์");
  return true;
}

// ไล่เปิดรีเลย์ทีละตัว ติด 3 วิ ดับ 1 วิ (ตรวจด้วยตา/หู)
bool testRelaysInOrder() {
  Serial.println("\n[รีเลย์] ไล่เปิดทีละตัว ติด 3 วิ ดับ 1 วิ — ดูว่าอุปกรณ์ที่ชื่อขึ้นทำงานจริง");
  for (int i = 0; i < RELAY_COUNT; i++) {
    relaySet(i, true);
    if (!waitMs(3000)) return false;
    relaySet(i, false);
    if (!waitMs(1000)) return false;
  }
  return true;
}

void printSummary() {
  Serial.println("\n========== สรุปผลทดสอบ ==========");
  Serial.printf("DHT22 #1         : %s\n", resultText(results.dht1));
  Serial.printf("DHT22 #2         : %s\n", resultText(results.dht2));
  Serial.printf("DHT22 เทียบกัน    : %s\n", resultText(results.dhtCompare));
  Serial.printf("ระดับน้ำ           : %s\n", resultText(results.water));
  Serial.printf("โหลดรวม (X)       : %s\n", resultText(results.load));
  Serial.println("รีเลย์ 1–5         : ตรวจด้วยตา/หู (TC-08 ถึง TC-12)");
  Serial.println("==================================");
}

// A : ไล่ทดสอบทั้งหมด (TC-16)
void testAll() {
  Serial.println("\n========== ไล่ทดสอบทั้งหมด (กด 0 เพื่อยกเลิก) ==========");
  allOff();
  if (!testDHT()) return;
  if (!testWater()) return;
  if (!testRelaysInOrder()) return;
  printSummary();
}

// ===================== 6) สถานะ / เมนู / คำสั่ง =====================
void printMonitorLine() {
  Serial.print("[มอนิเตอร์] ");
  printTH("#1", dht1.readTemperature(), dht1.readHumidity());
  Serial.print("  |  ");
  printTH("#2", dht2.readTemperature(), dht2.readHumidity());
  Serial.printf("  |  น้ำ: %s  |  เปิดอยู่:", waterText(hasWater()));
  bool any = false;
  for (int i = 0; i < RELAY_COUNT; i++)
    if (relays[i].on) { Serial.printf(" %s", relays[i].name); any = true; }
  Serial.println(any ? "" : " -");
}

void status() {
  Serial.println("\n---------- สถานะ ----------");
  printMonitorLine();
  Serial.printf("[น้ำ] ขา GPIO %d = %s\n", WATER_PIN, digitalRead(WATER_PIN) ? "HIGH" : "LOW");
  for (int i = 0; i < RELAY_COUNT; i++)
    Serial.printf("[รีเลย์] %d %s (GPIO %d): %s\n", i + 1, relays[i].name, relays[i].pin, relays[i].on ? "เปิด" : "ปิด");
  Serial.printf("โหมดมอนิเตอร์: %s | เช็กน้ำก่อนเปิดปั๊ม: %s\n", monitorOn ? "เปิด" : "ปิด", REQUIRE_WATER ? "เปิด" : "ปิด");
  printSummary();
}

void help() {
  Serial.println("\n================ คำสั่ง ================");
  Serial.println(" ทดสอบเซนเซอร์");
  Serial.println("   D   ทดสอบ DHT22 ทั้ง 2 ตัว (~13 วินาที)");
  Serial.println("   W   ทดสอบระดับน้ำ (20 วินาที, เติม/ลดน้ำระหว่างทดสอบ)");
  Serial.println(" ทดสอบรีเลย์ (กดซ้ำ = สลับเปิด/ปิด)");
  for (int i = 0; i < RELAY_COUNT; i++)
    Serial.printf("   %d   %s\n", i + 1, relays[i].name);
  Serial.println("   X   เปิดปั๊ม+พัดลมพร้อมกัน 8 วินาที (ทดสอบไฟเลี้ยง)");
  Serial.println(" อื่น ๆ");
  Serial.println("   A   ไล่ทดสอบทั้งหมด + สรุปผล");
  Serial.println("   S   สถานะปัจจุบัน + ผลทดสอบล่าสุด");
  Serial.println("   M   เปิด/ปิดการพิมพ์ค่าเซนเซอร์ทุก 2.5 วินาที");
  Serial.println("   0   ปิดทุกตัว / ยกเลิกการทดสอบ");
  Serial.println("   H   แสดงเมนูนี้");
  Serial.println("========================================");
}

void handleCommand(char c) {
  if ((uint8_t)c >= 0x80) return;              // ข้ามตัวอักษรภาษาไทย/UTF-8
  c = toupper(c);
  if (c >= '1' && c < '1' + RELAY_COUNT) {
    int i = c - '1';
    relaySet(i, !relays[i].on);
    return;
  }
  switch (c) {
    case 'D': testDHT();   break;
    case 'W': testWater(); break;
    case 'X': testLoad();  break;
    case 'A': testAll();   break;
    case 'S': status();    break;
    case 'H': help();      break;
    case 'M':
      monitorOn = !monitorOn;
      Serial.printf("[มอนิเตอร์] %s\n", monitorOn ? "เปิด" : "ปิด");
      break;
    case '0': allOff(); break;
    case '\n': case '\r': case ' ': break;     // ไม่นับปุ่ม Enter
    default: Serial.println("ไม่รู้จักคำสั่ง พิมพ์ H เพื่อดูเมนู");
  }
}

// ===================== 7) setup / loop =====================
void setup() {
  // สั่งรีเลย์ทุกตัวเป็น "ปิด" ก่อนอย่างอื่น
  // ต้อง pinMode ก่อนแล้วค่อย digitalWrite (ESP32 core 3.x ไม่รับ digitalWrite ถ้ายังไม่ได้ pinMode)
  for (int i = 0; i < RELAY_COUNT; i++) {
    pinMode(relays[i].pin, OUTPUT);
    digitalWrite(relays[i].pin, offLevel(relays[i]));
  }
  pinMode(WATER_PIN, INPUT_PULLDOWN);   // กันขาลอยเมื่อสายหลุด
  dht1.begin();
  dht2.begin();

  Serial.begin(115200);
  delay(2000);   // รอ Serial Monitor และให้ DHT22 พร้อม

  Serial.println("\n===== IoT-Final : ชุดทดสอบฮาร์ดแวร์ =====");
  Serial.println("[บูต] ตั้งรีเลย์ทุกตัวเป็นปิดแล้ว — ถ้ามีตัวไหนติดอยู่ = ต่อสายหรือขั้วรีเลย์ผิด (TC-01)");
  help();
}

void loop() {
  if (Serial.available()) handleCommand(Serial.read());

  pumpSafety();

  if (monitorOn && millis() - lastMonitor >= MONITOR_MS) {
    lastMonitor = millis();
    printMonitorLine();
  }
}
