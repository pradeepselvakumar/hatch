/** A small, consent-gated batcher for editor integrations. */
export class TelemetryClient {
  constructor({ endpoint, userId, assignmentId, enabled = false, fetchImpl = fetch }) {
    this.endpoint = endpoint;
    this.userId = userId;
    this.assignmentId = assignmentId;
    this.enabled = enabled;
    this.fetch = fetchImpl;
    this.events = [];
  }

  record(type, data = {}) {
    if (this.enabled) this.events.push({ type, data, occurredAt: new Date().toISOString() });
  }

  async flush() {
    if (!this.enabled || this.events.length === 0) return;
    const events = this.events.splice(0);
    const response = await this.fetch(`${this.endpoint}/api/telemetry`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: this.userId, assignmentId: this.assignmentId, events })
    });
    if (!response.ok) { this.events.unshift(...events); throw new Error(`Telemetry request failed: ${response.status}`); }
  }
}
