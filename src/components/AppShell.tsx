import React, { useEffect, useRef, useState } from 'react';
import { getScheduleMassStoreIds } from '../utils/massPlacement';
import {
  AlertTriangle,
  Bell,
  ClipboardCheck,
  History,
  KeyRound,
  LogOut,
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import {
  AnswerOptionCheckIcon,
  AssessmentBoardIcon,
  AssessmentGroupFolderFilledIcon,
  ConfigGearFilledIcon,
  DashboardHomeIcon,
  GroupAssessmentFilledIcon,
  QuestionCircleFilledIcon,
  ScheduledDeckIcon,
  StandardAwardFilledIcon,
} from './SidebarIcons';
import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import type { MenuId } from '../types';
import { MENU_ROUTES } from '../utils/routes';
import { PWAInstallButton } from './PWAInstallButton';
import { OfflineIndicator } from './OfflineIndicator';
import { TopBarSearch } from './TopBarSearch';
import { Modal } from './UIPrimitives';
import {
  getEmployeeEffectiveAssessmentStoreId,
  getVisibleStoreIdsForUser,
  hasActiveAssessmentStoreOverride,
} from '../utils/scoringEngine';
import { formatStoreLabel } from '../utils/formatters';

interface MenuItemDef {
  id: MenuId;
  label: string;
  shortLabel: string;
  group: 'primary' | 'configure';
  icon: React.ComponentType<{ className?: string }>;
}

const ALL_MENUS: MenuItemDef[] = [
  { id: 'dashboard', label: 'Dashboard Penilaian', shortLabel: 'Dashboard', group: 'primary', icon: DashboardHomeIcon },
  { id: 'employees', label: 'Karyawan', shortLabel: 'Karyawan', group: 'primary', icon: Users },
  { id: 'my-assessments', label: 'Penilaian', shortLabel: 'Penilaian', group: 'primary', icon: ClipboardCheck },
  { id: 'scheduled-assessments', label: 'Penilaian Terjadwal', shortLabel: 'Terjadwal', group: 'primary', icon: ScheduledDeckIcon },
  { id: 'group-assessments', label: 'Grup Asesment', shortLabel: 'Grup Asesmen', group: 'primary', icon: GroupAssessmentFilledIcon },
  { id: 'assessments', label: 'Instrumen Penilaian', shortLabel: 'Instrumen', group: 'configure', icon: AssessmentBoardIcon },
  { id: 'assessment-standards', label: 'Standar Penilaian', shortLabel: 'Standar', group: 'configure', icon: StandardAwardFilledIcon },
  { id: 'assessment-groups', label: 'Kelompok Penilaian', shortLabel: 'Kelompok', group: 'configure', icon: AssessmentGroupFolderFilledIcon },
  { id: 'questions', label: 'Pertanyaan', shortLabel: 'Pertanyaan', group: 'configure', icon: QuestionCircleFilledIcon },
  { id: 'question-groups', label: 'Kelompok Pertanyaan', shortLabel: 'Grup Soal', group: 'configure', icon: QuestionCircleFilledIcon },
  { id: 'answer-options', label: 'Pilihan Jawaban', shortLabel: 'Jawaban', group: 'configure', icon: AnswerOptionCheckIcon },
  { id: 'activity-logs', label: 'Riwayat Perubahan', shortLabel: 'Riwayat', group: 'configure', icon: History },
  { id: 'configuration', label: 'Konfigurasi', shortLabel: 'Konfigurasi', group: 'configure', icon: ConfigGearFilledIcon },
];

const SIDEBAR_EXPANDED_KEY = 'portal_penilaian_sidebar_expanded';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    currentUser,
    activeMenu,
    setActiveMenu,
    navigateToTarget,
    canAccessMenu,
    logout,
    db,
    tableErrors,
    refreshFromSupabase,
    updatePassword,
  } = useApp();
  const { theme, setTheme } = useTheme();
  const [retryingSync, setRetryingSync] = useState(false);

  const [expanded, setExpanded] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_EXPANDED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; top: number } | null>(
    null
  );

  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const notifMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (accountMenuRef.current && !accountMenuRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
      if (notifMenuRef.current && !notifMenuRef.current.contains(target)) {
        setNotifMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
        setNotifMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  if (!currentUser) return null;

  const toggleExpanded = () => {
    setHoveredTooltip(null);
    setExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_EXPANDED_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const rawAccessible = ALL_MENUS.filter((m) => canAccessMenu(m.id));
  const accessibleMenus =
    rawAccessible.length > 0 ? rawAccessible : ALL_MENUS.slice(0, 2);
  const primaryMenus = accessibleMenus.filter((m) => m.group === 'primary');
  const configureMenus = accessibleMenus.filter(
    (m) =>
      m.group === 'configure' &&
      m.id !== 'configuration' &&
      m.id !== 'activity-logs'
  );
  const activityLogsMenu = accessibleMenus.find((m) => m.id === 'activity-logs');
  const configMenu = accessibleMenus.find((m) => m.id === 'configuration');

  const visibleStoreIds = getVisibleStoreIdsForUser(currentUser, db);
  const scopeLabel =
    visibleStoreIds === null
      ? 'Semua Area & Toko'
      : visibleStoreIds
          .map((id) => {
            const st = db.stores.find((s) => s.id === id);
            return st ? formatStoreLabel(st) : id;
          })
          .filter(Boolean)
          .join(', ') || 'Toko Penempatan';

  const pendingAssignments = db.assessment_assignments.filter(
    (a) => a.assessor_nip === currentUser.nip && a.status === 'pending'
  );
  const pendingTaskCount = pendingAssignments.length;

  const scopedEmployeeCount =
    visibleStoreIds === null
      ? db.employees.length
      : db.employees.filter(
          (emp) =>
            visibleStoreIds.includes(emp.store_id) ||
            (hasActiveAssessmentStoreOverride(emp) &&
              visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(emp)))
        ).length;

  const scopedScheduleCount =
    visibleStoreIds === null
      ? db.scheduled_assessments.length
      : db.scheduled_assessments.filter((s) => {
          if (s.target_store_id && visibleStoreIds.includes(s.target_store_id)) {
            return true;
          }
          if (
            getScheduleMassStoreIds(s).some((sid) =>
              visibleStoreIds.includes(sid)
            )
          ) {
            return true;
          }
          if (s.target_employee_nip) {
            const emp = db.employees.find((e) => e.nip === s.target_employee_nip);
            if (
              emp &&
              (visibleStoreIds.includes(emp.store_id) ||
                visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(emp)))
            ) {
              return true;
            }
          }
          return db.assessment_assignments.some((asg) => {
            if (asg.scheduled_assessment_id !== s.id) return false;
            if (
              asg.target_store_id_snapshot &&
              visibleStoreIds.includes(asg.target_store_id_snapshot)
            ) {
              return true;
            }
            const targetEmp = db.employees.find(
              (e) => e.nip === asg.target_employee_nip
            );
            return targetEmp
              ? visibleStoreIds.includes(targetEmp.store_id) ||
                  visibleStoreIds.includes(
                    getEmployeeEffectiveAssessmentStoreId(targetEmp)
                  )
              : false;
          });
        }).length;

  const menuCounts: Partial<Record<MenuId, number>> = {
    employees: scopedEmployeeCount,
    'my-assessments': pendingTaskCount,
    'scheduled-assessments': scopedScheduleCount,
    'group-assessments': db.group_assessments.length,
    assessments: db.assessments.length,
    'assessment-standards': db.assessment_standards.length,
    'assessment-groups': db.assessment_groups.length,
    questions: db.questions.length,
    'question-groups': db.question_groups.length,
    'answer-options': db.answer_options.length,
  };

  const renderCountBadge = (count: number) => (
    <span className="ml-auto inline-flex min-w-[24px] shrink-0 items-center justify-center rounded-md border border-[#fde5a0] bg-[#fffbeb] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-[#ad540d] tabular-nums dark:border-orange-900/60 dark:bg-orange-950/60 dark:text-orange-300">
      {count}
    </span>
  );

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) return;
    const ok = await updatePassword(newPassword);
    if (ok) {
      setNewPassword('');
      setConfirmPassword('');
      setPasswordModalOpen(false);
    }
  };

  const mobileBottomMenus = accessibleMenus.slice(0, 3);
  const userInitial =
    currentUser.name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join('') || 'U';

  const renderDesktopMenuButton = (item: MenuItemDef) => {
    const Icon = item.icon;
    const isActive = activeMenu === item.id;
    const showTaskBadge =
      item.id === 'my-assessments' && pendingTaskCount > 0;
    const rawCount = menuCounts[item.id];
    const showCountBadge = typeof rawCount === 'number' && rawCount > 0;

    if (!expanded) {
      return (
        <div key={item.id} className="flex justify-center">
          <a
            href={MENU_ROUTES[item.id]}
            onClick={(e) => {
              e.preventDefault();
              setActiveMenu(item.id);
            }}
            onMouseEnter={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setHoveredTooltip({
                label: item.label,
                top: rect.top + rect.height / 2,
              });
            }}
            onMouseLeave={() => setHoveredTooltip(null)}
            aria-label={item.label}
            className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              isActive
                ? 'bg-[#f4f4f5] dark:bg-slate-800 text-[#ad540d] dark:text-orange-400'
                : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            <Icon className="h-5 w-5" />
            {showTaskBadge && (
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#ad540d] dark:bg-orange-400" />
            )}
          </a>
        </div>
      );
    }

    return (
      <a
        key={item.id}
        href={MENU_ROUTES[item.id]}
        onClick={(e) => {
          e.preventDefault();
          setActiveMenu(item.id);
        }}
        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
          isActive
            ? 'bg-[#f4f4f5] dark:bg-slate-800 text-[#ad540d] dark:text-orange-400 font-semibold'
            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
        }`}
      >
        <Icon
          className={`h-[18px] w-[18px] shrink-0 ${
            isActive ? 'text-[#ad540d] dark:text-orange-400' : 'text-slate-400 dark:text-slate-500'
          }`}
        />
        <span className="flex-1 truncate text-left">{item.label}</span>
        {showCountBadge && renderCountBadge(rawCount)}
      </a>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      {/* Unified Full-Width Top Bar (Straight continuous bottom border, no sidebar line cutting through) */}
      <header className="no-print sticky top-0 z-40 flex h-16 w-full items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pr-3 sm:pr-6">
        {/* Left: Hamburger aligned with 72px rail + Logo & Portal Penilaian */}
        <div className="flex items-center min-w-0">
          <div className="hidden md:flex w-[72px] items-center justify-center shrink-0">
            <button
              type="button"
              onClick={toggleExpanded}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer"
              aria-label={expanded ? 'Ciutkan sidebar' : 'Perluas sidebar'}
              title={expanded ? 'Ciutkan menu' : 'Perluas menu'}
            >
              {expanded ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
          <a
            href="/dashboard"
            onClick={(e) => {
              e.preventDefault();
              setActiveMenu('dashboard');
            }}
            className="flex items-center gap-2 pl-3 sm:pl-4 md:pl-1 min-w-0"
          >
            <img
              src="/logo.png"
              alt="Portal Penilaian"
              className="h-8 w-8 object-contain shrink-0"
            />
            <span className="truncate text-[15px] sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Portal Penilaian
            </span>
          </a>
        </div>

        {/* Right: Global Search + Notification Bell + Account Avatar Dropdown */}
        <div className="flex items-center gap-1 sm:gap-3 shrink-0">
          <PWAInstallButton />

          <TopBarSearch />

          {/* Notification Bell (Pending Assessment Tasks) */}
          <div className="relative" ref={notifMenuRef}>
            <button
              type="button"
              onClick={() => {
                setNotifMenuOpen((o) => !o);
                setAccountMenuOpen(false);
              }}
              aria-label={
                pendingTaskCount > 0
                  ? `Pemberitahuan, ${pendingTaskCount} tugas penilaian belum selesai`
                  : 'Pemberitahuan'
              }
              aria-expanded={notifMenuOpen}
              title={
                pendingTaskCount > 0
                  ? `${pendingTaskCount} tugas penilaian belum selesai`
                  : 'Tidak ada tugas penilaian tertunda'
              }
              className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                notifMenuOpen
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Bell className="h-[22px] w-[22px]" />
              {pendingTaskCount > 0 && (
                <span className="absolute -right-0.5 top-0.5 inline-flex min-w-[20px] items-center justify-center rounded-full border border-[#fde5a0] bg-[#fffbeb] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#ad540d] tabular-nums dark:border-orange-900/60 dark:bg-orange-950/90 dark:text-orange-300">
                  {pendingTaskCount > 99 ? '99+' : pendingTaskCount}
                </span>
              )}
            </button>

            {notifMenuOpen && (
              <div
                role="dialog"
                aria-label="Pemberitahuan Tugas Penilaian"
                className="fixed left-3 right-3 top-[72px] w-auto sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl dark:shadow-black/50 z-50"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 px-4 py-3">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Pemberitahuan
                  </span>
                  {pendingTaskCount > 0 && (
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      {pendingTaskCount} belum selesai
                    </span>
                  )}
                </div>

                {pendingTaskCount === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Tidak ada tugas penilaian tertunda
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                      Semua tugas penilaian Anda sudah selesai.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {pendingAssignments.slice(0, 6).map((asg) => {
                        const targetEmp = db.employees.find(
                          (e) => e.nip === asg.target_employee_nip
                        );
                        const sch = db.scheduled_assessments.find(
                          (s) => s.id === asg.scheduled_assessment_id
                        );
                        const assessment = sch
                          ? db.assessments.find((a) => a.id === sch.assessment_id)
                          : undefined;
                        return (
                          <button
                            key={asg.id}
                            type="button"
                            onClick={() => {
                              setNotifMenuOpen(false);
                              navigateToTarget({
                                menu: 'my-assessments',
                                entityId: asg.id,
                                searchQuery:
                                  sch?.period_label ||
                                  assessment?.name ||
                                  targetEmp?.name ||
                                  '',
                              });
                            }}
                            className="flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                          >
                            <ClipboardCheck className="mt-0.5 h-4 w-4 shrink-0 text-orange-600 dark:text-orange-400" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {targetEmp ? targetEmp.name : asg.target_employee_nip}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {[assessment?.name || 'Penilaian', sch?.period_label]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800 p-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNotifMenuOpen(false);
                          setActiveMenu('my-assessments');
                        }}
                        className="w-full rounded-lg py-2 text-center text-xs font-semibold text-[#ad540d] dark:text-orange-400 hover:bg-[#fffbeb] dark:hover:bg-orange-950/40 transition-colors cursor-pointer"
                      >
                        Lihat semua penilaian
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Account Avatar Dropdown (Minimal Reference Style) */}
          <div className="relative" ref={accountMenuRef}>
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen((o) => !o);
                setNotifMenuOpen(false);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-950 dark:bg-slate-100 text-xs font-bold tracking-wide text-white dark:text-slate-950 hover:opacity-90 transition-opacity cursor-pointer"
              aria-label="Menu Akun"
              aria-expanded={accountMenuOpen}
              title={currentUser.name}
            >
              {userInitial}
            </button>

            {accountMenuOpen && (
              <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl dark:shadow-black/50 overflow-hidden z-50">
                {/* User Name Header */}
                <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                  <UserCircle2 className="h-5 w-5 shrink-0 text-slate-400 dark:text-slate-500" />
                  <p
                    className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
                    title={currentUser.name}
                  >
                    {currentUser.name}
                  </p>
                </div>

                {/* 3-Mode Theme Switcher (Light | Dark | Sesuai Perangkat) */}
                <div
                  role="group"
                  aria-label="Pilih mode tampilan"
                  className="grid grid-cols-3 gap-1 p-2 border-b border-slate-100 dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    aria-label="Mode Terang"
                    aria-pressed={theme === 'light'}
                    title="Mode Terang"
                    className={`flex h-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      theme === 'light'
                        ? 'bg-slate-100 dark:bg-slate-800 text-[#f09e0f] dark:text-orange-400'
                        : 'text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                  >
                    <Sun className="h-[18px] w-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    aria-label="Mode Gelap"
                    aria-pressed={theme === 'dark'}
                    title="Mode Gelap"
                    className={`flex h-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      theme === 'dark'
                        ? 'bg-slate-100 dark:bg-slate-800 text-[#f09e0f] dark:text-orange-400'
                        : 'text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                  >
                    <Moon className="h-[18px] w-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('system')}
                    aria-label="Sesuai Perangkat"
                    aria-pressed={theme === 'system'}
                    title="Sesuai Perangkat"
                    className={`flex h-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      theme === 'system'
                        ? 'bg-slate-100 dark:bg-slate-800 text-[#f09e0f] dark:text-orange-400'
                        : 'text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                  >
                    <Monitor className="h-[18px] w-[18px]" />
                  </button>
                </div>

                {/* Actions: Only Ubah Password & Keluar */}
                <div className="py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setPasswordModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                    <span>Ubah Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setLogoutConfirmOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                  >
                    <LogOut className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                    <span>Keluar</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Body below Top Bar: Left Sidebar + Main Content */}
      <div className="flex flex-1 min-w-0">
        {/* Desktop Sidebar (Starts cleanly below Top Bar, no footer account card, no horizontal scroll) */}
        <aside
          className={`no-print hidden md:flex md:sticky md:top-16 md:h-[calc(100vh-4rem)] flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-150 shrink-0 z-30 ${
            expanded ? 'w-[256px]' : 'w-[72px]'
          }`}
        >
          <nav
            className={`no-scrollbar flex-1 overflow-y-auto overflow-x-hidden ${
              expanded ? 'px-3 py-4' : 'px-2 py-4'
            }`}
          >
            <div className={expanded ? 'space-y-1' : 'space-y-1.5'}>
              {primaryMenus.map(renderDesktopMenuButton)}
            </div>

            {configureMenus.length > 0 && (
              <>
                <div
                  className={
                    expanded
                      ? 'my-4 border-t border-slate-100 dark:border-slate-800 pt-4'
                      : 'my-4 mx-auto w-7 border-t border-slate-200 dark:border-slate-800'
                  }
                >
                  {expanded && (
                    <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 dark:text-slate-500 uppercase">
                      Configure
                    </p>
                  )}
                </div>
                <div className={expanded ? 'space-y-1' : 'space-y-1.5'}>
                  {configureMenus.map(renderDesktopMenuButton)}
                </div>
              </>
            )}
          </nav>

          {(activityLogsMenu || configMenu) && (
            <div
              className={`mt-auto shrink-0 border-t border-slate-200/80 dark:border-slate-800 ${
                expanded ? 'px-3 py-3 space-y-1' : 'px-2 py-3 space-y-1.5'
              }`}
            >
              {activityLogsMenu && renderDesktopMenuButton(activityLogsMenu)}
              {configMenu && renderDesktopMenuButton(configMenu)}
            </div>
          )}
        </aside>

        {/* Fixed Speech-Bubble Tooltip with Left Caret for Collapsed Rail */}
        {!expanded && hoveredTooltip && (
          <div
            style={{ top: hoveredTooltip.top, left: 80 }}
            className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 shadow-[0_4px_16px_rgba(15,23,42,0.12)] dark:shadow-[0_4px_16px_rgba(0,0,0,0.45)] hidden md:block"
          >
            <span
              aria-hidden="true"
              className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rotate-45 border-b border-l border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <span className="relative z-10">{hoveredTooltip.label}</span>
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex flex-1 flex-col min-w-0 pb-24 md:pb-0">
          <main className="flex-1 w-full p-4 sm:p-6 lg:p-8">
            {tableErrors.length > 0 && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-red-900 dark:text-red-100">
                      Koneksi pembacaan data Supabase mengalami kendala ({tableErrors.length} tabel)
                    </p>
                    <p className="mt-0.5 text-[11px] text-red-700 dark:text-red-300 break-words">
                      {tableErrors[0]}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={retryingSync}
                  onClick={async () => {
                    setRetryingSync(true);
                    try {
                      await refreshFromSupabase();
                    } finally {
                      setRetryingSync(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-950/60 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${retryingSync ? 'animate-spin' : ''}`} />
                  {retryingSync ? 'Memuat Ulang...' : 'Muat Ulang Data'}
                </button>
              </div>
            )}
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="flex h-[74px] items-center w-full px-1">
          {mobileBottomMenus.map((item) => {
            const Icon = item.icon;
            const isActive = activeMenu === item.id;
            return (
              <a
                key={item.id}
                href={MENU_ROUTES[item.id]}
                onClick={(e) => {
                  e.preventDefault();
                  setActiveMenu(item.id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className="flex flex-1 min-w-0 flex-col items-center justify-center gap-1 py-1.5 min-h-[56px] transition-colors"
              >
                <span
                  className={`flex h-9 w-14 items-center justify-center rounded-full transition-colors ${
                    isActive
                      ? 'bg-[#fef3c7] dark:bg-orange-950/75 text-[#d95f02] dark:text-orange-400 [&>svg]:stroke-[2.25]'
                      : 'bg-transparent text-slate-400 dark:text-slate-500 [&>svg]:stroke-[1.75]'
                  }`}
                >
                  <Icon className="h-[22px] w-[22px] shrink-0" />
                </span>
                <span
                  className={`truncate max-w-full px-0.5 text-[11px] leading-tight transition-colors ${
                    isActive
                      ? 'text-[#d95f02] dark:text-orange-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 font-medium'
                  }`}
                >
                  {item.shortLabel}
                </span>
              </a>
            );
          })}
          {(() => {
            const isMenuActive = !mobileBottomMenus.some((m) => m.id === activeMenu);
            return (
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-expanded={mobileDrawerOpen}
                className="flex flex-1 min-w-0 flex-col items-center justify-center gap-1 py-1.5 min-h-[56px] cursor-pointer transition-colors"
              >
                <span
                  className={`flex h-9 w-14 items-center justify-center rounded-full transition-colors ${
                    isMenuActive
                      ? 'bg-[#fef3c7] dark:bg-orange-950/75 text-[#d95f02] dark:text-orange-400'
                      : 'bg-transparent text-slate-400 dark:text-slate-500'
                  }`}
                >
                  <Menu
                    className="h-[22px] w-[22px] shrink-0"
                    strokeWidth={isMenuActive ? 2.25 : 1.75}
                  />
                </span>
                <span
                  className={`truncate max-w-full px-0.5 text-[11px] leading-tight transition-colors ${
                    isMenuActive
                      ? 'text-[#d95f02] dark:text-orange-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 font-medium'
                  }`}
                >
                  Menu
                </span>
              </button>
            );
          })()}
        </div>
      </nav>

      {/* Mobile Slide-Up Menu Drawer */}
      {mobileDrawerOpen && (
        <div className="no-print md:hidden fixed inset-0 z-50 flex items-end bg-slate-900/50 dark:bg-black/70">
          <div className="w-full rounded-t-2xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-5 max-h-[82vh] overflow-y-auto">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{currentUser.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {currentUser.role} · {scopeLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="rounded-lg p-2 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Mode Tampilan
              </span>
              <div
                role="group"
                aria-label="Pilih mode tampilan"
                className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-700"
              >
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  aria-label="Mode Terang"
                  aria-pressed={theme === 'light'}
                  className={`inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
                    theme === 'light'
                      ? 'bg-white dark:bg-slate-800 text-[#f09e0f] dark:text-orange-400 shadow-xs'
                      : 'text-slate-400'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  aria-label="Mode Gelap"
                  aria-pressed={theme === 'dark'}
                  className={`inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
                    theme === 'dark'
                      ? 'bg-white dark:bg-slate-800 text-[#f09e0f] dark:text-orange-400 shadow-xs'
                      : 'text-slate-400'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('system')}
                  aria-label="Sesuai Perangkat"
                  aria-pressed={theme === 'system'}
                  className={`inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
                    theme === 'system'
                      ? 'bg-white dark:bg-slate-800 text-[#f09e0f] dark:text-orange-400 shadow-xs'
                      : 'text-slate-400'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-1.5">
              {accessibleMenus.map((item) => {
                const Icon = item.icon;
                const isActive = activeMenu === item.id;
                const rawCount = menuCounts[item.id];
                const showCountBadge = typeof rawCount === 'number' && rawCount > 0;
                return (
                  <a
                    key={item.id}
                    href={MENU_ROUTES[item.id]}
                    onClick={(e) => {
                      e.preventDefault();
                      setActiveMenu(item.id);
                      setMobileDrawerOpen(false);
                    }}
                    className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium min-h-[44px] ${
                      isActive
                        ? 'bg-[#f4f4f5] dark:bg-slate-800 text-[#ad540d] dark:text-orange-400 font-semibold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-left truncate">{item.label}</span>
                    {showCountBadge && renderCountBadge(rawCount)}
                  </a>
                );
              })}
            </div>

            <div className="mt-4 flex gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  setPasswordModalOpen(true);
                }}
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Ubah Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  setLogoutConfirmOpen(true);
                }}
                className="flex-1 rounded-xl bg-red-50 dark:bg-red-950/50 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
              >
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Update Password Modal */}
      <Modal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Ubah Password Akun"
        subtitle={`${currentUser.nip === 'MASTER' ? 'Non-Karyawan' : `NIP ${currentUser.nip}`} · ${currentUser.email}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSavePassword} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Password Baru (min. 6 karakter)
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              minLength={6}
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Konfirmasi Password Baru
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              minLength={6}
              required
            />
            {confirmPassword && newPassword !== confirmPassword && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">Konfirmasi password tidak sama.</p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPasswordModalOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!newPassword || newPassword !== confirmPassword}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Simpan Password
            </button>
          </div>
        </form>
      </Modal>

      {/* Logout Confirmation Modal */}
      <Modal
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        title="Konfirmasi Log Out"
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Apakah Anda yakin ingin keluar dari akun{' '}
            <strong className="text-slate-900 dark:text-slate-100">{currentUser.name}</strong>?
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                setLogoutConfirmOpen(false);
                void logout();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Ya, Log Out
            </button>
          </div>
        </div>
      </Modal>

      <OfflineIndicator />
    </div>
  );
};
