import type { ServiceRole } from '../config/env.schema.js';

export type Health = {
  postgres: boolean;
  redis: boolean;
  dispatch?: 'running' | 'standby' | 'interrupted';
};

export type HealthProbe = () => Promise<Health>;

export function readiness(role: ServiceRole, health: Health) {
  if (!health.postgres || health.dispatch === 'interrupted') {
    return 'unavailable';
  }

  // API readiness depends on PostgreSQL. Dispatch processes also require Redis.
  if (!health.redis) {
    return role === 'api' ? 'degraded' : 'unavailable';
  }

  return 'ok';
}
