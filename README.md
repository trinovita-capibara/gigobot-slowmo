# gigobot-slowmo

Program **MakeCode JavaScript (TypeScript)** untuk robot **Gigo Toys seri 1409L** (`1409-W85-A` + BBC micro:bit v2 `tevog`) untuk lomba **R4M Basic** (memindahkan blok pohon dan jamur agar tetap tegak).

Dilengkapi:
- **Gerak roda ease-in / ease-out (smoothstep S-curve)** pada loop `50 Hz` (`20 ms`) sehingga robot mulai melaju, berbelok, berbalik arah, maupun berhenti tanpa hentakan.
- **Proteksi balik arah** — saat pindah dari maju ke mundur (atau sebaliknya), kecepatan turun mulus ke `0` terlebih dahulu.
- **Palang servo bertahap** di `GPIO1` (`P1`) agar membuka/menutup penahan blok tanpa menghentak.
- **Remote Bluetooth Gamepad (`MES_DPAD_CONTROLLER_ID`)** dari HP Android (mode *No Pairing Required*).
- **Failsafe otomatis** — berhenti halus (*ease-out* ke `0`) jika koneksi Bluetooth terputus.

## Wiring Hardware (`1409-W85-A`)

| Komponen | Port Kontroler | Pin micro:bit | Keterangan |
| --- | --- | --- | --- |
| Motor roda kiri (`1409-0207B`) | **Port D** | `P16` (PWM), `P0` (arah) | `MotorChannel.MotorD` (`INVERT_LEFT = true`) |
| Motor roda kanan (`1409-0207B`) | **Port C** | `P14` (PWM), `P15` (arah) | `MotorChannel.MotorC` (`INVERT_RIGHT = false`) |
| Servo palang biru (SG90 180°) | **GPIO1** | `P1` | `AnalogPin.P1` (Port A tidak dipakai) |

> **Penting:** Jangan tambahkan blok suara (`music.*`) karena **Port D** menggunakan pin **`P0`** sebagai jalur arah motor.

## Build & Flash lewat MakeCode

1. Push perubahan repo ini ke GitHub (atau buka langsung di MakeCode).
2. Buka [https://makecode.microbit.org/](https://makecode.microbit.org/).
3. Klik **Import** → **Import URL**.
4. Tempel **https://github.com/trinovita-capibara/gigobot-slowmo** lalu klik **Import**.
5. Pastikan ekstensi `bluetooth` dan `RoboticsWorkshop` termuat otomatis dari `pxt.json`, dan pengaturan Bluetooth berada di **No Pairing Required**.
6. Hubungkan micro:bit **`tevog`** lewat USB (atau WebUSB), lalu klik **Download**.

## Kontrol Remote Bluetooth Android

Mendukung **2 protokol sekaligus**:

### 1. Gamepad for micro:bit (JM Digital Lab — BLE UART, *Direkomendasikan*)
Aplikasi **Gamepad for micro:bit** (JM Digital Lab) mengirim perintah teks UTF-8 berakhiran *newline* (`\n`) lewat layanan **BLE UART**. Setiap perintah yang diterima akan dibalas (`OK:<CMD>` atau `UNK:<CMD>`) agar terlihat di panel **UART LOG** aplikasi.

| Tombol Aplikasi | Perintah UART | Aksi |
| --- | --- | --- |
| D-Pad Atas | `UP` (`F` / `FWD` / `FORWARD`) | Maju pelan (*ease-in*) |
| D-Pad Bawah | `DOWN` (`BACK` / `BACKWARD` / `REV`) | Mundur pelan (*ease-in*) |
| D-Pad Kiri | `LEFT` | Belok kiri **90° otomatis** (1× proses, ease-in/ease-out) |
| D-Pad Kanan | `RIGHT` | Belok kanan **90° otomatis** (1× proses, ease-in/ease-out) |
| Lepas D-Pad | `STOP` (`S` / `0` / `RELEASE`) | Berhenti halus (*ease-out* ke `0`) — tidak membatalkan belok 90° yang sedang jalan |
| Tombol `A` / `L` | `A` / `L` (`OPEN`) | Buka palang servo (`90°`) |
| Tombol `B` / `R` | `B` / `R` (`CLOSE`) | Tutup palang servo (`10°`) |
| Tombol `C` | `C` (`SPEED`) | Ganti mode kecepatan (**Pelan** `40` ↔ **Ultra-Pelan** `25`) |
| Tombol `D` | `D` | Stop halus / batal darurat belok 90° (*ease-out* ke `0`) |

### 2. Aplikasi BLE Gamepad Event Service (`MES_DPAD_CONTROLLER_ID`)
Tetap didukung untuk aplikasi seperti **Micro:bit Blue**, **Bitty Controller**, atau **Kitronik Move**:

| Tombol Gamepad | Event | Aksi |
| --- | --- | --- |
| D-Pad Atas (`A`) | Tahan / Lepas | Maju pelan (*ease-in* / *ease-out*) |
| D-Pad Bawah (`B`) | Tahan / Lepas | Mundur pelan (*ease-in* / *ease-out*) |
| D-Pad Kiri (`C`) | Tekan | Belok kiri **90° otomatis** (1× proses, ease-in/ease-out) |
| D-Pad Kanan (`D`) | Tekan | Belok kanan **90° otomatis** (1× proses, ease-in/ease-out) |
| Tombol `1` | Tekan | Buka palang servo (`90°`) |
| Tombol `2` | Tekan | Tutup palang servo (`10°`) |
| Tombol `3` | Tekan | Ganti mode kecepatan (**Pelan** `40` ↔ **Ultra-Pelan** `25`) |
| Tombol `4` | Tekan | Stop halus / batal darurat belok 90° (*ease-out* ke `0`) |

### Indikator LED 5×5 micro:bit
- **Wajik kecil** saat nyala: siap / belum terkoneksi.
- **Centang (`✓`)**: Bluetooth tersambung.
- **Silang (`✗`)**: Bluetooth terputus (failsafe aktif).
- **Panah (`↑ ↓ ← →`)**: arah gerak aktif.
- **Wajik kecil / besar** setelah tombol `3`: mode Ultra-Pelan / Pelan.
- **Target** setelah tombol `4`: stop halus.

## Tes Cepat di Robot (Tanpa HP)

- **Tombol fisik A**: buka/tutup palang servo (`P1`) untuk kalibrasi sudut.
- **Tombol fisik B**: uji jalan maju pelan otomatis (ease-in → tahan ~`0,9` detik → ease-out berhenti). Tekan B lagi untuk membatalkan.

## Tuning Cepat Saat Uji Lapangan

Semua konstanta ada di bagian atas [main.ts](main.ts):

| Konstanta | Default | Fungsi |
| --- | --- | --- |
| `INVERT_LEFT` / `INVERT_RIGHT` | `true` / `false` | Balik arah putar roda jika maju malah mundur |
| `NORMAL_SPEED` | `40` | Kecepatan jelajah normal (`0–100`) |
| `CREEP_SPEED` | `25` | Kecepatan mode ultra-pelan saat membawa blok |
| `TURN_SPEED` | `16` | Kecepatan belok di tempat (terkalibrasi untuk baterai 7.4V Gigo 1409L) |
| `TURN_90_LEFT_MS` / `TURN_90_RIGHT_MS` | `420` / `420` | Durasi aktif belok kiri/kanan 90° dalam **ms real-time** (`input.runningTime()`). Kurang dari 90° → naikkan; lebih dari 90° → turunkan. Tombol `D` / `4` untuk batal darurat. |
| `MIN_MOTOR_SPEED` | `6` | Kompensasi *deadzone* gearbox lembut (`0` = nonaktif) |
| `ACCEL_MS` / `DECEL_MS` | `650` / `750` | Durasi *ease-in* dan *ease-out* (ms) |
| `GATE_OPEN_ANGLE` / `GATE_CLOSE_ANGLE` | `90` / `10` | Sudut buka/tutup servo palang (`0–180°`) |
| `GATE_STEP_DEG` | `3` | Besar langkah sudut servo per `20 ms` |

## Verifikasi Lokal (Unit Test)

```bash
node --test tests/*.test.mjs
```

---

> Open this page at [https://trinovita-capibara.github.io/gigobot-slowmo/](https://trinovita-capibara.github.io/gigobot-slowmo/)

## Use as Extension

This repository can be added as an **extension** in MakeCode.

* open [https://makecode.microbit.org/](https://makecode.microbit.org/)
* click on **New Project**
* click on **Extensions** under the gearwheel menu
* search for **https://github.com/trinovita-capibara/gigobot-slowmo** and import

## Edit this project

To edit this repository in MakeCode.

* open [https://makecode.microbit.org/](https://makecode.microbit.org/)
* click on **Import** then click on **Import URL**
* paste **https://github.com/trinovita-capibara/gigobot-slowmo** and click import

#### Metadata (used for search, rendering)

* for PXT/microbit
<script src="https://makecode.com/gh-pages-embed.js"></script><script>makeCodeRender("{{ site.makecode.home_url }}", "{{ site.github.owner_name }}/{{ site.github.repository_name }}");</script>
