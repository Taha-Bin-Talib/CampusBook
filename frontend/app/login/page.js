'use client';
// Owner: M3 (task 3.2). Log in with a UMT email and password.
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import AuthLayout from '@/components/AuthLayout';
import FormField from '@/components/FormField';
import { button } from '@/lib/ui';
import Loading from '@/components/Loading';
import { api } from '@/lib/api';
import { getToken, safeNextPath, saveSession } from '@/lib/auth';
import { formErrors } from '@/lib/formErrors';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get('next')) || '/calendar';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({ fields: {}, message: '' });
  const [submitting, setSubmitting] = useState(false);
  const alertRef = useRef(null);

  // Already logged in: skip the form.
  useEffect(() => {
    if (getToken()) router.replace(next);
  }, [router, next]);

  useEffect(() => {
    if (errors.message) alertRef.current?.focus();
  }, [errors]);

  async function onSubmit(event) {
    event.preventDefault();
    const fields = {};
    if (!email.trim()) fields.email = 'Enter your UMT email.';
    if (!password) fields.password = 'Enter your password.';
    if (Object.keys(fields).length) {
      setErrors({ fields, message: '' });
      return;
    }

    setSubmitting(true);
    setErrors({ fields: {}, message: '' });
    try {
      const { token, user } = await api.post('/api/auth/login', { email, password }, { auth: false });
      saveSession(token, user);
      router.replace(next);
    } catch (err) {
      setErrors(formErrors(err));
      setSubmitting(false);
    }
  }

  return (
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
        id="email"
        label="UMT email"
        type="email"
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={errors.fields.email}
      />
      <FormField
        id="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errors.fields.password}
      />

      <button
        type="submit"
        disabled={submitting}
        className={`${button.primary} h-11 w-full`}
      >
        {submitting ? 'Logging in' : 'Log in'}
      </button>

      <p className="text-sm text-ink-2">
        No account yet?{' '}
        <Link href="/signup" className="font-medium text-accent-ink underline-offset-4 hover:underline">
          Sign up
        </Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthLayout title="Log in" description="Use the email and password you signed up with.">
      {/* useSearchParams needs a Suspense boundary so the page can still be built ahead of time. */}
      <Suspense fallback={<Loading />}>
        <LoginForm />
      </Suspense>
    </AuthLayout>
  );
}
