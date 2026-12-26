# Gigobot-Slowmo Design Specification

- **Date:** 2026-12-26
- **Project:** `gigobot-slowmo` (Gigo 1409L micro:bit robot controller for R4M Basic)
- **Status:** Approved (Tahap Pengujian)

## Intent & Why

Program robot **Gigo Toys seri 1409L** (`1409-W85-A` + BBC micro:bit `tevog`) untuk lomba **R4M Basic** dengan tujuan akhir memindahkan **blok pohon dan jamur agar tetap tegak**. Pada tahap ini fokusnya adalah menguji pergerakan dasar robot secara halus dan aman lewat remote Bluetooth dari HP Android.

## Goals

- Menggerakkan motor roda pada **Port C (`P14/P15`)** dan **Port D (`P16/P0`)** dengan kurva **ease-in / ease-out (smoothstep S-curve)** saat mulai bergerak, berbelok, berbalik arah, maupun berhenti.
- Mengendalikan servo biru palang penahan blok pada **`GPIO1` (`P1`)** dengan gerakan bertahap agar tidak menghentak blok.
- Mendukung kendali **BLE Gamepad (`MES_DPAD_CONTROLLER_ID`)** dari aplikasi Android (seperti *Micro:bit Blue*, *Bitty Controller*, *Kitronik Move*) dengan mode *No Pairing Required*.
- Menyediakan *failsafe* otomatis berhenti halus (*ease-out* ke `0`) saat koneksi Bluetooth terputus.
- Menyediakan tombol fisik micro:bit (`A` untuk toggle palang, `B` untuk uji maju pelan non-blocking) agar mudah diuji tanpa HP.
- Memisahkan kalkulasi kurva *easing* dan *servo ramp* ke [motion.ts](file:///home/trinovita/Projects/gigobot-slowmo/motion.ts) agar bisa diuji otomatis dengan unit test.
- Memasang skill Superpowers ke `.agents/skills/` di dalam repo ini.

## Non-Goals

- Mode otonom atau pembacaan sensor garis / ultrasonik.
- Pembuatan aplikasi Android khusus atau Web Bluetooth controller pada tahap ini.
- Tuning final untuk lintasan/arena lomba R4M Basic.

## Anti-Goals

- Hentakan mendadak (*jerk*) saat mulai melaju, berhenti, atau berbalik arah yang membuat blok pohon/jamur terguling.
- Robot tetap melaju saat koneksi Bluetooth terputus.
- Konflik ekstensi `radio` dan `bluetooth` pada MakeCode micro:bit.
- Penggunaan `music.*` atau suara pada pin `P0` karena `P0` digunakan sebagai pin arah Port D.

## Hardware & Platform Constraints

- **Kontroler:** Gigo `1409-W85-A` + BBC micro:bit v2 (`tevog`).
- **Pinout terverifikasi (dari foto & `gigotoys/RoboticsWorkshop/main.ts`):**
  - Port A: `P1, P2` (tidak dipakai)
  - Port B: `P8, P13` (tidak dipakai)
  - Port C: `P14` (PWM analog speed), `P15` (arah digital) → `MotorChannel.MotorC` (roda kiri)
  - Port D: `P16` (PWM analog speed), `P0` (arah digital) → `MotorChannel.MotorD` (roda kanan)
  - `GPIO1`: `P1` → `AnalogPin.P1` untuk servo palang biru SG90 (`pins.servoWritePin(AnalogPin.P1, angle)`)
- **API `gigotoys/RoboticsWorkshop`:**
  - `MotorChannel.MotorA = 1`, `MotorB = 2`, `MotorC = 3`, `MotorD = 4`.
  - `RoboticsWorkshop.DDMmotor2(MotorPin: MotorChannel, MSpeedValue: number, McontrolValue: number): void`.
  - `DDMmotor2` tidak melakukan *clamping*, sehingga kode wajib membatasi `speed` ke bilangan bulat `[0, 100]` dan `direction` ke `0 | 1`.
  - Repo `gigotoys/RoboticsWorkshop` tidak memiliki Git tag dan menggunakan branch `main`, sehingga di-pin sebagai `"github:gigotoys/RoboticsWorkshop#main"`.
- **MakeCode Static TypeScript (STS):**
  - Tidak menggunakan `import`, `export`, `Map`, `Set`, destructuring, spread, `async/await`, `?.`, atau `??` pada `motion.ts` maupun `main.ts`.
  - `preferredEditor: "tsprj"`, hapus `"radio": "*"`, tambahkan `"bluetooth": "*"`, konfigurasi `yotta.config.microbit-dal.bluetooth` terbuka (`enabled: 1`, `open: 1`, `pairing_mode: 0`, `whitelist: 0`, `event_service: 1`).

## Approaches Considered

1. **Pendekatan 1 — Ekstensi Resmi `gigotoys/RoboticsWorkshop` + Engine Ease-In/Ease-Out Custom *(Dipilih)***
   - Memanfaatkan `RoboticsWorkshop.DDMmotor2` agar pemetaan pin arah & PWM sesuai standar Gigo `1409-W85-A`, dibungkus loop `20 ms` dengan kurva *smoothstep* dan servo bertahap.
   - Trade-off: resolusi kecepatan mengikuti skala `0–100` dari `DDMmotor2` dan membutuhkan ekstensi GitHub saat build MakeCode.
2. **Pendekatan 2 — Kontrol Pin PWM Langsung (`pins.analogWritePin` / `pins.digitalWritePin`)**
   - Tanpa ekstensi pihak ketiga, resolusi `0–1023`.
   - Trade-off: polaritas dan peran pin `P14/P15` dan `P16/P0` harus diuji manual terlebih dahulu.

Dipilih **Pendekatan 1** karena mempercepat pengujian fisik robot dengan risiko salah wiring/driver yang rendah.

## Architecture & Controls

### Wheel Easing & Servo Gate Engine (`motion.ts`)
- `smoothstep(t)` dengan rumus $3t^2 - 2t^3$ setelah `t` di-clamp `[0, 1]`.
- `WheelRamp`: interpolasi lembut `20 ms`, proteksi balik arah (wajib turun ke `0` terlebih dahulu sebelum naik ke arah berlawanan), dan durasi proporsional untuk koreksi singkat (`>= MIN_RAMP_MS`).
- `mapToMotorCommand(signedSpeed, invert, minMotorSpeed)`: deadband `< 0.5` → `{ speed: 0, direction: 0 }`, kompensasi *deadzone* `minMotorSpeed`, output ter-clamp integer `[0, 100]` dan `0 | 1`.
- `ServoGate`: pergerakan sudut bertahap `stepDeg` per tick dengan batas `[0, 180]`.

### BLE Gamepad Mapping (`MES_DPAD_CONTROLLER_ID`)
| Tombol | Event | Aksi |
| --- | --- | --- |
| D-Pad Atas (`A`) | Down / Up | Maju pelan (*ease-in* / *ease-out*) |
| D-Pad Bawah (`B`) | Down / Up | Mundur pelan (*ease-in* / *ease-out*) |
| D-Pad Kiri (`C`) | Down / Up | Belok kiri lembut |
| D-Pad Kanan (`D`) | Down / Up | Belok kanan lembut |
| Tombol `1` | Down | Buka palang servo (`P1` → `90°`) |
| Tombol `2` | Down | Tutup palang servo (`P1` → `10°`) |
| Tombol `3` | Down | Toggle mode **Pelan** (`40`) ↔ **Ultra-Pelan** (`25`) |
| Tombol `4` | Down | Stop halus (*ease-out* ke `0`) |

### Onboard Quick Test Buttons
- **Tombol fisik A:** toggle buka/tutup palang servo (`P1`) untuk kalibrasi sudut.
- **Tombol fisik B:** uji maju pelan non-blocking (*ease-in* → tahan `900 ms` → *ease-out* berhenti).

### Tuning Constants (Top of `main.ts`)
- `LEFT_MOTOR = MotorC`, `RIGHT_MOTOR = MotorD`, `INVERT_LEFT = false`, `INVERT_RIGHT = true`
- `NORMAL_SPEED = 40`, `CREEP_SPEED = 25`, `TURN_SPEED = 26`, `MIN_MOTOR_SPEED = 12`
- `ACCEL_MS = 650`, `DECEL_MS = 750`, `MIN_RAMP_MS = 120`, `LOOP_INTERVAL_MS = 20`
- `GATE_PIN = AnalogPin.P1`, `GATE_OPEN_ANGLE = 90`, `GATE_CLOSE_ANGLE = 10`, `GATE_STEP_DEG = 3`
- `SELF_TEST_HOLD_MS = 900`

## Default Calls

- Port C diasumsikan roda kiri dan Port D roda kanan (`INVERT_RIGHT = true`).
- Sudut palang awal terbuka (`90°`), tertutup (`10°`) untuk menghindari mentok/dengung di `0°`.
- Skill Superpowers disalin dari instalasi lokal yang sudah tersedia ke `.agents/skills/`.
