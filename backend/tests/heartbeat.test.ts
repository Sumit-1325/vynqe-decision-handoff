import { expect, it } from 'vitest';
import { heartbeatState } from '../src/jobs/heartbeat.js';

it('distinguishes fresh, interrupted, stale and missing service heartbeats', () => {
  const at = Date.now();
  const beat = JSON.stringify({ at, running: true });
  expect(heartbeatState(beat, at + 14999).state).toBe('running');
  expect(heartbeatState(beat, at + 15000).state).toBe('stale');
  expect(heartbeatState(JSON.stringify({ at, running: false }), at).state).toBe('interrupted');
  for (const value of [null, 'broken', '{}'])
    expect(heartbeatState(value)).toEqual({ state: 'missing', last_seen: null });
});
