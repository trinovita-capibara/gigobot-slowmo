# Gigobot-Slowmo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Install Superpowers skills into `.agents/skills/`, save the design & plan docs, configure `pxt.json` for Bluetooth Gamepad + `gigotoys/RoboticsWorkshop`, and implement + unit-test the Gigo 1409L robot controller with S-curve ease-in/ease-out wheel drive (Ports C & D) and smooth servo gate (`GPIO1`/`P1`).

**Architecture:** Pure easing and servo-stepping logic lives in `motion.ts` (MakeCode STS compatible, zero runtime dependencies) so it can be unit-tested via Node 24 `stripTypeScriptTypes` + `node:vm`. `main.ts` wires the tuning constants, `RoboticsWorkshop.DDMmotor2`, `pins.servoWritePin`, `MES_DPAD_CONTROLLER_ID` BLE gamepad events, Bluetooth disconnect failsafe, and onboard quick test buttons.

**Tech Stack:** Microsoft MakeCode for micro:bit (Static TypeScript, `tsprj`), `gigotoys/RoboticsWorkshop#main`, micro:bit BLE Event Service (`bluetooth`), Node.js 24 (`node:test`, `node:vm`).

**Spec:** [2026-12-26-gigobot-slowmo-design.md](../specs/2026-12-26-gigobot-slowmo-design.md)

## Global Constraints

- Port C (`P14/P15`) → `MotorChannel.MotorC` (roda kiri), Port D (`P16/P0`) → `MotorChannel.MotorD` (roda kanan).
- `GPIO1` (`P1`) → `AnalogPin.P1` servo palang (`pins.servoWritePin`).
- Never call `music.*` (Port D direction uses `P0`).
- Remove `"radio": "*"`, use `"bluetooth": "*"` with `enabled: 1`, `open: 1`, `pairing_mode: 0`, `whitelist: 0`, `event_service: 1`.
- Pin `"RoboticsWorkshop": "github:gigotoys/RoboticsWorkshop#main"`.
- Always clamp motor `speed` to integer `[0, 100]` and `direction` to `0 | 1`.
- Keep `motion.ts` and `main.ts` strictly valid MakeCode STS (no `import`, `export`, `Map`, `Set`, destructuring, spread, `async`/`await`, `?.`, `??`).

## Review Focus

- Rapid reversal (`+40` → `-40`) must ease down to `0` before reversing polarity, never jumping straight across zero.
- Overlapping D-Pad presses (`A_DOWN` → `C_DOWN` → `A_UP`) must not cancel the active turn on stale release.
- Bluetooth disconnect mid-drive must immediately target `0` and ease both wheels to a complete stop.
- Out-of-range speeds passed to `mapToMotorCommand` (`150`, `-150`) must be clamped strictly to `[0, 100]` before calling `DDMmotor2`.
- Servo gate angles outside `[0, 180]` must be clamped and mid-travel toggles must reverse smoothly without snapping.

---

## Tasks

- [ ] **Step 1:** Save design spec, plan doc, and copy all 14 Superpowers skills into `.agents/skills/`.
- [ ] **Step 2:** Update `pxt.json` for `tsprj`, `bluetooth` (open/noPairing/event_service), and `RoboticsWorkshop#main`.
- [ ] **Step 3:** TDD `motion.ts` + `tests/motion.test.mjs` (`clampNumber`, `smoothstep`, `mapToMotorCommand`, `WheelRamp`, `ServoGate`).
- [ ] **Step 4:** TDD `main.ts` + `tests/controller.test.mjs` (startup, D-Pad drive, overlap safety, reversal, gate buttons, creep toggle, soft-stop, BT disconnect failsafe, onboard A/B tests).
- [ ] **Step 5:** Update `README.md` with wiring, MakeCode import, BLE controls, onboard test, and tuning guide; run full test & STS static verification.
