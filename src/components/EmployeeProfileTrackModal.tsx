import React, { useMemo, useState } from 'react';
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
  formatEmployeeParallelSummary,
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
  hasActiveParallelRole,
} from '../utils/formatters';
import {
  computeYearlyTrackMatrix,
  formatTrackDateDisplay,
  formatTrackEntryLabel,
  type TrackMonthCell,
} from '../utils/employeeTracks';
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

  if (!employee) return null;

  const statusOptions = getEmploymentStatusOptions(db);
  const officialPos = db.positions.find((p) => p.id === employee.position_id);
  const store = db.stores.find((s) => s.id === employee.store_id);
  const area = db.areas.find((a) => a.id === employee.area_id);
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

  const handleCategoryChange = (nextCat: EmployeeRoleTrackCategory) => {
    setTrackCategory(nextCat);
    if (nextCat === 'Magang') {
      setEmploymentStatus('Magang');
    } else if (nextCat === 'PLT') {
      setEmploymentStatus('PLT');
    } else if (
      employmentStatus.toLowerCase() === 'magang' ||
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
    if ((trackCategory === 'Magang' || trackCategory === 'PLT') && !positionId) {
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
    };

    mutateDb((prev) => {
      const current = prev.employee_role_tracks || [];
      const exists = editingTrackId
        ? current.some((t) => t.id === editingTrackId)
        : false;
      const nextTracks = exists
        ? current.map((t) => (t.id === editingTrackId ? nextEntry : t))
        : [...current, nextEntry];
      return {
        ...prev,
        employee_role_tracks: nextTracks,
      };
    });

    setFormOpen(false);
    showToast(
      'Track Record Disimpan',
      `Riwayat ${formatTrackEntryLabel(nextEntry, db.positions, false)} berhasil disimpan.`
    );
  };

  const handleConfirmDeleteTrack = () => {
    if (!deleteTarget) return;
    const itemLabel = formatTrackEntryLabel(deleteTarget, db.positions, false);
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

    mutateDb((prev) => ({
      ...prev,
      employee_role_tracks: (prev.employee_role_tracks || []).filter(
        (t) => t.id !== deleteTarget.id
      ),
      deleted_records: [entry, ...(prev.deleted_records || [])],
    }));

    setDeleteTarget(null);
    showToast(
      'Dipindahkan ke Data Terhapus',
      `Riwayat "${itemLabel}" dipindah ke Data Terhapus dan dapat di-Restore.`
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
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="font-mono text-slate-700 tabular-nums">
                  NIP <strong className="text-slate-900">{employee.nip}</strong>
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600 font-mono tabular-nums">
                  Lahir: <strong className="text-slate-800">{formatTrackDateDisplay(employee.birth_date)}</strong>
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600">
                  Role Akses: <strong className="text-orange-700">{employee.role}</strong>
                </span>
                <span className="text-slate-300" aria-hidden="true">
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <Edit2 className="h-3 w-3 text-orange-600" />
                  Ubah Profil
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Peran Resmi &amp; Penugasan Paralel
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {employee.employment_status}
                  {officialPos ? ` · ${formatPositionLabel(officialPos)}` : ''}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  Bergabung: {formatTrackDateDisplay(employee.join_date)}
                </p>
                {parallelSummary ? (
                  <div className="mt-1.5">
                    <p className="text-xs font-semibold text-orange-700">
                      {parallelSummary}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {parallelStartEnd}
                    </p>
                  </div>
                ) : null}
              </div>

              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Penempatan &amp; Toko Handling
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {store ? formatStoreLabel(store) : employee.store_id}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Area: {area ? formatAreaLabel(area) : '—'}
                </p>
                {handledStores.length > 0 && (
                  <p className="mt-1 text-[11px] text-slate-600 break-words">
                    <span className="font-semibold text-slate-700">Handling:</span>{' '}
                    {handledStores.join(', ')}
                  </p>
                )}
              </div>

              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Kontak
                </p>
                <p className="mt-1 text-xs font-medium text-slate-800 break-all">
                  {employee.email || '—'}
                </p>
                <p className="mt-0.5 text-xs font-mono text-slate-600 tabular-nums">
                  {employee.phone || '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Matriks Track Record Menyamping (Jan - Des per Tahun) */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Matriks Track Record per Bulan &amp; Tahun
                </h3>
                <p className="text-[11px] text-slate-500">
                  Urutan perpindahan dalam bulan yang sama dipisah tanda{' '}
                  <span className="font-mono font-semibold text-slate-700">|</span>, sedangkan peran paralel aktif digabung tanda{' '}
                  <span className="font-mono font-semibold text-slate-700">+</span>.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {years.length > 1 && (
                  <select
                    value={selectedYearFilter}
                    onChange={(e) => setSelectedYearFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                    aria-label="Filter tahun track record"
                  >
                    <option value="ALL">Semua Tahun ({years.length})</option>
                    {years.map((y) => (
                      <option key={y.year} value={String(y.year)}>
                        Tahun {y.year}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {isSyntheticFallback && (
              <div className="border-b border-amber-200 bg-amber-50/70 px-4 py-2 text-[11px] text-amber-800">
                Menampilkan ringkasan otomatis dari profil aktif saat ini. Klik{' '}
                <span className="font-semibold">+ Tambah Riwayat</span> di bawah bila ingin melengkapi riwayat historis bulan sebelumnya.
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="min-w-[80px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap">
                      Tahun
                    </th>
                    {filteredYears[0]?.months.map((m) => (
                      <th
                        key={m.monthIndex}
                        className="min-w-[120px] border-r border-slate-100 px-3 py-2.5 font-semibold whitespace-nowrap last:border-r-0"
                      >
                        {m.monthLabel}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredYears.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="px-4 py-6 text-center text-slate-400">
                        Belum ada data Track Record.
                      </td>
                    </tr>
                  ) : (
                    filteredYears.map((yr) => (
                      <tr key={yr.year} className="align-top">
                        <td className="min-w-[80px] border-r border-slate-200 bg-white px-3 py-3 font-mono text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap">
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
                              className={`border-r border-slate-100 px-3 py-2.5 text-[11px] leading-snug last:border-r-0 transition-colors ${
                                hasContent
                                  ? isSelected
                                    ? 'bg-orange-50 text-slate-900 cursor-pointer'
                                    : isActiveGreenCell
                                      ? 'bg-emerald-50/70 hover:bg-emerald-50 text-emerald-900 cursor-pointer'
                                      : 'hover:bg-slate-50 text-slate-800 cursor-pointer'
                                  : 'text-slate-300'
                              }`}
                            >
                              {hasContent ? (
                                <div className="space-y-0.5">
                                  {cell.utamaText && (
                                    <p
                                      className={
                                        isActiveGreenCell
                                          ? 'font-semibold text-emerald-700'
                                          : 'font-medium text-slate-800'
                                      }
                                    >
                                      {cell.utamaText}
                                    </p>
                                  )}
                                  {cell.parallelText && (
                                    <p
                                      className={
                                        isActiveGreenCell
                                          ? 'font-semibold text-emerald-700'
                                          : 'font-semibold text-orange-700'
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
              <div className="border-t border-slate-200 bg-orange-50/40 px-4 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-slate-800">
                    Detail {selectedCell.cell.monthLabel} {selectedCell.year}:
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedCell(null)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Tutup detail
                  </button>
                </div>
                <div className="mt-1 space-y-1">
                  {selectedCell.cell.segments.map((seg) => (
                    <p key={seg.track.id} className="text-[11px] text-slate-700">
                      <span className="font-semibold">{seg.track.track_category}</span>
                      {' · '}
                      <span>{seg.label}</span>
                      {' · '}
                      <span className="font-mono tabular-nums text-slate-500">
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
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Linimasa Riwayat Posisi, Status, Magang &amp; PLT ({empTracks.length})
                </h3>
                <p className="text-[11px] text-slate-500">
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
                className="border-b border-slate-200 bg-slate-50/60 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-800">
                    {editingTrackId
                      ? 'Ubah Entri Track Record'
                      : 'Tambah Entri Track Record Baru'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Kategori Riwayat *
                    </label>
                    <select
                      value={trackCategory}
                      onChange={(e) =>
                        handleCategoryChange(e.target.value as EmployeeRoleTrackCategory)
                      }
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                    >
                      <option value="Utama">Utama (Peran Resmi / Awal)</option>
                      <option value="Magang">Magang (Lintas Posisi)</option>
                      <option value="PLT">PLT (Pelaksana Tugas)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Status Karyawan *
                    </label>
                    <select
                      value={employmentStatus}
                      onChange={(e) => setEmploymentStatus(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                      required
                    >
                      {Array.from(
                        new Set([
                          ...statusOptions,
                          ...(employmentStatus ? [employmentStatus] : []),
                        ])
                      ).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Posisi {trackCategory === 'Utama' ? '(Opsional tahap awal)' : '*'}
                    </label>
                    <select
                      value={positionId}
                      onChange={(e) => setPositionId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                    >
                      <option value="">-- Tanpa Posisi Spesifik --</option>
                      {db.positions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatPositionLabel(p)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Dari Tanggal *
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-mono"
                      required
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Sampai Tanggal
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer whitespace-nowrap">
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
                      <div className="flex h-9 w-full items-center rounded-lg border border-slate-200 bg-slate-100/80 px-3 text-xs text-slate-500">
                        Aktif sampai sekarang
                      </div>
                    ) : (
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-mono"
                        required
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Toko Penempatan
                    </label>
                    <select
                      value={storeId}
                      onChange={(e) => setStoreId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                    >
                      <option value="">-- Opsional / Mengikuti Profil --</option>
                      {db.stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatStoreLabel(s)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Catatan
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Contoh: Lulus masa Training, mulai penugasan Magang Kasir, atau promosi posisi"
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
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
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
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
                <tbody className="divide-y divide-slate-100">
                  {empTracks.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManage ? 6 : 5}
                        className="px-4 py-6 text-center text-slate-400"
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
                              ? 'align-top bg-emerald-50/50 hover:bg-emerald-50/80 border-l-2 border-l-emerald-500'
                              : 'align-top hover:bg-slate-50/70'
                          }
                        >
                          <td className="px-4 py-2.5 font-semibold text-slate-700 whitespace-nowrap">
                            {tr.track_category}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={
                                  active
                                    ? 'font-semibold text-emerald-700'
                                    : 'font-medium text-slate-900'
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
                                active ? 'font-semibold text-emerald-700' : 'text-slate-600'
                              }`}
                            >
                              <Calendar
                                className={`h-3 w-3 ${
                                  active ? 'text-emerald-600' : 'text-slate-400'
                                }`}
                              />
                              {formatTrackDateDisplay(tr.start_date)} –{' '}
                              {tr.end_date
                                ? formatTrackDateDisplay(tr.end_date)
                                : 'Masih Berlangsung'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {st ? formatStoreLabel(st) : '—'}
                          </td>
                          <td className="min-w-[210px] px-4 py-2.5 text-[11px] text-slate-600 whitespace-normal break-words leading-relaxed">
                            {tr.notes || '—'}
                          </td>
                          {canManage && (
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditTrack(tr)}
                                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-orange-600 cursor-pointer"
                                  title="Ubah riwayat"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(tr)}
                                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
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
        description="Entri riwayat ini akan dipindahkan ke penampung Data Terhapus di menu Riwayat Perubahan dan tetap dapat di-Restore oleh SuperAdmin."
      />
    </>
  );
};
