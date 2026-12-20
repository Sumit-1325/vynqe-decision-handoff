import { expect, it, vi } from 'vitest';
import { retryDelay } from '../src/clients/mock.js';

it('uses exponential delays and respects longer Retry-After dates and seconds', () => {
  expect([1, 2, 3, 4].map((n) => retryDelay(30000, n, null))).toEqual([
    30000, 60000, 120000, 240000,
  ]);
  expect(retryDelay(100, 1, '3')).toBe(3000);
  expect(retryDelay(100, 1, new Date(4000).toUTCString(), 1000)).toBe(3000);
  expect(retryDelay(30000, 1, '1')).toBe(30000);
  expect(retryDelay(100, 2, 'invalid')).toBe(200);
});

it('falls back to exponential delay as a Retry-After date expires', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(1000);
    const deadline = new Date(4000).toUTCString();
    expect(retryDelay(100, 2, deadline)).toBe(3000);
    vi.setSystemTime(4100);
    expect(retryDelay(100, 2, deadline)).toBe(200);
  } finally {
    vi.useRealTimers();
  }
});
