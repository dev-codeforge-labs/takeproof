import type { RunProgressEvent } from '@takeproof/contracts';

export interface SseEnvelope {
  id: number;
  event: string;
  data: unknown;
}

type Subscriber = (envelope: SseEnvelope) => void;

const MAX_BUFFERED_EVENTS = 1000;

/**
 * In-memory ordered event bus for SSE reconnection without missed or duplicated events (P4.S2).
 */
export class ServerEventBus {
  private nextId = 0;
  private readonly buffer: SseEnvelope[] = [];
  private readonly subscribers = new Set<Subscriber>();

  publish(event: string, data: unknown): SseEnvelope {
    this.nextId += 1;
    const envelope: SseEnvelope = { id: this.nextId, event, data };
    this.buffer.push(envelope);
    if (this.buffer.length > MAX_BUFFERED_EVENTS) {
      this.buffer.shift();
    }
    for (const sub of this.subscribers) {
      sub(envelope);
    }
    return envelope;
  }

  publishProgress(evt: RunProgressEvent): SseEnvelope {
    return this.publish(evt.type, evt);
  }

  getLatestId(): number {
    return this.nextId;
  }

  /**
   * Returns missed events after `lastEventId`, or `null` if the client fell further behind than the 1000-event buffer.
   */
  getEventsSince(lastEventId: number): SseEnvelope[] | null {
    if (lastEventId <= 0) {
      return [...this.buffer];
    }
    if (lastEventId >= this.nextId) {
      return [];
    }
    const oldest = this.buffer[0];
    if (!oldest) return [];
    if (lastEventId < oldest.id - 1) {
      return null;
    }
    return this.buffer.filter((e) => e.id > lastEventId);
  }

  subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }
}
