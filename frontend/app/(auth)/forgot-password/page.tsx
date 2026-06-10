'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Mail, ArrowRight } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Card } from '@/components/common/Card';
import { apiClient, getApiError } from '@/lib/api-client';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiClient.post('/auth/forgot-password', { email: email.trim() });
      setSubmitted(true);
    } catch (err) {
      setError(getApiError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card padding="lg" className="w-full max-w-md">
      <div className="text-center mb-8">
        <div className="inline-flex w-11 h-11 items-center justify-center rounded-xl bg-brand-600 text-white font-semibold mb-4">
          C
        </div>
        <h1 className="text-xl font-semibold text-gray-900">Reset your password</h1>
        <p className="text-sm text-gray-500 mt-1">
          {submitted
            ? "If that email is registered, you'll get a reset link shortly."
            : "We'll send you a one-time link to set a new password."}
        </p>
      </div>

      {submitted ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
            Check your inbox for an email from us. The link expires in 15 minutes.
          </div>
          <Link href="/login" className="block text-center text-sm text-brand-600 hover:text-brand-700">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@blostem.com"
            leftIcon={<Mail className="w-4 h-4" />}
            autoComplete="email"
            required
            autoFocus
          />

          {error && (
            <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <Button
            type="submit"
            loading={loading}
            rightIcon={<ArrowRight className="w-4 h-4" />}
            className="w-full"
          >
            Send reset link
          </Button>

          <Link
            href="/login"
            className="block text-center text-sm text-gray-500 hover:text-gray-700"
          >
            Back to sign in
          </Link>
        </form>
      )}
    </Card>
  );
}
