'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { TwoFAVerify } from '@/components/auth/TwoFAVerify';

export default function Verify2FAPage() {
  const router = useRouter();
  const tempToken = useAuthStore((s) => s.tempToken);

  useEffect(() => {
    if (!tempToken) router.replace('/login');
  }, [tempToken, router]);

  if (!tempToken) return null;
  return <TwoFAVerify />;
}
