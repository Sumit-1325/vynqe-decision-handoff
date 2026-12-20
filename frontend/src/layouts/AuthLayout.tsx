import type { ReactNode } from 'react';
import { Brand } from './AppLayout';
import { ThemeToggle } from '@/app/Theme';

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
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
