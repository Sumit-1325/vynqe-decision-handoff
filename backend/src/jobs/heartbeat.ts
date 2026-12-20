import type { Redis } from 'ioredis';
import { queueName } from './queue.js';

const intervalMs = 5000;
const staleMs = intervalMs * 3;
export type ProcessRole = 'worker' | 'publisher';
export const heartbeatKey = (role: ProcessRole) => `${queueName}:heartbeat:${role}`;

export function startHeartbeat(redis: Redis, role: ProcessRole, ready: () => boolean) {
  async function publish() {
    if (redis.status !== 'ready') return;
    const value = JSON.stringify({ at: Date.now(), running: ready() });
    try {
      await redis.set(heartbeatKey(role), value, 'EX', 60);
    } catch {
      // A missed heartbeat ages naturally. Monitoring must never interrupt dispatch.
    }
  }
  const timer = setInterval(publish, intervalMs);
  timer.unref();
  redis.on('ready', publish);
  void publish();
  return () => {
    clearInterval(timer);
    redis.off('ready', publish);
  };
}

export function heartbeatState(raw: string | null, now = Date.now()) {
  const missing = { state: 'missing', last_seen: null };
  if (!raw) return missing;
  try {
    const { at, running } = JSON.parse(raw);
    if (
      !Number.isSafeInteger(at) ||
      at < 0 ||
      at > now + intervalMs ||
      typeof running !== 'boolean'
    )
      return missing;
    return {
      state: now - at >= staleMs ? 'stale' : running ? 'running' : 'interrupted',
      last_seen: new Date(at).toISOString(),
    };
  } catch {
    return missing;
  }
}
