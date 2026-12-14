import type { AppDatabaseState, Area, Employee, Position, Store } from '../types';

function formatCodeNameLabel(
  codeRaw?: string | null,
  nameRaw?: string | null,
  fallback = ''
): string {
  const code = (codeRaw || '').trim();
  const name = (nameRaw || '').trim();
  if (!code) return name || fallback;
  if (!name) return code;
  if (name.toUpperCase().startsWith(`${code.toUpperCase()} - `)) {
    return name;
  }
  return `${code} - ${name}`;
}

/**
 * Format area display label consistently as "KODE - Nama Area" (e.g. "PW - Pak Wawan"),
 * gracefully falling back to legacy rows that do not yet have a separate `code` column.
 */
export function formatAreaLabel(
  area?: Pick<Area, 'code' | 'name'> | null,
  fallback = ''
): string {
  if (!area) return fallback;
  return formatCodeNameLabel(area.code, area.name, fallback);
}

/**
 * Format store display label consistently as "KODE - Nama Toko" (e.g. "DPK - Donatello Depok"),
 * gracefully falling back to legacy rows that do not yet have a separate `code` column.
 */
export function formatStoreLabel(
  store?: Pick<Store, 'code' | 'name'> | null,
  fallback = ''
): string {
  if (!store) return fallback;
  return formatCodeNameLabel(store.code, store.name, fallback);
}

/**
 * Format position display label consistently as "KODE - Nama Posisi" (e.g. "SA - Sales Associate"),
 * gracefully falling back to legacy rows that do not yet have a separate `code` column.
 */
export function formatPositionLabel(
  position?: Pick<Position, 'code' | 'name'> | null,
  fallback = ''
): string {
  if (!position) return fallback;
  return formatCodeNameLabel(position.code, position.name, fallback);
}

/**
 * Extract only the concise position code (e.g. "SA" from "SA - Sales Associate"),
 * falling back to the position name when no code is present.
 */
export function formatPositionCode(
  position?: Pick<Position, 'code' | 'name'> | null,
  fallback = ''
): string {
  if (!position) return fallback;
  const code = (position.code || '').trim();
  if (code) return code;
  const name = (position.name || '').trim();
  if (!name) return fallback;
  const sepIdx = name.indexOf(' - ');
  if (sepIdx > 0) {
    return name.slice(0, sepIdx).trim();
  }
  return name;
}

/**
 * Derive descriptive employment label (e.g. status "Training" + position "Gudang" -> "Training Gudang").
 */
export function formatEmployeeStatusWithPosition(
  employmentStatus: string,
  positionName?: string
): string {
  const st = (employmentStatus || '').trim();
  const pos = (positionName || '').trim();
  if (!pos) return st;
  const lower = st.toLowerCase();
  if (lower === 'training' || lower === 'magang' || lower === 'plt') {
    return `${st} ${pos}`;
  }
  return st;
}

/**
 * Check whether an official Karyawan employee currently holds an active parallel Magang or PLT assignment.
 */
export function hasActiveParallelRole(
  emp?: Pick<Employee, 'employment_status' | 'parallel_role_type' | 'parallel_position_id'> | null
): boolean {
  if (!emp) return false;
  return (
    (emp.employment_status || '').trim().toLowerCase() === 'karyawan' &&
    (emp.parallel_role_type === 'Magang' || emp.parallel_role_type === 'PLT') &&
    Boolean((emp.parallel_position_id || '').trim())
  );
}

/**
 * Concise parallel assignment label, e.g. "Sedang Magang: KSR - Kasir" or "Sedang PLT: SPV - Supervisor".
 */
export function formatEmployeeParallelSummary(
  emp: Pick<Employee, 'employment_status' | 'parallel_role_type' | 'parallel_position_id'>,
  positions: Position[]
): string {
  if (!hasActiveParallelRole(emp)) return '';
  const pos = positions.find((p) => p.id === emp.parallel_position_id);
  const posLabel = pos ? formatPositionLabel(pos) : emp.parallel_position_id || '';
  return `Sedang ${emp.parallel_role_type}: ${posLabel}`;
}

/**
 * Return dynamic employment status options strictly from database configuration.
 */
export function getEmploymentStatusOptions(
  db?: Pick<AppDatabaseState, 'employment_statuses'> | null
): string[] {
  return (db?.employment_statuses || [])
    .map((s) => s.name.trim())
    .filter(Boolean);
}
