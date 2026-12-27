import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SearchableSelect } from '../components/SearchableSelect';
import { createPortal } from 'react-dom';
import {
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Edit2,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Lock,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Store as StoreIcon,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import {
  formatBirthDateToDefaultPassword,
  syncAllEmployeeAuthAccounts,
  syncEmployeeAuthAccount,
} from '../utils/authSync';
import { newUuid } from '../utils/uuid';
import {
  formatAreaLabel,
  formatDivisionLabel,
  formatEmployeeStatusWithPosition,
  formatLocationTypeLabel,
  formatPositionCode,
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
  hasActiveParallelRole,
} from '../utils/formatters';
import {
  formatTrackDateDisplay,
  syncEmployeeTracksOnSave,
} from '../utils/employeeTracks';
import {
  getEmployeeEffectiveAssessmentStoreId,
  getLocalTodayIsoDate,
  getVisibleStoreIdsForUser,
  hasActiveAssessmentStoreOverride,
  isAssessmentStoreOverrideExpired,
} from '../utils/scoringEngine';
import { softDeleteMainEntity } from '../utils/trashVault';
import type { Employee, EmploymentStatus, ParallelRoleType, UserRole } from '../types';
import { EmployeeProfileTrackModal } from '../components/EmployeeProfileTrackModal';
import {
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  matchesMultiFilter,
  parseMultiFilter,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

type EmployeeColumnKey = 'nip' | 'name' | 'position' | 'store' | 'area';

const EMPLOYEE_HEADER_COLUMNS: {
  key: EmployeeColumnKey;
  label: string;
  thClassName: string;
}[] = [
  {
    key: 'nip',
    label: 'NIP',
    thClassName: 'min-w-[95px] px-4 py-3 font-semibold whitespace-nowrap',
  },
  {
    key: 'name',
    label: 'Nama',
    thClassName: 'min-w-[170px] px-4 py-3 font-semibold',
  },
  {
    key: 'position',
    label: 'Posisi',
    thClassName: 'min-w-[175px] px-4 py-3 font-semibold',
  },
  {
    key: 'store',
    label: 'Lokasi Penempatan',
    thClassName: 'min-w-[155px] px-4 py-3 font-semibold',
  },
  {
    key: 'area',
    label: 'Area',
    thClassName: 'min-w-[110px] px-4 py-3 font-semibold',
  },
];

function getEntityCodeOnly(
  entity?: { code?: string | null; name?: string | null } | null
): string {
  if (!entity) return '';
  const code = (entity.code || '').trim();
  if (code) return code;
  const name = (entity.name || '').trim();
  if (!name) return '';
  const sepIdx = name.indexOf(' - ');
  return sepIdx > 0 ? name.slice(0, sepIdx).trim() : name;
}

function getPositionNameOnly(
  position?: { code?: string | null; name?: string | null } | null
): string {
  if (!position) return '';
  const code = (position.code || '').trim();
  const name = (position.name || '').trim();
  if (!name) return code;
  if (code && name.toUpperCase().startsWith(`${code.toUpperCase()} - `)) {
    return name.slice(code.length + 3).trim();
  }
  if (!code) {
    const sepIdx = name.indexOf(' - ');
    if (sepIdx > 0) return name.slice(sepIdx + 3).trim();
  }
  return name;
}

export const EmployeesPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    refreshFromSupabase,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();

  const [empOpen, setEmpOpen] = useState(false);
  const [editingEmpNip, setEditingEmpNip] = useState<string | null>(null);
  const [editingOriginalStoreId, setEditingOriginalStoreId] = useState<string>('');
  const [empState, setEmpState] = useState<Employee>({
    nip: '',
    name: '',
    nickname: '',
    position_id: '',
    employment_status: '',
    internship_type: '',
    parallel_role_type: '',
    parallel_position_id: '',
    parallel_start_date: '',
    parallel_end_date: '',
    join_date: '2026-01-01',
    birth_date: '1998-01-01',
    location_type_id: '',
    division_id: '',
    store_id: '',
    area_id: '',
    phone: '',
    email: '',
    role: 'User',
    is_active: true,
    can_be_assessed: true,
    can_assess: true,
    assessment_store_id: '',
    assessment_store_until: '',
  });
  const [handlingStoreIds, setHandlingStoreIds] = useState<string[]>([]);
  const [trackEffectiveDate, setTrackEffectiveDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [autoSyncTrack, setAutoSyncTrack] = useState<boolean>(true);
  const [profileModalNip, setProfileModalNip] = useState<string | null>(null);

  // Auto pop-up modal for Handling Store selection (SuperUser max 1, Admin multi-select)
  const [handlingModalOpen, setHandlingModalOpen] = useState(false);
  const [handlingSearch, setHandlingSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [authPasswordInput, setAuthPasswordInput] = useState('');
  const [authPasswordTouched, setAuthPasswordTouched] = useState(false);
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [isSyncingBulkAuth, setIsSyncingBulkAuth] = useState(false);
  const [bulkSyncProgress, setBulkSyncProgress] = useState<{
    processed: number;
    total: number;
  } | null>(null);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  const [groupBy, setGroupBy] = useState<'' | 'store' | 'position' | 'division'>('store');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [mobileGroupOpen, setMobileGroupOpen] = useState(false);
  const [mobileGroupCoords, setMobileGroupCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    top: 0,
    left: 12,
    width: 256,
    maxHeight: 340,
  });
  const mobileGroupBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileGroupPopoverRef = useRef<HTMLDivElement | null>(null);
  const [actionMenu, setActionMenu] = useState<{
    emp: Employee;
    top: number;
    left: number;
  } | null>(null);
  const actionMenuPopoverRef = useRef<HTMLDivElement | null>(null);

  const [columnSort, setColumnSort] = useState<{
    key: EmployeeColumnKey;
    dir: 'asc' | 'desc';
  } | null>(null);

  useEffect(() => {
    if (!actionMenu) return;
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        actionMenuPopoverRef.current?.contains(target) ||
        target.closest('[data-emp-action-trigger]')
      ) {
        return;
      }
      setActionMenu(null);
    };
    const handleClose = () => setActionMenu(null);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActionMenu(null);
    };
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [actionMenu]);

  useEffect(() => {
    if (!mobileGroupOpen) return;
    const updatePos = () => {
      if (!mobileGroupBtnRef.current) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;
      const width = Math.min(280, vw - margin * 2);
      const rect = mobileGroupBtnRef.current.getBoundingClientRect();
      const spaceBelow = vh - rect.bottom - margin;
      const maxHeight = Math.max(200, Math.min(360, spaceBelow));
      const top =
        spaceBelow >= 200
          ? rect.bottom + 8
          : Math.max(margin, vh - Math.min(320, vh - margin * 2) - margin);
      setMobileGroupCoords({
        top,
        left: Math.max(margin, Math.min(rect.left, vw - width - margin)),
        width,
        maxHeight,
      });
    };
    updatePos();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        mobileGroupBtnRef.current?.contains(target) ||
        mobileGroupPopoverRef.current?.contains(target) ||
        target.closest('[data-custom-select-portal]')
      ) {
        return;
      }
      setMobileGroupOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.querySelector('[data-custom-select-portal]')) return;
        setMobileGroupOpen(false);
      }
    };
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [mobileGroupOpen]);

  const visibleStoreIds = useMemo(
    () => (currentUser ? getVisibleStoreIdsForUser(currentUser, db) : null),
    [currentUser, db]
  );

  const scopedStores = useMemo(
    () =>
      db.stores.filter((s) => !visibleStoreIds || visibleStoreIds.includes(s.id)),
    [db.stores, visibleStoreIds]
  );

  const scopedAreas = useMemo(() => {
    if (!visibleStoreIds) return db.areas;
    const allowedAreaIds = new Set(
      scopedStores.map((s) => (s.area_id || '').trim()).filter(Boolean)
    );
    return db.areas.filter((a) => allowedAreaIds.has(a.id));
  }, [db.areas, scopedStores, visibleStoreIds]);

  const scopedEmployees = useMemo(() => {
    if (!currentUser) return [];
    if (!visibleStoreIds) return db.employees;
    return db.employees.filter(
      (emp) =>
        visibleStoreIds.includes(emp.store_id) ||
        (hasActiveAssessmentStoreOverride(emp) &&
          visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(emp)))
    );
  }, [currentUser, db.employees, visibleStoreIds]);

  const employmentStatusOptions = getEmploymentStatusOptions(db);

  const locationTypes = db.location_types || [];
  const divisions = db.divisions || [];

  const employeeFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'is_active',
        label: 'Status Aktif',
        multi: false,
        options: [
          { value: 'active', label: 'Aktif' },
          { value: 'inactive', label: 'Non-Aktif' },
        ],
      },
      {
        key: 'assessment_eligibility',
        label: 'Izin Penilaian',
        multi: true,
        options: [
          { value: 'both', label: 'Bisa Dinilai & Menilai' },
          { value: 'assessable_only', label: 'Hanya Bisa Dinilai' },
          { value: 'assessor_only', label: 'Hanya Bisa Menilai' },
          { value: 'none', label: 'Tidak Dinilai & Tidak Menilai' },
        ],
      },
      {
        key: 'assessment_store_status',
        label: 'Lokasi Penilaian',
        multi: true,
        options: [
          { value: 'override_active', label: 'Pengalihan Lokasi Aktif' },
          { value: 'override_expired', label: 'Pengalihan Berakhir' },
          { value: 'default', label: 'Default Penempatan' },
        ],
      },
      {
        key: 'location_type_id',
        label: 'Jenis Lokasi',
        multi: true,
        options: [
          ...locationTypes.map((lt) => ({
            value: lt.id,
            label: formatLocationTypeLabel(lt),
          })),
          { value: '__unset__', label: 'Belum diset' },
        ],
      },
      {
        key: 'division_id',
        label: 'Divisi',
        multi: true,
        dependsOn: ['location_type_id'],
        options: [
          ...divisions.map((d) => ({
            value: d.id,
            label: formatDivisionLabel(d),
          })),
          { value: '__unset__', label: 'Belum diset' },
        ],
        getOptions: (draft) => {
          const selLocTypes = parseMultiFilter(draft.location_type_id);
          const filtered =
            selLocTypes.length === 0
              ? divisions
              : divisions.filter((d) => {
                  const ltId = (d.location_type_id || '').trim();
                  return ltId
                    ? selLocTypes.includes(ltId)
                    : selLocTypes.includes('__unset__');
                });
          return [
            ...filtered.map((d) => ({
              value: d.id,
              label: formatDivisionLabel(d),
            })),
            ...(selLocTypes.length === 0 || selLocTypes.includes('__unset__')
              ? [{ value: '__unset__', label: 'Belum diset' }]
              : []),
          ];
        },
      },
      {
        key: 'area_id',
        label: 'Area',
        multi: true,
        options: [
          ...scopedAreas.map((a) => ({
            value: a.id,
            label: formatAreaLabel(a),
          })),
          { value: '__unset__', label: 'Tanpa Area' },
        ],
      },
      {
        key: 'store_id',
        label: 'Lokasi Penempatan',
        multi: true,
        dependsOn: ['area_id', 'location_type_id'],
        options: scopedStores.map((s) => ({
          value: s.id,
          label: formatStoreLabel(s),
        })),
        getOptions: (draft) => {
          const selAreas = parseMultiFilter(draft.area_id);
          const selLocTypes = parseMultiFilter(draft.location_type_id);
          return scopedStores
            .filter((s) => {
              if (selAreas.length > 0) {
                const arId = (s.area_id || '').trim();
                const matchArea = arId
                  ? selAreas.includes(arId)
                  : selAreas.includes('__unset__');
                if (!matchArea) return false;
              }
              if (selLocTypes.length > 0) {
                const ltId = (s.location_type_id || '').trim();
                const matchLt = ltId
                  ? selLocTypes.includes(ltId)
                  : selLocTypes.includes('__unset__');
                if (!matchLt) return false;
              }
              return true;
            })
            .map((s) => ({
              value: s.id,
              label: formatStoreLabel(s),
            }));
        },
      },
      {
        key: 'position_id',
        label: 'Posisi',
        multi: true,
        dependsOn: ['division_id', 'location_type_id'],
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
        getOptions: (draft) => {
          const selDivs = parseMultiFilter(draft.division_id);
          const selLocTypes = parseMultiFilter(draft.location_type_id);
          return db.positions
            .filter((p) => {
              const pDivId = (p.division_id || '').trim();
              if (selDivs.length > 0) {
                const matchDiv = pDivId
                  ? selDivs.includes(pDivId)
                  : selDivs.includes('__unset__');
                if (!matchDiv) return false;
              } else if (selLocTypes.length > 0) {
                const divObj = divisions.find((d) => d.id === pDivId);
                const ltId = (divObj?.location_type_id || '').trim();
                const matchLt = ltId
                  ? selLocTypes.includes(ltId)
                  : selLocTypes.includes('__unset__');
                if (!matchLt) return false;
              }
              return true;
            })
            .map((p) => ({
              value: p.id,
              label: formatPositionLabel(p),
            }));
        },
      },
    ],
    [locationTypes, divisions, scopedAreas, scopedStores, db.positions]
  );

  const employeeFilterFn = useCallback(
    (emp: Employee, searchLower: string, filters: Record<string, string>) => {
      if (filters.is_active === 'active' && !emp.is_active) return false;
      if (filters.is_active === 'inactive' && emp.is_active) return false;

      const eligVals = parseMultiFilter(filters.assessment_eligibility);
      if (eligVals.length > 0) {
        const canBeAssessed = emp.can_be_assessed !== false;
        const canAssess = emp.can_assess !== false;
        const empElig =
          canBeAssessed && canAssess
            ? 'both'
            : canBeAssessed
              ? 'assessable_only'
              : canAssess
                ? 'assessor_only'
                : 'none';
        if (!eligVals.includes(empElig)) return false;
      }

      const ovVals = parseMultiFilter(filters.assessment_store_status);
      if (ovVals.length > 0) {
        const hasActiveOverride = hasActiveAssessmentStoreOverride(emp);
        const isExpiredOverride = isAssessmentStoreOverrideExpired(emp);
        const empOv = hasActiveOverride
          ? 'override_active'
          : isExpiredOverride
            ? 'override_expired'
            : 'default';
        if (!ovVals.includes(empOv)) return false;
      }

      const storeObj = db.stores.find((s) => s.id === emp.store_id);
      const posObj = db.positions.find((p) => p.id === emp.position_id);
      const resolvedLocationTypeId =
        (emp.location_type_id || '').trim() || (storeObj?.location_type_id || '').trim();
      const resolvedDivisionId =
        (emp.division_id || '').trim() || (posObj?.division_id || '').trim();

      if (
        !matchesMultiFilter(
          filters.location_type_id,
          resolvedLocationTypeId || '__unset__'
        )
      ) {
        return false;
      }
      if (
        !matchesMultiFilter(filters.division_id, resolvedDivisionId || '__unset__')
      ) {
        return false;
      }
      const resolvedAreaId = storeObj
        ? (storeObj.area_id || '').trim()
        : (emp.area_id || '').trim();
      if (!matchesMultiFilter(filters.area_id, resolvedAreaId || '__unset__')) {
        return false;
      }

      const storeVals = parseMultiFilter(filters.store_id);
      if (storeVals.length > 0) {
        const effectiveAssessmentStoreId = getEmployeeEffectiveAssessmentStoreId(emp);
        if (
          !storeVals.includes(emp.store_id) &&
          !storeVals.includes(effectiveAssessmentStoreId)
        ) {
          return false;
        }
      }

      const posVals = parseMultiFilter(filters.position_id);
      if (posVals.length > 0) {
        const matchesOfficial = posVals.includes(emp.position_id);
        const matchesParallel =
          hasActiveParallelRole(emp) &&
          posVals.includes(emp.parallel_position_id || '');
        if (!matchesOfficial && !matchesParallel) return false;
      }

      if (!searchLower) return true;
      const pos = posObj;
      const parallelPos = hasActiveParallelRole(emp)
        ? db.positions.find((p) => p.id === emp.parallel_position_id)
        : undefined;
      const store = storeObj;
      const overrideStore = hasActiveAssessmentStoreOverride(emp)
        ? db.stores.find((s) => s.id === emp.assessment_store_id)
        : undefined;
      const area = resolvedAreaId
        ? db.areas.find((a) => a.id === resolvedAreaId)
        : undefined;
      const locType = locationTypes.find((lt) => lt.id === resolvedLocationTypeId);
      const divObj = divisions.find((d) => d.id === resolvedDivisionId);
      return (
        emp.name.toLowerCase().includes(searchLower) ||
        (emp.nickname || '').toLowerCase().includes(searchLower) ||
        emp.nip.toLowerCase().includes(searchLower) ||
        emp.email.toLowerCase().includes(searchLower) ||
        (emp.phone || '').toLowerCase().includes(searchLower) ||
        (pos ? formatPositionLabel(pos) : '').toLowerCase().includes(searchLower) ||
        (divObj ? formatDivisionLabel(divObj) : '').toLowerCase().includes(searchLower) ||
        (locType ? formatLocationTypeLabel(locType) : '').toLowerCase().includes(searchLower) ||
        (parallelPos
          ? `${emp.parallel_role_type} ${formatPositionLabel(parallelPos)}`
          : ''
        )
          .toLowerCase()
          .includes(searchLower) ||
        (store ? formatStoreLabel(store) : '').toLowerCase().includes(searchLower) ||
        (overrideStore ? formatStoreLabel(overrideStore) : '')
          .toLowerCase()
          .includes(searchLower) ||
        (area ? formatAreaLabel(area) : 'Tanpa Area').toLowerCase().includes(searchLower)
      );
    },
    [db.positions, db.stores, db.areas, locationTypes, divisions]
  );

  const getEmployeeGroupLabel = useCallback(
    (emp: Employee): string => {
      if (groupBy === 'store') {
        const st = db.stores.find((s) => s.id === emp.store_id);
        return st ? formatStoreLabel(st) : emp.store_id || 'Tanpa Lokasi';
      }
      if (groupBy === 'position') {
        const pos = db.positions.find((p) => p.id === emp.position_id);
        return pos ? formatPositionLabel(pos) : emp.position_id || 'Tanpa Jabatan';
      }
      if (groupBy === 'division') {
        const pos = db.positions.find((p) => p.id === emp.position_id);
        const divId = (emp.division_id || '').trim() || (pos?.division_id || '').trim();
        const divObj = divisions.find((d) => d.id === divId);
        return divObj ? formatDivisionLabel(divObj) : 'Tanpa Divisi';
      }
      return '';
    },
    [groupBy, db.stores, db.positions, divisions]
  );

  const getColumnSortText = useCallback(
    (emp: Employee, key: EmployeeColumnKey): string => {
      if (key === 'nip') return emp.nip || '';
      if (key === 'name') return emp.name || '';
      if (key === 'position') {
        const pos = db.positions.find((p) => p.id === emp.position_id);
        return pos ? getPositionNameOnly(pos) : emp.position_id || '';
      }
      if (key === 'store') {
        const st = db.stores.find((s) => s.id === emp.store_id);
        return st ? formatStoreLabel(st) : emp.store_id || '';
      }
      const st = db.stores.find((s) => s.id === emp.store_id);
      const areaId = st ? (st.area_id || '').trim() : (emp.area_id || '').trim();
      const ar = areaId ? db.areas.find((a) => a.id === areaId) : undefined;
      return ar ? getEntityCodeOnly(ar) : 'Tanpa Area';
    },
    [db.positions, db.stores, db.areas]
  );

  const sortedScopedEmployees = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...scopedEmployees].sort((a, b) => {
      if (groupBy) {
        if (columnSort?.key === 'area' && groupBy === 'store') {
          const areaCmp = getColumnSortText(a, 'area').localeCompare(
            getColumnSortText(b, 'area'),
            'id',
            { sensitivity: 'base' }
          );
          if (areaCmp !== 0) return areaCmp * (columnSort.dir === 'asc' ? 1 : -1);
        }
        const ga = getEmployeeGroupLabel(a);
        const gb = getEmployeeGroupLabel(b);
        const gDir =
          (columnSort?.key === 'store' && groupBy === 'store') ||
          (columnSort?.key === 'position' && groupBy === 'position')
            ? columnSort.dir === 'asc'
              ? 1
              : -1
            : dir;
        const gCmp = ga.localeCompare(gb, 'id', { sensitivity: 'base' });
        if (gCmp !== 0) return gCmp * gDir;
      }
      if (columnSort) {
        const cDir = columnSort.dir === 'asc' ? 1 : -1;
        const va = getColumnSortText(a, columnSort.key);
        const vb = getColumnSortText(b, columnSort.key);
        const cmp = va.localeCompare(vb, 'id', {
          numeric: columnSort.key === 'nip',
          sensitivity: 'base',
        });
        if (cmp !== 0) return cmp * cDir;
      }
      return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }) * dir;
    });
  }, [scopedEmployees, groupBy, sortDir, columnSort, getEmployeeGroupLabel, getColumnSortText]);

  const employeesTable = useTableState(sortedScopedEmployees, {
    filterFn: employeeFilterFn,
  });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'employees') return;
    if (pendingNavTarget.searchQuery) {
      employeesTable.setSearch(pendingNavTarget.searchQuery);
    }
    if (pendingNavTarget.entityId) {
      const exists = scopedEmployees.some((e) => e.nip === pendingNavTarget.entityId);
      if (exists) {
        setProfileModalNip(pendingNavTarget.entityId);
      }
    }
    clearPendingNavTarget(pendingNavTarget.nonce);
  }, [pendingNavTarget, clearPendingNavTarget, scopedEmployees, employeesTable.setSearch]);

  if (!currentUser) return null;

  const selectableRoles: { value: UserRole; label: string }[] =
    currentUser.role === 'SuperAdmin'
      ? [
          { value: 'User', label: 'User' },
          { value: 'SuperUser', label: 'SuperUser (Maks. 1 Toko)' },
          { value: 'Admin', label: 'Admin (Multi-Toko)' },
          { value: 'SuperAdmin', label: 'SuperAdmin' },
        ]
      : currentUser.role === 'Admin'
        ? [
            { value: 'User', label: 'User' },
            { value: 'SuperUser', label: 'SuperUser (Maks. 1 Toko)' },
            { value: 'Admin', label: 'Admin (Multi-Toko)' },
          ]
        : [
            { value: 'User', label: 'User' },
            { value: 'SuperUser', label: 'SuperUser (Maks. 1 Toko)' },
          ];

  // Stores selectable in employee form & handling modal
  // Note: Store placement allows transfer across any active store (or scoped for SuperUser/Admin);
  // allow Admin/SuperUser to transfer out or pick from scoped/all stores cleanly.
  const placementStores =
    currentUser.role === 'SuperAdmin' ? db.stores : scopedStores;
  const handlingSelectableStores =
    currentUser.role === 'SuperAdmin' ? db.stores : scopedStores;

  const openEmpCreate = () => {
    const firstLocType = locationTypes[0];
    const matchingStores = firstLocType
      ? placementStores.filter((s) => s.location_type_id === firstLocType.id)
      : placementStores;
    const firstStore = matchingStores[0];
    const matchingDivisions = firstLocType
      ? divisions.filter((d) => d.location_type_id === firstLocType.id)
      : [];
    const firstDiv = matchingDivisions[0];
    const matchingPositions = firstDiv
      ? db.positions.filter((p) => p.division_id === firstDiv.id)
      : firstLocType
        ? []
        : db.positions;
    const firstPos = matchingPositions[0];
    const today = getLocalTodayIsoDate();
    setEditingEmpNip(null);
    setEditingOriginalStoreId('');
    setEmpState({
      nip: '',
      name: '',
      nickname: '',
      location_type_id: firstLocType?.id || '',
      division_id: firstDiv?.id || '',
      position_id: firstPos?.id || '',
      employment_status: employmentStatusOptions[0] || '',
      internship_type: '',
      parallel_role_type: '',
      parallel_position_id: '',
      parallel_start_date: '',
      parallel_end_date: '',
      join_date: today,
      birth_date: '1998-05-17',
      store_id: firstStore?.id || '',
      area_id: firstStore?.area_id || '',
      phone: '',
      email: '',
      role: 'User',
      is_active: true,
      can_be_assessed: true,
      can_assess: true,
      assessment_store_id: '',
      assessment_store_until: '',
    });
    setHandlingStoreIds([]);
    setAuthPasswordInput(formatBirthDateToDefaultPassword('1998-05-17'));
    setAuthPasswordTouched(false);
    setShowAuthPassword(false);
    setTrackEffectiveDate(today);
    setAutoSyncTrack(true);
    setEmpOpen(true);
  };

  const openEmpEdit = (emp: Employee) => {
    const storeObj = db.stores.find((s) => s.id === emp.store_id);
    const posObj = db.positions.find((p) => p.id === emp.position_id);
    const resolvedLocationTypeId =
      (emp.location_type_id || '').trim() || (storeObj?.location_type_id || '').trim();
    const resolvedDivisionId =
      (emp.division_id || '').trim() || (posObj?.division_id || '').trim();
    const resolvedAreaId = storeObj
      ? (storeObj.area_id || '').trim()
      : (emp.area_id || '').trim();
    setEditingEmpNip(emp.nip);
    setEditingOriginalStoreId(emp.store_id || '');
    setEmpState({
      ...structuredClone(emp),
      nickname: emp.nickname || '',
      location_type_id: resolvedLocationTypeId,
      division_id: resolvedDivisionId,
      area_id: resolvedAreaId,
      parallel_role_type: emp.parallel_role_type || '',
      parallel_position_id: emp.parallel_position_id || '',
      parallel_start_date: emp.parallel_start_date || '',
      parallel_end_date: emp.parallel_end_date || '',
      can_be_assessed: emp.can_be_assessed !== false,
      can_assess: emp.can_assess !== false,
      assessment_store_id: emp.assessment_store_id || '',
      assessment_store_until: emp.assessment_store_until || '',
    });
    setAuthPasswordInput('');
    setAuthPasswordTouched(false);
    setShowAuthPassword(false);
    setHandlingStoreIds(
      db.employee_handling_stores
        .filter((h) => h.employee_nip === emp.nip)
        .map((h) => h.store_id)
    );
    setTrackEffectiveDate(getLocalTodayIsoDate());
    setAutoSyncTrack(true);
    setEmpOpen(true);
  };

  const handleRoleChange = (nextRole: UserRole) => {
    setEmpState((prev) => ({ ...prev, role: nextRole }));

    if (nextRole === 'SuperUser') {
      setHandlingStoreIds((prev) => {
        if (prev.length > 1) return [prev[0]];
        if (prev.length === 0 && empState.store_id) return [empState.store_id];
        return prev;
      });
      setHandlingSearch('');
      setHandlingModalOpen(true);
    } else if (nextRole === 'Admin') {
      setHandlingStoreIds((prev) =>
        prev.length === 0 && empState.store_id ? [empState.store_id] : prev
      );
      setHandlingSearch('');
      setHandlingModalOpen(true);
    } else {
      setHandlingStoreIds([]);
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empState.nip.trim() || !empState.name.trim() || !empState.email.trim()) {
      showToast('Validasi', 'NIP, Nama, dan Email wajib diisi.', 'error');
      return;
    }
    const cleanPasswordInput = authPasswordInput.trim();
    if (cleanPasswordInput && cleanPasswordInput.length < 6) {
      showToast('Validasi', 'Password akun minimal 6 karakter.', 'error');
      return;
    }
    if (!empState.employment_status.trim()) {
      showToast(
        'Validasi',
        'Status Karyawan wajib dipilih (tambahkan dulu di Konfigurasi -> Status Karyawan).',
        'error'
      );
      return;
    }
    if (!editingEmpNip) {
      if (!empState.location_type_id) {
        showToast(
          'Validasi',
          'Jenis Penempatan (Jenis Lokasi) wajib dipilih untuk karyawan baru.',
          'error'
        );
        return;
      }
      if (!empState.store_id) {
        showToast(
          'Validasi',
          'Lokasi Penempatan wajib dipilih untuk karyawan baru.',
          'error'
        );
        return;
      }
      if (!empState.division_id) {
        showToast(
          'Validasi',
          'Divisi wajib dipilih untuk karyawan baru.',
          'error'
        );
        return;
      }
      if (!empState.position_id) {
        showToast(
          'Validasi',
          'Posisi / Jabatan wajib dipilih untuk karyawan baru.',
          'error'
        );
        return;
      }
    }
    if (empState.role === 'SuperUser') {
      if (handlingStoreIds.length === 0) {
        showToast(
          'Pilih Toko Handling',
          'Role SuperUser wajib memiliki 1 Toko Handling.',
          'warning'
        );
        setHandlingModalOpen(true);
        return;
      }
      if (handlingStoreIds.length > 1) {
        showToast(
          'Batas Handling SuperUser',
          'Role SuperUser maksimal hanya dapat menangani 1 Toko.',
          'error'
        );
        return;
      }
    }
    if (empState.role === 'Admin' && handlingStoreIds.length === 0) {
      showToast(
        'Pilih Toko Handling',
        'Role Admin wajib memilih minimal 1 Toko Handling.',
        'warning'
      );
      setHandlingModalOpen(true);
      return;
    }

    const cleanNip = empState.nip.trim();
    if (!editingEmpNip && db.employees.some((em) => em.nip === cleanNip)) {
      showToast(
        'NIP Duplikat',
        `Karyawan dengan NIP ${cleanNip} sudah terdaftar.`,
        'error'
      );
      return;
    }

    const isKaryawanStatus =
      empState.employment_status.trim().toLowerCase() === 'karyawan';
    const hasParallel =
      isKaryawanStatus &&
      (empState.parallel_role_type === 'Magang' ||
        empState.parallel_role_type === 'Refresh' ||
        empState.parallel_role_type === 'PLT');

    if (hasParallel && !empState.parallel_position_id) {
      showToast(
        'Validasi',
        `Posisi ${empState.parallel_role_type} paralel wajib dipilih.`,
        'error'
      );
      return;
    }
    if (hasParallel && !empState.parallel_start_date) {
      showToast(
        'Validasi',
        `Tanggal mulai ${empState.parallel_role_type} paralel wajib diisi.`,
        'error'
      );
      return;
    }
    if (
      hasParallel &&
      empState.parallel_end_date &&
      empState.parallel_start_date &&
      empState.parallel_end_date < empState.parallel_start_date
    ) {
      showToast(
        'Validasi',
        'Tanggal selesai penugasan paralel tidak boleh lebih awal dari tanggal mulai.',
        'error'
      );
      return;
    }

    const cleanAssessmentStoreId =
      (empState.assessment_store_id || '').trim() &&
      (empState.assessment_store_id || '').trim() !== empState.store_id
        ? (empState.assessment_store_id || '').trim()
        : '';
    const cleanAssessmentStoreUntil = cleanAssessmentStoreId
      ? (empState.assessment_store_until || '').trim().slice(0, 10)
      : '';

    const selectedPlacementStore = db.stores.find((s) => s.id === empState.store_id);
    const syncedAreaId = selectedPlacementStore
      ? (selectedPlacementStore.area_id || '').trim()
      : (empState.area_id || '').trim();

    const cleanEmp: Employee = {
      ...empState,
      nip: cleanNip,
      name: empState.name.trim(),
      nickname: (empState.nickname || '').trim(),
      email: empState.email.trim(),
      phone: empState.phone.trim(),
      location_type_id: (empState.location_type_id || '').trim(),
      division_id: (empState.division_id || '').trim(),
      area_id: syncedAreaId,
      parallel_role_type: hasParallel ? empState.parallel_role_type : '',
      parallel_position_id: hasParallel ? empState.parallel_position_id || '' : '',
      parallel_start_date: hasParallel ? empState.parallel_start_date || '' : '',
      parallel_end_date: hasParallel ? empState.parallel_end_date || '' : '',
      can_be_assessed: empState.can_be_assessed !== false,
      can_assess: empState.can_assess !== false,
      assessment_store_id: cleanAssessmentStoreId,
      assessment_store_until: cleanAssessmentStoreUntil,
    };

    const existingEmp = editingEmpNip
      ? db.employees.find((em) => em.nip === editingEmpNip)
      : undefined;
    const isStoreTransfer =
      Boolean(existingEmp) && existingEmp!.store_id !== cleanEmp.store_id;

    mutateDb((prev) => {
      const nextEmployees = editingEmpNip
        ? prev.employees.map((em) => (em.nip === editingEmpNip ? cleanEmp : em))
        : [...prev.employees, cleanEmp];

      const existingHandlingForEmp = prev.employee_handling_stores.filter(
        (h) => h.employee_nip === cleanEmp.nip
      );
      const existingIdByStoreId = new Map<string, string>();
      for (const h of existingHandlingForEmp) {
        if (!existingIdByStoreId.has(h.store_id)) {
          existingIdByStoreId.set(h.store_id, h.id);
        }
      }
      const filteredHandling = prev.employee_handling_stores.filter(
        (h) => h.employee_nip !== cleanEmp.nip
      );
      const effectiveHandling =
        cleanEmp.role === 'SuperUser' || cleanEmp.role === 'Admin'
          ? Array.from(new Set(handlingStoreIds.map((s) => s.trim()).filter(Boolean)))
          : [];
      const newHandling = effectiveHandling.map((stId) => ({
        id: existingIdByStoreId.get(stId) || newUuid(),
        employee_nip: cleanEmp.nip,
        store_id: stId,
      }));

      const nextTracks =
        !existingEmp || autoSyncTrack
          ? syncEmployeeTracksOnSave(
              prev.employee_role_tracks || [],
              existingEmp,
              cleanEmp,
              trackEffectiveDate
            )
          : prev.employee_role_tracks || [];

      return {
        ...prev,
        employees: nextEmployees,
        employee_handling_stores: [...filteredHandling, ...newHandling],
        employee_role_tracks: nextTracks,
      };
    });

    setEmpOpen(false);
    if (isStoreTransfer) {
      const nextStore = db.stores.find((s) => s.id === cleanEmp.store_id);
      showToast(
        'Mutasi Toko Disimpan',
        `${cleanEmp.name} dipindahkan ke ${formatStoreLabel(nextStore, cleanEmp.store_id)}. Seluruh riwayat penilaian berdasarkan NIP tetap terbawa.`
      );
    } else {
      showToast(
        'Karyawan Disimpan',
        `Data ${cleanEmp.name} (NIP ${cleanEmp.nip}) tersimpan.`
      );
    }

    // Sinkronisasi otomatis akun Supabase Auth (tidak pernah mengubah birth_date / TTL)
    if (currentUser.role === 'SuperAdmin' || currentUser.role === 'Admin') {
      const defaultPw = formatBirthDateToDefaultPassword(cleanEmp.birth_date);
      const authRes = await syncEmployeeAuthAccount({
        nip: cleanEmp.nip,
        email: cleanEmp.email,
        previousEmail: existingEmp?.email,
        authUserId: existingEmp?.auth_user_id,
        name: cleanEmp.name,
        birthDate: cleanEmp.birth_date,
        password: cleanPasswordInput || (!existingEmp ? defaultPw : undefined),
        isActive: cleanEmp.is_active,
        mode: existingEmp ? 'update' : 'create',
      });

      if (authRes.ok) {
        mutateDb((prev) => ({
          ...prev,
          employees: prev.employees.map((em) =>
            em.nip === cleanEmp.nip
              ? {
                  ...em,
                  auth_user_id: authRes.authUserId || em.auth_user_id,
                  ...(authRes.isDefaultPassword !== undefined
                    ? { is_default_password: authRes.isDefaultPassword }
                    : {}),
                  ...(authRes.passwordUpdatedAt
                    ? { password_updated_at: authRes.passwordUpdatedAt }
                    : {}),
                }
              : em
          ),
        }));
        if (authRes.action === 'created') {
          showToast(
            'Akun Login Dibuat Otomatis',
            `${cleanEmp.name} langsung bisa login memakai NIP ${cleanEmp.nip} atau Email.`,
            'success'
          );
        } else if (authRes.action === 'password-updated') {
          showToast(
            'Password Akun Diperbarui',
            `Password Supabase Auth ${cleanEmp.name} berhasil diganti. Tanggal lahir (TTL) tetap tidak berubah.`,
            'success'
          );
        }
        if (authRes.warning) {
          showToast('Catatan Skema Database', authRes.warning, 'info');
        }
      } else if (authRes.error) {
        showToast(
          'Sinkronisasi Auth Belum Berhasil',
          `${authRes.error} Data karyawan tetap tersimpan.`,
          'error'
        );
      }
    }
  };

  const handleResetPasswordToTtl = async () => {
    if (!editingEmpNip || !empState.email.trim()) return;
    const defaultPw = formatBirthDateToDefaultPassword(empState.birth_date);
    if (!defaultPw) {
      showToast('Validasi', 'Tanggal lahir (TTL) belum valid.', 'error');
      return;
    }
    setIsResettingPassword(true);
    const res = await syncEmployeeAuthAccount({
      nip: empState.nip.trim(),
      email: empState.email.trim(),
      authUserId: empState.auth_user_id,
      name: empState.name.trim(),
      birthDate: empState.birth_date,
      isActive: empState.is_active,
      mode: 'reset-default',
    });
    setIsResettingPassword(false);

    if (!res.ok) {
      showToast(
        'Gagal Reset Password',
        res.error || 'Tidak dapat mereset password di Supabase Auth.',
        'error'
      );
      return;
    }

    setAuthPasswordInput('');
    setAuthPasswordTouched(false);
    setEmpState((prev) => ({
      ...prev,
      auth_user_id: res.authUserId || prev.auth_user_id,
      is_default_password: true,
      password_updated_at: res.passwordUpdatedAt || new Date().toISOString(),
    }));
    mutateDb((prev) => ({
      ...prev,
      employees: prev.employees.map((em) =>
        em.nip === editingEmpNip
          ? {
              ...em,
              auth_user_id: res.authUserId || em.auth_user_id,
              is_default_password: true,
              password_updated_at: res.passwordUpdatedAt || new Date().toISOString(),
            }
          : em
      ),
    }));
    showToast(
      'Password Direset ke TTL',
      `Password akun ${empState.name} dikembalikan ke format Tanggal Lahir (${defaultPw}). Data TTL tidak berubah.`
    );
  };

  const handleBulkSyncAuth = async () => {
    setIsSyncingBulkAuth(true);
    setBulkSyncProgress(null);
    const res = await syncAllEmployeeAuthAccounts({
      maxWrites: 8,
      onProgress: ({ processed, total }) => {
        setBulkSyncProgress({ processed, total });
      },
    });
    setIsSyncingBulkAuth(false);
    setBulkSyncProgress(null);

    if (!res.ok) {
      if (res.partial) {
        await refreshFromSupabase();
        const prog =
          res.total && res.total > 0
            ? ` (${res.processed || 0}/${res.total} diproses · ${res.created || 0} baru · ${res.linked || 0} diperbarui · ${res.connected || 0} terhubung)`
            : '';
        showToast(
          'Sinkronisasi Terhenti Sebagian',
          `${res.error || 'Koneksi terputus.'}${prog} Klik ulang tombol untuk melanjutkan sisa karyawan.`,
          'warning'
        );
        return;
      }
      showToast(
        'Sinkronisasi Massal Gagal',
        res.error || 'Pastikan SUPABASE_SERVICE_ROLE_KEY sudah aktif di Secrets server.',
        'error'
      );
      return;
    }
    await refreshFromSupabase();
    const summary = `Baru dibuat: ${res.created || 0} · Diperbarui: ${res.linked || 0} · Dilewati: ${res.skipped || 0} · Terhubung: ${res.connected || 0} · Gagal: ${res.failed || 0}`;
    showToast(
      'Sinkronisasi Akun Auth Selesai',
      res.sampleErrors && res.sampleErrors.length > 0
        ? `${summary} (${res.sampleErrors[0]})`
        : summary,
      (res.failed || 0) > 0 ? 'info' : 'success'
    );
  };

  const handleConfirmDeleteEmployee = () => {
    if (!deleteTarget) return;
    const targetNip = deleteTarget.nip;
    const targetName = deleteTarget.name;
    mutateDb((prev) => softDeleteMainEntity(prev, 'employee', targetNip, currentUser));
    showToast(
      'Dipindahkan ke Data Terhapus',
      `Data ${targetName} (NIP ${targetNip}) dipindah ke Data Terhapus dan dapat di-Restore oleh SuperAdmin.`,
      'info'
    );
  };

  const filteredHandlingModalStores = handlingSelectableStores.filter((st) => {
    const q = handlingSearch.trim().toLowerCase();
    if (!q) return true;
    const area = db.areas.find((a) => a.id === st.area_id);
    return (
      formatStoreLabel(st).toLowerCase().includes(q) ||
      (area ? formatAreaLabel(area).toLowerCase().includes(q) : false)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Karyawan"
        subtitle={
          currentUser.role === 'SuperAdmin'
            ? 'Kelola data master karyawan lintas area & toko, mutasi toko, status aktif, serta penugasan toko Handling.'
            : 'Kelola data karyawan, mutasi posisi/toko, status aktif, dan toko Handling dalam cakupan toko Anda.'
        }
        actions={
          <div className="flex items-center gap-2">
            {currentUser.role === 'SuperAdmin' && (
              <button
                type="button"
                onClick={() => void handleBulkSyncAuth()}
                disabled={isSyncingBulkAuth}
                aria-label={isSyncingBulkAuth ? 'Menyinkronkan Akun Auth' : 'Sinkronkan Akun Auth'}
                className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 sm:px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer transition-colors whitespace-nowrap"
                title="Buat otomatis akun Supabase Auth untuk karyawan aktif yang belum terdaftar (menggunakan TTL yyyymmdd tanpa menimpa password lama)"
              >
                <RefreshCw
                  className={`h-4 w-4 sm:h-3.5 sm:w-3.5 text-orange-600 dark:text-orange-400 ${
                    isSyncingBulkAuth ? 'animate-spin' : ''
                  }`}
                />
                <span className="hidden sm:inline tabular-nums">
                  {isSyncingBulkAuth
                    ? bulkSyncProgress && bulkSyncProgress.total > 0
                      ? `${bulkSyncProgress.processed} / ${bulkSyncProgress.total}...`
                      : 'Menyinkronkan...'
                    : 'Sinkronkan Akun Auth'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={openEmpCreate}
              aria-label="Tambah Karyawan"
              title="Tambah Karyawan"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-orange-600 sm:px-3.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Tambah Karyawan</span>
            </button>
          </div>
        }
      />

      {scopedEmployees.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="Belum Ada Data Karyawan"
          description="Tambahkan karyawan untuk mulai menjadwalkan penilaian dan menetapkan toko handling."
          actionLabel="Tambah Karyawan Pertama"
          onAction={openEmpCreate}
        />
      ) : (
        <Card className="@container overflow-hidden">
          <TableToolbar
            leftContent={
              <div className="flex items-center gap-2 whitespace-nowrap">
                <div
                  className={`inline-flex h-9 items-center rounded-lg border bg-white dark:bg-slate-800 transition-colors ${
                    groupBy
                      ? 'border-[#f09e0f] ring-1 ring-[#f09e0f]/20'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 focus-within:border-[#f09e0f] focus-within:ring-1 focus-within:ring-[#f09e0f]/20'
                  }`}
                >
                  <span className="flex h-full items-center border-r border-slate-200 dark:border-slate-700 px-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap select-none">
                    Kelompokkan berdasar
                  </span>
                  <SearchableSelect
                    ariaLabel="Kelompokkan berdasar"
                    value={groupBy}
                    onChange={(val) => {
                      setColumnSort(null);
                      setGroupBy(val as '' | 'store' | 'position' | 'division');
                    }}
                    options={[
                      { value: '', label: '-' },
                      { value: 'store', label: 'Lokasi' },
                      { value: 'position', label: 'Jabatan' },
                      { value: 'division', label: 'Divisi' },
                    ]}
                    searchable={false}
                    minPopoverWidth={140}
                    align="right"
                    buttonClassName="!h-full !w-auto min-w-[96px] !rounded-l-none !rounded-r-lg !border-0 !ring-0 !bg-transparent font-medium"
                  />
                </div>

                <SearchableSelect
                  ariaLabel="Urutan pengelompokan"
                  value={sortDir}
                  onChange={(val) => {
                    setColumnSort(null);
                    setSortDir(val as 'asc' | 'desc');
                  }}
                  options={[
                    { value: 'asc', label: 'Naik (A–Z)' },
                    { value: 'desc', label: 'Turun (Z–A)' },
                  ]}
                  searchable={false}
                  minPopoverWidth={140}
                  align="right"
                  buttonClassName="!w-auto min-w-[118px] font-medium"
                />
              </div>
            }
            mobileLeftAction={
              <>
                <button
                  ref={mobileGroupBtnRef}
                  type="button"
                  onClick={() => setMobileGroupOpen((o) => !o)}
                  aria-label="Kelompokkan & urutkan"
                  aria-expanded={mobileGroupOpen}
                  title="Kelompokkan & urutkan"
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                    mobileGroupOpen || groupBy
                      ? 'border-[#fde5a0] bg-[#fffbeb] text-[#ad540d] dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Layers className="h-4 w-4" />
                </button>
                {mobileGroupOpen &&
                  createPortal(
                    <div
                      ref={mobileGroupPopoverRef}
                      style={{
                        position: 'fixed',
                        top: `${mobileGroupCoords.top}px`,
                        left: `${mobileGroupCoords.left}px`,
                        width: `${mobileGroupCoords.width}px`,
                        maxHeight: `${mobileGroupCoords.maxHeight}px`,
                      }}
                      className="z-[60] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-2xl"
                      role="dialog"
                      aria-label="Kelompokkan & Urutkan"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Kelompok &amp; Urutan
                        </span>
                        <button
                          type="button"
                          onClick={() => setMobileGroupOpen(false)}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          aria-label="Tutup"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="mt-3 space-y-3">
                        <div className="space-y-1">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Kelompokkan berdasar
                          </label>
                          <SearchableSelect
                            ariaLabel="Kelompokkan berdasar"
                            value={groupBy}
                            onChange={(val) => {
                              setColumnSort(null);
                              setGroupBy(
                                val as '' | 'store' | 'position' | 'division'
                              );
                            }}
                            options={[
                              { value: '', label: '-' },
                              { value: 'store', label: 'Lokasi' },
                              { value: 'position', label: 'Jabatan' },
                              { value: 'division', label: 'Divisi' },
                            ]}
                            searchable={false}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Urutan
                          </label>
                          <SearchableSelect
                            ariaLabel="Urutan"
                            value={sortDir}
                            onChange={(val) => {
                              setColumnSort(null);
                              setSortDir(val as 'asc' | 'desc');
                            }}
                            options={[
                              { value: 'asc', label: 'Naik (A–Z)' },
                              { value: 'desc', label: 'Turun (Z–A)' },
                            ]}
                            searchable={false}
                          />
                        </div>
                        {groupBy && (
                          <button
                            type="button"
                            onClick={() => {
                              setColumnSort(null);
                              setGroupBy('');
                              setSortDir('asc');
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Reset Pengelompokan
                          </button>
                        )}
                      </div>
                    </div>,
                    document.body
                  )}
              </>
            }
            search={employeesTable.search}
            onSearchChange={employeesTable.setSearch}
            searchPlaceholder="Cari"
            filterFields={employeeFilterFields}
            appliedFilters={employeesTable.appliedFilters}
            onApplyFilters={employeesTable.setAppliedFilters}
            onResetFilters={employeesTable.resetFilters}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  {EMPLOYEE_HEADER_COLUMNS.map((col) => {
                    const isSorted = columnSort?.key === col.key;
                    const isAsc = isSorted && columnSort.dir === 'asc';
                    const isDesc = isSorted && columnSort.dir === 'desc';

                    return (
                      <th key={col.key} className={col.thClassName}>
                        <button
                          type="button"
                          onClick={() =>
                            setColumnSort((prev) =>
                              !prev || prev.key !== col.key
                                ? { key: col.key, dir: 'asc' }
                                : prev.dir === 'asc'
                                  ? { key: col.key, dir: 'desc' }
                                  : null
                            )
                          }
                          title={
                            isAsc
                              ? `${col.label}: A–Z (klik untuk Z–A)`
                              : isDesc
                                ? `${col.label}: Z–A (klik untuk urutan default)`
                                : `Urutkan ${col.label} (A–Z)`
                          }
                          aria-label={
                            isAsc
                              ? `${col.label}, urut A sampai Z. Klik untuk ubah ke Z sampai A`
                              : isDesc
                                ? `${col.label}, urut Z sampai A. Klik untuk kembali ke urutan default`
                                : `Urutkan kolom ${col.label} dari A sampai Z`
                          }
                          className={`group inline-flex max-w-full items-center gap-1 rounded-md -mx-1.5 px-1.5 py-0.5 text-left transition-colors cursor-pointer ${
                            isSorted
                              ? 'text-[#ad540d] dark:text-orange-300 bg-[#fffbeb]/80 dark:bg-orange-950/40'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-700/50 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          <span className="whitespace-nowrap">{col.label}</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                              isAsc
                                ? 'rotate-180 text-[#ad540d] dark:text-orange-300'
                                : isDesc
                                  ? 'rotate-0 text-[#ad540d] dark:text-orange-300'
                                  : 'rotate-0 text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300'
                            }`}
                          />
                        </button>
                      </th>
                    );
                  })}
                  <th className="min-w-[68px] px-3 py-3 text-center font-semibold whitespace-nowrap">
                    Aktif
                  </th>
                  <th className="min-w-[68px] px-3 py-3 text-center font-semibold whitespace-nowrap">
                    Dinilai
                  </th>
                  <th className="min-w-[68px] px-3 py-3 text-center font-semibold whitespace-nowrap">
                    Menilai
                  </th>
                  <th className="min-w-[64px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {employeesTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={9}
                    message="Tidak ada karyawan yang cocok dengan pencarian atau filter."
                    onReset={employeesTable.resetAll}
                  />
                ) : (
                  employeesTable.paginatedItems.map((emp, idx, arr) => {
                    const currentGroupLabel = groupBy ? getEmployeeGroupLabel(emp) : '';
                    const prevGroupLabel =
                      groupBy && idx > 0 ? getEmployeeGroupLabel(arr[idx - 1]) : '';
                    const showGroupHeader =
                      Boolean(groupBy) && (idx === 0 || currentGroupLabel !== prevGroupLabel);
                    const groupCategoryTitle =
                      groupBy === 'store'
                        ? 'Lokasi'
                        : groupBy === 'position'
                          ? 'Jabatan'
                          : 'Divisi';
                    const pos = db.positions.find((p) => p.id === emp.position_id);
                    const parallelPos = hasActiveParallelRole(emp)
                      ? db.positions.find((p) => p.id === emp.parallel_position_id)
                      : undefined;
                    const parallelText = hasActiveParallelRole(emp)
                      ? `${emp.parallel_role_type}: ${formatPositionCode(
                          parallelPos,
                          emp.parallel_position_id || ''
                        )}`
                      : '';
                    const store = db.stores.find((s) => s.id === emp.store_id);
                    const resolvedRowAreaId = store
                      ? (store.area_id || '').trim()
                      : (emp.area_id || '').trim();
                    const area = resolvedRowAreaId
                      ? db.areas.find((a) => a.id === resolvedRowAreaId)
                      : undefined;
                    const resolvedLocTypeId =
                      (emp.location_type_id || '').trim() ||
                      (store?.location_type_id || '').trim();
                    const resolvedDivId =
                      (emp.division_id || '').trim() || (pos?.division_id || '').trim();
                    const locType = locationTypes.find((lt) => lt.id === resolvedLocTypeId);
                    const divObj = divisions.find((d) => d.id === resolvedDivId);

                    return (
                      <React.Fragment key={emp.nip}>
                        {showGroupHeader && (
                          <tr className="bg-slate-50/95 dark:bg-slate-800/70">
                            <td
                              colSpan={9}
                              className="px-4 py-2 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 border-y border-slate-200/80 dark:border-slate-700/80"
                            >
                              <span className="font-normal text-slate-500 dark:text-slate-400 mr-1.5">
                                {groupCategoryTitle}:
                              </span>
                              {currentGroupLabel}
                            </td>
                          </tr>
                        )}
                        <tr
                          className={
                            emp.is_active
                              ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                              : 'bg-slate-50/60 dark:bg-slate-800/50 opacity-75 hover:bg-slate-100/60 dark:hover:bg-slate-800/70'
                          }
                        >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                            {emp.nip}
                          </p>
                          {currentUser.role === 'SuperAdmin' && (
                            <p className="text-[10.5px] text-slate-400 dark:text-slate-500">
                              {!emp.auth_user_id
                                ? 'Auth: Belum sinkron'
                                : emp.is_default_password === false
                                  ? 'Auth: Kustom'
                                  : 'Auth: Default (TTL)'}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setProfileModalNip(emp.nip)}
                            className="text-left font-semibold text-slate-900 dark:text-slate-100 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer break-words"
                          >
                            {emp.name}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <p
                            className="text-slate-800 dark:text-slate-200 break-words"
                            title={pos ? formatPositionLabel(pos) : undefined}
                          >
                            {pos ? getPositionNameOnly(pos) : emp.position_id}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                            {divObj ? (
                              <>
                                <span title={formatDivisionLabel(divObj)}>
                                  {getEntityCodeOnly(divObj)}
                                </span>
                                {' · '}
                              </>
                            ) : null}
                            {formatEmployeeStatusWithPosition(
                              emp.employment_status,
                              pos?.name
                            )}
                            {parallelText ? (
                              <span
                                className="font-semibold text-orange-700 dark:text-orange-400"
                                title={
                                  parallelPos
                                    ? `${emp.parallel_role_type}: ${formatPositionLabel(parallelPos)}`
                                    : parallelText
                                }
                              >
                                {' · '}
                                {parallelText}
                              </span>
                            ) : null}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-800 dark:text-slate-200 break-words">
                          <p>{store ? formatStoreLabel(store) : emp.store_id}</p>
                          {locType ? (
                            <p
                              className="text-[11px] text-slate-500 dark:text-slate-400"
                              title={formatLocationTypeLabel(locType)}
                            >
                              {getEntityCodeOnly(locType)}
                            </p>
                          ) : null}
                          {(() => {
                            if (hasActiveAssessmentStoreOverride(emp)) {
                              const ovStore = db.stores.find(
                                (s) => s.id === emp.assessment_store_id
                              );
                              const ovLabel = ovStore
                                ? ovStore.code?.trim() || ovStore.name
                                : emp.assessment_store_id;
                              return (
                                <p className="mt-0.5 text-[11px] font-medium text-orange-700 dark:text-orange-400">
                                  Penilaian: {ovLabel} ·{' '}
                                  <span className="font-mono tabular-nums">
                                    {emp.assessment_store_until
                                      ? `s/d ${formatTrackDateDisplay(emp.assessment_store_until)}`
                                      : 'Manual'}
                                  </span>
                                </p>
                              );
                            }
                            if (isAssessmentStoreOverrideExpired(emp)) {
                              return (
                                <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                                  Pengalihan berakhir · kembali Default
                                </p>
                              );
                            }
                            return null;
                          })()}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400 break-words">
                          {area ? (
                            <span title={formatAreaLabel(area)}>
                              {getEntityCodeOnly(area)}
                            </span>
                          ) : (
                            <span className="italic text-slate-400 dark:text-slate-500">Tanpa Area</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <span
                            className="inline-flex items-center justify-center"
                            title={emp.is_active ? 'Aktif' : 'Non-Aktif'}
                            aria-label={`${emp.name}: ${emp.is_active ? 'Aktif' : 'Non-Aktif'}`}
                          >
                            {emp.is_active ? (
                              <CheckCircle2 className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />
                            ) : (
                              <XCircle className="h-5 w-5 text-slate-300 dark:text-slate-600" />
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          {(() => {
                            const canBeAssessed = emp.can_be_assessed !== false;
                            return (
                              <span
                                className={`inline-flex items-center justify-center ${
                                  !emp.is_active ? 'opacity-60' : ''
                                }`}
                                title={
                                  canBeAssessed
                                    ? 'Bisa Dinilai: Ya'
                                    : 'Bisa Dinilai: Tidak'
                                }
                                aria-label={`${emp.name}: ${
                                  canBeAssessed ? 'Bisa Dinilai' : 'Tidak Dinilai'
                                }`}
                              >
                                {canBeAssessed ? (
                                  <CheckCircle2 className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />
                                ) : (
                                  <XCircle className="h-5 w-5 text-slate-300 dark:text-slate-600" />
                                )}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          {(() => {
                            const canAssess = emp.can_assess !== false;
                            return (
                              <span
                                className={`inline-flex items-center justify-center ${
                                  !emp.is_active ? 'opacity-60' : ''
                                }`}
                                title={
                                  canAssess ? 'Bisa Menilai: Ya' : 'Bisa Menilai: Tidak'
                                }
                                aria-label={`${emp.name}: ${
                                  canAssess ? 'Bisa Menilai' : 'Tidak Menilai'
                                }`}
                              >
                                {canAssess ? (
                                  <CheckCircle2 className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />
                                ) : (
                                  <XCircle className="h-5 w-5 text-slate-300 dark:text-slate-600" />
                                )}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            data-emp-action-trigger="true"
                            aria-haspopup="menu"
                            aria-expanded={actionMenu?.emp.nip === emp.nip}
                            aria-label={`Aksi untuk ${emp.name}`}
                            title={`Aksi untuk ${emp.name}`}
                            onClick={(e) => {
                              if (actionMenu?.emp.nip === emp.nip) {
                                setActionMenu(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const menuWidth = 144;
                              const estimatedHeight = emp.nip !== currentUser.nip ? 124 : 88;
                              const openAbove =
                                rect.bottom + estimatedHeight + 8 > window.innerHeight &&
                                rect.top - estimatedHeight - 8 > 12;
                              setActionMenu({
                                emp,
                                top: openAbove ? rect.top - estimatedHeight - 6 : rect.bottom + 6,
                                left: Math.max(
                                  12,
                                  Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12)
                                ),
                              });
                            }}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                              actionMenu?.emp.nip === emp.nip
                                ? 'border-[#f09e0f] bg-[#fffbeb] text-[#ad540d] dark:border-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                                : 'border-transparent text-slate-500 dark:text-slate-400 hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </td>
                        </tr>
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {actionMenu &&
            createPortal(
              <div
                ref={actionMenuPopoverRef}
                role="menu"
                aria-label={`Menu aksi ${actionMenu.emp.name}`}
                style={{
                  position: 'fixed',
                  top: `${actionMenu.top}px`,
                  left: `${actionMenu.left}px`,
                }}
                className="z-[80] w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 shadow-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const targetNip = actionMenu.emp.nip;
                    setActionMenu(null);
                    setProfileModalNip(targetNip);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Lihat</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const targetEmp = actionMenu.emp;
                    setActionMenu(null);
                    openEmpEdit(targetEmp);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                  <span>Edit</span>
                </button>
                {actionMenu.emp.nip !== currentUser.nip && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const targetEmp = actionMenu.emp;
                      setActionMenu(null);
                      setDeleteTarget(targetEmp);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>,
              document.body
            )}
          <TablePaginationFooter
            page={employeesTable.page}
            pageSize={employeesTable.pageSize}
            totalItems={employeesTable.totalItems}
            onPageChange={employeesTable.setPage}
            onPageSizeChange={employeesTable.setPageSize}
          />
        </Card>
      )}

      {/* Modal: Tambah / Ubah Karyawan */}
      <Modal
        open={empOpen}
        onClose={() => setEmpOpen(false)}
        title={editingEmpNip ? `Ubah Karyawan (${editingEmpNip})` : 'Tambah Karyawan'}
        subtitle="Perubahan toko penempatan otomatis mempertahankan seluruh riwayat penilaian pada NIP karyawan."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveEmployee} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                NIP (Primary Key) *
              </label>
              <input
                type="text"
                value={empState.nip}
                disabled={Boolean(editingEmpNip)}
                onChange={(e) => setEmpState({ ...empState, nip: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono disabled:bg-slate-100 dark:disabled:bg-slate-800"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nama Lengkap *
              </label>
              <input
                type="text"
                value={empState.name}
                onChange={(e) => setEmpState({ ...empState, name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nama Panggilan
              </label>
              <input
                type="text"
                value={empState.nickname || ''}
                onChange={(e) => setEmpState({ ...empState, nickname: e.target.value })}
                placeholder="Contoh: Raissa"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Status Karyawan
              </label>
              <SearchableSelect
                ariaLabel="Status Karyawan"
                value={empState.employment_status}
                onChange={(val) => {
                  const nextStatus = val as EmploymentStatus;
                  const keepParallel = nextStatus.trim().toLowerCase() === 'karyawan';
                  setEmpState({
                    ...empState,
                    employment_status: nextStatus,
                    internship_type: '',
                    parallel_role_type: keepParallel ? empState.parallel_role_type : '',
                    parallel_position_id: keepParallel
                      ? empState.parallel_position_id
                      : '',
                    parallel_start_date: keepParallel ? empState.parallel_start_date : '',
                    parallel_end_date: keepParallel ? empState.parallel_end_date : '',
                  });
                }}
                options={
                  employmentStatusOptions.length === 0 &&
                  !(editingEmpNip && empState.employment_status)
                    ? [{ value: '', label: '-- Belum ada Status Karyawan --' }]
                    : Array.from(
                        new Set([
                          ...employmentStatusOptions,
                          ...(editingEmpNip && empState.employment_status
                            ? [empState.employment_status]
                            : []),
                        ])
                      ).map((st) => ({ value: st, label: st }))
                }
                searchPlaceholder="Cari status..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Jenis User (Role)
              </label>
              <SearchableSelect
                ariaLabel="Jenis User (Role)"
                value={empState.role}
                onChange={(val) => handleRoleChange(val as UserRole)}
                options={selectableRoles.map((r) => ({
                  value: r.value,
                  label: r.label,
                }))}
                searchable={false}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Mulai Bergabung
              </label>
              <input
                type="date"
                value={empState.join_date}
                onChange={(e) => setEmpState({ ...empState, join_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Lahir (TTL)
              </label>
              <input
                type="date"
                value={empState.birth_date}
                onChange={(e) => {
                  const nextBirthDate = e.target.value;
                  setEmpState({ ...empState, birth_date: nextBirthDate });
                  if (!editingEmpNip && !authPasswordTouched) {
                    setAuthPasswordInput(formatBirthDateToDefaultPassword(nextBirthDate));
                  }
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
              />
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                Tercatat sebagai Tanggal Lahir di Detail Karyawan (tidak berubah saat ganti password).
              </p>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <KeyRound className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                  Password Akun {editingEmpNip ? '(Opsional)' : '*'}
                </label>
                {editingEmpNip && (
                  <button
                    type="button"
                    disabled={isResettingPassword}
                    onClick={() => void handleResetPasswordToTtl()}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-orange-600 dark:text-orange-400 hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {isResettingPassword
                      ? 'Mereset...'
                      : `Reset ke TTL (${formatBirthDateToDefaultPassword(empState.birth_date) || 'yyyymmdd'})`}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={showAuthPassword ? 'text' : 'password'}
                  value={authPasswordInput}
                  autoComplete="new-password"
                  onChange={(e) => {
                    setAuthPasswordInput(e.target.value);
                    setAuthPasswordTouched(true);
                  }}
                  placeholder={
                    editingEmpNip
                      ? 'Kosongkan jika tidak mengubah (mis. raissa1210)'
                      : 'Otomatis dari TTL (yyyymmdd)'
                  }
                  minLength={authPasswordInput ? 6 : undefined}
                  required={!editingEmpNip}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 pl-3 pr-9 py-2 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowAuthPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={showAuthPassword ? 'Sembunyikan password' : 'Lihat password'}
                >
                  {showAuthPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                {editingEmpNip
                  ? `Status saat ini: ${
                      !empState.auth_user_id
                        ? 'Akun Auth belum tersinkron (otomatis dibuat saat simpan)'
                        : empState.is_default_password === false
                          ? 'Password Kustom (tersimpan terenkripsi di Supabase Auth)'
                          : 'Password Default (TTL)'
                    }. Mengubah password tidak mengubah TTL.`
                  : 'Otomatis terisi dari TTL (yyyymmdd) dan langsung menjadi akun login Supabase Auth. Bisa langsung diganti manual.'}
              </p>
            </div>
            {(() => {
              const selectedLocTypeId = empState.location_type_id || '';
              const filteredStores = selectedLocTypeId
                ? placementStores.filter((s) => s.location_type_id === selectedLocTypeId)
                : editingEmpNip
                  ? placementStores
                  : [];
              const currentStoreObj = empState.store_id
                ? db.stores.find((s) => s.id === empState.store_id)
                : undefined;
              const showLegacyStoreOption =
                Boolean(editingEmpNip && currentStoreObj) &&
                !filteredStores.some((s) => s.id === currentStoreObj!.id);
              const autoAreaObj = currentStoreObj
                ? db.areas.find((a) => a.id === currentStoreObj.area_id)
                : db.areas.find((a) => a.id === empState.area_id);

              const filteredDivisions = selectedLocTypeId
                ? divisions.filter((d) => d.location_type_id === selectedLocTypeId)
                : [];
              const currentDivObj = empState.division_id
                ? divisions.find((d) => d.id === empState.division_id)
                : undefined;
              const showLegacyDivOption =
                Boolean(editingEmpNip && currentDivObj) &&
                !filteredDivisions.some((d) => d.id === currentDivObj!.id);

              const selectedDivId = empState.division_id || '';
              const filteredPositions = selectedDivId
                ? db.positions.filter((p) => p.division_id === selectedDivId)
                : editingEmpNip && !selectedLocTypeId
                  ? db.positions
                  : [];
              const currentPosObj = empState.position_id
                ? db.positions.find((p) => p.id === empState.position_id)
                : undefined;
              const showLegacyPosOption =
                Boolean(editingEmpNip && currentPosObj) &&
                !filteredPositions.some((p) => p.id === currentPosObj!.id);

              return (
                <div className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Penempatan &amp; Struktur Kerja {editingEmpNip ? '(Mutasi Lokasi / Jabatan)' : ''}
                    </p>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Area otomatis mengikuti Lokasi Penempatan
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {/* 1. Jenis Penempatan (Jenis Lokasi) */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Jenis Penempatan (Jenis Lokasi) {!editingEmpNip ? '*' : ''}
                      </label>
                      <SearchableSelect
                        ariaLabel="Jenis Penempatan (Jenis Lokasi)"
                        value={selectedLocTypeId}
                        onChange={(nextLocTypeId) => {
                          setEmpState((prev) => ({
                            ...prev,
                            location_type_id: nextLocTypeId,
                            store_id: '',
                            area_id: '',
                            division_id: '',
                            position_id: '',
                          }));
                        }}
                        options={[
                          {
                            value: '',
                            label:
                              locationTypes.length === 0
                                ? 'Belum ada Jenis Lokasi di Konfigurasi'
                                : editingEmpNip
                                  ? '— Belum diset —'
                                  : 'Pilih Jenis Penempatan...',
                          },
                          ...locationTypes.map((lt) => ({
                            value: lt.id,
                            label: formatLocationTypeLabel(lt),
                          })),
                        ]}
                        searchPlaceholder="Cari jenis lokasi..."
                        searchable={true}
                      />
                    </div>

                    {/* 2. Lokasi Penempatan (filtered by Jenis Lokasi) */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Lokasi Penempatan {!editingEmpNip ? '*' : ''}
                      </label>
                      <SearchableSelect
                        ariaLabel="Lokasi Penempatan"
                        value={empState.store_id}
                        disabled={!selectedLocTypeId && !editingEmpNip}
                        onChange={(nextStoreId) => {
                          const st = db.stores.find((s) => s.id === nextStoreId);
                          setEmpState((prev) => ({
                            ...prev,
                            store_id: nextStoreId,
                            area_id: st?.area_id || '',
                            location_type_id:
                              prev.location_type_id || st?.location_type_id || '',
                          }));
                        }}
                        options={[
                          {
                            value: '',
                            label:
                              !selectedLocTypeId && !editingEmpNip
                                ? 'Pilih Jenis Penempatan dahulu...'
                                : filteredStores.length === 0 && !showLegacyStoreOption
                                  ? 'Belum ada Lokasi untuk Jenis Lokasi ini'
                                  : 'Pilih Lokasi Penempatan...',
                          },
                          ...(showLegacyStoreOption && currentStoreObj
                            ? [
                                {
                                  value: currentStoreObj.id,
                                  label: `${formatStoreLabel(currentStoreObj)} (data lama)`,
                                },
                              ]
                            : []),
                          ...filteredStores.map((s) => ({
                            value: s.id,
                            label: formatStoreLabel(s),
                          })),
                        ]}
                        searchPlaceholder="Cari lokasi penempatan..."
                        searchable={true}
                      />
                    </div>

                    {/* 3. Area (Otomatis & Terkunci) */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Area (Otomatis)
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          readOnly
                          value={
                            autoAreaObj
                              ? formatAreaLabel(autoAreaObj)
                              : empState.store_id
                                ? 'Tanpa Area'
                                : 'Menunggu pilihan Lokasi Penempatan...'
                          }
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/80 pl-3 pr-8 py-2 text-sm text-slate-700 dark:text-slate-300 cursor-not-allowed"
                        />
                        <Lock className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                      </div>
                      <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                        {empState.store_id && !autoAreaObj
                          ? 'Lokasi ini tidak terafiliasi dengan Area tertentu (opsional).'
                          : 'Otomatis mengikuti Area dari Lokasi Penempatan terpilih.'}
                      </p>
                    </div>

                    {/* 4. Divisi (filtered by Jenis Lokasi) */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Divisi {!editingEmpNip ? '*' : ''}
                      </label>
                      <SearchableSelect
                        ariaLabel="Divisi"
                        value={empState.division_id || ''}
                        disabled={!selectedLocTypeId && !editingEmpNip}
                        onChange={(nextDivId) => {
                          setEmpState((prev) => ({
                            ...prev,
                            division_id: nextDivId,
                            position_id: '',
                          }));
                        }}
                        options={[
                          {
                            value: '',
                            label:
                              !selectedLocTypeId && !editingEmpNip
                                ? 'Pilih Jenis Penempatan dahulu...'
                                : filteredDivisions.length === 0 && !showLegacyDivOption
                                  ? 'Belum ada Divisi untuk Jenis Lokasi ini'
                                  : editingEmpNip
                                    ? '— Belum diset —'
                                    : 'Pilih Divisi...',
                          },
                          ...(showLegacyDivOption && currentDivObj
                            ? [
                                {
                                  value: currentDivObj.id,
                                  label: `${formatDivisionLabel(currentDivObj)} (data lama)`,
                                },
                              ]
                            : []),
                          ...filteredDivisions.map((d) => ({
                            value: d.id,
                            label: formatDivisionLabel(d),
                          })),
                        ]}
                        searchPlaceholder="Cari divisi..."
                        searchable={true}
                      />
                    </div>

                    {/* 5. Posisi / Jabatan (filtered by Divisi) */}
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Posisi / Jabatan {!editingEmpNip ? '*' : ''}
                      </label>
                      <SearchableSelect
                        ariaLabel="Posisi / Jabatan"
                        value={empState.position_id}
                        disabled={!selectedDivId && !editingEmpNip}
                        onChange={(nextPosId) =>
                          setEmpState((prev) => ({ ...prev, position_id: nextPosId }))
                        }
                        options={[
                          {
                            value: '',
                            label:
                              !selectedDivId && !editingEmpNip
                                ? 'Pilih Divisi dahulu...'
                                : filteredPositions.length === 0 && !showLegacyPosOption
                                  ? 'Belum ada Posisi untuk Divisi ini'
                                  : 'Pilih Posisi / Jabatan...',
                          },
                          ...(showLegacyPosOption && currentPosObj
                            ? [
                                {
                                  value: currentPosObj.id,
                                  label: `${formatPositionLabel(currentPosObj)} (data lama)`,
                                },
                              ]
                            : []),
                          ...filteredPositions.map((p) => ({
                            value: p.id,
                            label: formatPositionLabel(p),
                          })),
                        ]}
                        searchPlaceholder="Cari posisi..."
                        searchable={true}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Email *
              </label>
              <input
                type="email"
                value={empState.email}
                onChange={(e) => setEmpState({ ...empState, email: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nomor HP
              </label>
              <input
                type="text"
                value={empState.phone}
                onChange={(e) => setEmpState({ ...empState, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          {empState.employment_status.trim().toLowerCase() === 'karyawan' && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Penugasan Paralel Aktif (Magang / Refresh / PLT)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Posisi resmi tetap tersimpan agar dapat menilai maupun dinilai sesuai aturan sambil menjalani Magang, Refresh, atau PLT.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={
                    empState.parallel_role_type === 'Magang' ||
                    empState.parallel_role_type === 'Refresh' ||
                    empState.parallel_role_type === 'PLT'
                  }
                  onClick={() => {
                    const currentlyOn =
                      empState.parallel_role_type === 'Magang' ||
                      empState.parallel_role_type === 'Refresh' ||
                      empState.parallel_role_type === 'PLT';
                    if (currentlyOn) {
                      setEmpState({
                        ...empState,
                        parallel_role_type: '',
                        parallel_position_id: '',
                        parallel_start_date: '',
                        parallel_end_date: '',
                      });
                    } else {
                      const activeDivId = (empState.division_id || '').trim();
                      const poolPositions = activeDivId
                        ? db.positions.filter((p) => (p.division_id || '').trim() === activeDivId)
                        : db.positions;
                      const defaultPos =
                        poolPositions.find((p) => p.id !== empState.position_id)?.id ||
                        poolPositions[0]?.id ||
                        '';
                      setEmpState({
                        ...empState,
                        parallel_role_type: 'Magang',
                        parallel_position_id: defaultPos,
                        parallel_start_date:
                          empState.parallel_start_date ||
                          new Date().toISOString().slice(0, 10),
                        parallel_end_date: '',
                      });
                    }
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    empState.parallel_role_type === 'Magang' ||
                    empState.parallel_role_type === 'Refresh' ||
                    empState.parallel_role_type === 'PLT'
                      ? 'bg-orange-600'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
                      empState.parallel_role_type === 'Magang' ||
                      empState.parallel_role_type === 'Refresh' ||
                      empState.parallel_role_type === 'PLT'
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {(empState.parallel_role_type === 'Magang' ||
                empState.parallel_role_type === 'Refresh' ||
                empState.parallel_role_type === 'PLT') && (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-100 dark:border-slate-800/70 pt-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Jenis Penugasan Paralel *
                    </label>
                    <SearchableSelect
                      ariaLabel="Jenis Penugasan Paralel"
                      value={empState.parallel_role_type}
                      onChange={(val) =>
                        setEmpState({
                          ...empState,
                          parallel_role_type: val as ParallelRoleType,
                        })
                      }
                      options={[
                        { value: 'Magang', label: 'Magang' },
                        { value: 'Refresh', label: 'Refresh' },
                        { value: 'PLT', label: 'PLT (Pelaksana Tugas)' },
                      ]}
                      searchable={false}
                      compact={true}
                    />
                  </div>
                  {(() => {
                    const activeDivId = (empState.division_id || '').trim();
                    const activeStore = empState.store_id
                      ? db.stores.find((s) => s.id === empState.store_id)
                      : undefined;
                    const activeLocTypeId =
                      (empState.location_type_id || '').trim() ||
                      (activeStore?.location_type_id || '').trim();
                    const activeDivObj = activeDivId
                      ? divisions.find((d) => d.id === activeDivId)
                      : undefined;
                    const locDivisions = activeLocTypeId
                      ? divisions.filter(
                          (d) => (d.location_type_id || '').trim() === activeLocTypeId
                        )
                      : [];
                    const parallelPositions = activeDivId
                      ? db.positions.filter((p) => (p.division_id || '').trim() === activeDivId)
                      : locDivisions.length > 0
                        ? db.positions.filter((p) =>
                            locDivisions.some((d) => d.id === (p.division_id || '').trim())
                          )
                        : db.positions;
                    const currentParallelPos = empState.parallel_position_id
                      ? db.positions.find((p) => p.id === empState.parallel_position_id)
                      : undefined;
                    const showLegacyParallelPos =
                      Boolean(editingEmpNip && currentParallelPos) &&
                      !parallelPositions.some((p) => p.id === currentParallelPos!.id);
                    return (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Posisi {empState.parallel_role_type} *
                        </label>
                        <SearchableSelect
                          ariaLabel={`Posisi ${empState.parallel_role_type}`}
                          value={empState.parallel_position_id || ''}
                          onChange={(val) =>
                            setEmpState({
                              ...empState,
                              parallel_position_id: val,
                            })
                          }
                          options={[
                            {
                              value: '',
                              label:
                                parallelPositions.length === 0 && !showLegacyParallelPos
                                  ? '-- Belum ada Posisi pada Divisi ini --'
                                  : '-- Pilih Posisi --',
                            },
                            ...(showLegacyParallelPos && currentParallelPos
                              ? [
                                  {
                                    value: currentParallelPos.id,
                                    label: `${formatPositionLabel(currentParallelPos)} (data lama)`,
                                  },
                                ]
                              : []),
                            ...parallelPositions.map((p) => ({
                              value: p.id,
                              label: formatPositionLabel(p),
                            })),
                          ]}
                          searchPlaceholder="Cari posisi..."
                          searchable={true}
                          compact={true}
                        />
                        {activeDivObj && (
                          <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                            Sesuai Divisi: {formatDivisionLabel(activeDivObj)}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Dari Tanggal *
                    </label>
                    <input
                      type="date"
                      value={empState.parallel_start_date || ''}
                      onChange={(e) =>
                        setEmpState({
                          ...empState,
                          parallel_start_date: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Sampai Tanggal (Kosongkan jika masih aktif)
                    </label>
                    <input
                      type="date"
                      value={empState.parallel_end_date || ''}
                      onChange={(e) =>
                        setEmpState({
                          ...empState,
                          parallel_end_date: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {editingEmpNip && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSyncTrack}
                  onChange={(e) => setAutoSyncTrack(e.target.checked)}
                  className="accent-orange-600"
                />
                <span>
                  Catat otomatis perubahan status/posisi/paralel ke Track Record
                </span>
              </label>
              {autoSyncTrack && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Tanggal Efektif:
                  </span>
                  <input
                    type="date"
                    value={trackEffectiveDate}
                    onChange={(e) => setTrackEffectiveDate(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Status Aktif Karyawan</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {empState.is_active
                  ? 'Aktif — Akun aktif dan mengikuti aturan izin penilaian di bawah.'
                  : 'Non-Aktif — Karyawan tidak dapat dipilih sebagai dinilai maupun penilai pada jadwal baru.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={empState.is_active}
              onClick={() =>
                setEmpState({ ...empState, is_active: !empState.is_active })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                empState.is_active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
                  empState.is_active ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Izin Partisipasi Penilaian (Jadwal Baru)
              </p>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Default: Aktif keduanya
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Bisa Dinilai</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {empState.can_be_assessed !== false
                      ? 'Masuk kandidat target dinilai'
                      : 'Dikecualikan sebagai target'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={empState.can_be_assessed !== false}
                  aria-label="Toggle Bisa Dinilai"
                  onClick={() =>
                    setEmpState({
                      ...empState,
                      can_be_assessed: empState.can_be_assessed === false,
                    })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    empState.can_be_assessed !== false
                      ? 'bg-emerald-800 dark:bg-emerald-600 ring-1 ring-emerald-900/20 dark:ring-emerald-400/30'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
                      empState.can_be_assessed !== false
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Bisa Menilai</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {empState.can_assess !== false
                      ? 'Masuk kandidat penilai (manual & acak)'
                      : 'Dikecualikan sebagai penilai'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={empState.can_assess !== false}
                  aria-label="Toggle Bisa Menilai"
                  onClick={() =>
                    setEmpState({
                      ...empState,
                      can_assess: empState.can_assess === false,
                    })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    empState.can_assess !== false
                      ? 'bg-emerald-800 dark:bg-emerald-600 ring-1 ring-emerald-900/20 dark:ring-emerald-400/30'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
                      empState.can_assess !== false ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {!empState.is_active
                ? 'Status Karyawan Non-Aktif: tidak akan terpilih pada jadwal baru walaupun sakelar di atas menyala.'
                : empState.can_be_assessed !== false && empState.can_assess !== false
                  ? 'Kombinasi aktif: Karyawan dapat dinilai, dapat menilai, dan mengikuti Self Asesment.'
                  : empState.can_be_assessed !== false
                    ? 'Hanya Bisa Dinilai: Dapat menjadi target penilaian, namun tidak bisa menilai dan tidak otomatis masuk Self Asesment.'
                    : empState.can_assess !== false
                      ? 'Hanya Bisa Menilai: Dapat menilai karyawan lain, namun tidak bisa dinilai dan tidak otomatis masuk Self Asesment.'
                      : 'Aktif Tanpa Penilaian: Akun tetap aktif di sistem, namun tidak bisa dinilai maupun menilai pada jadwal baru.'}{' '}
              <span className="text-slate-400 dark:text-slate-500">· Jadwal lama tetap utuh.</span>
            </p>
          </div>

          {(() => {
            const officialStoreObj = db.stores.find((s) => s.id === empState.store_id);
            const originalStoreObj =
              editingEmpNip &&
              editingOriginalStoreId &&
              editingOriginalStoreId !== empState.store_id
                ? db.stores.find((s) => s.id === editingOriginalStoreId)
                : undefined;
            const selectedOverrideId = (empState.assessment_store_id || '').trim();
            const hasDistinctOverride =
              Boolean(selectedOverrideId) && selectedOverrideId !== empState.store_id;
            const overrideStoreObj = hasDistinctOverride
              ? db.stores.find((s) => s.id === selectedOverrideId)
              : undefined;
            const overrideIsExpired = isAssessmentStoreOverrideExpired(empState);
            const overrideIsActive = hasActiveAssessmentStoreOverride(empState);
            const roleParticipationLabel =
              empState.can_be_assessed !== false && empState.can_assess !== false
                ? 'Dinilai & Menilai'
                : empState.can_be_assessed !== false
                  ? 'Hanya Dinilai'
                  : empState.can_assess !== false
                    ? 'Hanya Menilai'
                    : 'Tidak Dinilai & Tidak Menilai';

            return (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Toko Acuan Penilaian (Opsional — Masa Transisi Mutasi)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Default mengikuti Toko Penempatan. Gunakan opsi ini bila karyawan baru mutasi namun masih diikutsertakan pada penilaian di toko sebelumnya.
                    </p>
                  </div>
                  <div className="inline-flex flex-wrap items-center gap-2">
                    {originalStoreObj &&
                      selectedOverrideId !== originalStoreObj.id && (
                        <button
                          type="button"
                          onClick={() =>
                            setEmpState({
                              ...empState,
                              assessment_store_id: originalStoreObj.id,
                            })
                          }
                          className="rounded-lg border border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer whitespace-nowrap"
                        >
                          Gunakan Toko Sebelumnya (
                          {originalStoreObj.code?.trim() || originalStoreObj.name})
                        </button>
                      )}
                    {hasDistinctOverride && (
                      <button
                        type="button"
                        onClick={() =>
                          setEmpState({
                            ...empState,
                            assessment_store_id: '',
                            assessment_store_until: '',
                          })
                        }
                        className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer whitespace-nowrap"
                      >
                        Kembalikan ke Default
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Toko Penilaian untuk Jadwal Baru
                    </label>
                    <SearchableSelect
                      ariaLabel="Toko Penilaian untuk Jadwal Baru"
                      value={hasDistinctOverride ? selectedOverrideId : ''}
                      onChange={(nextStore) => {
                        setEmpState({
                          ...empState,
                          assessment_store_id: nextStore,
                          assessment_store_until: nextStore
                            ? empState.assessment_store_until || ''
                            : '',
                        });
                      }}
                      options={[
                        {
                          value: '',
                          label: `Ikuti Toko Penempatan (Default${
                            officialStoreObj ? `: ${formatStoreLabel(officialStoreObj)}` : ''
                          })`,
                        },
                        ...db.stores
                          .filter((s) => s.id !== empState.store_id)
                          .map((s) => ({
                            value: s.id,
                            label: formatStoreLabel(s),
                          })),
                      ]}
                      searchPlaceholder="Cari lokasi..."
                      searchable={true}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Berlaku s/d Tanggal (Opsional)
                    </label>
                    <input
                      type="date"
                      value={hasDistinctOverride ? empState.assessment_store_until || '' : ''}
                      disabled={!hasDistinctOverride}
                      onChange={(e) =>
                        setEmpState({
                          ...empState,
                          assessment_store_until: e.target.value,
                        })
                      }
                      className={`w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-mono ${
                        hasDistinctOverride
                          ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                      }`}
                    />
                    <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                      Kosongkan bila ingin dikembalikan secara manual.
                    </p>
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {overrideIsActive && overrideStoreObj ? (
                    <>
                      <span className="font-semibold text-orange-700 dark:text-orange-400">
                        Pengalihan Aktif:
                      </span>{' '}
                      Pada semua jadwal baru karyawan mengikuti{' '}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {formatStoreLabel(overrideStoreObj)}
                      </span>{' '}
                      ({roleParticipationLabel})
                      {empState.assessment_store_until ? (
                        <>
                          {' '}
                          hingga{' '}
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                            {formatTrackDateDisplay(empState.assessment_store_until)}
                          </span>
                        </>
                      ) : (
                        ' sampai dikembalikan manual'
                      )}
                      {officialStoreObj ? (
                        <>
                          {' · '}dikecualikan dari{' '}
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {formatStoreLabel(officialStoreObj)}
                          </span>
                        </>
                      ) : null}
                      .
                    </>
                  ) : overrideIsExpired ? (
                    <>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Masa Pengalihan Berakhir:
                      </span>{' '}
                      Tanggal batas{' '}
                      <span className="font-mono tabular-nums">
                        {formatTrackDateDisplay(empState.assessment_store_until || '')}
                      </span>{' '}
                      sudah terlewati, sehingga sistem otomatis mengembalikan karyawan ke
                      Toko Penempatan (Default).
                    </>
                  ) : (
                    <>
                      Default aktif: Penilaian mengikuti Toko Penempatan resmi (
                      {officialStoreObj
                        ? formatStoreLabel(officialStoreObj)
                        : empState.store_id || 'belum dipilih'}
                      ).
                    </>
                  )}
                </p>
              </div>
            );
          })()}

          {(empState.role === 'SuperUser' || empState.role === 'Admin') && (
            <div className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/50 dark:bg-orange-950/35 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <StoreIcon className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                    Toko Handling ({empState.role === 'SuperUser' ? 'Maks. 1 Toko' : 'Multi-Toko'})
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {handlingStoreIds.length === 0
                      ? 'Belum ada toko handling terpilih.'
                      : handlingStoreIds
                          .map((id) => {
                            const st = db.stores.find((s) => s.id === id);
                            return st ? formatStoreLabel(st) : id;
                          })
                          .join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHandlingSearch('');
                    setHandlingModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
                >
                  <Building2 className="h-3.5 w-3.5" />
                  Pilih Toko Handling ({handlingStoreIds.length})
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEmpOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Simpan Karyawan
            </button>
          </div>
        </form>
      </Modal>

      {/* Auto Pop-up / Modal Pilih Toko Handling untuk SuperUser & Admin */}
      <Modal
        open={handlingModalOpen}
        onClose={() => setHandlingModalOpen(false)}
        title={
          empState.role === 'SuperUser'
            ? 'Pilih Toko Handling SuperUser'
            : 'Pilih Toko Handling Admin'
        }
        subtitle={
          empState.role === 'SuperUser'
            ? 'Role SuperUser hanya dapat menangani maksimal 1 toko.'
            : 'Role Admin dapat menangani beberapa toko sekaligus (multi-pilih).'
        }
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={handlingSearch}
              onChange={(e) => setHandlingSearch(e.target.value)}
              placeholder="Cari kode toko, nama toko, atau area..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 pl-8 pr-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {filteredHandlingModalStores.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                Tidak ada toko yang sesuai pencarian.
              </p>
            ) : (
              filteredHandlingModalStores.map((st) => {
                const area = db.areas.find((a) => a.id === st.area_id);
                const checked = handlingStoreIds.includes(st.id);
                return (
                  <label
                    key={st.id}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                      checked ? 'bg-orange-50/70 dark:bg-orange-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type={empState.role === 'SuperUser' ? 'radio' : 'checkbox'}
                        name="handling_store_choice"
                        checked={checked}
                        onChange={(e) => {
                          if (empState.role === 'SuperUser') {
                            setHandlingStoreIds([st.id]);
                          } else if (e.target.checked) {
                            setHandlingStoreIds((prev) =>
                              Array.from(new Set([...prev, st.id]))
                            );
                          } else {
                            setHandlingStoreIds((prev) =>
                              prev.filter((id) => id !== st.id)
                            );
                          }
                        }}
                        className="accent-orange-600 h-4 w-4 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {formatStoreLabel(st)}
                        </p>
                        {area && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {formatAreaLabel(area)}
                          </p>
                        )}
                      </div>
                    </div>
                    {checked && <Check className="h-4 w-4 text-orange-600 dark:text-orange-400 shrink-0" />}
                  </label>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {handlingStoreIds.length} toko terpilih
            </span>
            <button
              type="button"
              onClick={() => setHandlingModalOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              Terapkan Pilihan
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteEmployee}
        title="Hapus Data Karyawan"
        itemName={deleteTarget ? `${deleteTarget.name} (NIP ${deleteTarget.nip})` : undefined}
        description="Data karyawan beserta penugasan toko handling-nya akan dipindahkan ke penampung Data Terhapus di menu Riwayat Perubahan dan masih dapat di-Restore oleh SuperAdmin."
      />

      <EmployeeProfileTrackModal
        employee={
          profileModalNip
            ? db.employees.find((e) => e.nip === profileModalNip) || null
            : null
        }
        onClose={() => setProfileModalNip(null)}
        canManage={true}
        onEditEmployee={(emp) => {
          setProfileModalNip(null);
          openEmpEdit(emp);
        }}
      />
    </div>
  );
};
