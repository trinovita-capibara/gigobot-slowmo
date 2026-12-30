// === KONFIGURASI TUNING ROBOT (ubah di sini saat uji lapangan) ===
const LEFT_MOTOR = MotorChannel.MotorD
const RIGHT_MOTOR = MotorChannel.MotorC
const INVERT_LEFT = true           // Roda kiri (Port D) terpasang berlawanan arah fisik
const INVERT_RIGHT = false         // Roda kanan (Port C)

const NORMAL_SPEED = 40            // Kecepatan jelajah pelan (0-100)
const CREEP_SPEED = 25             // Mode ultra-pelan saat bawa blok jamur/pohon
const TURN_SPEED = 16              // Kecepatan belok lembut (terkalibrasi untuk baterai 7.4V Gigo 1409L)
const MIN_MOTOR_SPEED = 6          // Kompensasi deadzone gearbox lembut (0 = nonaktif)

const ACCEL_MS = 650               // Durasi ease-in dari diam ke kecepatan normal
const DECEL_MS = 750               // Durasi ease-out dari kecepatan normal ke diam
const MIN_RAMP_MS = 120            // Durasi minimum untuk koreksi kecil
const LOOP_INTERVAL_MS = 20        // Interval update motor & servo (50 Hz)

const GATE_PIN = AnalogPin.P1      // Servo palang di GPIO1 (P1)
const GATE_OPEN_ANGLE = 90         // Sudut palang terbuka (0-180)
const GATE_CLOSE_ANGLE = 10        // Sudut palang tertutup (0-180)
const GATE_STEP_DEG = 3            // Kecepatan gerak palang per 20 ms

const SELF_TEST_HOLD_MS = 900      // Durasi tahan maju saat tes tombol fisik B

// === STATUS INTERNAL ===
const MOVE_STOP = 0
const MOVE_FORWARD = 1
const MOVE_BACKWARD = 2
const MOVE_LEFT = 3
const MOVE_RIGHT = 4

const leftRamp = new WheelRamp(ACCEL_MS, DECEL_MS, NORMAL_SPEED, MIN_RAMP_MS)
const rightRamp = new WheelRamp(ACCEL_MS, DECEL_MS, NORMAL_SPEED, MIN_RAMP_MS)
const gate = new ServoGate(GATE_OPEN_ANGLE, GATE_CLOSE_ANGLE, GATE_STEP_DEG, true)

let activeMove = MOVE_STOP
let creepMode = false
let selfTestRunning = false
let selfTestRemainingMs = 0
let lastTickMs = input.runningTime()

let lastLeftSpeed = -1
let lastLeftDir = -1
let lastRightSpeed = -1
let lastRightDir = -1

function getCruiseSpeed(): number {
    return creepMode ? CREEP_SPEED : NORMAL_SPEED
}

function applyDriveMove(move: number): void {
    if (move == MOVE_FORWARD) {
        const s = getCruiseSpeed()
        leftRamp.setTarget(s)
        rightRamp.setTarget(s)
    } else if (move == MOVE_BACKWARD) {
        const s = getCruiseSpeed()
        leftRamp.setTarget(-s)
        rightRamp.setTarget(-s)
    } else if (move == MOVE_LEFT) {
        leftRamp.setTarget(-TURN_SPEED)
        rightRamp.setTarget(TURN_SPEED)
    } else if (move == MOVE_RIGHT) {
        leftRamp.setTarget(TURN_SPEED)
        rightRamp.setTarget(-TURN_SPEED)
    } else {
        leftRamp.setTarget(0)
        rightRamp.setTarget(0)
    }
}

function startDriveMove(move: number): void {
    selfTestRunning = false
    selfTestRemainingMs = 0
    activeMove = move
    applyDriveMove(move)
    if (move == MOVE_FORWARD) {
        basic.showArrow(ArrowNames.North)
    } else if (move == MOVE_BACKWARD) {
        basic.showArrow(ArrowNames.South)
    } else if (move == MOVE_LEFT) {
        basic.showArrow(ArrowNames.West)
    } else if (move == MOVE_RIGHT) {
        basic.showArrow(ArrowNames.East)
    }
}

function releaseDriveMove(move: number): void {
    if (activeMove == move) {
        stopDrive()
        basic.showIcon(IconNames.Yes)
    }
}

function stopDrive(): void {
    activeMove = MOVE_STOP
    selfTestRunning = false
    selfTestRemainingMs = 0
    applyDriveMove(MOVE_STOP)
}

function writeMotorsIfChanged(leftCmd: MotorCommand, rightCmd: MotorCommand): void {
    if (leftCmd.speed != lastLeftSpeed || leftCmd.direction != lastLeftDir) {
        RoboticsWorkshop.DDMmotor2(LEFT_MOTOR, leftCmd.speed, leftCmd.direction)
        lastLeftSpeed = leftCmd.speed
        lastLeftDir = leftCmd.direction
    }
    if (rightCmd.speed != lastRightSpeed || rightCmd.direction != lastRightDir) {
        RoboticsWorkshop.DDMmotor2(RIGHT_MOTOR, rightCmd.speed, rightCmd.direction)
        lastRightSpeed = rightCmd.speed
        lastRightDir = rightCmd.direction
    }
}

function updateMotionTick(): void {
    const nowMs = input.runningTime()
    const dtMs = clampNumber(nowMs - lastTickMs, 1, 100)
    lastTickMs = nowMs

    if (selfTestRunning) {
        if (selfTestRemainingMs > 0) {
            selfTestRemainingMs -= dtMs
        }
        if (selfTestRemainingMs <= 0) {
            stopDrive()
            basic.showIcon(IconNames.SmallDiamond)
        }
    }

    const leftSpeed = leftRamp.step(dtMs)
    const rightSpeed = rightRamp.step(dtMs)
    const leftCmd = mapToMotorCommand(leftSpeed, INVERT_LEFT, MIN_MOTOR_SPEED)
    const rightCmd = mapToMotorCommand(rightSpeed, INVERT_RIGHT, MIN_MOTOR_SPEED)
    writeMotorsIfChanged(leftCmd, rightCmd)

    const gateStep = gate.step()
    if (gateStep.changed) {
        pins.servoWritePin(GATE_PIN, gateStep.angle)
    }
}

// === INISIALISASI AWAL ===
// Catatan: jangan gunakan blok music.* karena Port D memakai P0 untuk arah motor.
writeMotorsIfChanged({ speed: 0, direction: 0 }, { speed: 0, direction: 0 })
pins.servoWritePin(GATE_PIN, gate.getAngle())
bluetooth.startUartService()
basic.showIcon(IconNames.SmallDiamond)

// === BLUETOOTH & GAMEPAD (BLE UART + MES_DPAD_CONTROLLER_ID) ===
function handleUartCommand(raw: string): void {
    const cmd = normalizeUartCommand(raw)
    if (cmd.length == 0) {
        return
    }
    if (cmd == "UP" || cmd == "F" || cmd == "FWD" || cmd == "FORWARD") {
        startDriveMove(MOVE_FORWARD)
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "DOWN" || cmd == "BACK" || cmd == "BACKWARD" || cmd == "REV") {
        startDriveMove(MOVE_BACKWARD)
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "LEFT") {
        startDriveMove(MOVE_LEFT)
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "RIGHT") {
        startDriveMove(MOVE_RIGHT)
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "STOP" || cmd == "S" || cmd == "0" || cmd == "RELEASE") {
        stopDrive()
        basic.showIcon(IconNames.Yes)
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "A" || cmd == "L" || cmd == "OPEN") {
        gate.open()
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "B" || cmd == "R" || cmd == "CLOSE") {
        gate.close()
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "C" || cmd == "SPEED") {
        creepMode = !creepMode
        if (activeMove == MOVE_FORWARD || activeMove == MOVE_BACKWARD) {
            applyDriveMove(activeMove)
        }
        basic.showIcon(creepMode ? IconNames.SmallDiamond : IconNames.Diamond)
        bluetooth.uartWriteLine("OK:" + cmd)
    } else if (cmd == "D") {
        stopDrive()
        basic.showIcon(IconNames.Target)
        bluetooth.uartWriteLine("OK:" + cmd)
    } else {
        bluetooth.uartWriteLine("UNK:" + cmd)
    }
}

bluetooth.onUartDataReceived(serial.delimiters(Delimiters.NewLine), function () {
    const raw = bluetooth.uartReadUntil(serial.delimiters(Delimiters.NewLine))
    handleUartCommand(raw)
})
bluetooth.onBluetoothConnected(function () {
    basic.showIcon(IconNames.Yes)
})

bluetooth.onBluetoothDisconnected(function () {
    stopDrive()
    basic.showIcon(IconNames.No)
})

control.onEvent(EventBusSource.MES_DPAD_CONTROLLER_ID, EventBusValue.MICROBIT_EVT_ANY, function () {
    const evt = control.eventValue()
    if (evt == EventBusValue.MES_DPAD_BUTTON_A_DOWN) {
        startDriveMove(MOVE_FORWARD)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_A_UP) {
        releaseDriveMove(MOVE_FORWARD)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_B_DOWN) {
        startDriveMove(MOVE_BACKWARD)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_B_UP) {
        releaseDriveMove(MOVE_BACKWARD)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_C_DOWN) {
        startDriveMove(MOVE_LEFT)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_C_UP) {
        releaseDriveMove(MOVE_LEFT)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_D_DOWN) {
        startDriveMove(MOVE_RIGHT)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_D_UP) {
        releaseDriveMove(MOVE_RIGHT)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_1_DOWN) {
        gate.open()
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_2_DOWN) {
        gate.close()
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_3_DOWN) {
        creepMode = !creepMode
        if (activeMove == MOVE_FORWARD || activeMove == MOVE_BACKWARD) {
            applyDriveMove(activeMove)
        }
        basic.showIcon(creepMode ? IconNames.SmallDiamond : IconNames.Diamond)
    } else if (evt == EventBusValue.MES_DPAD_BUTTON_4_DOWN) {
        stopDrive()
        basic.showIcon(IconNames.Target)
    }
})

// === TOMBOL FISIK MICRO:BIT UNTUK TES CEPAT ===
input.onButtonPressed(Button.A, function () {
    gate.toggle()
})

input.onButtonPressed(Button.B, function () {
    if (selfTestRunning) {
        stopDrive()
        basic.showIcon(IconNames.SmallDiamond)
        return
    }
    selfTestRunning = true
    selfTestRemainingMs = ACCEL_MS + SELF_TEST_HOLD_MS
    activeMove = MOVE_FORWARD
    applyDriveMove(MOVE_FORWARD)
    basic.showArrow(ArrowNames.North)
})

// === LOOP UTAMA (50 Hz) ===
basic.forever(function () {
    updateMotionTick()
    basic.pause(LOOP_INTERVAL_MS)
})
