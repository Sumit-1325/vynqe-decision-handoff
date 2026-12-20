import { execFileSync, fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:net';

export function portOf(server: Server) {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  return address.port;
}

async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = portOf(socket);
  socket.close();
  await once(socket, 'close');
  return port;
}

export async function isolatedRedis() {
  const name = 'vynqe-release-' + randomUUID();
  const endpoint = '127.0.0.1:' + (await freePort());
  const docker = (...args: string[]) => execFileSync('docker', args, { timeout: 30000 });
  docker('run', '-d', '--name', name, '-p', endpoint + ':6379', 'redis:7-alpine');
  return {
    url: 'redis://' + endpoint,
    stop: () => docker('stop', '-t', '2', name),
    start: () => docker('start', name),
    remove: () => docker('rm', '-fv', name),
  };
}

export async function launchWorker(
  database: string,
  redis: string,
  mockPort: number,
  secret: string,
  write: (chunk: string) => void,
) {
  const worker = fork('dist/src/entries/worker.js', [], {
    silent: true,
    execArgv: [],
    env: {
      ...process.env,
      PORT: String(await freePort()),
      DATABASE_URL: database,
      REDIS_URL: redis,
      MOCK_CREDENTIAL: secret,
      MOCK_ALIAS: 'test',
      MOCK_DEDUPLICATES: 'true',
      MOCK_URL: 'http://127.0.0.1:' + mockPort + '/webhook',
      RETRY_ATTEMPTS: '5',
      WORKER_CONCURRENCY: '2',
      RETRY_DELAY_MS: '200',
      WEBHOOK_TIMEOUT_MS: '10000',
    },
  });
  worker.stdout?.setEncoding('utf8').on('data', write);
  worker.stderr?.setEncoding('utf8').on('data', write);
  return async () => {
    if (worker.exitCode !== null || worker.signalCode !== null) return;
    const exited = once(worker, 'exit');
    worker.kill('SIGKILL');
    await exited;
  };
}
