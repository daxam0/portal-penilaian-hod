import React, { useCallback, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Edit2,
  Eye,
  Plus,
  Search,
  Store as StoreIcon,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import {
  formatAreaLabel,
  formatEmployeeParallelSummary,
  formatEmployeeStatusWithPosition,
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
  hasActiveParallelRole,
} from '../utils/formatters';
import { syncEmployeeTracksOnSave } from '../utils/employeeTracks';
import { getVisibleStoreIdsForUser } from '../utils/scoringEngine';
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
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

export const EmployeesPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [empOpen, setEmpOpen] = useState(false);
  const [editingEmpNip, setEditingEmpNip] = useState<string | null>(null);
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
    store_id: '',
    area_id: '',
    phone: '',
    email: '',
    role: 'User',
    is_active: true,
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
    const allowedAreaIds = new Set(scopedStores.map((s) => s.area_id));
    return db.areas.filter((a) => allowedAreaIds.has(a.id));
  }, [db.areas, scopedStores, visibleStoreIds]);

  const scopedEmployees = useMemo(() => {
    if (!currentUser) return [];
    if (!visibleStoreIds) return db.employees;
    return db.employees.filter((emp) => visibleStoreIds.includes(emp.store_id));
  }, [currentUser, db.employees, visibleStoreIds]);

  const employmentStatusOptions = getEmploymentStatusOptions(db);

  const employeeFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'is_active',
        label: 'Status Aktif',
        options: [
          { value: 'active', label: 'Aktif' },
          { value: 'inactive', label: 'Non-Aktif' },
        ],
      },
      {
        key: 'area_id',
        label: 'Area',
        options: scopedAreas.map((a) => ({
          value: a.id,
          label: formatAreaLabel(a),
        })),
      },
      {
        key: 'store_id',
        label: 'Toko',
        options: scopedStores.map((s) => ({
          value: s.id,
          label: formatStoreLabel(s),
        })),
      },
      {
        key: 'position_id',
        label: 'Posisi',
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
      },
    ],
    [scopedAreas, scopedStores, db.positions]
  );

  const employeeFilterFn = useCallback(
    (emp: Employee, searchLower: string, filters: Record<string, string>) => {
      if (filters.is_active === 'active' && !emp.is_active) return false;
      if (filters.is_active === 'inactive' && emp.is_active) return false;
      if (filters.area_id && emp.area_id !== filters.area_id) return false;
      if (filters.store_id && emp.store_id !== filters.store_id) return false;
      if (filters.position_id) {
        const matchesOfficial = emp.position_id === filters.position_id;
        const matchesParallel =
          hasActiveParallelRole(emp) && emp.parallel_position_id === filters.position_id;
        if (!matchesOfficial && !matchesParallel) return false;
      }

      if (!searchLower) return true;
      const pos = db.positions.find((p) => p.id === emp.position_id);
      const parallelPos = hasActiveParallelRole(emp)
        ? db.positions.find((p) => p.id === emp.parallel_position_id)
        : undefined;
      const store = db.stores.find((s) => s.id === emp.store_id);
      const area = db.areas.find((a) => a.id === emp.area_id);
      return (
        emp.name.toLowerCase().includes(searchLower) ||
        (emp.nickname || '').toLowerCase().includes(searchLower) ||
        emp.nip.toLowerCase().includes(searchLower) ||
        emp.email.toLowerCase().includes(searchLower) ||
        (emp.phone || '').toLowerCase().includes(searchLower) ||
        (pos ? formatPositionLabel(pos) : '').toLowerCase().includes(searchLower) ||
        (parallelPos
          ? `${emp.parallel_role_type} ${formatPositionLabel(parallelPos)}`
          : ''
        )
          .toLowerCase()
          .includes(searchLower) ||
        (store ? formatStoreLabel(store) : '').toLowerCase().includes(searchLower) ||
        (area ? formatAreaLabel(area) : '').toLowerCase().includes(searchLower)
      );
    },
    [db.positions, db.stores, db.areas]
  );

  const employeesTable = useTableState(scopedEmployees, {
    filterFn: employeeFilterFn,
  });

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
    const firstStore = placementStores[0] || db.stores[0];
    const today = new Date().toISOString().slice(0, 10);
    setEditingEmpNip(null);
    setEmpState({
      nip: '',
      name: '',
      nickname: '',
      position_id: db.positions[0]?.id || '',
      employment_status: employmentStatusOptions[0] || '',
      internship_type: '',
      parallel_role_type: '',
      parallel_position_id: '',
      parallel_start_date: '',
      parallel_end_date: '',
      join_date: today,
      birth_date: '1998-05-17',
      store_id: firstStore?.id || '',
      area_id: firstStore?.area_id || db.areas[0]?.id || '',
      phone: '',
      email: '',
      role: 'User',
      is_active: true,
    });
    setHandlingStoreIds([]);
    setTrackEffectiveDate(today);
    setAutoSyncTrack(true);
    setEmpOpen(true);
  };

  const openEmpEdit = (emp: Employee) => {
    setEditingEmpNip(emp.nip);
    setEmpState({
      ...structuredClone(emp),
      nickname: emp.nickname || '',
      parallel_role_type: emp.parallel_role_type || '',
      parallel_position_id: emp.parallel_position_id || '',
      parallel_start_date: emp.parallel_start_date || '',
      parallel_end_date: emp.parallel_end_date || '',
    });
    setHandlingStoreIds(
      db.employee_handling_stores
        .filter((h) => h.employee_nip === emp.nip)
        .map((h) => h.store_id)
    );
    setTrackEffectiveDate(new Date().toISOString().slice(0, 10));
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

  const handleSaveEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!empState.nip.trim() || !empState.name.trim() || !empState.email.trim()) {
      showToast('Validasi', 'NIP, Nama, dan Email wajib diisi.', 'error');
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

    const cleanEmp: Employee = {
      ...empState,
      nip: cleanNip,
      name: empState.name.trim(),
      nickname: (empState.nickname || '').trim(),
      email: empState.email.trim(),
      phone: empState.phone.trim(),
      parallel_role_type: hasParallel ? empState.parallel_role_type : '',
      parallel_position_id: hasParallel ? empState.parallel_position_id || '' : '',
      parallel_start_date: hasParallel ? empState.parallel_start_date || '' : '',
      parallel_end_date: hasParallel ? empState.parallel_end_date || '' : '',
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

      const filteredHandling = prev.employee_handling_stores.filter(
        (h) => h.employee_nip !== cleanEmp.nip
      );
      const effectiveHandling =
        cleanEmp.role === 'SuperUser' || cleanEmp.role === 'Admin'
          ? handlingStoreIds
          : [];
      const newHandling = effectiveHandling.map((stId) => ({
        id: newUuid(),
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
  };

  const toggleEmployeeActive = (emp: Employee) => {
    const nextActive = !emp.is_active;
    mutateDb((prev) => ({
      ...prev,
      employees: prev.employees.map((em) =>
        em.nip === emp.nip ? { ...em, is_active: nextActive } : em
      ),
    }));
    showToast(
      nextActive ? 'Karyawan Diaktifkan' : 'Karyawan Dinonaktifkan',
      `${emp.name} kini berstatus ${
        nextActive
          ? 'Aktif (tampil saat set Penilaian)'
          : 'Non-Aktif (tidak tampil saat set Penilaian)'
      }.`,
      nextActive ? 'success' : 'info'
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
          <button
            type="button"
            onClick={openEmpCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Karyawan
          </button>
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
              <h2 className="text-sm font-bold text-slate-900">
                Daftar Karyawan ({scopedEmployees.length})
              </h2>
            }
            search={employeesTable.search}
            onSearchChange={employeesTable.setSearch}
            searchPlaceholder="Cari nama, panggilan, NIP, kontak..."
            filterFields={employeeFilterFields}
            appliedFilters={employeesTable.appliedFilters}
            onApplyFilters={employeesTable.setAppliedFilters}
            onResetFilters={employeesTable.resetFilters}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[95px] px-4 py-3 font-semibold whitespace-nowrap">
                    NIP
                  </th>
                  <th className="min-w-[170px] px-4 py-3 font-semibold">Nama</th>
                  <th className="min-w-[170px] px-4 py-3 font-semibold">Posisi</th>
                  <th className="min-w-[140px] px-4 py-3 font-semibold">Toko</th>
                  <th className="min-w-[115px] px-4 py-3 font-semibold">Area</th>
                  <th className="min-w-[105px] px-4 py-3 font-semibold whitespace-nowrap">
                    Aktif
                  </th>
                  <th className="min-w-[95px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employeesTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={7}
                    message="Tidak ada karyawan yang cocok dengan pencarian atau filter."
                    onReset={employeesTable.resetAll}
                  />
                ) : (
                  employeesTable.paginatedItems.map((emp) => {
                    const pos = db.positions.find((p) => p.id === emp.position_id);
                    const parallelText = formatEmployeeParallelSummary(emp, db.positions);
                    const store = db.stores.find((s) => s.id === emp.store_id);
                    const area = db.areas.find((a) => a.id === emp.area_id);

                    return (
                      <tr
                        key={emp.nip}
                        className={
                          emp.is_active
                            ? 'hover:bg-slate-50/70'
                            : 'bg-slate-50/60 opacity-75 hover:bg-slate-100/60'
                        }
                      >
                        <td className="px-4 py-3 font-mono text-[11px] font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {emp.nip}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setProfileModalNip(emp.nip)}
                            className="text-left font-semibold text-slate-900 hover:text-orange-700 cursor-pointer break-words"
                          >
                            {emp.name}
                            {emp.nickname?.trim() ? (
                              <span className="ml-1 font-normal text-slate-500">
                                ({emp.nickname.trim()})
                              </span>
                            ) : null}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-slate-800 break-words">
                            {pos ? formatPositionLabel(pos) : emp.position_id}
                          </p>
                          <p className="text-[11px] text-slate-500 break-words">
                            {formatEmployeeStatusWithPosition(
                              emp.employment_status,
                              pos?.name
                            )}
                            {parallelText ? (
                              <span className="font-semibold text-orange-700">
                                {' · '}
                                {parallelText}
                              </span>
                            ) : null}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-800 break-words">
                          {store ? formatStoreLabel(store) : emp.store_id}
                        </td>
                        <td className="px-4 py-3 text-slate-600 break-words">
                          {area ? formatAreaLabel(area) : '—'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={emp.is_active}
                              aria-label={`Ubah status aktif ${emp.name}`}
                              onClick={() => toggleEmployeeActive(emp)}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                                emp.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                  emp.is_active ? 'translate-x-4.5' : 'translate-x-1'
                                }`}
                              />
                            </button>
                            <span
                              className={`text-[11px] font-semibold ${
                                emp.is_active ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {emp.is_active ? 'Aktif' : 'Non-Aktif'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setProfileModalNip(emp.nip)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1.5 @4xl:px-2.5 @4xl:py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              title={`Detail & Track Record ${emp.name}`}
                              aria-label={`Detail & Track Record ${emp.name}`}
                            >
                              <Eye className="h-3.5 w-3.5 text-slate-600" />
                              <span className="hidden @4xl:inline">Detail</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEmpEdit(emp)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1.5 @4xl:px-2.5 @4xl:py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              title={`Ubah ${emp.name}`}
                              aria-label={`Ubah ${emp.name}`}
                            >
                              <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                              <span className="hidden @4xl:inline">Ubah</span>
                            </button>
                            {emp.nip !== currentUser.nip && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(emp)}
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                title={`Hapus ${emp.name}`}
                                aria-label={`Hapus ${emp.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                NIP (Primary Key) *
              </label>
              <input
                type="text"
                value={empState.nip}
                disabled={Boolean(editingEmpNip)}
                onChange={(e) => setEmpState({ ...empState, nip: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono disabled:bg-slate-100"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap *
              </label>
              <input
                type="text"
                value={empState.name}
                onChange={(e) => setEmpState({ ...empState, name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Panggilan
              </label>
              <input
                type="text"
                value={empState.nickname || ''}
                onChange={(e) => setEmpState({ ...empState, nickname: e.target.value })}
                placeholder="Contoh: Raissa"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Posisi
              </label>
              <select
                value={empState.position_id}
                onChange={(e) =>
                  setEmpState({ ...empState, position_id: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                {db.positions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatPositionLabel(p)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Status Karyawan
              </label>
              <select
                required
                value={empState.employment_status}
                onChange={(e) => {
                  const nextStatus = e.target.value as EmploymentStatus;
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
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                {employmentStatusOptions.length === 0 &&
                !(editingEmpNip && empState.employment_status) ? (
                  <option value="">-- Belum ada Status Karyawan --</option>
                ) : (
                  Array.from(
                    new Set([
                      ...employmentStatusOptions,
                      ...(editingEmpNip && empState.employment_status
                        ? [empState.employment_status]
                        : []),
                    ])
                  ).map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jenis User (Role)
              </label>
              <select
                value={empState.role}
                onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                {selectableRoles.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mulai Bergabung
              </label>
              <input
                type="date"
                value={empState.join_date}
                onChange={(e) => setEmpState({ ...empState, join_date: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Lahir (Password Default yyyymmdd)
              </label>
              <input
                type="date"
                value={empState.birth_date}
                onChange={(e) =>
                  setEmpState({ ...empState, birth_date: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Toko Penempatan {editingEmpNip ? '(Mutasi Toko)' : ''}
              </label>
              <select
                value={empState.store_id}
                onChange={(e) => {
                  const st = db.stores.find((s) => s.id === e.target.value);
                  setEmpState({
                    ...empState,
                    store_id: e.target.value,
                    area_id: st?.area_id || empState.area_id,
                  });
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                {db.stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatStoreLabel(s)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Area
              </label>
              <select
                value={empState.area_id}
                onChange={(e) => setEmpState({ ...empState, area_id: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                {db.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatAreaLabel(a)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email *
              </label>
              <input
                type="email"
                value={empState.email}
                onChange={(e) => setEmpState({ ...empState, email: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nomor HP
              </label>
              <input
                type="text"
                value={empState.phone}
                onChange={(e) => setEmpState({ ...empState, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          {empState.employment_status.trim().toLowerCase() === 'karyawan' && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    Penugasan Paralel Aktif (Magang / PLT)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Posisi resmi tetap tersimpan agar dapat menilai sesuai jabatan asli sambil menjalani Magang atau PLT.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={
                    empState.parallel_role_type === 'Magang' ||
                    empState.parallel_role_type === 'PLT'
                  }
                  onClick={() => {
                    const currentlyOn =
                      empState.parallel_role_type === 'Magang' ||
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
                      const defaultPos =
                        db.positions.find((p) => p.id !== empState.position_id)?.id ||
                        db.positions[0]?.id ||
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
                    empState.parallel_role_type === 'PLT'
                      ? 'bg-orange-600'
                      : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      empState.parallel_role_type === 'Magang' ||
                      empState.parallel_role_type === 'PLT'
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {(empState.parallel_role_type === 'Magang' ||
                empState.parallel_role_type === 'PLT') && (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Jenis Penugasan Paralel *
                    </label>
                    <select
                      value={empState.parallel_role_type}
                      onChange={(e) =>
                        setEmpState({
                          ...empState,
                          parallel_role_type: e.target.value as ParallelRoleType,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                    >
                      <option value="Magang">Magang</option>
                      <option value="PLT">PLT (Pelaksana Tugas)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Posisi {empState.parallel_role_type} *
                    </label>
                    <select
                      value={empState.parallel_position_id || ''}
                      onChange={(e) =>
                        setEmpState({
                          ...empState,
                          parallel_position_id: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                      required
                    >
                      <option value="">-- Pilih Posisi --</option>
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
                      value={empState.parallel_start_date || ''}
                      onChange={(e) =>
                        setEmpState({
                          ...empState,
                          parallel_start_date: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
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
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {editingEmpNip && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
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
                  <span className="text-[11px] font-medium text-slate-600">
                    Tanggal Efektif:
                  </span>
                  <input
                    type="date"
                    value={trackEffectiveDate}
                    onChange={(e) => setTrackEffectiveDate(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div>
              <p className="text-xs font-semibold text-slate-800">Status Aktif Karyawan</p>
              <p className="text-[11px] text-slate-500">
                {empState.is_active
                  ? 'Aktif — Karyawan muncul sebagai pilihan saat set Penilaian.'
                  : 'Non-Aktif — Karyawan tidak muncul saat set Penilaian.'}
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
                empState.is_active ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  empState.is_active ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {(empState.role === 'SuperUser' || empState.role === 'Admin') && (
            <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <StoreIcon className="h-3.5 w-3.5 text-orange-600" />
                    Toko Handling ({empState.role === 'SuperUser' ? 'Maks. 1 Toko' : 'Multi-Toko'})
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-50 cursor-pointer"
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
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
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
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={handlingSearch}
              onChange={(e) => setHandlingSearch(e.target.value)}
              placeholder="Cari kode toko, nama toko, atau area..."
              className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-2 text-xs text-slate-800 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {filteredHandlingModalStores.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-400">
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
                      checked ? 'bg-orange-50/70' : 'hover:bg-slate-50'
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
                        <p className="font-semibold text-slate-900 truncate">
                          {formatStoreLabel(st)}
                        </p>
                        {area && (
                          <p className="text-[11px] text-slate-500 truncate">
                            {formatAreaLabel(area)}
                          </p>
                        )}
                      </div>
                    </div>
                    {checked && <Check className="h-4 w-4 text-orange-600 shrink-0" />}
                  </label>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-500 font-mono tabular-nums">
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
