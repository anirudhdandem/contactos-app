import { create } from 'zustand';
import { devtools, persist } from 'zustand/middleware';
import type { User } from '@/types';

interface AuthStore {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  twoFARequired: boolean;
  tempToken: string | null;
  twoFAMethod: 'authenticator' | 'email' | null;

  setAuth: (user: User, accessToken: string, refreshToken: string) => void;
  setUser: (user: User) => void;
  setTwoFAChallenge: (
    method: 'authenticator' | 'email',
    tempToken: string
  ) => void;
  clearTwoFAChallenge: () => void;
  logout: () => void;
}

export const useAuthStore = create<AuthStore>()(
  devtools(
    persist(
      (set) => ({
        user: null,
        accessToken: null,
        refreshToken: null,
        twoFARequired: false,
        tempToken: null,
        twoFAMethod: null,

        setAuth: (user, accessToken, refreshToken) =>
          set({
            user,
            accessToken,
            refreshToken,
            twoFARequired: false,
            tempToken: null,
            twoFAMethod: null,
          }),
        setUser: (user) => set({ user }),
        setTwoFAChallenge: (method, tempToken) =>
          set({ twoFARequired: true, twoFAMethod: method, tempToken }),
        clearTwoFAChallenge: () =>
          set({ twoFARequired: false, twoFAMethod: null, tempToken: null }),
        logout: () =>
          set({
            user: null,
            accessToken: null,
            refreshToken: null,
            twoFARequired: false,
            tempToken: null,
            twoFAMethod: null,
          }),
      }),
      {
        name: 'contactos-auth',
        partialize: (state) => ({
          user: state.user,
          accessToken: state.accessToken,
          refreshToken: state.refreshToken,
        }),
      }
    )
  )
);
