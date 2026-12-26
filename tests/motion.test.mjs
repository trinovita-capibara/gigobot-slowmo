import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { stripTypeScriptTypes } from "node:module";

function loadMotionModule() {
    const filePath = path.resolve(process.cwd(), "motion.ts");
    const tsSource = fs.readFileSync(filePath, "utf8");
    const jsSource = stripTypeScriptTypes(tsSource);
    const context = vm.createContext({ Math });
    vm.runInContext(
        `${jsSource}\n;this.__exports = { clampNumber, smoothstep, mapToMotorCommand, normalizeUartCommand, WheelRamp, ServoGate };`,
        context,
        { filename: "motion.ts" }
    );
    return context.__exports;
}

describe("smoothstep", () => {
    it("clamps bounds, hits 0.5 at midpoint, and has gentle start/end slopes", () => {
        const { smoothstep } = loadMotionModule();
        assert.equal(smoothstep(-0.5), 0);
        assert.equal(smoothstep(0), 0);
        assert.equal(smoothstep(0.5), 0.5);
        assert.equal(smoothstep(1), 1);
        assert.equal(smoothstep(1.5), 1);

        const startSlope = smoothstep(0.05) - smoothstep(0);
        const midSlope = smoothstep(0.525) - smoothstep(0.475);
        const endSlope = smoothstep(1) - smoothstep(0.95);
        assert.ok(startSlope < midSlope * 0.2, `expected gentle start slope, got ${startSlope} vs ${midSlope}`);
        assert.ok(endSlope < midSlope * 0.2, `expected gentle end slope, got ${endSlope} vs ${midSlope}`);
    });
});

describe("clampNumber", () => {
    it("clamps values strictly inside [min, max]", () => {
        const { clampNumber } = loadMotionModule();
        assert.equal(clampNumber(-10, 0, 100), 0);
        assert.equal(clampNumber(42, 0, 100), 42);
        assert.equal(clampNumber(150, 0, 100), 100);
    });
});

describe("mapToMotorCommand", () => {
    it("returns zero command inside deadband regardless of invert", () => {
        const { mapToMotorCommand } = loadMotionModule();
        assert.deepEqual({ ...mapToMotorCommand(0, false, 12) }, { speed: 0, direction: 0 });
        assert.deepEqual({ ...mapToMotorCommand(0.49, false, 12) }, { speed: 0, direction: 0 });
        assert.deepEqual({ ...mapToMotorCommand(-0.49, true, 12) }, { speed: 0, direction: 0 });
    });

    it("handles invert flag and direction polarity properly", () => {
        const { mapToMotorCommand } = loadMotionModule();
        assert.equal(mapToMotorCommand(40, false, 0).direction, 1);
        assert.equal(mapToMotorCommand(-40, false, 0).direction, 0);
        assert.equal(mapToMotorCommand(40, true, 0).direction, 0);
        assert.equal(mapToMotorCommand(-40, true, 0).direction, 1);
    });

    it("applies minMotorSpeed monotonically and clamps strictly to [0, 100]", () => {
        const { mapToMotorCommand } = loadMotionModule();
        const low = mapToMotorCommand(1, false, 12);
        const mid = mapToMotorCommand(50, false, 12);
        const max = mapToMotorCommand(100, false, 12);
        assert.ok(low.speed >= 12 && low.speed < mid.speed && mid.speed < max.speed);
        assert.equal(max.speed, 100);

        const overPos = mapToMotorCommand(150, false, 12);
        const overNeg = mapToMotorCommand(-150, false, 12);
        assert.deepEqual({ ...overPos }, { speed: 100, direction: 1 });
        assert.deepEqual({ ...overNeg }, { speed: 100, direction: 0 });
    });
});

describe("WheelRamp", () => {
    it("eases in gently from 0 to 40 over 650ms", () => {
        const { WheelRamp } = loadMotionModule();
        const ramp = new WheelRamp(650, 750, 40, 120);
        ramp.setTarget(40);

        const first = ramp.step(20);
        assert.ok(first > 0 && first < 1.0, `expected first step < 1.0, got ${first}`);

        let prev = first;
        let elapsed = 20;
        while (elapsed < 650) {
            const cur = ramp.step(20);
            assert.ok(cur >= prev, `expected monotonic ease-in at ${elapsed}ms`);
            prev = cur;
            elapsed += 20;
        }
        assert.equal(prev, 40);
        assert.equal(ramp.isMoving(), true);
    });

    it("eases out gently from 40 to 0 over 750ms", () => {
        const { WheelRamp } = loadMotionModule();
        const ramp = new WheelRamp(650, 750, 40, 120);
        ramp.setTarget(40);
        for (let t = 0; t < 660; t += 20) ramp.step(20);
        assert.equal(ramp.current, 40);

        ramp.setTarget(0);
        const firstDecel = ramp.step(20);
        const firstDrop = 40 - firstDecel;
        assert.ok(firstDrop > 0 && firstDrop < 1.0, `expected first decel drop < 1.0, got ${firstDrop}`);

        let prev = firstDecel;
        let lastStepDrop = firstDrop;
        for (let t = 20; t < 740; t += 20) {
            const cur = ramp.step(20);
            assert.ok(cur <= prev, `expected monotonic ease-out at ${t}ms`);
            lastStepDrop = prev - cur;
            prev = cur;
        }
        assert.ok(lastStepDrop < 1.0, `expected gentle final decel drop < 1.0, got ${lastStepDrop}`);
        assert.equal(ramp.step(20), 0);
        assert.equal(ramp.isMoving(), false);
    });

    it("protects direction reversal by passing smoothly through 0 before reversing", () => {
        const { WheelRamp } = loadMotionModule();
        const ramp = new WheelRamp(650, 750, 40, 120);
        ramp.setTarget(40);
        for (let t = 0; t < 660; t += 20) ramp.step(20);
        assert.equal(ramp.current, 40);

        ramp.setTarget(-40);
        let sawZero = false;
        let prev = 40;
        for (let i = 0; i < 100; i++) {
            const cur = ramp.step(20);
            if (!sawZero) {
                if (cur === 0) {
                    sawZero = true;
                } else {
                    assert.ok(cur > 0, `expected positive speed before reaching 0, got ${cur}`);
                    assert.ok(cur <= prev, `expected downward ramp to 0, got ${cur} > ${prev}`);
                }
            } else {
                assert.ok(cur <= 0, `expected negative ramp after 0, got ${cur}`);
                assert.ok(cur <= prev, `expected smooth negative ramp, got ${cur} > ${prev}`);
            }
            prev = cur;
        }
        assert.equal(sawZero, true, "expected reversal to pass through 0");
        assert.equal(prev, -40);
    });

    it("scales duration proportionally on short mid-ramp tap/release and respects minRampMs", () => {
        const { WheelRamp } = loadMotionModule();
        const ramp = new WheelRamp(650, 750, 40, 120);
        ramp.setTarget(40);
        for (let t = 0; t < 160; t += 20) ramp.step(20);
        const peak = ramp.current;
        assert.ok(peak > 0 && peak < 20);

        ramp.setTarget(0);
        assert.ok(ramp.durationMs >= 120 && ramp.durationMs < 750);

        let cur = peak;
        for (let t = 0; t < 400; t += 20) {
            cur = ramp.step(20);
        }
        assert.equal(cur, 0);
        assert.equal(ramp.isMoving(), false);
    });
});

describe("ServoGate", () => {
    it("clamps angles to [0, 180], steps gradually, and reverses smoothly mid-travel", () => {
        const { ServoGate } = loadMotionModule();
        const clamped = new ServoGate(220, -30, 5, true);
        assert.equal(clamped.getAngle(), 180);
        clamped.close();
        for (let i = 0; i < 40; i++) clamped.step();
        assert.equal(clamped.getAngle(), 0);

        const gate = new ServoGate(90, 10, 3, true);
        assert.equal(gate.isOpen(), true);
        assert.equal(gate.getAngle(), 90);
        assert.deepEqual({ ...gate.step() }, { angle: 90, changed: false });

        gate.close();
        assert.equal(gate.isOpen(), false);
        assert.deepEqual({ ...gate.step() }, { angle: 87, changed: true });
        assert.deepEqual({ ...gate.step() }, { angle: 84, changed: true });

        gate.toggle();
        assert.equal(gate.isOpen(), true);
        assert.deepEqual({ ...gate.step() }, { angle: 87, changed: true });
        assert.deepEqual({ ...gate.step() }, { angle: 90, changed: true });
        assert.deepEqual({ ...gate.step() }, { angle: 90, changed: false });
    });
});

describe("normalizeUartCommand", () => {
    it("strips whitespace, CR/LF, tabs, and # delimiters", () => {
        const { normalizeUartCommand } = loadMotionModule();
        assert.equal(normalizeUartCommand(" up\r\n"), "UP");
        assert.equal(normalizeUartCommand("stop#"), "STOP");
        assert.equal(normalizeUartCommand("\t right \r"), "RIGHT");
    });

    it("uppercases mixed-case ASCII commands", () => {
        const { normalizeUartCommand } = loadMotionModule();
        assert.equal(normalizeUartCommand("Left"), "LEFT");
        assert.equal(normalizeUartCommand("down"), "DOWN");
    });

    it("returns empty string for empty or whitespace-only input", () => {
        const { normalizeUartCommand } = loadMotionModule();
        assert.equal(normalizeUartCommand(""), "");
        assert.equal(normalizeUartCommand(" \r\n\t# "), "");
    });
});
