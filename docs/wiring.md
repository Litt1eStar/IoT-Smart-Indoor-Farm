# Smart Indoor Farm — Wiring Reference

Source of truth: `docs/smart-farm-summary.md` §6–§7 and §9, plus `firmware/esp32_mqtt_farm/esp32_mqtt_farm.ino`.
Use this file as the input for drawing the wiring diagram.

---

## 1. Components

| Ref | Part | Notes |
| --- | --- | --- |
| U1 | ESP32 DevKit on an expansion (breakout) board | Logic is 3.3V. Gets 5V from the PSU through the expansion board's 5V pin |
| PSU | Switching PSU 5V 40A | Terminals: L, N, ⏚ (earth), −V, +V, +V ADJ trimmer |
| S1 | DHT22 #1: canopy/tray level | 3.3V |
| S2 | DHT22 #2: top/exhaust level | 3.3V |
| S3 | XKC-Y25-V non-contact water level sensor | 5V, mounted at the lowest level of the reservoir |
| K1 | 4-channel relay module (5V) | IN1–IN4, Active LOW |
| K2 | 1-channel mechanical relay TONGLING JQC-3FF-S-Z (10A 250VAC) | Switches the AC lamp line |
| M1 | Pump #1: left tray zone (5V DC submersible) | 1N4007 flyback diode |
| M2 | Pump #2: right tray zone (5V DC submersible) | 1N4007 flyback diode |
| M3 | Fan #1: intake (5V DC) | |
| M4 | Fan #2: exhaust (5V DC) | |
| L1, L2 | LAMPTAN T5 Grow 9W ×2 (220V AC) | |
| R1, R2 | 1kΩ and 2kΩ resistors | Voltage divider for the XKC signal (5V → ~3.3V) |
| D1, D2 | 1N4007 diodes | Across each pump |
| QC+ / QC− | Quick connectors (lever terminal blocks) | +5V bus and GND bus. Used instead of a breadboard |

---

## 2. ESP32 Pin Map

| ESP32 pin | Direction | Connects to | Logic |
| --- | --- | --- | --- |
| GPIO 4 | Input | DHT22 #1 DATA | — |
| GPIO 18 | Input | DHT22 #2 DATA | — |
| GPIO 23 | Input (`INPUT_PULLDOWN`) | XKC-Y25-V signal, through the divider midpoint | `HIGH` = water present, `LOW` = empty (pumps cut off) |
| GPIO 33 | Output | Relay K1 IN1 → Pump #1 (left) | Active LOW |
| GPIO 25 | Output | Relay K1 IN2 → Pump #2 (right) | Active LOW |
| GPIO 26 | Output | Relay K1 IN3 → Fan #1 (intake) | Active LOW |
| GPIO 27 | Output | Relay K1 IN4 → Fan #2 (exhaust) | Active LOW |
| GPIO 21 | Output | Relay K2 IN → Grow lights | **Active HIGH** on this module (`HIGH` = lights on), as measured on the real hardware |
| 3V3 | Power out | DHT22 #1 VCC, DHT22 #2 VCC | |
| 5V / VIN | Power in | +5V from the PSU (QC+) | |
| GND | — | Common GND bus (QC−) | |

GPIO 33, 25, 26 and 27 sit next to each other on the VIN side of the board. Do not use GPIO 34–39 as outputs because they are input-only.

---

## 3. Power Distribution

### 3.1 AC 220V side (keep fully isolated from DC)

```
Mains L (brown) ──[Fuse 2–3A]──┬── PSU L
                               └── K2 COM ── K2 NO ── Lamp L1/L2 (L)
Mains N (blue) ────────────────┬── PSU N
                               └── Lamp L1/L2 (N)
Mains Earth (green/yellow) ──── PSU ⏚
```

- The 1-channel relay breaks **only the brown (Live) wire** to the lamps.
- Keep all 220V parts inside a closed enclosure. Use an AC cable with an earth wire.

### 3.2 DC 5V side

```
PSU +V ──[Fuse 3–5A]── QC+ (+5V bus)
PSU −V ──────────────── QC− (GND bus)
```

| From the +5V bus (QC+) | From the GND bus (QC−) |
| --- | --- |
| ESP32 5V/VIN (through the expansion board) | ESP32 GND |
| Relay K1 VCC (relay coil supply comes from the PSU, not from the ESP32) | Relay K1 GND |
| Relay K2 VCC | Relay K2 GND |
| XKC-Y25-V brown (VCC) | XKC-Y25-V blue (GND) and black (MODE) |
| K1 COM terminals (CH1–CH4) | Negative leads of all pumps and fans |
| | Bottom leg of R2 (2kΩ) |

Rules:
- All DC grounds are common through QC−. The AC side is not connected to them.
- The ESP32 uses USB power only when testing. **Unplug the PSU 5V wire before plugging in USB.**
- The relay board, pumps and fans take power from the PSU directly, never through the ESP32 board.

---

## 4. Per-Device Wiring

### 4.1 DHT22 #1 and #2

| DHT22 pin | Connects to |
| --- | --- |
| VCC | ESP32 3V3 |
| DATA | GPIO 4 (#1) / GPIO 18 (#2) |
| GND | GND bus |

### 4.2 XKC-Y25-V water level sensor (with voltage divider)

| Wire color | Function | Connects to |
| --- | --- | --- |
| Brown | VCC | +5V bus (it reads unstable on 3.3V) |
| Blue | GND | GND bus |
| Black | MODE | GND bus (must not float) |
| Yellow | OUT | R1 (1kΩ) |

```
XKC Yellow ──[R1 1kΩ]──●──[R2 2kΩ]── GND
                       │
                    GPIO 23
```

GPIO 23 connects to the **midpoint between 1kΩ and 2kΩ**: 5V × 2/3 ≈ 3.3V.

### 4.3 4-channel relay K1: pumps and fans

The same pattern on every channel:

```
+5V bus ── COM (middle screw)
           NO  ── Device (+)
Device (−) ── GND bus
(NC is not used)
```

| Channel | Control pin | Load |
| --- | --- | --- |
| IN1 | GPIO 33 | Pump #1 (left zone) + D1 1N4007 |
| IN2 | GPIO 25 | Pump #2 (right zone) + D2 1N4007 |
| IN3 | GPIO 26 | Fan #1 (intake) |
| IN4 | GPIO 27 | Fan #2 (exhaust) |

Flyback diode on each pump: put the 1N4007 in parallel with the pump motor, **cathode (striped end) to pump +** and anode to pump −.

Do not put the fan red wire on NC. On NC the fan runs constantly, so use NO.

### 4.4 1-channel relay K2: grow lights

| K2 terminal | Connects to |
| --- | --- |
| VCC | +5V bus |
| GND | GND bus |
| IN | GPIO 21 (Active HIGH) |
| COM | Mains Live (brown), after the fuse |
| NO | Live to the lamps L1 + L2 (in parallel) |

A mechanical relay is used because an SSR made the low-power LED lamps flicker.

---

## 5. Summary Diagram (ASCII)

```
            AC 220V ──Fuse──┬──────────────► PSU 5V 40A ──Fuse──► +5V bus (QC+)
                            │                     └────────────► GND bus (QC−)
                            └─L─► [K2 COM→NO] ──► T5 Grow 9W ×2
                                       ▲ IN
                                       │
 ┌──────────── ESP32 ────────────┐     │
 │ GPIO21 ───────────────────────┼─────┘
 │ GPIO4  ◄── DHT22 #1 (3V3)     │
 │ GPIO18 ◄── DHT22 #2 (3V3)     │
 │ GPIO23 ◄── 1k/2k ◄── XKC (5V) │
 │ GPIO33 ──► K1 IN1 ─ COM(+5V)→NO→ Pump #1 (+1N4007) → GND
 │ GPIO25 ──► K1 IN2 ─ COM(+5V)→NO→ Pump #2 (+1N4007) → GND
 │ GPIO26 ──► K1 IN3 ─ COM(+5V)→NO→ Fan #1 intake     → GND
 │ GPIO27 ──► K1 IN4 ─ COM(+5V)→NO→ Fan #2 exhaust    → GND
 │ 5V ◄── +5V bus    GND ── GND bus
 └───────────────────────────────┘
```

---

## 6. Safety Notes for the Diagram

- Firmware cuts both pumps immediately when GPIO 23 reads `LOW` (empty). Every pump run is time-limited by `duration_ms`, with a hard maximum of `PUMP_MAX_MS = 30000`.
- Fuses: 2–3A on the AC input and 3–5A on PSU +V. The PSU can deliver 40A while the real load is under 3A, so without fuses a short could burn thin wires.
- Show the AC and DC sections as clearly separated zones. The control electronics go in a waterproof box with cable glands.
- There is no soil moisture sensor. It was permanently removed.

## 7. Discrepancy to Be Aware Of

`AGENTS.md` lists GPIO 21 (the lights) as Active LOW. The spec §7 and the firmware use **Active HIGH**, which matches the real module. This document follows the spec and firmware.
