import { environmentSchemas, type ServiceRole, type ServiceSettings } from './env.schema.js';

export function loadEnvironment(
  role: ServiceRole,
  env: NodeJS.ProcessEnv = process.env,
): ServiceSettings {
  const schema = environmentSchemas[role];
  const result = schema.safeParse(env);

  if (result.success) {
    return result.data;
  }

  // Only report field names. The supplied values may contain credentials.
  const fields = result.error.issues.map((issue) => issue.path.join('.'));

  throw new Error(`Invalid ${role} configuration. Check ${fields.join(', ')}`);
}
