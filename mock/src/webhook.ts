import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { receipt } from './receipts.js';

export const modes = [
  'accept',
  'temporary',
  'reject',
  'timeout_once',
  'rate_limit',
  'invalid_receipt',
] as const;
export type Mode = (typeof modes)[number];

const payload = z.strictObject({
  decision_id: z.uuid(),
  action_id: z.uuid(),
  tracking_id: z.uuid(),
  customer_ref: z.string().trim().min(1),
  recommended_action: z.string().trim().min(1),
});

export function createMock(pool: Pool, secret: string, mode: () => Mode) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
  app.post(
    '/webhook',
    express.raw({ type: 'application/json', limit: '128kb' }),
    async (req, res) => {
      const org = req.get('X-Integration-Id');
      const signature = req.get('X-Signature') ?? '';
      if (
        !org ||
        !z.uuid().safeParse(org).success ||
        !Buffer.isBuffer(req.body) ||
        !/^[a-f0-9]{64}$/.test(signature)
      ) {
        return res.sendStatus(401);
      }
      const expected = createHmac('sha256', secret)
        .update(org + '\n')
        .update(req.body)
        .digest('hex');
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature)))
        return res.sendStatus(401);

      let parsed;
      try {
        parsed = payload.safeParse(JSON.parse(req.body.toString('utf8')));
      } catch {
        return res.sendStatus(400);
      }
      if (!parsed.success || req.get('Idempotency-Key') !== parsed.data.action_id)
        return res.sendStatus(400);

      const behavior = mode();
      const accept = behavior === 'accept' || behavior === 'timeout_once';
      const digest = createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex');
      const { saved, inserted } = await receipt(pool, org, parsed.data.action_id, digest, accept);
      if (saved) {
        if (saved.payload_digest !== digest) return res.sendStatus(409);
        if (inserted && behavior === 'timeout_once') {
          // The first reply is lost after commit. Replays read the saved receipt.
          res.setTimeout(65000, () => res.destroy());
          return;
        }
        return res.status(202).json(saved.acknowledgement);
      }

      switch (behavior) {
        case 'rate_limit':
          return res.set('Retry-After', '1').sendStatus(429);
        case 'reject':
          return res.sendStatus(400);
        case 'invalid_receipt':
          return res.status(202).json({ accepted: true });
        default:
          return res.sendStatus(503);
      }
    },
  );
  const errors: express.ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.sendStatus(error?.type === 'entity.too.large' ? 413 : 503);
  };
  app.use(errors);
  return app;
}
