'use client';
// Owner: M3 (task 3.2). Create an account with a @umt.edu.pk email.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import FormField from '@/components/FormField';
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
    <section className="mx-auto max-w-md py-4">
      <h1 className="text-3xl font-bold text-slate-900">Sign up</h1>
      <p className="mt-2 text-slate-700">Create an account to book SST labs and equipment.</p>

      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-5">
        {errors.message ? (
          <div
            ref={alertRef}
            tabIndex={-1}
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900"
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
          className="min-h-11 w-full rounded-md bg-indigo-700 px-5 py-2 font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {submitting ? 'Creating account…' : 'Create account'}
        </button>

        <p className="text-slate-700">
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-indigo-800 underline">
            Log in
          </Link>
        </p>
      </form>
    </section>
  );
}
