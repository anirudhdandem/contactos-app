'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { Mail, Lock, ArrowRight, KeyRound } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Card } from '@/components/common/Card';
import { apiClient, getApiError } from '@/lib/api-client';
import { useAuthStore } from '@/store/authStore';
import { validateLogin, validateRegister } from '@/lib/validation';
import { APP_NAME } from '@/lib/constants';

// login = email/password form
// register = email/password/team form -> POSTs to /register/start -> moves to otp
// otp = 6-digit code -> POSTs to /register/verify -> signs the user in
type Mode = 'login' | 'register' | 'otp';

interface LoginResponse {
  user?: any;
  accessToken?: string;
  refreshToken?: string;
  twoFARequired?: boolean;
  twoFAMethod?: 'authenticator' | 'email';
  tempToken?: string;
}

interface StartRegisterResponse {
  otpToken: string;
}

export function LoginForm() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const setTwoFAChallenge = useAuthStore((s) => s.setTwoFAChallenge);

  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [teamName, setTeamName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [otpToken, setOtpToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode !== 'otp') {
      const validationError =
        mode === 'login'
          ? validateLogin(email, password)
          : validateRegister(email, password, teamName);
      if (validationError) {
        setError(validationError);
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiClient.post<LoginResponse>('/auth/login', {
          email: email.trim(),
          password,
        });

        if (res.twoFARequired && res.tempToken && res.twoFAMethod) {
          setTwoFAChallenge(res.twoFAMethod, res.tempToken);
          router.push('/verify-2fa');
          return;
        }
        if (res.user && res.accessToken && res.refreshToken) {
          setAuth(res.user, res.accessToken, res.refreshToken);
          toast.success('Welcome back');
          router.push('/dashboard');
        }
      } else if (mode === 'register') {
        const res = await apiClient.post<StartRegisterResponse>('/auth/register/start', {
          email: email.trim(),
          password,
          teamName: teamName.trim(),
          firstName: firstName.trim() || undefined,
          lastName: lastName.trim() || undefined,
        });
        setOtpToken(res.otpToken);
        setMode('otp');
        toast.success(`We sent a 6-digit code to ${email.trim()}`);
      } else {
        // otp
        if (!otpToken) throw new Error('No verification session — restart signup');
        if (otpCode.length !== 6) {
          setError('Enter the 6-digit code from your email');
          return;
        }
        const res = await apiClient.post<LoginResponse>('/auth/register/verify', {
          otpToken,
          code: otpCode,
        });
        if (res.user && res.accessToken && res.refreshToken) {
          setAuth(res.user, res.accessToken, res.refreshToken);
          toast.success('Account created');
          router.push('/dashboard');
        }
      }
    } catch (err) {
      setError(getApiError(err));
    } finally {
      setLoading(false);
    }
  }

  const heading =
    mode === 'login'
      ? `Welcome back to ${APP_NAME}`
      : mode === 'register'
        ? `Create your ${APP_NAME} team`
        : 'Confirm your email';
  const sub =
    mode === 'login'
      ? 'Sign in to access your lookups and contacts'
      : mode === 'register'
        ? "We'll email a 6-digit code to confirm your address"
        : `Enter the 6-digit code we sent to ${email}`;

  return (
    <Card padding="lg" className="w-full max-w-md">
      <div className="text-center mb-8">
        <div className="inline-flex w-11 h-11 items-center justify-center rounded-xl bg-brand-600 text-white font-semibold mb-4">
          C
        </div>
        <h1 className="text-xl font-semibold text-gray-900">{heading}</h1>
        <p className="text-sm text-gray-500 mt-1">{sub}</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode !== 'otp' && (
          <>
            <Input
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@blostem.com"
              leftIcon={<Mail className="w-4 h-4" />}
              autoComplete="email"
              required
            />
            <Input
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'login' ? 'Your password' : 'Min. 8 characters'}
              leftIcon={<Lock className="w-4 h-4" />}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </>
        )}

        {mode === 'register' && (
          <>
            <Input
              label="Team name"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Blostem"
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="First name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Jane"
              />
              <Input
                label="Last name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Doe"
              />
            </div>
          </>
        )}

        {mode === 'otp' && (
          <Input
            label="6-digit code"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="123456"
            leftIcon={<KeyRound className="w-4 h-4" />}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            required
          />
        )}

        {mode === 'login' && (
          <div className="text-right">
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              Forgot password?
            </Link>
          </div>
        )}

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
          {mode === 'login' ? 'Sign in' : mode === 'register' ? 'Send code' : 'Verify and continue'}
        </Button>
      </form>

      <div className="text-center text-sm text-gray-500 mt-6">
        {mode === 'login' ? (
          <>
            Don&apos;t have an account?{' '}
            <button
              type="button"
              className="text-brand-600 hover:text-brand-700 font-medium"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Create one
            </button>
          </>
        ) : mode === 'register' ? (
          <>
            Already have an account?{' '}
            <button
              type="button"
              className="text-brand-600 hover:text-brand-700 font-medium"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign in
            </button>
          </>
        ) : (
          <button
            type="button"
            className="text-brand-600 hover:text-brand-700 font-medium"
            onClick={() => {
              setMode('register');
              setOtpToken(null);
              setOtpCode('');
              setError(null);
            }}
          >
            Use a different email
          </button>
        )}
      </div>
    </Card>
  );
}
