import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCheck,
  FileText,
  FolderOpen,
  History,
  LayoutGrid,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useApp, type PendingNavTarget } from '../context/AppContext';
import type { MenuId } from '../types';
import type { ConfigTab } from '../utils/routes';
import {
  getEmployeeEffectiveAssessmentStoreId,
  getVisibleStoreIdsForUser,
  hasActiveAssessmentStoreOverride,
} from '../utils/scoringEngine';
import { getScheduleMassStoreIds } from '../utils/massPlacement';
import {
  formatAreaLabel,
  formatDivisionLabel,
  formatLocationTypeLabel,
  formatPositionLabel,
  formatStoreLabel,
} from '../utils/formatters';

interface SearchResultItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  target: Omit<PendingNavTarget, 'nonce'>;
  icon: 'menu' | 'employee' | 'task' | 'schedule' | 'doc' | 'folder' | 'config' | 'history';
}

const MENU_SEARCH_ITEMS: Array<{
  menu: MenuId;
  label: string;
  subtitle: string;
  keywords: string;
}> = [
  { menu: 'dashboard', label: 'Dashboard Penilaian', subtitle: 'Ringkasan & analitik penilaian', keywords: 'beranda home compare statistik' },
  { menu: 'employees', label: 'Karyawan', subtitle: 'Data master karyawan & riwayat', keywords: 'pegawai staf nip mutasi' },
  { menu: 'my-assessments', label: 'Penilaian', subtitle: 'Tugas penilaian saya', keywords: 'tugas menilai kuesioner nilai' },
  { menu: 'scheduled-assessments', label: 'Penilaian Terjadwal', subtitle: 'Jadwal & matriks penilai', keywords: 'jadwal periode monitoring refresh' },
  { menu: 'group-assessments', label: 'Grup Asesment', subtitle: 'Pengelompokan jadwal asesmen', keywords: 'grup asesmen batch' },
  { menu: 'assessments', label: 'Instrumen Penilaian', subtitle: 'Master kuesioner & bobot', keywords: 'instrumen form kuesioner' },
  { menu: 'assessment-standards', label: 'Standar Penilaian', subtitle: 'Standar kelayakan & ambang nilai', keywords: 'standar nilai lulus' },
  { menu: 'assessment-groups', label: 'Kelompok Penilaian', subtitle: 'Kategori kelompok penilaian', keywords: 'kelompok folder penilaian' },
  { menu: 'questions', label: 'Pertanyaan', subtitle: 'Bank soal & indikator', keywords: 'soal pertanyaan indikator' },
  { menu: 'question-groups', label: 'Kelompok Pertanyaan', subtitle: 'Kategori kelompok soal', keywords: 'grup soal kategori' },
  { menu: 'answer-options', label: 'Pilihan Jawaban', subtitle: 'Master opsi & skala jawaban', keywords: 'opsi jawaban skor' },
  { menu: 'activity-logs', label: 'Riwayat Perubahan', subtitle: 'Log audit & data terhapus', keywords: 'log audit sampah trash hapus' },
  { menu: 'configuration', label: 'Konfigurasi Sistem', subtitle: 'Master area, toko, divisi & posisi', keywords: 'pengaturan setting master' },
];

const CONFIG_TAB_SEARCH_ITEMS: Array<{
  tab: ConfigTab;
  label: string;
  subtitle: string;
  keywords: string;
}> = [
  { tab: 'areas', label: 'Area', subtitle: 'Konfigurasi · Master Area', keywords: 'wilayah regional' },
  { tab: 'location-types', label: 'Jenis Lokasi', subtitle: 'Konfigurasi · Tipe lokasi penempatan', keywords: 'tipe lokasi toko kantor' },
  { tab: 'divisions', label: 'Divisi', subtitle: 'Konfigurasi · Master Divisi', keywords: 'departemen unit' },
  { tab: 'stores', label: 'Lokasi Penempatan', subtitle: 'Konfigurasi · Daftar Toko & Lokasi', keywords: 'toko cabang outlet store' },
  { tab: 'positions', label: 'Posisi', subtitle: 'Konfigurasi · Master Jabatan & Posisi', keywords: 'jabatan role posisi' },
  { tab: 'employment-statuses', label: 'Status Karyawan', subtitle: 'Konfigurasi · Status kepegawaian', keywords: 'karyawan training magang refresh plt' },
  { tab: 'presence-rubrics', label: 'Nilai Presensi', subtitle: 'Konfigurasi · Rubrik presensi', keywords: 'absen telat alpha presensi' },
  { tab: 'assessor-access', label: 'Hak Akses Penilai', subtitle: 'Konfigurasi · Aturan penilai lintas kelompok', keywords: 'akses permission penilai' },
];

function renderResultIcon(icon: SearchResultItem['icon']) {
  const cls = 'h-4 w-4 text-slate-400 dark:text-slate-500 shrink-0';
  switch (icon) {
    case 'employee':
      return <Users className={cls} />;
    case 'task':
      return <ClipboardCheck className={cls} />;
    case 'schedule':
      return <FileText className={cls} />;
    case 'folder':
      return <FolderOpen className={cls} />;
    case 'config':
      return <Settings className={cls} />;
    case 'history':
      return <History className={cls} />;
    case 'doc':
      return <FileText className={cls} />;
    default:
      return <LayoutGrid className={cls} />;
  }
}

export const TopBarSearch: React.FC = () => {
  const { db, currentUser, canAccessMenu, navigateToTarget } = useApp();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const desktopInputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const mobilePanelRef = useRef<HTMLDivElement | null>(null);

  const visibleStoreIds = useMemo(
    () => (currentUser ? getVisibleStoreIdsForUser(currentUser, db) : null),
    [currentUser, db]
  );

  // Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileOpen(true);
          setTimeout(() => mobileInputRef.current?.focus(), 20);
        } else {
          setOpen(true);
          desktopInputRef.current?.focus();
          desktopInputRef.current?.select();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  // Close desktop dropdown on outside click
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  // Close mobile search sheet on outside click
  useEffect(() => {
    if (!mobileOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        mobilePanelRef.current &&
        !mobilePanelRef.current.contains(target) &&
        containerRef.current &&
        !containerRef.current.contains(target)
      ) {
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [mobileOpen]);

  const results = useMemo<SearchResultItem[]>(() => {
    if (!currentUser) return [];
    const q = query.trim().toLowerCase();

    // Default quick links when search is focused & empty
    if (!q) {
      return MENU_SEARCH_ITEMS.filter((m) => canAccessMenu(m.menu))
        .slice(0, 6)
        .map((m) => ({
          id: `menu-${m.menu}`,
          group: 'Akses Cepat',
          title: m.label,
          subtitle: m.subtitle,
          target: { menu: m.menu },
          icon: m.menu === 'configuration' ? 'config' : m.menu === 'activity-logs' ? 'history' : 'menu',
        }));
    }

    const items: SearchResultItem[] = [];
    const pushLimited = (bucket: SearchResultItem[], max = 5) => {
      items.push(...bucket.slice(0, max));
    };

    // 1. Menus & Config tabs
    const menuMatches: SearchResultItem[] = [];
    for (const m of MENU_SEARCH_ITEMS) {
      if (!canAccessMenu(m.menu)) continue;
      if (`${m.label} ${m.subtitle} ${m.keywords}`.toLowerCase().includes(q)) {
        menuMatches.push({
          id: `menu-${m.menu}`,
          group: 'Menu',
          title: m.label,
          subtitle: m.subtitle,
          target: { menu: m.menu },
          icon: m.menu === 'configuration' ? 'config' : m.menu === 'activity-logs' ? 'history' : 'menu',
        });
      }
    }
    if (canAccessMenu('configuration')) {
      for (const ct of CONFIG_TAB_SEARCH_ITEMS) {
        if (`${ct.label} ${ct.subtitle} ${ct.keywords}`.toLowerCase().includes(q)) {
          menuMatches.push({
            id: `cfg-tab-${ct.tab}`,
            group: 'Menu',
            title: ct.label,
            subtitle: ct.subtitle,
            target: { menu: 'configuration', configTab: ct.tab },
            icon: 'config',
          });
        }
      }
    }
    pushLimited(menuMatches, 5);

    // 2. Scoped Employees
    if (canAccessMenu('employees')) {
      const empMatches: SearchResultItem[] = [];
      for (const emp of db.employees) {
        const inScope =
          visibleStoreIds === null ||
          visibleStoreIds.includes(emp.store_id) ||
          (hasActiveAssessmentStoreOverride(emp) &&
            visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(emp)));
        if (!inScope) continue;
        const store = db.stores.find((s) => s.id === emp.store_id);
        const pos = db.positions.find((p) => p.id === emp.position_id);
        const hay = [
          emp.nip,
          emp.name,
          emp.nickname || '',
          store ? formatStoreLabel(store) : '',
          pos ? formatPositionLabel(pos) : '',
        ]
          .join(' ')
          .toLowerCase();
        if (hay.includes(q)) {
          empMatches.push({
            id: `emp-${emp.nip}`,
            group: 'Karyawan',
            title: emp.name,
            subtitle: [emp.nip, pos?.name, store?.code || store?.name]
              .filter(Boolean)
              .join(' · '),
            target: { menu: 'employees', entityId: emp.nip, searchQuery: emp.nip },
            icon: 'employee',
          });
        }
        if (empMatches.length >= 6) break;
      }
      pushLimited(empMatches, 6);
    }

    // 3. Pending My Assessment Tasks
    if (canAccessMenu('my-assessments')) {
      const taskMatches: SearchResultItem[] = [];
      for (const asg of db.assessment_assignments) {
        if (asg.assessor_nip !== currentUser.nip || asg.status !== 'pending') continue;
        const targetEmp = db.employees.find((e) => e.nip === asg.target_employee_nip);
        const sch = db.scheduled_assessments.find((s) => s.id === asg.scheduled_assessment_id);
        const assessment = sch ? db.assessments.find((a) => a.id === sch.assessment_id) : undefined;
        const hay = [
          targetEmp?.name || '',
          targetEmp?.nickname || '',
          asg.target_employee_nip,
          assessment?.name || '',
          sch?.period_label || '',
        ]
          .join(' ')
          .toLowerCase();
        if (hay.includes(q)) {
          taskMatches.push({
            id: `task-${asg.id}`,
            group: 'Tugas Penilaian',
            title: targetEmp ? targetEmp.name : asg.target_employee_nip,
            subtitle: [assessment?.name || 'Penilaian', sch?.period_label]
              .filter(Boolean)
              .join(' · '),
            target: {
              menu: 'my-assessments',
              entityId: asg.id,
              searchQuery: sch?.period_label || assessment?.name || targetEmp?.name || '',
            },
            icon: 'task',
          });
        }
        if (taskMatches.length >= 5) break;
      }
      pushLimited(taskMatches, 5);
    }

    // 4. Scoped Scheduled Assessments
    if (canAccessMenu('scheduled-assessments')) {
      const schMatches: SearchResultItem[] = [];
      for (const s of db.scheduled_assessments) {
        const inScope =
          visibleStoreIds === null ||
          Boolean(s.target_store_id && visibleStoreIds.includes(s.target_store_id)) ||
          Boolean(
            getScheduleMassStoreIds(s).some((sid) =>
              visibleStoreIds.includes(sid)
            )
          ) ||
          Boolean(
            s.target_employee_nip &&
              (() => {
                const emp = db.employees.find((e) => e.nip === s.target_employee_nip);
                return (
                  emp &&
                  (visibleStoreIds.includes(emp.store_id) ||
                    visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(emp)))
                );
              })()
          ) ||
          db.assessment_assignments.some(
            (asg) =>
              asg.scheduled_assessment_id === s.id &&
              Boolean(
                asg.target_store_id_snapshot &&
                  visibleStoreIds.includes(asg.target_store_id_snapshot)
              )
          );
        if (!inScope) continue;
        const assessment = db.assessments.find((a) => a.id === s.assessment_id);
        const targetEmp = s.target_employee_nip
          ? db.employees.find((e) => e.nip === s.target_employee_nip)
          : undefined;
        const targetStore = s.target_store_id
          ? db.stores.find((st) => st.id === s.target_store_id)
          : undefined;
        const hay = [
          s.period_label,
          assessment?.name || '',
          targetEmp?.name || '',
          targetStore ? formatStoreLabel(targetStore) : '',
        ]
          .join(' ')
          .toLowerCase();
        if (hay.includes(q)) {
          schMatches.push({
            id: `sch-${s.id}`,
            group: 'Penilaian Terjadwal',
            title: assessment?.name || s.period_label,
            subtitle: [s.period_label, targetStore?.code || targetEmp?.name]
              .filter(Boolean)
              .join(' · '),
            target: {
              menu: 'scheduled-assessments',
              entityId: s.id,
              searchQuery: s.period_label || assessment?.name || '',
            },
            icon: 'schedule',
          });
        }
        if (schMatches.length >= 5) break;
      }
      pushLimited(schMatches, 5);
    }

    // 5. Group Assessments & Assessment Masters (role-gated)
    if (canAccessMenu('group-assessments')) {
      const gaMatches: SearchResultItem[] = [];
      for (const ga of db.group_assessments) {
        if (ga.name.toLowerCase().includes(q)) {
          gaMatches.push({
            id: `ga-${ga.id}`,
            group: 'Grup Asesment',
            title: ga.name,
            subtitle: ga.is_active ? 'Aktif' : 'Non-Aktif',
            target: { menu: 'group-assessments', entityId: ga.id, searchQuery: ga.name },
            icon: 'folder',
          });
        }
        if (gaMatches.length >= 4) break;
      }
      pushLimited(gaMatches, 4);
    }

    if (canAccessMenu('assessments')) {
      const aMatches: SearchResultItem[] = [];
      for (const a of db.assessments) {
        if (a.name.toLowerCase().includes(q)) {
          aMatches.push({
            id: `ass-${a.id}`,
            group: 'Instrumen Penilaian',
            title: a.name,
            subtitle: a.scheduling_mode || 'Instrumen',
            target: { menu: 'assessments', entityId: a.id, searchQuery: a.name },
            icon: 'doc',
          });
        }
        if (aMatches.length >= 4) break;
      }
      pushLimited(aMatches, 4);
    }

    if (canAccessMenu('assessment-standards')) {
      const stMatches: SearchResultItem[] = [];
      for (const st of db.assessment_standards) {
        const ag = db.assessment_groups.find((g) => g.id === st.assessment_group_id);
        const pos = db.positions.find((p) => p.id === st.position_id);
        const title = [ag?.name || 'Standar', pos?.name || st.position_id]
          .filter(Boolean)
          .join(' · ');
        const yearLabel = st.is_all_years ? 'Semua Tahun' : st.year ? String(st.year) : '';
        const subtitle = [st.employment_status || 'Semua Status', yearLabel]
          .filter(Boolean)
          .join(' · ');
        const hay = `${title} ${subtitle} ${pos?.code || ''} ${st.mode}`.toLowerCase();
        if (hay.includes(q)) {
          stMatches.push({
            id: `std-${st.id}`,
            group: 'Standar Penilaian',
            title,
            subtitle,
            target: {
              menu: 'assessment-standards',
              entityId: st.id,
              searchQuery: pos?.name || ag?.name || '',
            },
            icon: 'doc',
          });
        }
        if (stMatches.length >= 4) break;
      }
      pushLimited(stMatches, 4);
    }

    if (canAccessMenu('assessment-groups')) {
      const agMatches: SearchResultItem[] = [];
      for (const ag of db.assessment_groups) {
        if (ag.name.toLowerCase().includes(q)) {
          agMatches.push({
            id: `ag-${ag.id}`,
            group: 'Kelompok Penilaian',
            title: ag.name,
            subtitle: 'Kelompok Penilaian',
            target: { menu: 'assessment-groups', entityId: ag.id, searchQuery: ag.name },
            icon: 'folder',
          });
        }
        if (agMatches.length >= 4) break;
      }
      pushLimited(agMatches, 4);
    }

    if (canAccessMenu('questions')) {
      const qMatches: SearchResultItem[] = [];
      for (const item of db.questions) {
        const hay = `${item.title} ${item.type}`.toLowerCase();
        if (hay.includes(q)) {
          qMatches.push({
            id: `q-${item.id}`,
            group: 'Pertanyaan',
            title: item.title,
            subtitle: item.type,
            target: { menu: 'questions', entityId: item.id, searchQuery: item.title },
            icon: 'doc',
          });
        }
        if (qMatches.length >= 4) break;
      }
      pushLimited(qMatches, 4);
    }

    if (canAccessMenu('question-groups')) {
      const qgMatches: SearchResultItem[] = [];
      for (const qg of db.question_groups) {
        if (qg.name.toLowerCase().includes(q)) {
          qgMatches.push({
            id: `qg-${qg.id}`,
            group: 'Kelompok Pertanyaan',
            title: qg.name,
            subtitle: 'Kelompok Pertanyaan',
            target: { menu: 'question-groups', entityId: qg.id, searchQuery: qg.name },
            icon: 'folder',
          });
        }
        if (qgMatches.length >= 4) break;
      }
      pushLimited(qgMatches, 4);
    }

    if (canAccessMenu('answer-options')) {
      const aoMatches: SearchResultItem[] = [];
      for (const ao of db.answer_options) {
        const hay = `${ao.description} ${ao.notes || ''} ${ao.score}`.toLowerCase();
        if (hay.includes(q)) {
          aoMatches.push({
            id: `ao-${ao.id}`,
            group: 'Pilihan Jawaban',
            title: ao.description,
            subtitle: `Skor ${ao.score}${ao.notes ? ` · ${ao.notes}` : ''}`,
            target: {
              menu: 'answer-options',
              entityId: ao.id,
              searchQuery: ao.description,
            },
            icon: 'doc',
          });
        }
        if (aoMatches.length >= 4) break;
      }
      pushLimited(aoMatches, 4);
    }

    // 6. System Configuration (SuperAdmin only)
    if (canAccessMenu('configuration')) {
      const cfgMatches: SearchResultItem[] = [];
      for (const a of db.areas) {
        const label = formatAreaLabel(a);
        if (label.toLowerCase().includes(q)) {
          cfgMatches.push({
            id: `area-${a.id}`,
            group: 'Konfigurasi Sistem',
            title: label,
            subtitle: 'Area',
            target: { menu: 'configuration', configTab: 'areas', searchQuery: a.name },
            icon: 'config',
          });
        }
      }
      for (const lt of db.location_types || []) {
        const label = formatLocationTypeLabel(lt);
        if (label.toLowerCase().includes(q)) {
          cfgMatches.push({
            id: `lt-${lt.id}`,
            group: 'Konfigurasi Sistem',
            title: label,
            subtitle: 'Jenis Lokasi',
            target: { menu: 'configuration', configTab: 'location-types', searchQuery: lt.name },
            icon: 'config',
          });
        }
      }
      for (const d of db.divisions || []) {
        const label = formatDivisionLabel(d);
        if (label.toLowerCase().includes(q)) {
          cfgMatches.push({
            id: `div-${d.id}`,
            group: 'Konfigurasi Sistem',
            title: label,
            subtitle: 'Divisi',
            target: { menu: 'configuration', configTab: 'divisions', searchQuery: d.name },
            icon: 'config',
          });
        }
      }
      for (const st of db.stores) {
        const label = formatStoreLabel(st);
        if (label.toLowerCase().includes(q)) {
          cfgMatches.push({
            id: `store-${st.id}`,
            group: 'Konfigurasi Sistem',
            title: label,
            subtitle: 'Lokasi Penempatan',
            target: { menu: 'configuration', configTab: 'stores', searchQuery: st.code || st.name },
            icon: 'config',
          });
        }
      }
      for (const p of db.positions) {
        const label = formatPositionLabel(p);
        if (label.toLowerCase().includes(q)) {
          cfgMatches.push({
            id: `pos-${p.id}`,
            group: 'Konfigurasi Sistem',
            title: label,
            subtitle: 'Posisi',
            target: { menu: 'configuration', configTab: 'positions', searchQuery: p.code || p.name },
            icon: 'config',
          });
        }
      }
      for (const es of db.employment_statuses || []) {
        if (es.name.toLowerCase().includes(q)) {
          cfgMatches.push({
            id: `es-${es.id}`,
            group: 'Konfigurasi Sistem',
            title: es.name,
            subtitle: 'Status Karyawan',
            target: {
              menu: 'configuration',
              configTab: 'employment-statuses',
              searchQuery: es.name,
            },
            icon: 'config',
          });
        }
      }
      pushLimited(cfgMatches, 6);
    }

    return items;
  }, [canAccessMenu, currentUser, db, query, visibleStoreIds]);

  // Reset highlight index when results change
  useEffect(() => {
    setActiveIndex(0);
  }, [results]);

  const groupedResults = useMemo(() => {
    const groups: Array<{ label: string; items: Array<{ item: SearchResultItem; flatIndex: number }> }> = [];
    const indexMap = new Map<string, number>();
    results.forEach((item, flatIndex) => {
      const existingIdx = indexMap.get(item.group);
      if (existingIdx !== undefined) {
        groups[existingIdx].items.push({ item, flatIndex });
      } else {
        indexMap.set(item.group, groups.length);
        groups.push({ label: item.group, items: [{ item, flatIndex }] });
      }
    });
    return groups;
  }, [results]);

  const handleSelect = (item: SearchResultItem) => {
    navigateToTarget(item.target);
    setOpen(false);
    setMobileOpen(false);
    setQuery('');
    desktopInputRef.current?.blur();
    mobileInputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      setMobileOpen(false);
      e.currentTarget.blur();
      return;
    }
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = results[activeIndex] || results[0];
      if (chosen) handleSelect(chosen);
    }
  };

  const renderResultsList = () => {
    if (results.length === 0) {
      return (
        <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Tidak ditemukan hasil untuk{' '}
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            &ldquo;{query.trim()}&rdquo;
          </span>
          .
        </div>
      );
    }
    return (
      <div className="max-h-[60vh] overflow-y-auto py-1.5">
        {groupedResults.map((group) => (
          <div key={group.label} className="not-first:mt-1 not-first:border-t not-first:border-slate-100 dark:not-first:border-slate-800 not-first:pt-1">
            <div className="px-3.5 py-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              {group.label}
            </div>
            {group.items.map(({ item, flatIndex }) => {
              const isActive = flatIndex === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(flatIndex)}
                  onClick={() => handleSelect(item)}
                  className={`flex w-full items-center gap-2.5 px-3.5 py-2 text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#fffbeb] text-[#ad540d] dark:bg-orange-950/50 dark:text-orange-300'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  {renderResultIcon(item.icon)}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{item.title}</p>
                    {item.subtitle && (
                      <p
                        className={`truncate text-[11px] ${
                          isActive
                            ? 'text-[#ad540d]/80 dark:text-orange-300/80'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.subtitle}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative flex items-center">
      {/* Desktop Inline Search Box */}
      <div className="relative hidden md:block w-56 lg:w-64">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
        <input
          ref={desktopInputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Cari"
          aria-label="Cari di Portal Penilaian"
          className={`h-10 w-full rounded-xl border bg-white dark:bg-slate-900 pl-10 pr-8 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none ${
            open
              ? 'border-[#f09e0f] ring-2 ring-[#f09e0f]/15'
              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
          }`}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              desktopInputRef.current?.focus();
            }}
            aria-label="Hapus kata kunci"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        {open && (
          <div
            role="listbox"
            aria-label="Hasil pencarian global"
            className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl dark:shadow-black/50 z-50"
          >
            {renderResultsList()}
          </div>
        )}
      </div>

      {/* Mobile Compact Search Trigger */}
      <button
        type="button"
        onClick={() => {
          setMobileOpen((prev) => !prev);
          setTimeout(() => mobileInputRef.current?.focus(), 20);
        }}
        aria-label="Cari"
        title="Cari"
        className="flex md:hidden h-10 w-10 items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors cursor-pointer"
      >
        <Search className="h-5 w-5" />
      </button>

      {/* Mobile Drop-Down Search Overlay */}
      {mobileOpen && (
        <div
          ref={mobilePanelRef}
          className="md:hidden fixed inset-x-0 top-16 z-50 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-xl dark:shadow-black/50"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              ref={mobileInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Cari karyawan, penilaian, menu..."
              aria-label="Cari di Portal Penilaian"
              className="h-10 w-full rounded-xl border border-[#f09e0f] bg-white dark:bg-slate-800 pl-10 pr-9 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none ring-2 ring-[#f09e0f]/15"
            />
            <button
              type="button"
              onClick={() => {
                if (query) {
                  setQuery('');
                  mobileInputRef.current?.focus();
                } else {
                  setMobileOpen(false);
                }
              }}
              aria-label="Tutup pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {renderResultsList()}
          </div>
        </div>
      )}
    </div>
  );
};
