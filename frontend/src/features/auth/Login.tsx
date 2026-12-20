import { Link } from 'react-router-dom';
import { routes } from '@/constants/routes';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, ApiError, type Credentials } from '@/api/auth.api';
import { login } from '@/api/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/fields';
import { Alert } from '@/components/ui/feedback';
import { AuthLayout } from '@/layouts/AuthLayout';

function message(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Incorrect email or password.';
    if (error.status === 429) return 'Too many attempts. Try again later.';
  }
  return 'Unable to sign in. Check your connection and try again.';
}

export function Login() {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Credentials>({ resolver: zodResolver(loginSchema) });

  async function submit(credentials: Credentials) {
    try {
      await login(credentials);
    } catch (error) {
      setError('root', { message: message(error) });
    }
  }

  return (
    <AuthLayout>
      <h1>Welcome back</h1>
      <p className="mt-2 text-muted-foreground">Sign in to your workspace.</p>
      <form noValidate className="mt-6 grid gap-4" onSubmit={handleSubmit(submit)}>
        <div>
          <label className="text-sm font-bold" htmlFor="email">
            Email address
          </label>
          <Input
            id="email"
            className="mt-1 h-12 w-full"
            type="email"
            autoComplete="username"
            placeholder="you@company.com"
            aria-invalid={!!errors.email}
            aria-describedby="email-error"
            {...register('email')}
          />
          <div className="text-sm text-[var(--danger)]" role="alert" id="email-error">
            {errors.email?.message}
          </div>
        </div>
        <div>
          <label className="text-sm font-bold" htmlFor="password">
            Password
          </label>
          <Input
            id="password"
            className="mt-1 h-12 w-full"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            aria-invalid={!!errors.password}
            aria-describedby="password-error"
            {...register('password')}
          />
          <div className="text-sm text-[var(--danger)]" role="alert" id="password-error">
            {errors.password?.message}
          </div>
        </div>
        {errors.root && <Alert>{errors.root.message}</Alert>}
        <Button type="submit" className="mt-1" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm">
        New to Vynqe?{' '}
        <Link className="font-semibold text-link" to={routes.signup}>
          Create an account
        </Link>
      </p>
      <small className="mt-2 block text-center">
        Joining a team? Ask your administrator for an invitation.
      </small>
    </AuthLayout>
  );
}
