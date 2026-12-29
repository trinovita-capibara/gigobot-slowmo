import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { stripTypeScriptTypes } from "node:module";

function createHarness() {
    const motorCalls = [];
    const servoCalls = [];
    const iconCalls = [];
    const arrowCalls = [];
    const eventHandlers = [];
    const buttonHandlers = {};
    let btConnectedHandler = null;
    let btDisconnectedHandler = null;
    let foreverHandler = null;
    let currentEventValue = 0;
    let nowMs = 0;
    let uartStarted = false;
    let uartHandler = null;
    let uartDelim = null;
    const uartQueue = [];
    const uartWrites = [];

    const MotorChannel = { MotorA: 1, MotorB: 2, MotorC: 3, MotorD: 4 };
    const AnalogPin = { P0: 0, P1: 1, P2: 2, P8: 8, P13: 13, P14: 14, P15: 15, P16: 16 };
    const Button = { A: 1, B: 2, AB: 3 };
    const Delimiters = { NewLine: 1 };
    const IconNames = {
        Yes: "Yes",
        No: "No",
        SmallDiamond: "SmallDiamond",
        Diamond: "Diamond",
        Target: "Target"
    };
    const ArrowNames = {
        North: "North",
        South: "South",
        West: "West",
        East: "East"
    };
    const EventBusSource = {
        MES_DPAD_CONTROLLER_ID: 1104
    };
    const EventBusValue = {
        MICROBIT_EVT_ANY: 0,
        MES_DPAD_BUTTON_A_DOWN: 1,
        MES_DPAD_BUTTON_A_UP: 2,
        MES_DPAD_BUTTON_B_DOWN: 3,
        MES_DPAD_BUTTON_B_UP: 4,
        MES_DPAD_BUTTON_C_DOWN: 5,
        MES_DPAD_BUTTON_C_UP: 6,
        MES_DPAD_BUTTON_D_DOWN: 7,
        MES_DPAD_BUTTON_D_UP: 8,
        MES_DPAD_BUTTON_1_DOWN: 9,
        MES_DPAD_BUTTON_1_UP: 10,
        MES_DPAD_BUTTON_2_DOWN: 11,
        MES_DPAD_BUTTON_2_UP: 12,
        MES_DPAD_BUTTON_3_DOWN: 13,
        MES_DPAD_BUTTON_3_UP: 14,
        MES_DPAD_BUTTON_4_DOWN: 15,
        MES_DPAD_BUTTON_4_UP: 16
    };

    const globals = {
        Math,
        MotorChannel,
        AnalogPin,
        Button,
        Delimiters,
        IconNames,
        ArrowNames,
        EventBusSource,
        EventBusValue,
        serial: {
            delimiters(d) {
                return d === 1 ? "\n" : "";
            }
        },
        RoboticsWorkshop: {
            DDMmotor2(channel, speed, direction) {
                motorCalls.push({ channel, speed, direction });
            }
        },
        pins: {
            servoWritePin(pin, angle) {
                servoCalls.push({ pin, angle });
            }
        },
        basic: {
            showIcon(icon) {
                iconCalls.push(icon);
            },
            showArrow(arrow) {
                arrowCalls.push(arrow);
            },
            pause() {},
            forever(fn) {
                foreverHandler = fn;
            }
        },
        bluetooth: {
            startUartService() {
                uartStarted = true;
            },
            onUartDataReceived(delim, handler) {
                uartDelim = delim;
                uartHandler = handler;
            },
            uartReadUntil() {
                return uartQueue.length > 0 ? uartQueue.shift() : "";
            },
            uartWriteLine(text) {
                uartWrites.push(text);
            },
            onBluetoothConnected(fn) {
                btConnectedHandler = fn;
            },
            onBluetoothDisconnected(fn) {
                btDisconnectedHandler = fn;
            }
        },
        control: {
            onEvent(source, value, handler) {
                eventHandlers.push({ source, value, handler });
            },
            eventValue() {
                return currentEventValue;
            }
        },
        input: {
            onButtonPressed(btn, handler) {
                buttonHandlers[btn] = handler;
            },
            runningTime() {
                return nowMs;
            }
        }
    };

    const context = vm.createContext(globals);
    const motionTs = fs.readFileSync(path.resolve(process.cwd(), "motion.ts"), "utf8");
    const mainTs = fs.readFileSync(path.resolve(process.cwd(), "main.ts"), "utf8");
    vm.runInContext(stripTypeScriptTypes(motionTs), context, { filename: "motion.ts" });
    vm.runInContext(stripTypeScriptTypes(mainTs), context, { filename: "main.ts" });

    function tick(count = 1, stepMs = 20) {
        assert.ok(typeof foreverHandler === "function", "expected basic.forever handler to be registered");
        for (let i = 0; i < count; i++) {
            nowMs += stepMs;
            foreverHandler();
        }
    }

    function sendDpad(evtVal) {
        currentEventValue = evtVal;
        for (const h of eventHandlers) {
            if (h.source === EventBusSource.MES_DPAD_CONTROLLER_ID) {
                h.handler();
            }
        }
    }

    function sendUart(line) {
        assert.ok(typeof uartHandler === "function", "expected bluetooth.onUartDataReceived handler to be registered");
        uartQueue.push(line);
        uartHandler();
    }

    function lastMotor(channel) {
        for (let i = motorCalls.length - 1; i >= 0; i--) {
            if (motorCalls[i].channel === channel) return motorCalls[i];
        }
        return null;
    }

    function lastServo() {
        return servoCalls.length > 0 ? servoCalls[servoCalls.length - 1] : null;
    }

    return {
        MotorChannel,
        AnalogPin,
        Button,
        IconNames,
        ArrowNames,
        EventBusValue,
        motorCalls,
        servoCalls,
        iconCalls,
        arrowCalls,
        uartWrites,
        isUartStarted: () => uartStarted,
        getUartDelim: () => uartDelim,
        now: () => nowMs,
        tick,
        sendDpad,
        sendUart,
        lastMotor,
        lastServo,
        connectBt: () => btConnectedHandler && btConnectedHandler(),
        disconnectBt: () => btDisconnectedHandler && btDisconnectedHandler(),
        pressButton: (btn) => buttonHandlers[btn] && buttonHandlers[btn]()
    };
}

describe("robot controller", () => {
    it("stops both motors and initializes gate servo on startup", () => {
        const h = createHarness();
        assert.deepEqual(h.lastMotor(h.MotorChannel.MotorC), {
            channel: h.MotorChannel.MotorC,
            speed: 0,
            direction: 0
        });
        assert.deepEqual(h.lastMotor(h.MotorChannel.MotorD), {
            channel: h.MotorChannel.MotorD,
            speed: 0,
            direction: 0
        });
        assert.deepEqual(h.lastServo(), { pin: h.AnalogPin.P1, angle: 90 });
    });

    it("ramps forward smoothly on D-Pad A press and eases back to 0 on release", () => {
        const h = createHarness();
        h.connectBt();
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_A_DOWN);
        h.tick(35);

        const leftFwd = h.lastMotor(h.MotorChannel.MotorC);
        const rightFwd = h.lastMotor(h.MotorChannel.MotorD);
        assert.equal(leftFwd.direction, 1);
        assert.equal(rightFwd.direction, 0);
        assert.equal(leftFwd.speed, rightFwd.speed);
        assert.ok(leftFwd.speed > 40 && leftFwd.speed < 60, `expected mapped NORMAL_SPEED ~47, got ${leftFwd.speed}`);

        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_A_UP);
        h.tick(10);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0, "expected gradual ease-out before reaching 0");
        h.tick(40);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("ignores stale release during overlapping forward/backward D-Pad presses", () => {
        const h = createHarness();
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_A_DOWN);
        h.tick(20);
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_B_DOWN);
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_A_UP);
        h.tick(90);

        const left = h.lastMotor(h.MotorChannel.MotorC);
        const right = h.lastMotor(h.MotorChannel.MotorD);
        assert.ok(left.speed > 0 && right.speed > 0, "expected backward drive to remain active after stale A_UP");
        assert.equal(left.direction, 0);
        assert.equal(right.direction, 1);

        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_B_UP);
        h.tick(50);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("performs one-shot 90-degree turn on D-Pad Left/Right even after immediate release and ignores repeat presses until finished", () => {
        const h = createHarness();
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_C_DOWN);
        h.tick(2);
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_C_UP);

        h.tick(15);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).direction, 0);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0, "expected left turn to continue after immediate C_UP");

        // Repeat left press mid-turn must be ignored
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_C_DOWN);
        h.tick(75);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0, "expected 90-degree left turn to ease back to 0 automatically");
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
        assert.equal(h.iconCalls[h.iconCalls.length - 1], h.IconNames.Yes);

        // Subsequent right turn after returning to idle works cleanly
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_D_DOWN);
        h.tick(2);
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_D_UP);
        h.tick(15);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 1);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).direction, 1);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0);
        h.tick(75);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0, "expected 90-degree right turn to ease back to 0 automatically");
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("passes through speed=0 before reversing direction on rapid A->B switch", () => {
        const h = createHarness();
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_A_DOWN);
        h.tick(35);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 1);

        const startIdx = h.motorCalls.length;
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_B_DOWN);
        h.tick(90);

        const leftSlice = h.motorCalls.slice(startIdx).filter((c) => c.channel === h.MotorChannel.MotorC);
        const zeroIdx = leftSlice.findIndex((c) => c.speed === 0);
        const reverseIdx = leftSlice.findIndex((c) => c.speed > 0 && c.direction === 0);
        assert.ok(zeroIdx >= 0, "expected speed=0 call during reversal");
        assert.ok(reverseIdx > zeroIdx, "expected reverse direction only after passing through 0");
    });

    it("closes and opens servo gate gradually via Buttons 2 and 1", () => {
        const h = createHarness();
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_2_DOWN);
        h.tick(1);
        assert.deepEqual(h.lastServo(), { pin: h.AnalogPin.P1, angle: 87 });
        h.tick(40);
        assert.deepEqual(h.lastServo(), { pin: h.AnalogPin.P1, angle: 10 });

        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_1_DOWN);
        h.tick(1);
        assert.deepEqual(h.lastServo(), { pin: h.AnalogPin.P1, angle: 13 });
        h.tick(40);
        assert.deepEqual(h.lastServo(), { pin: h.AnalogPin.P1, angle: 90 });
    });

    it("toggles creep mode via Button 3 while driving and soft-stops via Button 4", () => {
        const h = createHarness();
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_A_DOWN);
        h.tick(35);
        const normalSpeed = h.lastMotor(h.MotorChannel.MotorC).speed;

        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_3_DOWN);
        h.tick(45);
        const creepSpeed = h.lastMotor(h.MotorChannel.MotorC).speed;
        assert.ok(creepSpeed > 0 && creepSpeed < normalSpeed, `expected creep ${creepSpeed} < normal ${normalSpeed}`);

        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_4_DOWN);
        h.tick(5);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0, "expected soft-stop ease-out");
        h.tick(45);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("cancels drive and eases smoothly to 0 when Bluetooth disconnects", () => {
        const h = createHarness();
        h.connectBt();
        h.sendDpad(h.EventBusValue.MES_DPAD_BUTTON_A_DOWN);
        h.tick(35);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0);

        h.disconnectBt();
        assert.equal(h.iconCalls[h.iconCalls.length - 1], h.IconNames.No);
        h.tick(10);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0, "expected gradual ease-out on disconnect");
        h.tick(40);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("supports onboard Button A gate toggle and Button B non-blocking forward self-test", () => {
        const h = createHarness();
        h.pressButton(h.Button.A);
        h.tick(40);
        assert.equal(h.lastServo().angle, 10);

        h.pressButton(h.Button.B);
        h.tick(35);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0, "expected self-test to drive forward");
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 1);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).direction, 0);

        h.tick(90);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0, "expected self-test to ease back to 0");
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });
});

describe("BLE UART gamepad controller", () => {
    it("starts UART service and listens on newline delimiter at startup", () => {
        const h = createHarness();
        assert.equal(h.isUartStarted(), true);
        assert.equal(h.getUartDelim(), "\n");
    });

    it("drives forward on UP\\r, replies OK:UP, and eases to 0 on STOP\\r", () => {
        const h = createHarness();
        h.connectBt();
        h.sendUart("UP\r");
        h.tick(35);

        const leftFwd = h.lastMotor(h.MotorChannel.MotorC);
        const rightFwd = h.lastMotor(h.MotorChannel.MotorD);
        assert.equal(leftFwd.direction, 1);
        assert.equal(rightFwd.direction, 0);
        assert.ok(leftFwd.speed > 40 && leftFwd.speed < 60);
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:UP");

        h.sendUart("STOP\r");
        h.tick(10);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0, "expected ease-out on STOP");
        h.tick(40);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:STOP");
    });

    it("handles DOWN command smoothly", () => {
        const h = createHarness();
        h.sendUart("DOWN");
        h.tick(35);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).direction, 1);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0);

        h.sendUart("STOP");
        h.tick(50);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("completes one-shot 90-degree UART LEFT/RIGHT turn after immediate STOP and replies BUSY on repeats", () => {
        const h = createHarness();
        h.sendUart("LEFT");
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:LEFT");
        h.sendUart("STOP");
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:STOP");

        h.tick(15);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).direction, 0);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0, "expected LEFT 90 turn to keep running after STOP release");

        h.sendUart("LEFT");
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "BUSY:LEFT");
        h.sendUart("RIGHT");
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "BUSY:RIGHT");

        h.tick(75);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0, "expected LEFT 90 turn to auto-stop at 0");
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
        assert.equal(h.iconCalls[h.iconCalls.length - 1], h.IconNames.Yes);

        h.sendUart("RIGHT");
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:RIGHT");
        h.tick(15);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 1);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).direction, 1);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0);
        h.tick(75);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0, "expected RIGHT 90 turn to auto-stop at 0");
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("keeps 90-degree turn duration locked to real wall-clock ms even when loop interval jitters to 35ms", () => {
        function measureTurn(stepMs) {
            const h = createHarness();
            h.sendUart("LEFT");
            let sawMove = false;
            let peakSpeed = 0;
            let finishedAt = -1;
            for (let i = 0; i < 200; i++) {
                h.tick(1, stepMs);
                const spd = h.lastMotor(h.MotorChannel.MotorC).speed;
                if (spd > peakSpeed) peakSpeed = spd;
                if (spd > 0) {
                    sawMove = true;
                } else if (sawMove && spd === 0) {
                    finishedAt = h.now();
                    break;
                }
            }
            return { finishedAt, peakSpeed };
        }

        const r20 = measureTurn(20);
        const r35 = measureTurn(35);
        assert.ok(r20.peakSpeed > 0 && r20.peakSpeed <= 24, `expected gentle peak turn speed <= 24, got ${r20.peakSpeed}`);
        assert.ok(r20.finishedAt >= 650 && r20.finishedAt <= 850, `expected real-time 90 turn 650..850ms, got ${r20.finishedAt}`);
        assert.ok(
            Math.abs(r35.finishedAt - r20.finishedAt) <= 60,
            `expected wall-clock invariance under 35ms jitter, got ${r20.finishedAt}ms vs ${r35.finishedAt}ms`
        );
    });

    it("settles to zero before starting a 90-degree LEFT turn when triggered while cruising forward", () => {
        const h = createHarness();
        h.sendUart("UP");
        h.tick(35);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).direction, 1);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0);

        const startIdx = h.motorCalls.length;
        h.sendUart("LEFT");
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:LEFT");
        h.tick(150);

        const leftSlice = h.motorCalls.slice(startIdx).filter((c) => c.channel === h.MotorChannel.MotorC);
        const zeroIdx = leftSlice.findIndex((c) => c.speed === 0);
        const turnIdx = leftSlice.findIndex((c) => c.speed > 0 && c.direction === 0);
        assert.ok(zeroIdx >= 0, "expected robot to settle to speed=0 before starting 90-degree turn");
        assert.ok(turnIdx > zeroIdx, "expected left turn direction only after reaching speed=0");
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0, "expected auto-stop after 90-degree turn");
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
    });

    it("allows emergency cancel of active 90-degree turn via UART D and Bluetooth disconnect", () => {
        const h1 = createHarness();
        h1.sendUart("LEFT");
        h1.tick(10);
        assert.ok(h1.lastMotor(h1.MotorChannel.MotorC).speed > 0);
        h1.sendUart("D");
        assert.equal(h1.uartWrites[h1.uartWrites.length - 1], "OK:D");
        h1.tick(35);
        assert.equal(h1.lastMotor(h1.MotorChannel.MotorC).speed, 0, "expected UART D to cancel turn and ease to 0");
        assert.equal(h1.lastMotor(h1.MotorChannel.MotorD).speed, 0);

        const h2 = createHarness();
        h2.connectBt();
        h2.sendUart("RIGHT");
        h2.tick(10);
        assert.ok(h2.lastMotor(h2.MotorChannel.MotorC).speed > 0);
        h2.disconnectBt();
        h2.tick(35);
        assert.equal(h2.lastMotor(h2.MotorChannel.MotorC).speed, 0, "expected disconnect to cancel turn and ease to 0");
        assert.equal(h2.lastMotor(h2.MotorChannel.MotorD).speed, 0);
    });

    it("handles A/L open gate, B/R close gate, C creep toggle, and D soft-stop", () => {
        const h = createHarness();
        h.sendUart("B");
        h.tick(40);
        assert.equal(h.lastServo().angle, 10);
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:B");

        h.sendUart("A");
        h.tick(40);
        assert.equal(h.lastServo().angle, 90);
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:A");

        h.sendUart("R");
        h.tick(40);
        assert.equal(h.lastServo().angle, 10);

        h.sendUart("L");
        h.tick(40);
        assert.equal(h.lastServo().angle, 90);

        h.sendUart("UP");
        h.tick(35);
        const normalSpeed = h.lastMotor(h.MotorChannel.MotorC).speed;
        h.sendUart("C");
        h.tick(45);
        const creepSpeed = h.lastMotor(h.MotorChannel.MotorC).speed;
        assert.ok(creepSpeed > 0 && creepSpeed < normalSpeed);
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:C");

        h.sendUart("D");
        h.tick(5);
        assert.ok(h.lastMotor(h.MotorChannel.MotorC).speed > 0);
        h.tick(45);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, 0);
        assert.equal(h.lastMotor(h.MotorChannel.MotorD).speed, 0);
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "OK:D");
    });

    it("replies UNK for unrecognized commands without altering drive state and ignores blank lines", () => {
        const h = createHarness();
        h.sendUart("UP");
        h.tick(35);
        const beforeSpeed = h.lastMotor(h.MotorChannel.MotorC).speed;
        const writesBeforeBlank = h.uartWrites.length;

        h.sendUart(" \r");
        assert.equal(h.uartWrites.length, writesBeforeBlank);

        h.sendUart("XYZ");
        assert.equal(h.uartWrites[h.uartWrites.length - 1], "UNK:XYZ");
        h.tick(5);
        assert.equal(h.lastMotor(h.MotorChannel.MotorC).speed, beforeSpeed);
    });
});
