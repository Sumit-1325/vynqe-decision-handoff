import type { RequestHandler } from 'express';
import type { QueueReader } from '../services/queue.service.js';

export function queueController(read: QueueReader): RequestHandler {
  return async (_req, res) => {
    res.json(await read());
  };
}
