import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  History,
  KeyRound,
  LogOut,
  Menu,
  RefreshCw,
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
import type { MenuId } from '../types';
import { MENU_ROUTES } from '../utils/routes';
import { PWAInstallButton } from './PWAInstallButton';
import { OfflineIndicator } from './OfflineIndicator';
import { EmployeeProfileTrackModal } from './EmployeeProfileTrackModal';
import { Modal } from './UIPrimitives';
import { getVisibleStoreIdsForUser } from '../utils/scoringEngine';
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
  { id: 'scheduled-assessments', label: 'Penilaian Terjadwal', shortLabel: 'Terjadwal', group: 'primary', icon: ScheduledDeckIcon },
  { id: 'group-assessments', label: 'Grup Asesment', shortLabel: 'Grup Asesmen', group: 'primary', icon: GroupAssessmentFilledIcon },
  { id: 'assessments', label: 'Penilaian', shortLabel: 'Penilaian', group: 'configure', icon: AssessmentBoardIcon },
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
    canAccessMenu,
    logout,
    db,
    tableErrors,
    refreshFromSupabase,
    updatePassword,
  } = useApp();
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
  const [profileTrackOpen, setProfileTrackOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; top: number } | null>(
    null
  );

  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(e.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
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

  const pendingTaskCount = db.assessment_assignments.filter(
    (a) => a.assessor_nip === currentUser.nip && a.status === 'pending'
  ).length;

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
      item.id === 'scheduled-assessments' && pendingTaskCount > 0;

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
                ? 'bg-orange-50 text-orange-600'
                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
            }`}
          >
            <Icon className="h-5 w-5" />
            {showTaskBadge && (
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-orange-600" />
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
            ? 'bg-orange-50 text-orange-700 font-semibold'
            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        <Icon
          className={`h-[18px] w-[18px] shrink-0 ${
            isActive ? 'text-orange-600' : 'text-slate-400'
          }`}
        />
        <span className="flex-1 truncate text-left">{item.label}</span>
        {showTaskBadge && (
          <span className="font-mono text-[11px] font-bold text-orange-600 tabular-nums">
            {pendingTaskCount}
          </span>
        )}
      </a>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Unified Full-Width Top Bar (Straight continuous bottom border, no sidebar line cutting through) */}
      <header className="no-print sticky top-0 z-40 flex h-16 w-full items-center justify-between border-b border-slate-200 bg-white pr-4 sm:pr-6">
        {/* Left: Hamburger aligned with 72px rail + Logo & Portal Penilaian */}
        <div className="flex items-center min-w-0">
          <div className="hidden md:flex w-[72px] items-center justify-center shrink-0">
            <button
              type="button"
              onClick={toggleExpanded}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              aria-label={expanded ? 'Ciutkan sidebar' : 'Perluas sidebar'}
              title={expanded ? 'Ciutkan menu' : 'Perluas menu'}
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
          <a
            href="/dashboard"
            onClick={(e) => {
              e.preventDefault();
              setActiveMenu('dashboard');
            }}
            className="flex items-center gap-2.5 pl-4 md:pl-1 min-w-0"
          >
            <img
              src="/logo.png"
              alt="Portal Penilaian"
              className="h-8 w-8 object-contain shrink-0"
            />
            <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Portal Penilaian
            </span>
          </a>
        </div>

        {/* Right: PWA Install (optional) + Account Avatar Dropdown */}
        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />

          <div className="relative" ref={accountMenuRef}>
            <button
              type="button"
              onClick={() => setAccountMenuOpen((o) => !o)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-orange-50 text-xs font-bold text-orange-700 border border-orange-200 hover:bg-orange-100 hover:border-orange-300 transition-colors cursor-pointer"
              aria-label="Menu Akun"
              aria-expanded={accountMenuOpen}
              title={currentUser.name}
            >
              {userInitial}
            </button>

            {accountMenuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white shadow-lg py-1.5 z-50">
                <div className="px-4 py-2.5 border-b border-slate-100">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {currentUser.name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 truncate">
                    {currentUser.role} ·{' '}
                    {currentUser.nip === 'MASTER'
                      ? 'Non-Karyawan'
                      : `NIP ${currentUser.nip}`}
                  </p>
                  {currentUser.email && (
                    <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                      {currentUser.email}
                    </p>
                  )}
                </div>

                <div className="py-1">
                  {currentUser.nip !== 'MASTER' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setProfileTrackOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <History className="h-4 w-4 text-slate-400" />
                      <span>Profil &amp; Track Record Saya</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setPasswordModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4 text-slate-400" />
                    <span>Ubah Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      logout();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <LogOut className="h-4 w-4 text-red-500" />
                    <span>Log Out</span>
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
          className={`no-print hidden md:flex md:sticky md:top-16 md:h-[calc(100vh-4rem)] flex-col border-r border-slate-200 bg-white transition-all duration-150 shrink-0 z-30 ${
            expanded ? 'w-[256px]' : 'w-[72px]'
          }`}
        >
          <nav
            className={`flex-1 overflow-y-auto overflow-x-hidden ${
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
                      ? 'my-4 border-t border-slate-100 pt-4'
                      : 'my-4 mx-auto w-7 border-t border-slate-200'
                  }
                >
                  {expanded && (
                    <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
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
              className={`mt-auto shrink-0 border-t border-slate-200/80 ${
                expanded ? 'px-3 py-3 space-y-1' : 'px-2 py-3 space-y-1.5'
              }`}
            >
              {activityLogsMenu && renderDesktopMenuButton(activityLogsMenu)}
              {configMenu && renderDesktopMenuButton(configMenu)}
            </div>
          )}
        </aside>

        {/* Fixed White Speech-Bubble Tooltip with Left Caret for Collapsed Rail */}
        {!expanded && hoveredTooltip && (
          <div
            style={{ top: hoveredTooltip.top, left: 80 }}
            className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-lg border border-slate-200/90 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(15,23,42,0.12)] hidden md:block"
          >
            <span
              aria-hidden="true"
              className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rotate-45 border-b border-l border-slate-200/90 bg-white"
            />
            <span className="relative z-10">{hoveredTooltip.label}</span>
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex flex-1 flex-col min-w-0 pb-20 md:pb-0">
          <main className="flex-1 w-full p-4 sm:p-6 lg:p-8">
            {tableErrors.length > 0 && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-red-900">
                      Koneksi pembacaan data Supabase mengalami kendala ({tableErrors.length} tabel)
                    </p>
                    <p className="mt-0.5 text-[11px] text-red-700 break-words">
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100/60 disabled:opacity-60 cursor-pointer whitespace-nowrap"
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
      <nav className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="grid grid-cols-4 h-16">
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
                className={`flex flex-col items-center justify-center min-h-[44px] text-[10px] font-medium transition-colors ${
                  isActive ? 'text-orange-600 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5 mb-1" />
                <span className="truncate max-w-[72px]">{item.shortLabel}</span>
              </a>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[10px] font-medium ${
              !mobileBottomMenus.some((m) => m.id === activeMenu)
                ? 'text-orange-600 font-semibold'
                : 'text-slate-500'
            }`}
          >
            <Menu className="h-5 w-5 mb-1" />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Mobile Slide-Up Menu Drawer */}
      {mobileDrawerOpen && (
        <div className="no-print md:hidden fixed inset-0 z-50 flex items-end bg-slate-900/50">
          <div className="w-full rounded-t-2xl bg-white p-5 max-h-[82vh] overflow-y-auto">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <p className="text-sm font-bold text-slate-900">{currentUser.name}</p>
                <p className="text-xs text-slate-500">
                  {currentUser.role} · {scopeLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-1.5">
              {accessibleMenus.map((item) => {
                const Icon = item.icon;
                const isActive = activeMenu === item.id;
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
                        ? 'bg-orange-50 text-orange-700 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-left">{item.label}</span>
                  </a>
                );
              })}
            </div>

            <div className="mt-4 flex gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  setPasswordModalOpen(true);
                }}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700"
              >
                Ubah Password
              </button>
              <button
                type="button"
                onClick={logout}
                className="flex-1 rounded-xl bg-red-50 py-2.5 text-xs font-semibold text-red-700"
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
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Password Baru (min. 6 karakter)
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              minLength={6}
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Konfirmasi Password Baru
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              minLength={6}
              required
            />
            {confirmPassword && newPassword !== confirmPassword && (
              <p className="mt-1 text-xs text-red-600">Konfirmasi password tidak sama.</p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPasswordModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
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

      <OfflineIndicator />

      {profileTrackOpen && currentUser.nip !== 'MASTER' && (
        <EmployeeProfileTrackModal
          employee={
            db.employees.find((e) => e.nip === currentUser.nip) || currentUser
          }
          onClose={() => setProfileTrackOpen(false)}
          canManage={currentUser.role === 'SuperAdmin'}
        />
      )}
    </div>
  );
};
