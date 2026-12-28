import {
  AppDatabaseState,
  Employee,
  LocationType,
  ScheduledAssessment,
  Store,
} from '../types';
import { getEmployeeEffectiveAssessmentStoreId } from './scoringEngine';
import { hasActiveParallelRole } from './formatters';

/**
 * Resolve all mass-assessor placement store IDs stored on a schedule,
 * maintaining full backward compatibility with legacy single `mass_assessor_store_id`.
 */
export function getScheduleMassStoreIds(
  schedule: Pick<
    ScheduledAssessment,
    'mass_assessor_store_id' | 'mass_assessor_store_ids'
  >
): string[] {
  const multi = Array.isArray(schedule.mass_assessor_store_ids)
    ? schedule.mass_assessor_store_ids.filter(Boolean)
    : [];
  if (multi.length > 0) {
    return Array.from(new Set(multi));
  }
  const single = (schedule.mass_assessor_store_id || '').trim();
  return single ? [single] : [];
}

/**
 * Return the effective location type ID for a store, falling back gracefully
 * when `location_type_id` is empty.
 */
export function getStoreLocationTypeId(store?: Store): string {
  return (store?.location_type_id || '').trim();
}

/**
 * Return the effective location type ID for an employee (explicit or inferred from store).
 */
export function getEmployeeLocationTypeId(
  emp: Employee,
  stores: Store[]
): string {
  const effStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
  const st = stores.find((s) => s.id === effStoreId);
  return (st?.location_type_id || emp.location_type_id || '').trim();
}

/**
 * Check whether an employee currently carries a "Refresh" role
 * (either primary employment_status or active parallel_role_type).
 */
export function isEmployeeRefresh(emp: Employee): boolean {
  const primaryLower = (emp.employment_status || '').trim().toLowerCase();
  if (primaryLower === 'refresh') return true;
  if (hasActiveParallelRole(emp)) {
    const parLower = (emp.parallel_role_type || '').trim().toLowerCase();
    if (parLower === 'refresh') return true;
  }
  return false;
}

/**
 * Determine default pre-selected assessor location types & stores for a target employee:
 * - AM/SR or any employee with `employee_handling_stores`: pre-select handled stores.
 * - Leader / store-based employees: pre-select their effective assessment store
 *   (`assessment_store_id` override if active, otherwise `store_id`).
 * - HC / central roles with no handling stores & no matching single store restriction
 *   (or detected as HC/Admin/SuperAdmin): pre-select all active stores & location types
 *   so the admin can easily narrow down (e.g. only TKO - TOKO -> 10 of 21 stores).
 */
export function computeDefaultMassAssessorScope(
  emp: Employee,
  db: AppDatabaseState,
  visibleStoreIds: string[] | null
): {
  locationTypeIds: string[];
  storeIds: string[];
  sourceHint: 'handling' | 'effective_store' | 'all';
} {
  const allowedStores = db.stores.filter(
    (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
  );
  const allowedStoreIdSet = new Set(allowedStores.map((st) => st.id));

  const deriveLocTypes = (ids: string[]) => {
    const set = new Set<string>();
    for (const stId of ids) {
      const st = allowedStores.find((s) => s.id === stId);
      const lt = getStoreLocationTypeId(st);
      if (lt) set.add(lt);
    }
    return Array.from(set);
  };

  // 1. Check employee_handling_stores (e.g. AM/SR handling specific stores)
  const handledIds = (db.employee_handling_stores || [])
    .filter((h) => h.employee_nip === emp.nip && allowedStoreIdSet.has(h.store_id))
    .map((h) => h.store_id);
  const uniqueHandled = Array.from(new Set(handledIds));
  if (uniqueHandled.length > 0) {
    return {
      locationTypeIds: deriveLocTypes(uniqueHandled),
      storeIds: uniqueHandled,
      sourceHint: 'handling',
    };
  }

  // 2. Detect HC / HQ / central roles (typically handle all stores unless narrowed)
  const posObj = db.positions.find((p) => p.id === emp.position_id);
  const posText = `${posObj?.code || ''} ${posObj?.name || ''}`.toLowerCase();
  const isCentralRole =
    emp.role === 'Admin' ||
    emp.role === 'SuperAdmin' ||
    /\bhc\b|human capital|\bhr\b|hrd/.test(posText);

  if (isCentralRole) {
    const allIds = allowedStores.map((s) => s.id);
    const allLtIds = Array.from(
      new Set(
        [
          ...(db.location_types || []).map((lt: LocationType) => lt.id),
          ...deriveLocTypes(allIds),
        ].filter(Boolean)
      )
    );
    return {
      locationTypeIds: allLtIds,
      storeIds: allIds,
      sourceHint: 'all',
    };
  }

  // 3. Default to employee's effective assessment store (respects active override)
  const effStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
  if (effStoreId && allowedStoreIdSet.has(effStoreId)) {
    return {
      locationTypeIds: deriveLocTypes([effStoreId]),
      storeIds: [effStoreId],
      sourceHint: 'effective_store',
    };
  }

  // Fallback: all allowed stores
  const fallbackIds = allowedStores.map((s) => s.id);
  return {
    locationTypeIds: deriveLocTypes(fallbackIds),
    storeIds: fallbackIds,
    sourceHint: 'all',
  };
}
