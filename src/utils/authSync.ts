import { supabase } from '../lib/supabase';

export type SyncEmployeeAuthMode =
  | 'create'
  | 'update'
  | 'reset-default'
  | 'toggle-active';

export interface SyncEmployeeAuthPayload {
  nip: string;
  email: string;
  previousEmail?: string;
  authUserId?: string;
  name: string;
  birthDate?: string;
  password?: string;
  isActive: boolean;
  mode: SyncEmployeeAuthMode;
}

export interface SyncEmployeeAuthResult {
  ok: boolean;
  action?: string;
  authUserId?: string;
  isDefaultPassword?: boolean;
  passwordUpdatedAt?: string | null;
  warning?: string;
  error?: string;
}

export interface SyncAllAuthResult {
  ok: boolean;
  total?: number;
  created?: number;
  linked?: number;
  skipped?: number;
  failed?: number;
  sampleErrors?: string[];
  error?: string;
}

export function formatBirthDateToDefaultPassword(birthDate?: string): string {
  const clean = (birthDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return '';
  return clean.replace(/-/g, '');
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // let server reject unauthenticated requests
    }
  }
  return headers;
}

export async function syncEmployeeAuthAccount(
  payload: SyncEmployeeAuthPayload
): Promise<SyncEmployeeAuthResult> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/auth/sync-employee', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as SyncEmployeeAuthResult;
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || `Gagal sinkronisasi akun Auth (HTTP ${res.status}).`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Gagal menghubungi server sinkronisasi Auth.',
    };
  }
}

export async function syncAllEmployeeAuthAccounts(): Promise<SyncAllAuthResult> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/auth/sync-all-employees', {
      method: 'POST',
      headers,
    });
    const data = (await res.json().catch(() => ({}))) as SyncAllAuthResult;
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || `Gagal sinkronisasi massal Auth (HTTP ${res.status}).`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Gagal menghubungi server sinkronisasi Auth.',
    };
  }
}

export async function markOwnPasswordChanged(): Promise<{
  ok: boolean;
  passwordUpdatedAt?: string;
}> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/auth/mark-password-changed', {
      method: 'POST',
      headers,
    });
    if (!res.ok) return { ok: false };
    return (await res.json().catch(() => ({ ok: false }))) as {
      ok: boolean;
      passwordUpdatedAt?: string;
    };
  } catch {
    return { ok: false };
  }
}
