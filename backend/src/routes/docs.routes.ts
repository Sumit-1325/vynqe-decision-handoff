import { Router } from 'express';
import swagger from 'swagger-ui-express';

import { spec } from '../docs/openapi.js';

export function docsRoutes() {
  const router = Router();

  router.get('/openapi.json', (_req, res) => res.json(spec));
  router.use('/docs', swagger.serve, swagger.setup(spec));

  return router;
}
