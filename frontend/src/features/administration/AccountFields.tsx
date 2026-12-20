import { Input } from '@/components/ui/fields';

export function AccountFields() {
  return (
    <>
      <label className="grid gap-1">
        Full name
        <Input name="name" required maxLength={120} />
      </label>
      <label className="grid gap-1">
        Email
        <Input type="email" name="email" autoComplete="off" maxLength={254} required />
      </label>
      <label className="grid gap-1">
        Initial password
        <Input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={1024}
        />
        <small>Use at least 8 characters.</small>
      </label>
    </>
  );
}

export function account(form: FormData) {
  return {
    name: String(form.get('name')),
    email: String(form.get('email')),
    password: String(form.get('password')),
  };
}
