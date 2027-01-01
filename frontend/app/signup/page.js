'use client';
// Owner: M3 (task 3.2). Create an account with a @umt.edu.pk email.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import AuthLayout from '@/components/AuthLayout';
import FormField from '@/components/FormField';
import { button } from '@/lib/ui';
import { api } from '@/lib/api';
import { getToken, saveSession } from '@/lib/auth';
import { formErrors } from '@/lib/formErrors';

const EMAIL_DOMAIN = '@umt.edu.pk';

// The same rules the backend checks (routes/auth.js), so most mistakes are caught
// before sending. The backend still checks everything again.
function check({ name, email, password, confirm }) {
  const fields = {};
  if (!name.trim()) fields.name = 'Enter your name.';
  if (!email.trim()) fields.email = 'Enter your UMT email.';
  else if (!email.trim().toLowerCase().endsWith(EMAIL_DOMAIN)) {
    fields.email = `Use your UMT email, ending in ${EMAIL_DOMAIN}.`;
  }
  if (password.length < 8) fields.password = 'Use at least 8 characters.';
  if (confirm !== password) fields.confirm = 'The two passwords do not match.';
  return fields;
}

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({ fields: {}, message: '' });
  const [submitting, setSubmitting] = useState(false);
  const alertRef = useRef(null);

  useEffect(() => {
    if (getToken()) router.replace('/calendar');
  }, [router]);

  useEffect(() => {
    if (errors.message) alertRef.current?.focus();
  }, [errors]);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function onSubmit(event) {
    event.preventDefault();
    const fields = check(form);
    if (Object.keys(fields).length) {
      setErrors({ fields, message: '' });
      return;
    }

    setSubmitting(true);
    setErrors({ fields: {}, message: '' });
    try {
      const { token, user } = await api.post(
        '/api/auth/signup',
        { name: form.name, email: form.email, password: form.password },
        { auth: false },
      );
      saveSession(token, user);
      router.replace('/calendar');
    } catch (err) {
      setErrors(formErrors(err));
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Create your account" description="Book SST labs and equipment with your UMT email.">

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-4">
        {errors.message ? (
          <div
            ref={alertRef}
            tabIndex={-1}
            role="alert"
            className="rounded-control border border-bad/25 bg-bad-soft px-3 py-2.5 text-sm text-ink"
          >
            {errors.message}
          </div>
        ) : null}

        <FormField
          id="name"
          label="Full name"
          autoComplete="name"
          value={form.name}
          onChange={update('name')}
          error={errors.fields.name}
        />
        <FormField
          id="email"
          label="UMT email"
          hint={`Must end in ${EMAIL_DOMAIN}`}
          type="email"
          autoComplete="email"
          inputMode="email"
          value={form.email}
          onChange={update('email')}
          error={errors.fields.email}
        />
        <FormField
          id="password"
          label="Password"
          hint="At least 8 characters"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={update('password')}
          error={errors.fields.password}
        />
        <FormField
          id="confirm"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          value={form.confirm}
          onChange={update('confirm')}
          error={errors.fields.confirm}
        />

        <button
          type="submit"
          disabled={submitting}
          className={`${button.primary} h-11 w-full`}
        >
          {submitting ? 'Creating account' : 'Create account'}
        </button>

        <p className="text-sm text-ink-2">
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-accent-ink underline-offset-4 hover:underline">
            Log in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
