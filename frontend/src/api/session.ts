import { client } from '@/app/queryClient';
import {
  ApiError,
  exchange,
  getProfile,
  request,
  revoke,
  unauthorized,
  type Credentials,
  type Signup,
  type User,
} from './auth.api';

type State =
  User | 'loading' | 'anonymous' | 'unavailable' | 'logoutFailed' | 'wrongOrigin' | 'signedOut';
let state: State = 'loading';
let token: string | undefined;
let generation = 0;
let refreshing: Promise<void> | undefined;
const listeners = new Set<() => void>();
const channel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('vynqe-session');

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function snapshot() {
  return state;
}

function publish(next: State) {
  state = next;
  listeners.forEach((listener) => listener());
}

function clear(next: State) {
  generation++;
  token = undefined;
  refreshing = undefined;
  void client.cancelQueries();
  client.clear();
  publish(next);
}

channel?.addEventListener('message', () => clear('signedOut'));

// A rotating refresh cookie is shared across tabs. Serialize all cookie changes.
function withCookie<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request('vynqe-cookie', operation) : operation();
}

function checkGeneration(expected: number) {
  if (expected !== generation) throw new DOMException('Session changed', 'AbortError');
}

function sameAccount(a: User, b: User) {
  return a.id === b.id && a.organization_id === b.organization_id && a.role === b.role;
}

async function establish(expected: number, credentials?: Credentials | Signup) {
  checkGeneration(expected);
  const session = await exchange(credentials);
  checkGeneration(expected);
  const user = await getProfile(session.access_token);
  checkGeneration(expected);

  if (
    !sameAccount(session.user, user) ||
    (typeof state === 'object' && !sameAccount(state, user))
  ) {
    clear('anonymous');
    throw new Error('Account changed');
  }

  token = session.access_token;
  publish(user);
}

export function login(credentials: Credentials | Signup) {
  clear('anonymous');
  const expected = generation;
  return withCookie(async () => {
    await establish(expected, credentials);
    channel?.postMessage('identity changed');
  });
}

export async function logout() {
  clear('loading');
  const expected = generation;
  channel?.postMessage('signed out');
  try {
    await withCookie(async () => {
      checkGeneration(expected);
      await revoke();
    });
    if (expected === generation) publish('signedOut');
  } catch {
    if (expected === generation) publish('logoutFailed');
  }
}

function refresh() {
  if (refreshing) return refreshing;
  const expected = generation;
  refreshing = withCookie(() => establish(expected))
    .catch((error) => {
      if (expected === generation) {
        if (error instanceof ApiError && error.status === 403) clear('wrongOrigin');
        else clear(unauthorized(error) ? 'anonymous' : 'unavailable');
      }
      throw error;
    })
    .finally(() => {
      if (expected === generation) refreshing = undefined;
    });
  return refreshing;
}

export function bootstrap() {
  if (state === 'unavailable') publish('loading');
  if (state === 'loading')
    void refresh().catch(() => {
      /* State already reflects the failure. */
    });
}

// Only reads are replayable. A failed mutation must be reconciled by its caller.
export async function authorized(path: `/${string}`, signal: AbortSignal) {
  const expected = generation;
  const original = token;
  if (!original) throw new Error('Sign in required');

  async function read() {
    signal.throwIfAborted();
    checkGeneration(expected);
    const response = await request(path, { signal, headers: { Authorization: 'Bearer ' + token } });
    checkGeneration(expected);
    return response;
  }

  try {
    return await read();
  } catch (error) {
    if (!unauthorized(error)) throw error;
    checkGeneration(expected);
    if (token === original) await refresh();
    try {
      return await read();
    } catch (retryError) {
      if (expected === generation && unauthorized(retryError)) clear('anonymous');
      throw retryError;
    }
  }
}

export async function verifySession() {
  if (!token || refreshing) return;
  const current = token;
  const expected = generation;
  try {
    const user = await getProfile(current);
    if (expected !== generation || token !== current || typeof state !== 'object') return;
    if (!sameAccount(state, user)) clear('anonymous');
    else publish(user);
  } catch (error) {
    if (expected !== generation || token !== current) return;
    if (unauthorized(error))
      await refresh().catch(() => {
        /* Handled by refresh. */
      });
    else clear('unavailable');
  }
}

// Never replay a write automatically, even if the response is lost.
export function postOnce(path: `/${string}`, body: object) {
  return writeOnce(path, body, 'POST');
}

export async function writeOnce(
  path: `/${string}`,
  body: object,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
) {
  const expected = generation;
  if (refreshing) await refreshing;
  checkGeneration(expected);
  if (!token) throw new Error('Sign in required');
  const response = await request(path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  checkGeneration(expected);
  return response;
}
