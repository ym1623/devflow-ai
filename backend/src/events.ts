import { EventEmitter } from 'node:events';

export const bus = new EventEmitter();
bus.setMaxListeners(200);

export function emit(event: string, payload: unknown): void {
  bus.emit('event', { event, payload, at: new Date().toISOString() });
}
