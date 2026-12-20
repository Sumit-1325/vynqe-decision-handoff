import type { RequestHandler } from 'express';

import type { ServiceRole } from '../config/env.schema.js';
import { readiness, type HealthProbe } from '../services/health.service.js';

export function healthController(role: ServiceRole, probe: HealthProbe) {
  const live: RequestHandler = (_req, res) => {
    res.json({ status: 'ok', service: role });
  };

  const ready: RequestHandler = async (_req, res) => {
    const health = await probe();
    const status = readiness(role, health);

    const httpStatus = status === 'unavailable' ? 503 : 200;

    res.status(httpStatus).json({ service: role, status, ...health });
  };

  return { live, ready };
}
