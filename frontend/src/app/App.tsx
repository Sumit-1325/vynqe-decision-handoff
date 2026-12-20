import { Registration } from '@/features/auth/Registration';
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { bootstrap, logout, snapshot, subscribe, verifySession } from '@/api/session';
import { routes } from '@/constants/routes';
import { Login } from '@/features/auth/Login';
import { AuthLayout } from '@/layouts/AuthLayout';
import { Button } from '@/components/ui/button';
import { PageErrorBoundary } from './PageErrorBoundary';

const ProtectedWorkspace = lazy(() =>
  import('./ProtectedWorkspace').then((module) => ({ default: module.ProtectedWorkspace })),
);

export function App() {
  const state = useSyncExternalStore(subscribe, snapshot);
  const location = useLocation();

  useEffect(() => {
    bootstrap();
    const check = () => {
      if (!document.hidden) void verifySession();
    };
    const timer = setInterval(check, 5 * 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  if (state === 'loading')
    return (
      <main className="grid min-h-dvh place-items-center" role="status">
        Checking session…
      </main>
    );

  if (state === 'wrongOrigin') {
    return (
      <AuthLayout>
        <h1>Workspace address</h1>
        <p className="my-4">Open the workspace at its configured address to sign in.</p>
        {['localhost', '127.0.0.1'].includes(window.location.hostname) && (
          <Button asChild>
            <a href="http://localhost:8080/login">Open local workspace</a>
          </Button>
        )}
      </AuthLayout>
    );
  }

  if (state === 'unavailable' || state === 'logoutFailed') {
    const signingOut = state === 'logoutFailed';
    return (
      <AuthLayout>
        <h1>Connection problem</h1>
        <p role="alert" className="my-4">
          {signingOut
            ? 'Could not confirm sign-out. Retry before leaving this device.'
            : 'Could not verify your session.'}
        </p>
        <Button onClick={signingOut ? logout : bootstrap}>Retry</Button>
      </AuthLayout>
    );
  }

  if (state === 'anonymous' || state === 'signedOut') {
    if (location.pathname === routes.signup) return <Registration key="signup" />;
    if (location.pathname === routes.accept) return <Registration key="accept" invited />;
    if (location.pathname === routes.login) return <Login />;
    const from = state === 'signedOut' ? routes.dashboard : location.pathname + location.search;
    return <Navigate replace to={routes.login} state={{ from }} />;
  }

  if (location.pathname === routes.signup) return <Navigate replace to={routes.dashboard} />;
  if (location.pathname === routes.accept)
    return (
      <AuthLayout>
        <h1>Already signed in</h1>
        <p className="my-4">
          Open your invitation in a private window or sign out and reopen the link.
        </p>
        <Button onClick={logout}>Sign out</Button>
      </AuthLayout>
    );
  if (location.pathname === routes.login || location.pathname === '/') {
    const from = location.state?.from;
    const safe = typeof from === 'string' && /^\/[a-z]/.test(from) && !from.includes('\\');
    return <Navigate replace to={safe ? from : routes.dashboard} />;
  }

  return (
    <PageErrorBoundary key={state.id}>
      <Suspense fallback={<main role="status">Loading workspace…</main>}>
        <ProtectedWorkspace user={state} />
      </Suspense>
    </PageErrorBoundary>
  );
}
