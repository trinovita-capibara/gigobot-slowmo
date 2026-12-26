// Pure ease-in/ease-out wheel drive and smooth servo gate engine.
// Written in strict MakeCode Static TypeScript (no import/export, shared global scope).

interface MotorCommand {
    speed: number
    direction: number
}

interface ServoStepResult {
    angle: number
    changed: boolean
}

function clampNumber(value: number, minVal: number, maxVal: number): number {
    if (value < minVal) {
        return minVal
    }
    if (value > maxVal) {
        return maxVal
    }
    return value
}

function smoothstep(t: number): number {
    const x = clampNumber(t, 0, 1)
    return x * x * (3 - 2 * x)
}

function mapToMotorCommand(signedSpeed: number, invert: boolean, minMotorSpeed: number): MotorCommand {
    if (Math.abs(signedSpeed) < 0.5) {
        return { speed: 0, direction: 0 }
    }
    const isForward = signedSpeed > 0
    const effectiveForward = invert ? !isForward : isForward
    const direction = effectiveForward ? 1 : 0
    const mag = clampNumber(Math.abs(signedSpeed), 0, 100)
    const floor = clampNumber(minMotorSpeed, 0, 99)
    const raw = floor > 0 ? floor + (mag / 100) * (100 - floor) : mag
    const speed = clampNumber(Math.round(raw), 0, 100)
    return { speed: speed, direction: direction }
}

class WheelRamp {
    current: number
    startSpeed: number
    segmentTarget: number
    desiredTarget: number
    elapsedMs: number
    durationMs: number
    accelMs: number
    decelMs: number
    refSpeed: number
    minRampMs: number

    constructor(accelMs: number, decelMs: number, refSpeed: number, minRampMs: number) {
        this.current = 0
        this.startSpeed = 0
        this.segmentTarget = 0
        this.desiredTarget = 0
        this.elapsedMs = 0
        this.durationMs = 0
        this.accelMs = Math.max(1, accelMs)
        this.decelMs = Math.max(1, decelMs)
        this.refSpeed = Math.max(1, refSpeed)
        this.minRampMs = Math.max(1, minRampMs)
    }

    private beginSegment(nextTarget: number): void {
        const delta = Math.abs(nextTarget - this.current)
        if (delta < 0.01) {
            this.current = nextTarget
            this.segmentTarget = nextTarget
            this.durationMs = 0
            this.elapsedMs = 0
            return
        }
        const accelerating = Math.abs(nextTarget) > Math.abs(this.current)
        const baseMs = accelerating ? this.accelMs : this.decelMs
        const ratio = clampNumber(delta / this.refSpeed, 0, 1)
        this.startSpeed = this.current
        this.segmentTarget = nextTarget
        this.elapsedMs = 0
        this.durationMs = Math.max(this.minRampMs, Math.round(baseMs * ratio))
    }

    setTarget(newDesired: number): void {
        const clamped = clampNumber(newDesired, -100, 100)
        if (clamped == this.desiredTarget) {
            return
        }
        this.desiredTarget = clamped
        const reversing =
            (this.current > 0.5 && clamped < -0.5) ||
            (this.current < -0.5 && clamped > 0.5)
        const nextTarget = reversing ? 0 : clamped
        this.beginSegment(nextTarget)
    }

    step(dtMs: number): number {
        if (this.durationMs <= 0) {
            if (Math.abs(this.current) < 0.5 && Math.abs(this.desiredTarget) >= 0.5) {
                this.current = 0
                this.beginSegment(this.desiredTarget)
            } else {
                return this.current
            }
        }
        if (this.durationMs <= 0) {
            return this.current
        }
        this.elapsedMs += Math.max(0, dtMs)
        if (this.elapsedMs >= this.durationMs) {
            this.current = this.segmentTarget
            this.durationMs = 0
            this.elapsedMs = 0
            if (this.current == 0 && Math.abs(this.desiredTarget) >= 0.5) {
                this.beginSegment(this.desiredTarget)
            }
        } else {
            const t = this.elapsedMs / this.durationMs
            this.current = this.startSpeed + (this.segmentTarget - this.startSpeed) * smoothstep(t)
        }
        return this.current
    }

    isMoving(): boolean {
        return Math.abs(this.current) >= 0.5 || Math.abs(this.desiredTarget) >= 0.5
    }
}

class ServoGate {
    openAngle: number
    closeAngle: number
    stepDeg: number
    currentAngle: number
    targetAngle: number
    opened: boolean

    constructor(openAngle: number, closeAngle: number, stepDeg: number, startOpen: boolean) {
        this.openAngle = clampNumber(Math.round(openAngle), 0, 180)
        this.closeAngle = clampNumber(Math.round(closeAngle), 0, 180)
        this.stepDeg = Math.max(1, Math.round(stepDeg))
        this.opened = startOpen
        this.currentAngle = startOpen ? this.openAngle : this.closeAngle
        this.targetAngle = this.currentAngle
    }

    open(): void {
        this.opened = true
        this.targetAngle = this.openAngle
    }

    close(): void {
        this.opened = false
        this.targetAngle = this.closeAngle
    }

    toggle(): void {
        if (this.opened) {
            this.close()
        } else {
            this.open()
        }
    }

    isOpen(): boolean {
        return this.opened
    }

    getAngle(): number {
        return this.currentAngle
    }

    step(): ServoStepResult {
        if (this.currentAngle == this.targetAngle) {
            return { angle: this.currentAngle, changed: false }
        }
        if (this.currentAngle < this.targetAngle) {
            this.currentAngle = Math.min(this.targetAngle, this.currentAngle + this.stepDeg)
        } else {
            this.currentAngle = Math.max(this.targetAngle, this.currentAngle - this.stepDeg)
        }
        this.currentAngle = clampNumber(this.currentAngle, 0, 180)
        return { angle: this.currentAngle, changed: true }
    }
}

function normalizeUartCommand(raw: string): string {
    let out = ""
    for (let i = 0; i < raw.length; i++) {
        let code = raw.charCodeAt(i)
        if (code <= 32 || code == 35) {
            continue
        }
        if (code >= 97 && code <= 122) {
            code = code - 32
        }
        out += String.fromCharCode(code)
    }
    return out
}
