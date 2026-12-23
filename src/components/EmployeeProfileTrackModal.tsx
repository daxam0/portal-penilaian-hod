import React, { useMemo, useState } from 'react';
import { SearchableSelect } from './SearchableSelect';
import { Calendar, Edit2, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import type {
  Employee,
  EmployeeRoleTrack,
  EmployeeRoleTrackCategory,
} from '../types';
import {
  formatAreaLabel,
  formatDivisionLabel,
  formatEmployeeParallelSummary,
  formatLocationTypeLabel,
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
  hasActiveParallelRole,
} from '../utils/formatters';
import {
  computeYearlyTrackMatrix,
  deriveEmployeeProfileFromTracks,
  formatTrackDateDisplay,
  formatTrackEntryLabel,
  formatTrackRangeDisplay,
  resolveTrackTimelineChange,
  type TrackMonthCell,
} from '../utils/employeeTracks';
import {
  getEmployeeEffectiveAssessmentStoreId,
  hasActiveAssessmentStoreOverride,
} from '../utils/scoringEngine';
import { buildTrashEntry } from '../utils/trashVault';
import { newUuid } from '../utils/uuid';
import { ConfirmDeleteModal, Modal, SemanticStatusText } from './UIPrimitives';

interface EmployeeProfileTrackModalProps {
  employee: Employee | null;
  onClose: () => void;
  canManage?: boolean;
  onEditEmployee?: (employee: Employee) => void;
}

export const EmployeeProfileTrackModal: React.FC<EmployeeProfileTrackModalProps> = ({
  employee,
  onClose,
  canManage = false,
  onEditEmployee,
}) => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('ALL');
  const [selectedCell, setSelectedCell] = useState<{
    year: number;
    cell: TrackMonthCell;
  } | null>(null);

  // Add / edit track form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [trackCategory, setTrackCategory] =
    useState<EmployeeRoleTrackCategory>('Utama');
  const [employmentStatus, setEmploymentStatus] = useState<string>('');
  const [positionId, setPositionId] = useState<string>('');
  const [storeId, setStoreId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('2026-01-01');
  const [isOngoing, setIsOngoing] = useState<boolean>(true);
  const [endDate, setEndDate] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [deleteTarget, setDeleteTarget] = useState<EmployeeRoleTrack | null>(null);

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const isTrackActive = (tr: EmployeeRoleTrack) =>
    tr.start_date <= todayStr && (!tr.end_date || tr.end_date >= todayStr);

  const empTracks = useMemo(() => {
    if (!employee) return [];
    return (db.employee_role_tracks || [])
      .filter((t) => t.employee_nip === employee.nip)
      .sort((a, b) => {
        const aActive = !a.end_date || a.end_date >= todayStr;
        const bActive = !b.end_date || b.end_date >= todayStr;
        if (aActive !== bActive) return aActive ? -1 : 1;
        const cmp = b.start_date.localeCompare(a.start_date);
        if (cmp !== 0) return cmp;
        const endCmp = (b.end_date || '9999-12-31').localeCompare(
          a.end_date || '9999-12-31'
        );
        if (endCmp !== 0) return endCmp;
        if (a.track_category === b.track_category) return 0;
        return a.track_category === 'Utama' ? 1 : -1;
      });
  }, [db.employee_role_tracks, employee, todayStr]);

  const { years, isSyntheticFallback } = useMemo(
    () =>
      employee
        ? computeYearlyTrackMatrix(empTracks, db.positions, db.stores, employee)
        : { years: [], isSyntheticFallback: false },
    [empTracks, db.positions, db.stores, employee]
  );

  const filteredYears = useMemo(() => {
    if (selectedYearFilter === 'ALL') return years;
    const yrNum = Number(selectedYearFilter);
    return years.filter((y) => y.year === yrNum);
  }, [years, selectedYearFilter]);

  const timelinePreview = useMemo(() => {
    if (!employee || !formOpen || !startDate) return null;
    if (!isOngoing && (!endDate || endDate < startDate)) return null;

    const candidate: EmployeeRoleTrack = {
      id: editingTrackId || 'preview-candidate',
      employee_nip: employee.nip,
      track_category: trackCategory,
      employment_status: (employmentStatus || '').trim() || employee.employment_status,
      position_id: positionId || undefined,
      store_id: storeId || undefined,
      start_date: startDate,
      end_date: isOngoing ? null : endDate,
      notes: notes.trim(),
      source_type: 'manual',
    };

    const resolved = resolveTrackTimelineChange(
      db.employee_role_tracks || [],
      candidate,
      { fallbackEmployee: employee, editingTrackId }
    );
    const derived = deriveEmployeeProfileFromTracks(
      employee,
      resolved.nextEmpTracks,
      db.stores,
      db.positions,
      todayStr
    );

    return {
      adjustments: resolved.adjustments,
      removedTracks: resolved.removedTracks,
      changedSummaries: derived.changedSummaries,
      parallelBlockedByStatus: derived.parallelBlockedByStatus,
    };
  }, [
    db.employee_role_tracks,
    db.positions,
    db.stores,
    editingTrackId,
    employee,
    employmentStatus,
    endDate,
    formOpen,
    isOngoing,
    notes,
    positionId,
    startDate,
    storeId,
    todayStr,
    trackCategory,
  ]);

  const deleteImpactSummaries = useMemo(() => {
    if (!employee || !deleteTarget) return [];
    const remaining = (db.employee_role_tracks || []).filter(
      (t) => t.employee_nip === employee.nip && t.id !== deleteTarget.id
    );
    return deriveEmployeeProfileFromTracks(
      employee,
      remaining,
      db.stores,
      db.positions,
      todayStr
    ).changedSummaries;
  }, [db.employee_role_tracks, db.positions, db.stores, deleteTarget, employee, todayStr]);

  if (!employee) return null;

  const statusOptions = getEmploymentStatusOptions(db);
  const locationTypes = db.location_types || [];
  const divisions = db.divisions || [];
  const officialPos = db.positions.find((p) => p.id === employee.position_id);
  const store = db.stores.find((s) => s.id === employee.store_id);
  const resolvedProfileAreaId = store
    ? (store.area_id || '').trim()
    : (employee.area_id || '').trim();
  const area = resolvedProfileAreaId
    ? db.areas.find((a) => a.id === resolvedProfileAreaId)
    : undefined;
  const handledStores = db.employee_handling_stores
    .filter((h) => h.employee_nip === employee.nip)
    .map((h) => {
      const st = db.stores.find((s) => s.id === h.store_id);
      return st ? formatStoreLabel(st) : h.store_id;
    });
  const parallelSummary = formatEmployeeParallelSummary(employee, db.positions);
  const parallelStartEnd = hasActiveParallelRole(employee)
    ? `${formatTrackDateDisplay(employee.parallel_start_date || employee.join_date)} – ${
        employee.parallel_end_date
          ? formatTrackDateDisplay(employee.parallel_end_date)
          : 'Masih Berlangsung'
      }`
    : '';

  const openCreateTrack = () => {
    setEditingTrackId(null);
    setTrackCategory('Utama');
    setEmploymentStatus(statusOptions[0] || employee.employment_status || 'Karyawan');
    setPositionId(employee.position_id || '');
    setStoreId(employee.store_id || '');
    setStartDate(new Date().toISOString().slice(0, 10));
    setIsOngoing(true);
    setEndDate('');
    setNotes('');
    setFormOpen(true);
  };

  const openEditTrack = (tr: EmployeeRoleTrack) => {
    setEditingTrackId(tr.id);
    setTrackCategory(tr.track_category);
    setEmploymentStatus(tr.employment_status);
    setPositionId(tr.position_id || '');
    setStoreId(tr.store_id || '');
    setStartDate(tr.start_date);
    setIsOngoing(!tr.end_date);
    setEndDate(tr.end_date || '');
    setNotes(tr.notes || '');
    setFormOpen(true);
  };

  const empDivisionId =
    (employee.division_id || '').trim() || (officialPos?.division_id || '').trim();

  const getAffiliatedPositionsForStore = (targetStoreId: string) => {
    const effectiveStoreId = (targetStoreId || '').trim() || (employee.store_id || '').trim();
    const targetStore = effectiveStoreId
      ? db.stores.find((s) => s.id === effectiveStoreId)
      : undefined;
    const locTypeId =
      (targetStore?.location_type_id || '').trim() ||
      (!targetStoreId ? (employee.location_type_id || '').trim() : '');
    const locTypeObj = locTypeId
      ? locationTypes.find((lt) => lt.id === locTypeId)
      : undefined;

    if (locTypeId) {
      const storeDivisions = divisions.filter(
        (d) => (d.location_type_id || '').trim() === locTypeId
      );
      if (empDivisionId && storeDivisions.some((d) => d.id === empDivisionId)) {
        const divObj = storeDivisions.find((d) => d.id === empDivisionId);
        return {
          positions: db.positions.filter(
            (p) => (p.division_id || '').trim() === empDivisionId
          ),
          contextLabel: [
            divObj ? formatDivisionLabel(divObj) : '',
            locTypeObj ? formatLocationTypeLabel(locTypeObj) : '',
          ]
            .filter(Boolean)
            .join(' · '),
        };
      }
      if (storeDivisions.length > 0) {
        const allowedDivIds = new Set(storeDivisions.map((d) => d.id));
        return {
          positions: db.positions.filter((p) =>
            allowedDivIds.has((p.division_id || '').trim())
          ),
          contextLabel: [
            storeDivisions.length === 1
              ? formatDivisionLabel(storeDivisions[0])
              : `${storeDivisions.length} Divisi`,
            locTypeObj ? formatLocationTypeLabel(locTypeObj) : '',
          ]
            .filter(Boolean)
            .join(' · '),
        };
      }
    }

    if (empDivisionId) {
      const divObj = divisions.find((d) => d.id === empDivisionId);
      return {
        positions: db.positions.filter(
          (p) => (p.division_id || '').trim() === empDivisionId
        ),
        contextLabel: divObj ? formatDivisionLabel(divObj) : '',
      };
    }

    return { positions: db.positions, contextLabel: '' };
  };

  const trackPositionScope = getAffiliatedPositionsForStore(storeId);
  const currentSelectedTrackPos = positionId
    ? db.positions.find((p) => p.id === positionId)
    : undefined;
  const showLegacyTrackPosOption =
    Boolean(editingTrackId && currentSelectedTrackPos) &&
    !trackPositionScope.positions.some((p) => p.id === currentSelectedTrackPos!.id);

  const handleTrackStoreChange = (nextStoreId: string) => {
    setStoreId(nextStoreId);
    const nextScope = getAffiliatedPositionsForStore(nextStoreId);
    if (positionId && !nextScope.positions.some((p) => p.id === positionId)) {
      setPositionId('');
    }
  };

  const handleCategoryChange = (nextCat: EmployeeRoleTrackCategory) => {
    setTrackCategory(nextCat);
    if (nextCat === 'Magang') {
      setEmploymentStatus('Magang');
    } else if (nextCat === 'Refresh') {
      setEmploymentStatus('Refresh');
    } else if (nextCat === 'PLT') {
      setEmploymentStatus('PLT');
    } else if (
      employmentStatus.toLowerCase() === 'magang' ||
      employmentStatus.toLowerCase() === 'refresh' ||
      employmentStatus.toLowerCase() === 'plt'
    ) {
      setEmploymentStatus(
        statusOptions.find((s) => s.toLowerCase() === 'karyawan') ||
          statusOptions[0] ||
          'Karyawan'
      );
    }
  };

  const handleSaveTrack = (e: React.FormEvent) => {
    e.preventDefault();
    if (!employmentStatus.trim()) {
      showToast('Validasi', 'Status peran wajib dipilih.', 'error');
      return;
    }
    if (
      (trackCategory === 'Magang' ||
        trackCategory === 'Refresh' ||
        trackCategory === 'PLT') &&
      !positionId
    ) {
      showToast(
        'Validasi',
        `Posisi ${trackCategory} wajib dipilih.`,
        'error'
      );
      return;
    }
    if (!startDate) {
      showToast('Validasi', 'Tanggal mulai wajib diisi.', 'error');
      return;
    }
    if (!isOngoing && !endDate) {
      showToast(
        'Validasi',
        'Tanggal selesai wajib diisi bila status sudah berakhir.',
        'error'
      );
      return;
    }
    if (!isOngoing && endDate && endDate < startDate) {
      showToast(
        'Validasi',
        'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.',
        'error'
      );
      return;
    }

    const nextEntry: EmployeeRoleTrack = {
      id: editingTrackId || newUuid(),
      employee_nip: employee.nip,
      track_category: trackCategory,
      employment_status: employmentStatus.trim(),
      position_id: positionId || undefined,
      store_id: storeId || undefined,
      start_date: startDate,
      end_date: isOngoing ? null : endDate,
      notes: notes.trim(),
      source_type: 'manual',
    };

    const previewResult = resolveTrackTimelineChange(
      db.employee_role_tracks || [],
      nextEntry,
      { fallbackEmployee: employee, editingTrackId }
    );
    const previewDerived = deriveEmployeeProfileFromTracks(
      employee,
      previewResult.nextEmpTracks,
      db.stores,
      db.positions,
      todayStr
    );

    mutateDb((prev) => {
      const currentEmp =
        prev.employees.find((em) => em.nip === employee.nip) || employee;
      const resolved = resolveTrackTimelineChange(
        prev.employee_role_tracks || [],
        nextEntry,
        { fallbackEmployee: currentEmp, editingTrackId }
      );
      const removedTrashEntries = resolved.removedTracks.map((rt) =>
        buildTrashEntry(currentUser, {
          entity_type: 'employee_role_track',
          record_scope: 'sub_item',
          entity_key: rt.id,
          module_name: 'Karyawan · Track Record',
          item_label: `${formatTrackEntryLabel(rt, prev.positions, false)} (${formatTrackDateDisplay(
            rt.start_date
          )})`,
          parent_ref: currentEmp.nip,
          parent_label: `${currentEmp.name} (NIP ${currentEmp.nip})`,
          related_summary: `Digantikan oleh ${formatTrackEntryLabel(
            nextEntry,
            prev.positions,
            false
          )}`,
          payload: { record: rt },
          store_id: rt.store_id || currentEmp.store_id,
          area_id: currentEmp.area_id,
        })
      );
      const derived = deriveEmployeeProfileFromTracks(
        currentEmp,
        resolved.nextEmpTracks,
        prev.stores,
        prev.positions,
        todayStr
      );
      const nextEmployees =
        derived.primaryChanged || derived.parallelChanged
          ? prev.employees.map((em) =>
              em.nip === currentEmp.nip ? derived.nextEmployee : em
            )
          : prev.employees;

      return {
        ...prev,
        employees: nextEmployees,
        employee_role_tracks: resolved.nextAllTracks,
        deleted_records:
          removedTrashEntries.length > 0
            ? [...removedTrashEntries, ...(prev.deleted_records || [])]
            : prev.deleted_records || [],
      };
    });

    setFormOpen(false);
    const adjCount = previewResult.adjustments.length;
    const syncedProfile =
      previewDerived.primaryChanged || previewDerived.parallelChanged;
    const detailParts: string[] = [];
    if (adjCount > 0) {
      detailParts.push(`${adjCount} riwayat lama otomatis disesuaikan`);
    }
    if (syncedProfile) {
      detailParts.push('profil karyawan disinkronkan');
    }
    showToast(
      'Track Record Disimpan',
      detailParts.length > 0
        ? `Riwayat ${formatTrackEntryLabel(nextEntry, db.positions, false)} disimpan (${detailParts.join(
            ' & '
          )}).`
        : `Riwayat ${formatTrackEntryLabel(nextEntry, db.positions, false)} berhasil disimpan.`
    );
  };

  const handleConfirmDeleteTrack = () => {
    if (!deleteTarget) return;
    const itemLabel = formatTrackEntryLabel(deleteTarget, db.positions, false);
    const hadProfileImpact = deleteImpactSummaries.length > 0;
    const entry = buildTrashEntry(currentUser, {
      entity_type: 'employee_role_track',
      record_scope: 'sub_item',
      entity_key: deleteTarget.id,
      module_name: 'Karyawan · Track Record',
      item_label: `${itemLabel} (${formatTrackDateDisplay(deleteTarget.start_date)})`,
      parent_ref: employee.nip,
      parent_label: `${employee.name} (NIP ${employee.nip})`,
      related_summary: deleteTarget.track_category,
      payload: { record: deleteTarget },
      store_id: deleteTarget.store_id || employee.store_id,
      area_id: employee.area_id,
    });

    mutateDb((prev) => {
      const nextTracks = (prev.employee_role_tracks || []).filter(
        (t) => t.id !== deleteTarget.id
      );
      const currentEmp =
        prev.employees.find((em) => em.nip === employee.nip) || employee;
      const empRemainingTracks = nextTracks.filter(
        (t) => t.employee_nip === employee.nip
      );
      const derived = deriveEmployeeProfileFromTracks(
        currentEmp,
        empRemainingTracks,
        prev.stores,
        prev.positions,
        todayStr
      );
      const nextEmployees =
        derived.primaryChanged || derived.parallelChanged
          ? prev.employees.map((em) =>
              em.nip === currentEmp.nip ? derived.nextEmployee : em
            )
          : prev.employees;

      return {
        ...prev,
        employees: nextEmployees,
        employee_role_tracks: nextTracks,
        deleted_records: [entry, ...(prev.deleted_records || [])],
      };
    });

    setDeleteTarget(null);
    showToast(
      'Dipindahkan ke Data Terhapus',
      hadProfileImpact
        ? `Riwayat "${itemLabel}" dipindah ke Data Terhapus dan profil karyawan otomatis disinkronkan.`
        : `Riwayat "${itemLabel}" dipindah ke Data Terhapus dan dapat di-Restore.`
    );
  };

  return (
    <>
      <Modal
        open={Boolean(employee)}
        onClose={onClose}
        title={`Detail Karyawan & Track Record · ${employee.name}`}
        subtitle={`NIP ${employee.nip}${employee.nickname ? ` · Panggilan: ${employee.nickname}` : ''}`}
        maxWidthClass="max-w-5xl"
      >
        <div className="space-y-5">
          {/* Detail Lengkap Karyawan */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800/80 pb-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                  NIP <strong className="text-slate-900 dark:text-slate-100">{employee.nip}</strong>
                </span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  Lahir: <strong className="text-slate-800 dark:text-slate-200">{formatTrackDateDisplay(employee.birth_date)}</strong>
                </span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Role Akses: <strong className="text-orange-700 dark:text-orange-400">{employee.role}</strong>
                </span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <SemanticStatusText
                  tone={employee.is_active ? 'success' : 'neutral'}
                  label={employee.is_active ? 'Aktif' : 'Non-Aktif'}
                />
              </div>
              {canManage && onEditEmployee && (
                <button
                  type="button"
                  onClick={() => onEditEmployee(employee)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Edit2 className="h-3 w-3 text-orange-600 dark:text-orange-400" />
                  Ubah Profil
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Peran Resmi &amp; Penugasan Paralel
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {employee.employment_status}
                  {officialPos ? ` · ${formatPositionLabel(officialPos)}` : ''}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Bergabung: {formatTrackDateDisplay(employee.join_date)}
                </p>
                {parallelSummary ? (
                  <div className="mt-1.5">
                    <p className="text-xs font-semibold text-orange-700 dark:text-orange-400">
                      {parallelSummary}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {parallelStartEnd}
                    </p>
                  </div>
                ) : null}
              </div>

              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Penempatan &amp; Toko Handling
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {store ? formatStoreLabel(store) : employee.store_id}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Area:{' '}
                  {area ? (
                    formatAreaLabel(area)
                  ) : (
                    <span className="italic text-slate-400 dark:text-slate-500">Tanpa Area</span>
                  )}
                </p>
                {hasActiveAssessmentStoreOverride(employee) && (() => {
                  const overrideStoreId = getEmployeeEffectiveAssessmentStoreId(employee);
                  const overrideStore = db.stores.find((s) => s.id === overrideStoreId);
                  return (
                    <p className="mt-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 break-words">
                      Toko Penilaian:{' '}
                      {overrideStore ? formatStoreLabel(overrideStore) : overrideStoreId}{' '}
                      <span className="font-mono font-normal text-slate-600 dark:text-slate-400 tabular-nums">
                        ·{' '}
                        {employee.assessment_store_until
                          ? `s/d ${formatTrackDateDisplay(employee.assessment_store_until)}`
                          : 'Manual'}
                      </span>
                    </p>
                  );
                })()}
                {handledStores.length > 0 && (
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 break-words">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Handling:</span>{' '}
                    {handledStores.join(', ')}
                  </p>
                )}
              </div>

              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Kontak
                </p>
                <p className="mt-1 text-xs font-medium text-slate-800 dark:text-slate-200 break-all">
                  {employee.email || '—'}
                </p>
                <p className="mt-0.5 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                  {employee.phone || '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Matriks Track Record Menyamping (Jan - Des per Tahun) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-4 py-3">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                  Matriks Track Record per Bulan &amp; Tahun
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Urutan perpindahan dalam bulan yang sama dipisah tanda{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">|</span>, sedangkan peran paralel aktif digabung tanda{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">+</span>.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {years.length > 1 && (
                  <div className="min-w-[140px]">
                    <SearchableSelect
                      ariaLabel="Filter tahun track record"
                      value={selectedYearFilter}
                      onChange={(val) => setSelectedYearFilter(val)}
                      options={[
                        { value: 'ALL', label: `Semua Tahun (${years.length})` },
                        ...years.map((y) => ({
                          value: String(y.year),
                          label: `Tahun ${y.year}`,
                        })),
                      ]}
                      align="right"
                    />
                  </div>
                )}
              </div>
            </div>

            {isSyntheticFallback && (
              <div className="border-b border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 px-4 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                Menampilkan ringkasan otomatis dari profil aktif saat ini. Klik{' '}
                <span className="font-semibold">+ Tambah Riwayat</span> di bawah bila ingin melengkapi riwayat historis bulan sebelumnya.
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="min-w-[80px] border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5 font-semibold whitespace-nowrap">
                      Tahun
                    </th>
                    {filteredYears[0]?.months.map((m) => (
                      <th
                        key={m.monthIndex}
                        className="min-w-[120px] border-r border-slate-100 dark:border-slate-800/70 px-3 py-2.5 font-semibold whitespace-nowrap last:border-r-0"
                      >
                        {m.monthLabel}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredYears.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="px-4 py-6 text-center text-slate-400 dark:text-slate-500">
                        Belum ada data Track Record.
                      </td>
                    </tr>
                  ) : (
                    filteredYears.map((yr) => (
                      <tr key={yr.year} className="align-top">
                        <td className="min-w-[80px] border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-3 font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                          {yr.year}
                        </td>
                        {yr.months.map((cell) => {
                          const nowDate = new Date();
                          const isCurrentMonthCell =
                            yr.year === nowDate.getFullYear() &&
                            cell.monthIndex === nowDate.getMonth();
                          const hasOngoingSegment = cell.segments.some((s) =>
                            isTrackActive(s.track)
                          );
                          const isActiveGreenCell =
                            isCurrentMonthCell && hasOngoingSegment;
                          const isSelected =
                            selectedCell?.year === yr.year &&
                            selectedCell.cell.monthIndex === cell.monthIndex;
                          const hasContent = Boolean(cell.displayText);
                          return (
                            <td
                              key={cell.monthIndex}
                              onClick={() =>
                                hasContent &&
                                setSelectedCell(
                                  isSelected ? null : { year: yr.year, cell }
                                )
                              }
                              title={
                                hasContent
                                  ? cell.segments
                                      .map((s) => `${s.label} (${s.dateRangeLabel})`)
                                      .join('\n')
                                  : undefined
                              }
                              className={`border-r border-slate-100 dark:border-slate-800/70 px-3 py-2.5 text-[11px] leading-snug last:border-r-0 transition-colors ${
                                hasContent
                                  ? isSelected
                                    ? 'bg-orange-50 dark:bg-orange-950/40 text-slate-900 dark:text-slate-100 cursor-pointer'
                                    : isActiveGreenCell
                                      ? 'bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 cursor-pointer'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 cursor-pointer'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            >
                              {hasContent ? (
                                <div className="space-y-0.5">
                                  {cell.utamaText && (
                                    <p
                                      className={
                                        isActiveGreenCell
                                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                          : 'font-medium text-slate-800 dark:text-slate-200'
                                      }
                                    >
                                      {cell.utamaText}
                                    </p>
                                  )}
                                  {cell.parallelText && (
                                    <p
                                      className={
                                        isActiveGreenCell
                                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                          : 'font-semibold text-orange-700 dark:text-orange-400'
                                      }
                                    >
                                      {cell.utamaText ? '+ ' : ''}
                                      {cell.parallelText}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span>—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {selectedCell && selectedCell.cell.segments.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 bg-orange-50/40 dark:bg-orange-950/30 px-4 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    Detail {selectedCell.cell.monthLabel} {selectedCell.year}:
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedCell(null)}
                    className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Tutup detail
                  </button>
                </div>
                <div className="mt-1 space-y-1">
                  {selectedCell.cell.segments.map((seg) => (
                    <p key={seg.track.id} className="text-[11px] text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">{seg.track.track_category}</span>
                      {' · '}
                      <span>{seg.label}</span>
                      {' · '}
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {seg.dateRangeLabel}
                      </span>
                      {seg.storeLabel ? ` · ${seg.storeLabel}` : ''}
                      {seg.track.notes ? ` · ${seg.track.notes}` : ''}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Linimasa Detail & Form Kelola Track Record */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-4 py-3">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                  Linimasa Riwayat Posisi, Status, Magang, Refresh &amp; PLT ({empTracks.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mencatat posisi apa saja yang pernah dijalani serta periode dari kapan sampai kapan.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={openCreateTrack}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Riwayat
                </button>
              )}
            </div>

            {canManage && formOpen && (
              <form
                onSubmit={handleSaveTrack}
                className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {editingTrackId
                      ? 'Ubah Entri Track Record'
                      : 'Tambah Entri Track Record Baru'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Kategori Riwayat *
                    </label>
                    <SearchableSelect
                      ariaLabel="Kategori Riwayat"
                      value={trackCategory}
                      onChange={(val) =>
                        handleCategoryChange(val as EmployeeRoleTrackCategory)
                      }
                      options={[
                        { value: 'Utama', label: 'Utama (Peran Resmi / Awal)' },
                        { value: 'Magang', label: 'Magang (Lintas Posisi)' },
                        { value: 'Refresh', label: 'Refresh (Lintas Posisi)' },
                        { value: 'PLT', label: 'PLT (Pelaksana Tugas)' },
                      ]}
                      searchable={false}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Status Karyawan *
                    </label>
                    <SearchableSelect
                      ariaLabel="Status Karyawan"
                      value={employmentStatus}
                      onChange={(val) => setEmploymentStatus(val)}
                      options={Array.from(
                        new Set([
                          ...statusOptions,
                          ...(employmentStatus ? [employmentStatus] : []),
                        ])
                      ).map((st) => ({ value: st, label: st }))}
                      searchPlaceholder="Cari status..."
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Posisi {trackCategory === 'Utama' ? '(Opsional tahap awal)' : '*'}
                    </label>
                    <SearchableSelect
                      ariaLabel="Posisi"
                      value={positionId}
                      onChange={(val) => setPositionId(val)}
                      options={[
                        {
                          value: '',
                          label:
                            trackPositionScope.positions.length === 0 && !showLegacyTrackPosOption
                              ? '-- Belum ada Posisi pada Divisi ini --'
                              : '-- Tanpa Posisi Spesifik --',
                        },
                        ...(showLegacyTrackPosOption && currentSelectedTrackPos
                          ? [
                              {
                                value: currentSelectedTrackPos.id,
                                label: `${formatPositionLabel(currentSelectedTrackPos)} (data lama)`,
                              },
                            ]
                          : []),
                        ...trackPositionScope.positions.map((p) => ({
                          value: p.id,
                          label: formatPositionLabel(p),
                        })),
                      ]}
                      searchPlaceholder="Cari posisi..."
                      searchable={true}
                    />
                    {trackPositionScope.contextLabel && (
                      <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                        Terfilter: {trackPositionScope.contextLabel}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Dari Tanggal *
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs font-mono"
                      required
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Sampai Tanggal
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={isOngoing}
                          onChange={(e) => {
                            setIsOngoing(e.target.checked);
                            if (e.target.checked) setEndDate('');
                          }}
                          className="accent-orange-600"
                        />
                        Masih Berlangsung
                      </label>
                    </div>
                    {isOngoing ? (
                      <div className="flex h-9 w-full items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-800/80 px-3 text-xs text-slate-500 dark:text-slate-400">
                        Aktif sampai sekarang
                      </div>
                    ) : (
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs font-mono"
                        required
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Lokasi Penempatan
                    </label>
                    <SearchableSelect
                      ariaLabel="Lokasi Penempatan"
                      value={storeId}
                      onChange={(val) => handleTrackStoreChange(val)}
                      options={[
                        { value: '', label: '-- Opsional / Mengikuti Profil --' },
                        ...db.stores.map((s) => ({
                          value: s.id,
                          label: formatStoreLabel(s),
                        })),
                      ]}
                      searchPlaceholder="Cari lokasi penempatan..."
                      searchable={true}
                    />
                  </div>
                </div>

                {timelinePreview &&
                  (timelinePreview.adjustments.length > 0 ||
                    timelinePreview.changedSummaries.length > 0 ||
                    timelinePreview.parallelBlockedByStatus) && (
                    <div className="rounded-lg border border-orange-200 dark:border-orange-900/70 bg-orange-50/70 dark:bg-orange-950/35 px-3.5 py-2.5 text-[11px] space-y-1.5">
                      <p className="font-semibold text-orange-800 dark:text-orange-300">
                        Pratinjau Penyesuaian Otomatis Sebelum Simpan
                      </p>
                      {timelinePreview.adjustments.length > 0 && (
                        <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                          {timelinePreview.adjustments.map((adj, idx) => {
                            const lbl = formatTrackEntryLabel(
                              adj.before,
                              db.positions,
                              false
                            );
                            const beforeRange = formatTrackRangeDisplay(adj.before);
                            if (adj.action === 'removed') {
                              return (
                                <li key={`${adj.before.id}-${idx}`}>
                                  <span className="font-semibold text-red-700 dark:text-red-400">
                                    Digantikan (masuk Data Terhapus):
                                  </span>{' '}
                                  {lbl}{' '}
                                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    ({beforeRange})
                                  </span>
                                </li>
                              );
                            }
                            if (adj.action === 'split' && adj.after && adj.extraAfter) {
                              return (
                                <li key={`${adj.before.id}-${idx}`}>
                                  <span className="font-semibold text-orange-700 dark:text-orange-400">
                                    Dipecah 2 segmen:
                                  </span>{' '}
                                  {lbl}{' '}
                                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    ({beforeRange})
                                  </span>{' '}
                                  →{' '}
                                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                    {formatTrackRangeDisplay(adj.after)}
                                  </span>{' '}
                                  &amp;{' '}
                                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                    {formatTrackRangeDisplay(adj.extraAfter)}
                                  </span>
                                </li>
                              );
                            }
                            return (
                              <li key={`${adj.before.id}-${idx}`}>
                                <span className="font-semibold text-orange-700 dark:text-orange-400">
                                  {adj.action === 'trimmed_end'
                                    ? 'Dipotong akhir periode:'
                                    : 'Digeser awal periode:'}
                                </span>{' '}
                                {lbl}{' '}
                                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  ({beforeRange})
                                </span>{' '}
                                →{' '}
                                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                  {adj.after ? formatTrackRangeDisplay(adj.after) : '-'}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {timelinePreview.changedSummaries.length > 0 && (
                        <div className="border-t border-orange-200/70 dark:border-orange-900/50 pt-1.5 text-slate-700 dark:text-slate-300">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            Sinkronisasi Profil Karyawan:
                          </span>{' '}
                          {timelinePreview.changedSummaries.join(' · ')}
                        </div>
                      )}
                      {timelinePreview.parallelBlockedByStatus && (
                        <p className="text-[10.5px] text-amber-700 dark:text-amber-300">
                          Catatan: Slot penugasan paralel di profil hanya aktif bila status resmi karyawan adalah <strong>Karyawan</strong>.
                        </p>
                      )}
                    </div>
                  )}

                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Catatan
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Contoh: Lulus masa Training, mulai penugasan Magang Kasir, atau promosi posisi"
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-9 rounded-lg bg-orange-600 px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                  >
                    Simpan Riwayat
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="min-w-[115px] px-4 py-2.5 font-semibold whitespace-nowrap">
                      Kategori
                    </th>
                    <th className="min-w-[190px] px-4 py-2.5 font-semibold">
                      Status &amp; Posisi
                    </th>
                    <th className="min-w-[190px] px-4 py-2.5 font-semibold whitespace-nowrap">
                      Periode
                    </th>
                    <th className="min-w-[140px] px-4 py-2.5 font-semibold">Toko</th>
                    <th className="min-w-[210px] px-4 py-2.5 font-semibold">Catatan</th>
                    {canManage && (
                      <th className="min-w-[90px] px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {empTracks.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManage ? 6 : 5}
                        className="px-4 py-6 text-center text-slate-400 dark:text-slate-500"
                      >
                        Belum ada catatan riwayat tersimpan di linimasa.
                      </td>
                    </tr>
                  ) : (
                    empTracks.map((tr) => {
                      const st = tr.store_id
                        ? db.stores.find((s) => s.id === tr.store_id)
                        : undefined;
                      const active = isTrackActive(tr);
                      return (
                        <tr
                          key={tr.id}
                          className={
                            active
                              ? 'align-top bg-emerald-50/50 dark:bg-emerald-950/35 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/50 border-l-2 border-l-emerald-500'
                              : 'align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                          }
                        >
                          <td className="px-4 py-2.5 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {tr.track_category}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={
                                  active
                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                    : 'font-medium text-slate-900 dark:text-slate-100'
                                }
                              >
                                {formatTrackEntryLabel(tr, db.positions, false)}
                              </span>
                              {active && (
                                <SemanticStatusText tone="success" label="Aktif" />
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 ${
                                active ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              <Calendar
                                className={`h-3 w-3 ${
                                  active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                                }`}
                              />
                              {formatTrackDateDisplay(tr.start_date)} –{' '}
                              {tr.end_date
                                ? formatTrackDateDisplay(tr.end_date)
                                : 'Masih Berlangsung'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                            {st ? formatStoreLabel(st) : '—'}
                          </td>
                          <td className="min-w-[210px] px-4 py-2.5 text-[11px] text-slate-600 dark:text-slate-400 whitespace-normal break-words leading-relaxed">
                            {tr.notes || '—'}
                          </td>
                          {canManage && (
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditTrack(tr)}
                                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer"
                                  title="Ubah riwayat"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(tr)}
                                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5 text-slate-400 dark:text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                                  title="Hapus riwayat"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteTrack}
        title="Hapus Riwayat Track Record"
        itemName={
          deleteTarget
            ? `${formatTrackEntryLabel(deleteTarget, db.positions, false)} (${formatTrackDateDisplay(deleteTarget.start_date)})`
            : undefined
        }
        description={
          deleteImpactSummaries.length > 0
            ? `Entri riwayat ini akan dipindahkan ke Data Terhapus (tetap dapat di-Restore). Profil karyawan akan ikut disinkronkan: ${deleteImpactSummaries.join(
                ' · '
              )}.`
            : 'Entri riwayat ini akan dipindahkan ke penampung Data Terhapus di menu Riwayat Perubahan dan tetap dapat di-Restore oleh SuperAdmin.'
        }
      />
    </>
  );
};
