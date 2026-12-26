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
  processed?: number;
  nextOffset?: number;
  done?: boolean;
  partial?: boolean;
  created?: number;
  linked?: number;
  skipped?: number;
  connected?: number;
  failed?: number;
  sampleErrors?: string[];
  error?: string;
}

export interface SyncAllAuthProgress {
  processed: number;
  total: number;
  created: number;
  linked: number;
  skipped: number;
  connected: number;
  failed: number;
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
    const rawText = await res.text().catch(() => '');
    let data: Partial<SyncEmployeeAuthResult> = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText) as Partial<SyncEmployeeAuthResult>;
      } catch {
        data = {};
      }
    }
    if (!res.ok) {
      const textHint =
        !data.error && rawText && !rawText.trimStart().startsWith('<')
          ? ` — ${rawText.trim().slice(0, 140)}`
          : '';
      return {
        ok: false,
        error:
          data.error ||
          `Gagal sinkronisasi akun Auth (HTTP ${res.status})${textHint}.`,
      };
    }
    return { ...data, ok: Boolean(data.ok) };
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

export async function syncAllEmployeeAuthAccounts(options?: {
  onProgress?: (progress: SyncAllAuthProgress) => void;
  maxWrites?: number;
}): Promise<SyncAllAuthResult> {
  const maxWrites = Math.min(15, Math.max(1, options?.maxWrites ?? 8));
  const MAX_BATCH_CALLS = 200;

  let offset = 0;
  let total = 0;
  let created = 0;
  let linked = 0;
  let skipped = 0;
  let connected = 0;
  let failed = 0;
  const sampleErrors: string[] = [];

  try {
    const headers = await getBearerHeaders();

    for (let step = 0; step < MAX_BATCH_CALLS; step += 1) {
      const res = await fetch('/api/auth/sync-all-employees', {
        method: 'POST',
        headers,
        body: JSON.stringify({ offset, maxWrites }),
      });
      const rawText = await res.text().catch(() => '');
      let data: Partial<SyncAllAuthResult> = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as Partial<SyncAllAuthResult>;
        } catch {
          data = {};
        }
      }

      if (!res.ok || !data.ok) {
        const textHint =
          !data.error && rawText && !rawText.trimStart().startsWith('<')
            ? ` — ${rawText.trim().slice(0, 140)}`
            : '';
        return {
          ok: false,
          partial: offset > 0,
          processed: offset,
          total,
          created,
          linked,
          skipped,
          connected,
          failed,
          sampleErrors,
          error:
            data.error ||
            `Gagal sinkronisasi massal Auth (HTTP ${res.status})${textHint}.`,
        };
      }

      if (typeof data.total === 'number') total = data.total;
      created += data.created || 0;
      linked += data.linked || 0;
      skipped += data.skipped || 0;
      connected += data.connected || 0;
      failed += data.failed || 0;
      if (Array.isArray(data.sampleErrors)) {
        for (const msg of data.sampleErrors) {
          if (sampleErrors.length < 10) sampleErrors.push(msg);
        }
      }

      const nextOffset =
        typeof data.nextOffset === 'number' ? data.nextOffset : total;
      const done = Boolean(data.done) || nextOffset >= total;

      options?.onProgress?.({
        processed: Math.min(nextOffset, total || nextOffset),
        total,
        created,
        linked,
        skipped,
        connected,
        failed,
      });

      if (done) {
        return {
          ok: true,
          total,
          processed: total,
          nextOffset: total,
          done: true,
          created,
          linked,
          skipped,
          connected,
          failed,
          sampleErrors,
        };
      }

      if (nextOffset <= offset) {
        return {
          ok: false,
          partial: offset > 0,
          processed: offset,
          total,
          created,
          linked,
          skipped,
          connected,
          failed,
          sampleErrors,
          error: 'Progres sinkronisasi terhenti karena posisi batch tidak bertambah.',
        };
      }

      offset = nextOffset;
    }

    return {
      ok: false,
      partial: offset > 0,
      processed: offset,
      total,
      created,
      linked,
      skipped,
      connected,
      failed,
      sampleErrors,
      error: 'Batas maksimum batch tercapai. Klik ulang untuk melanjutkan sisa data.',
    };
  } catch (err) {
    return {
      ok: false,
      partial: offset > 0,
      processed: offset,
      total,
      created,
      linked,
      skipped,
      connected,
      failed,
      sampleErrors,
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
