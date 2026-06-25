import type { DashboardStateStore } from "../state/dashboard-state-store.js";

/**
 * Read-only query facade over DashboardStateStore.
 * Used by REST route handlers — keeps routes thin.
 */
export class DashboardQueryService {
  constructor(private store: DashboardStateStore) {}

  getConnectionState() {
    return this.store.getConnection();
  }

  getScenes() {
    const scenes = this.store.getScenes();
    return { scenes: scenes.list, currentScene: scenes.current };
  }

  getAudioInputs() {
    return Object.values(this.store.getAudioInputs());
  }

  getStreamStatus() {
    return this.store.getStreamStatus();
  }

  getOutputs() {
    return this.store.getOutputs();
  }

  getAiSubtitle() {
    return this.store.getAiSubtitle();
  }

  getAiChat() {
    return this.store.getAiChat();
  }

  getAllAlerts() {
    return Object.values(this.store.getAlerts());
  }

  getAlert(code: string) {
    const alerts = this.store.getAlerts();
    return (alerts as Record<string, unknown>)[code];
  }

  getRace() {
    return this.store.getRace();
  }

  getNetworkTune() {
    return this.store.getNetworkTune();
  }
}
