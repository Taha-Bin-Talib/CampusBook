'use client';
// Owner: M3 (task 3.2). Log in with a UMT email and password.
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import FormField from '@/components/FormField';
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
        className="min-h-11 w-full rounded-md bg-indigo-700 px-5 py-2 font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {submitting ? 'Logging in…' : 'Log in'}
      </button>

      <p className="text-slate-700">
        No account yet?{' '}
        <Link href="/signup" className="font-medium text-indigo-800 underline">
          Sign up
        </Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <section className="mx-auto max-w-md py-4">
      <h1 className="text-3xl font-bold text-slate-900">Log in</h1>
      <p className="mt-2 text-slate-700">Use the email and password you signed up with.</p>
      {/* useSearchParams needs a Suspense boundary so the page can still be built ahead of time. */}
      <Suspense fallback={<Loading />}>
        <LoginForm />
      </Suspense>
    </section>
  );
}
