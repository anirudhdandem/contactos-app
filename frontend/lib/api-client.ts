import axios, { AxiosInstance, AxiosError, AxiosResponse } from 'axios';
import { useAuthStore } from '@/store/authStore';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const client: AxiosInstance = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

client.interceptors.request.use((config) => {
  const accessToken = useAuthStore.getState().accessToken;
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }
  return config;
});

client.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    if (error.response?.status === 401) {
      useAuthStore.getState().logout();
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

function unwrap<T>(p: Promise<AxiosResponse<T>>): Promise<T> {
  return p.then((r) => r.data);
}

export const apiClient = {
  get: <T = any>(url: string, config = {}): Promise<T> => unwrap(client.get<T>(url, config)),
  post: <T = any>(url: string, data?: any, config = {}): Promise<T> =>
    unwrap(client.post<T>(url, data, config)),
  put: <T = any>(url: string, data?: any, config = {}): Promise<T> =>
    unwrap(client.put<T>(url, data, config)),
  patch: <T = any>(url: string, data?: any, config = {}): Promise<T> =>
    unwrap(client.patch<T>(url, data, config)),
  delete: <T = any>(url: string, config = {}): Promise<T> => unwrap(client.delete<T>(url, config)),
};

export function getApiError(err: any): string {
  return (
    err?.response?.data?.message ||
    err?.message ||
    'Something went wrong. Please try again.'
  );
}

export default client;
