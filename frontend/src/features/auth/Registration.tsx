import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ApiError, loginSchema } from '@/api/auth.api';
import { acceptInvitation } from '@/api/invitations.api';
import { login } from '@/api/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/fields';
import { Alert, toast } from '@/components/ui/feedback';
import { routes } from '@/constants/routes';
import { AuthLayout } from '@/layouts/AuthLayout';

const name = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(120)
  .refine((value) => !value.includes('\0'));
const common = z.object({
  name,
  password: z
    .string()
    .max(1024)
    .refine((value) => value.trim().length >= 8, 'Use at least 8 characters.'),
  confirm_password: z.string().min(1, 'Confirm your password.'),
});
const signup = common.extend({ email: loginSchema.shape.email, organization_name: name });

function message(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 409)
      return 'This email is already registered. Sign in with your existing account.';
    if (error.status === 404)
      return 'This invitation is invalid, expired or already used. Ask for a new link.';
    if (error.status === 429) return 'Too many attempts. Try again later.';
    if (error.status === 422) return 'Check your details and try again.';
  }
  return 'Could not confirm registration. Try signing in before submitting again.';
}

export function Registration({ invited = false }: { invited?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [token] = useState(() => (invited ? window.location.hash.slice(1) : ''));
  const navigate = useNavigate();
  const fields = common.extend({
    email: loginSchema.shape.email.optional(),
    organization_name: name.optional(),
  });
  type Fields = z.infer<typeof fields>;
  const schema = fields
    .superRefine((values, ctx) => {
      if (invited) return;
      if (!values.email)
        ctx.addIssue({ code: 'custom', path: ['email'], message: 'Enter your email.' });
      if (!values.organization_name)
        ctx.addIssue({
          code: 'custom',
          path: ['organization_name'],
          message: 'Enter your organization name.',
        });
    })
    .refine((input) => input.password === input.confirm_password, {
      path: ['confirm_password'],
      message: 'Passwords must match.',
    });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Fields>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    if (invited) window.history.replaceState(window.history.state, '', routes.accept);
  }, [invited]);

  async function submit(values: Fields) {
    try {
      if (invited) {
        await acceptInvitation({ ...common.parse(values), token });
        toast.success('Account created. Sign in with your invited email.');
        navigate(routes.login, { replace: true });
      } else {
        await login(signup.parse(values));
        toast.success('Your organization is ready.');
      }
    } catch (error) {
      setError('root', { message: message(error) });
    }
  }

  function field(key: keyof Fields, label: string, autoComplete: string, type = 'text') {
    return (
      <div>
        <label className="text-sm font-bold" htmlFor={key}>
          {label}
        </label>
        <Input
          id={key}
          type={type}
          autoComplete={autoComplete}
          className="mt-1 h-12 w-full"
          aria-invalid={!!errors[key]}
          aria-describedby={key + '-error'}
          {...register(key)}
        />
        <div className="text-sm text-[var(--danger)]" role="alert" id={key + '-error'}>
          {errors[key]?.message}
        </div>
      </div>
    );
  }

  const passwordType = visible ? 'text' : 'password';
  return (
    <AuthLayout>
      <h1>{invited ? 'Accept invitation' : 'Create an account'}</h1>
      <p className="mt-2 text-muted-foreground">
        {invited
          ? 'Set your name and password to join your team.'
          : 'Create a new organization as its administrator. To join an existing team, use its invitation link.'}
      </p>
      {invited && !/^[\w-]{43}$/.test(token) ? (
        <Alert>Invalid invitation. Open the complete link from your administrator.</Alert>
      ) : (
        <form noValidate className="mt-5 grid gap-3" onSubmit={handleSubmit(submit)}>
          {field('name', 'Full name', 'name')}
          {!invited && field('email', 'Email address', 'email', 'email')}
          {!invited && field('organization_name', 'Organization name', 'organization')}
          {field('password', 'Password', 'new-password', passwordType)}
          <small>Use at least 8 characters, excluding spaces at either end.</small>
          {field('confirm_password', 'Confirm password', 'new-password', passwordType)}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={visible}
              onChange={(e) => setVisible(e.target.checked)}
            />{' '}
            Show passwords
          </label>
          {errors.root && <Alert>{errors.root.message}</Alert>}
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting
              ? 'Creating account…'
              : invited
                ? 'Join organization'
                : 'Create organization'}
          </Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        Already have an account?{' '}
        <Link className="font-semibold text-link" to={routes.login}>
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
