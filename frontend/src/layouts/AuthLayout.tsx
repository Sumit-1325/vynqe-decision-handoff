import { CheckCheck, Inbox, Webhook } from 'lucide-react';
import type { ReactNode } from 'react';
import { Brand } from './AppLayout';
import { ThemeToggle } from '@/app/Theme';

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-screen grid min-h-dvh place-items-center gap-8 p-4">
      <aside className="auth-story" aria-hidden="true">
        <div className="auth-path">
          <span>
            <Inbox />
          </span>
          <span>
            <CheckCheck />
          </span>
          <span>
            <Webhook />
          </span>
        </div>
        <p className="text-5xl leading-tight font-semibold tracking-tight">
          From recommendation
          <br />
          to handoff.
        </p>
        <p className="mt-5 max-w-sm text-lg text-blue-100">
          Review each action, decide what moves forward and track the webhook receipt.
        </p>
      </aside>
      <div className="w-full max-w-md space-y-9">
        <div className="flex justify-center">
          <Brand />
        </div>
        <section className="surface p-5 sm:p-8">
          <div className="float-right">
            <ThemeToggle />
          </div>
          {children}
        </section>
      </div>
    </main>
  );
}
