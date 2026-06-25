import { logger } from "../../config/logger.js";
import type { Env } from "../../config/env.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type { AlertState } from "../../types/state.js";

const DROP_RATE_CODE = "stream.drop_rate" as const;

export class AlertService {
  private env: Env;
  private store: DashboardStateStore;

  // Hysteresis state for drop rate alert
  private dropRateActive = false;
  private recoveredAt: number | null = null;
  private recoveryHoldTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(env: Env, store: DashboardStateStore) {
    this.env = env;
    this.store = store;
  }

  evaluateDropRate(dropRatePct: number): void {
    const threshold = this.env.ALERT_DROP_RATE_THRESHOLD;
    const recovery = this.env.ALERT_DROP_RATE_RECOVERY;

    if (!this.dropRateActive && dropRatePct >= threshold) {
      this._activate(dropRatePct);
    } else if (this.dropRateActive && dropRatePct < recovery) {
      this._scheduleRecovery(dropRatePct);
    } else if (this.dropRateActive && dropRatePct >= recovery) {
      // Still above recovery threshold — cancel any pending recovery
      if (this.recoveryHoldTimer) {
        clearTimeout(this.recoveryHoldTimer);
        this.recoveryHoldTimer = null;
        logger.debug("Drop rate recovery cancelled — rate rose again");
      }
      // Update currentValue in active alert
      this._updateCurrentValue(dropRatePct);
    }
  }

  private _activate(dropRatePct: number): void {
    this.dropRateActive = true;
    this.recoveredAt = null;
    if (this.recoveryHoldTimer) {
      clearTimeout(this.recoveryHoldTimer);
      this.recoveryHoldTimer = null;
    }

    const alert: AlertState = {
      code: DROP_RATE_CODE,
      level: dropRatePct >= 5 ? "error" : "warn",
      active: true,
      message: `Stream drop rate ${dropRatePct.toFixed(1)}% exceeds threshold ${this.env.ALERT_DROP_RATE_THRESHOLD}%`,
      threshold: this.env.ALERT_DROP_RATE_THRESHOLD,
      currentValue: dropRatePct,
      activatedAt: Date.now(),
      recoveredAt: null,
    };
    this.store.activateAlert(alert);
    logger.warn({ dropRatePct, threshold: this.env.ALERT_DROP_RATE_THRESHOLD }, "Drop rate alert activated");
  }

  private _scheduleRecovery(dropRatePct: number): void {
    if (this.recoveryHoldTimer) return; // already counting down

    logger.debug({ dropRatePct, holdMs: this.env.ALERT_RECOVERY_HOLD_MS }, "Starting drop rate recovery hold");

    this.recoveryHoldTimer = setTimeout(() => {
      this.recoveryHoldTimer = null;
      this._recover(dropRatePct);
    }, this.env.ALERT_RECOVERY_HOLD_MS);
  }

  private _recover(dropRatePct: number): void {
    this.dropRateActive = false;
    this.recoveredAt = Date.now();

    const existing = this.store.getAlert(DROP_RATE_CODE);
    const alert: AlertState = {
      code: DROP_RATE_CODE,
      level: "warn",
      active: false,
      message: `Stream drop rate recovered to ${dropRatePct.toFixed(1)}%`,
      threshold: this.env.ALERT_DROP_RATE_THRESHOLD,
      currentValue: dropRatePct,
      activatedAt: existing?.activatedAt ?? null,
      recoveredAt: this.recoveredAt,
    };
    this.store.recoverAlert(alert);
    logger.info({ dropRatePct }, "Drop rate alert recovered");
  }

  private _updateCurrentValue(dropRatePct: number): void {
    const existing = this.store.getAlert(DROP_RATE_CODE);
    if (!existing) return;
    const updated: AlertState = {
      ...existing,
      currentValue: dropRatePct,
      level: dropRatePct >= 5 ? "error" : "warn",
      message: `Stream drop rate ${dropRatePct.toFixed(1)}% exceeds threshold ${this.env.ALERT_DROP_RATE_THRESHOLD}%`,
    };
    this.store.activateAlert(updated);
  }

  destroy(): void {
    if (this.recoveryHoldTimer) {
      clearTimeout(this.recoveryHoldTimer);
      this.recoveryHoldTimer = null;
    }
  }
}
