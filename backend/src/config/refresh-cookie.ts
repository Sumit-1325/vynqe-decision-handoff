import type { CookieOptions } from 'express';
import { localOrigin, viteOrigin } from './validators.js';

// The configured origin controls transport security. Only local sessions vary by port.
export function refreshCookie(origin: string | undefined, source?: string) {
  const local = origin === localOrigin;
  const options: CookieOptions = {
    secure: !local,
    httpOnly: true,
    sameSite: 'strict',
    path: local ? '/api/v1/auth' : '/',
  };

  // Browsers share cookies across localhost ports. Keep the two refresh families independent.
  const localName = source === viteOrigin ? 'vynqe-vite-refresh' : 'vynqe-local-refresh';
  return { name: local ? localName : '__Host-vynqe-refresh', options };
}
