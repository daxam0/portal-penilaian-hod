import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { User as SupabaseAuthUser } from '@supabase/supabase-js';
import type {
  AppDatabaseState,
  AuditMutationMeta,
  Employee,
  MenuId,
  UserRole,
} from '../types';
import { buildAutoAuditLogs } from '../utils/auditLogger';
import {
  clearLocalDummyStorage,
  EMPTY_DATABASE_STATE,
  fetchDatabaseFromSupabase,
  isSupabaseConfigured,
  normalizeRole,
  supabase,
  syncDatabaseDiffToSupabase,
} from '../lib/supabase';
import {
  CONFIG_TAB_ROUTES,
  MENU_ROUTES,
  MENU_TITLES,
  parseRouteFromPathname,
  type ConfigTab,
} from '../utils/routes';
import { useToast } from './ToastContext';

interface AppContextValue {
  db: AppDatabaseState;
  currentUser: Employee | null;
  activeMenu: MenuId;
  activeConfigTab: ConfigTab;
  setActiveMenu: (menu: MenuId) => void;
  setActiveConfigTab: (tab: ConfigTab) => void;
  isLoading: boolean;
  connectionMode: 'supabase' | 'unconfigured';
  missingTables: string[];
  tableErrors: string[];
  refreshFromSupabase: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  updatePassword: (newPassword: string) => Promise<boolean>;
  mutateDb: (
    updater: (prev: AppDatabaseState) => AppDatabaseState,
    auditMeta?: AuditMutationMeta | AuditMutationMeta[]
  ) => void;
  canAccessMenu: (menu: MenuId, role?: UserRole) => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

const SESSION_NIP_KEY = 'penilaian_hod_session_nip';
const SESSION_MASTER_KEY = 'penilaian_hod_master_session';

const MENU_PERMISSIONS: Record<MenuId, UserRole[]> = {
  dashboard: ['SuperAdmin', 'Admin', 'SuperUser', 'User'],
  employees: ['SuperAdmin', 'Admin', 'SuperUser'],
  'scheduled-assessments': ['SuperAdmin', 'Admin', 'SuperUser', 'User'],
  'group-assessments': ['SuperAdmin', 'Admin'],
  assessments: ['SuperAdmin'],
  'assessment-standards': ['SuperAdmin', 'Admin'],
  'assessment-groups': ['SuperAdmin'],
  questions: ['SuperAdmin'],
  'question-groups': ['SuperAdmin'],
  'answer-options': ['SuperAdmin'],
  'activity-logs': ['SuperAdmin'],
  configuration: ['SuperAdmin'],
};

function buildMasterEmployee(
  email: string,
  name?: string,
  role: UserRole = 'SuperAdmin'
): Employee {
  return {
    nip: 'MASTER',
    name: name || 'Akun Master',
    nickname: '',
    position_id: '',
    employment_status: 'Karyawan',
    internship_type: '',
    join_date: new Date().toISOString().slice(0, 10),
    birth_date: '1990-01-01',
    store_id: '',
    area_id: '',
    phone: '',
    email,
    role,
    is_active: true,
  };
}

async function resolveNonEmployeeSupabaseUser(
  authUser: SupabaseAuthUser,
  accessToken?: string
): Promise<Employee | null> {
  const metaRole =
    authUser.app_metadata?.role ||
    authUser.user_metadata?.role ||
    (authUser.app_metadata?.is_master || authUser.user_metadata?.is_master
      ? 'SuperAdmin'
      : '');

  if (metaRole) {
    return buildMasterEmployee(
      authUser.email || '',
      String(
        authUser.user_metadata?.name ||
          authUser.user_metadata?.full_name ||
          'Akun Master'
      ),
      normalizeRole(metaRole)
    );
  }

  if (accessToken) {
    try {
      const res = await fetch('/api/auth/check-master', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const payload = await res.json();
      if (payload.isMaster) {
        return buildMasterEmployee(
          authUser.email || '',
          String(authUser.user_metadata?.name || 'Akun Master'),
          'SuperAdmin'
        );
      }
    } catch {
      // ignore network error
    }
  }

  return null;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useToast();
  const initialParsed = parseRouteFromPathname(window.location.pathname);

  const [db, setDb] = useState<AppDatabaseState>(() =>
    structuredClone(EMPTY_DATABASE_STATE)
  );
  const dbRef = useRef<AppDatabaseState>(db);
  const [currentUser, setCurrentUser] = useState<Employee | null>(null);
  const currentUserRef = useRef<Employee | null>(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);
  const [activeMenu, setActiveMenuState] = useState<MenuId>(initialParsed.menu);
  const [activeConfigTab, setActiveConfigTabState] = useState<ConfigTab>(
    initialParsed.configTab || 'areas'
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [missingTables, setMissingTables] = useState<string[]>([]);
  const [tableErrors, setTableErrors] = useState<string[]>([]);
  const intendedPathRef = useRef<string>(
    window.location.pathname && window.location.pathname !== '/login'
      ? window.location.pathname
      : '/dashboard'
  );

  const connectionMode: 'supabase' | 'unconfigured' =
    isSupabaseConfigured && supabase ? 'supabase' : 'unconfigured';

  const canAccessMenu = useCallback(
    (menu: MenuId, roleOverride?: UserRole) => {
      const rawRole = roleOverride || currentUser?.role;
      if (!rawRole && !currentUser) return false;
      const role = normalizeRole(rawRole);
      return MENU_PERMISSIONS[menu]?.includes(role) ?? false;
    },
    [currentUser]
  );

  const syncBrowserUrl = useCallback(
    (menu: MenuId, configTab?: ConfigTab, replace = false) => {
      const targetPath =
        menu === 'configuration' && configTab
          ? CONFIG_TAB_ROUTES[configTab]
          : MENU_ROUTES[menu] || '/dashboard';

      if (window.location.pathname !== targetPath) {
        if (replace) {
          window.history.replaceState({ menu, configTab }, '', targetPath);
        } else {
          window.history.pushState({ menu, configTab }, '', targetPath);
        }
      }
      document.title = `${MENU_TITLES[menu] || 'Dashboard'} — Portal Penilaian`;
    },
    []
  );

  const setActiveMenu = useCallback(
    (menu: MenuId) => {
      setActiveMenuState(menu);
      syncBrowserUrl(menu, menu === 'configuration' ? activeConfigTab : undefined, false);
    },
    [activeConfigTab, syncBrowserUrl]
  );

  const setActiveConfigTab = useCallback(
    (tab: ConfigTab) => {
      setActiveConfigTabState(tab);
      setActiveMenuState('configuration');
      syncBrowserUrl('configuration', tab, false);
    },
    [syncBrowserUrl]
  );

  // Sync on browser Back / Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseRouteFromPathname(window.location.pathname);
      setActiveMenuState(parsed.menu);
      if (parsed.configTab) {
        setActiveConfigTabState(parsed.configTab);
      }
      if (currentUser) {
        document.title = `${MENU_TITLES[parsed.menu] || 'Dashboard'} — Portal Penilaian`;
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentUser]);

  // Keep URL aligned with auth status & RBAC after loading
  useEffect(() => {
    if (isLoading) return;
    if (!currentUser) {
      if (window.location.pathname !== '/login') {
        intendedPathRef.current = window.location.pathname;
        window.history.replaceState({}, '', '/login');
      }
      document.title = 'Masuk — Portal Penilaian';
      return;
    }

    const parsed = parseRouteFromPathname(window.location.pathname);
    const targetMenu = canAccessMenu(parsed.menu, currentUser.role)
      ? parsed.menu
      : 'dashboard';
    const targetTab =
      targetMenu === 'configuration' ? parsed.configTab || activeConfigTab : undefined;

    if (targetMenu !== activeMenu) {
      setActiveMenuState(targetMenu);
    }
    if (targetTab && targetTab !== activeConfigTab) {
      setActiveConfigTabState(targetTab);
    }

    if (window.location.pathname === '/' || window.location.pathname === '/login') {
      const postLogin = parseRouteFromPathname(intendedPathRef.current);
      const safePostMenu = canAccessMenu(postLogin.menu, currentUser.role)
        ? postLogin.menu
        : 'dashboard';
      const safePostTab =
        safePostMenu === 'configuration' ? postLogin.configTab || 'areas' : undefined;
      setActiveMenuState(safePostMenu);
      if (safePostTab) setActiveConfigTabState(safePostTab);
      syncBrowserUrl(safePostMenu, safePostTab, true);
    } else {
      syncBrowserUrl(targetMenu, targetTab, true);
    }
  }, [activeConfigTab, activeMenu, canAccessMenu, currentUser, isLoading, syncBrowserUrl]);

  const refreshFromSupabase = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    const res = await fetchDatabaseFromSupabase();
    dbRef.current = res.data;
    setDb(res.data);
    setMissingTables(res.missingTables);
    setTableErrors(res.tableErrors);
  }, []);

  // Wipe local dummy data & initialize session directly from Supabase
  useEffect(() => {
    let active = true;
    clearLocalDummyStorage();
    window.localStorage.removeItem(SESSION_NIP_KEY);

    async function init() {
      setIsLoading(true);
      let loadedDb = structuredClone(EMPTY_DATABASE_STATE);

      if (isSupabaseConfigured && supabase) {
        const res = await fetchDatabaseFromSupabase();
        if (!active) return;
        loadedDb = res.data;
        dbRef.current = loadedDb;
        setDb(loadedDb);
        setMissingTables(res.missingTables);
        setTableErrors(res.tableErrors);

        // 1. Restore active Supabase Auth session (Employee or Non-Employee Master)
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = sessionData.session?.user;
        const authEmail = authUser?.email;
        if (authUser && authEmail) {
          const matched = loadedDb.employees.find(
            (e) => e.email.toLowerCase() === authEmail.toLowerCase()
          );
          if (matched && matched.is_active) {
            if (active) {
              setCurrentUser({ ...matched, role: normalizeRole(matched.role) });
              setIsLoading(false);
            }
            return;
          }
          const masterProfile = await resolveNonEmployeeSupabaseUser(
            authUser,
            sessionData.session?.access_token
          );
          if (masterProfile) {
            if (active) {
              setCurrentUser(masterProfile);
              setIsLoading(false);
            }
            return;
          }
        }
      }

      // 2. Restore server-verified Master Secrets session if no Supabase Auth session
      const savedMasterRaw = window.sessionStorage.getItem(SESSION_MASTER_KEY);
      if (savedMasterRaw) {
        try {
          const parsedMaster = JSON.parse(savedMasterRaw) as Employee;
          if (parsedMaster?.nip === 'MASTER') {
            if (active) {
              setCurrentUser(parsedMaster);
              setIsLoading(false);
            }
            return;
          }
        } catch {
          window.sessionStorage.removeItem(SESSION_MASTER_KEY);
        }
      }

      if (active) setIsLoading(false);
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  const mutateDb = useCallback(
    (
      updater: (prev: AppDatabaseState) => AppDatabaseState,
      auditMeta?: AuditMutationMeta | AuditMutationMeta[]
    ) => {
      const prev = dbRef.current;
      const updated = updater(prev);
      const newLogs = buildAutoAuditLogs(
        prev,
        updated,
        currentUserRef.current,
        auditMeta
      );
      const next: AppDatabaseState =
        newLogs.length > 0
          ? {
              ...updated,
              activity_logs: [...newLogs, ...(updated.activity_logs || [])],
            }
          : updated;
      dbRef.current = next;
      setDb(next);

      if (isSupabaseConfigured && supabase) {
        syncDatabaseDiffToSupabase(prev, next).then(async ({ errors }) => {
          if (errors.length > 0) {
            showToast('Gagal Sinkron ke Supabase', errors[0], 'error');
            await refreshFromSupabase();
          }
        });
      }
    },
    [refreshFromSupabase, showToast]
  );

  const login = useCallback(
    async (
      identifier: string,
      password: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanId = identifier.trim();
      const cleanPw = password.trim();
      if (!cleanId || !cleanPw) {
        return { ok: false, error: 'NIP/Email dan Password wajib diisi.' };
      }

      if (!isSupabaseConfigured || !supabase) {
        return {
          ok: false,
          error:
            'Koneksi Supabase belum dikonfigurasi (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY).',
        };
      }

      try {
        let resolvedEmail = cleanId.includes('@') ? cleanId : '';

        if (!resolvedEmail) {
          const lookupRes = await fetch('/api/auth/lookup-nip', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: cleanId }),
          });
          const lookupPayload = await lookupRes.json();
          if (!lookupRes.ok) {
            return {
              ok: false,
              error: lookupPayload.error || 'NIP tidak ditemukan di tabel employees Supabase.',
            };
          }
          if (lookupPayload.is_active === false) {
            return { ok: false, error: 'Akun karyawan berstatus non-aktif.' };
          }
          resolvedEmail = lookupPayload.email || '';
        }

        const redirectToIntended = (role: UserRole) => {
          const post = parseRouteFromPathname(intendedPathRef.current);
          const nextMenu = MENU_PERMISSIONS[post.menu]?.includes(role)
            ? post.menu
            : 'dashboard';
          const nextTab =
            nextMenu === 'configuration' ? post.configTab || 'areas' : undefined;
          setActiveMenuState(nextMenu);
          if (nextTab) setActiveConfigTabState(nextTab);
          syncBrowserUrl(nextMenu, nextTab, true);
        };

        // 1. Authenticate directly via Supabase Auth first so JWT session is active for RLS
        if (resolvedEmail) {
          const { data: authData, error: authErr } =
            await supabase.auth.signInWithPassword({
              email: resolvedEmail,
              password: cleanPw,
            });

          if (!authErr && authData.user) {
            const latest = await fetchDatabaseFromSupabase();
            dbRef.current = latest.data;
            setDb(latest.data);
            setMissingTables(latest.missingTables);
            setTableErrors(latest.tableErrors);

            const employeeMatch = latest.data.employees.find(
              (e) => e.email.toLowerCase() === resolvedEmail.toLowerCase()
            );

            if (employeeMatch) {
              if (!employeeMatch.is_active) {
                await supabase.auth.signOut().catch(() => {});
                return { ok: false, error: 'Akun karyawan berstatus non-aktif.' };
              }
              const normalizedUser = {
                ...employeeMatch,
                role: normalizeRole(employeeMatch.role),
              };
              setCurrentUser(normalizedUser);
              redirectToIntended(normalizedUser.role);
              showToast('Berhasil Masuk', `Selamat datang, ${normalizedUser.name}.`);
              return { ok: true };
            }

            const masterProfile = await resolveNonEmployeeSupabaseUser(
              authData.user,
              authData.session?.access_token
            );
            if (masterProfile) {
              setCurrentUser(masterProfile);
              redirectToIntended(masterProfile.role);
              showToast(
                'Masuk sebagai Akun Master',
                `Terhubung langsung ke Supabase (${masterProfile.role}).`
              );
              return { ok: true };
            }

            await supabase.auth.signOut().catch(() => {});
            return {
              ok: false,
              error:
                'Email terverifikasi di Supabase Auth, namun belum ditandai sebagai Akun Master (set app_metadata/user_metadata role = "SuperAdmin" di Supabase atau MASTER_ADMIN_EMAIL di Secrets).',
            };
          }
        }

        // 2. Fallback: Server-Side Master Secrets check
        const masterRes = await fetch('/api/auth/master-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: cleanId, password: cleanPw }),
        });
        const masterPayload = await masterRes.json();
        if (masterRes.status === 401) {
          return { ok: false, error: masterPayload.error || 'Password Akun Master salah.' };
        }
        if (masterRes.ok && masterPayload.matched && masterPayload.masterUser) {
          const masterEmp = buildMasterEmployee(
            masterPayload.masterUser.email,
            masterPayload.masterUser.name,
            'SuperAdmin'
          );
          window.sessionStorage.setItem(SESSION_MASTER_KEY, JSON.stringify(masterEmp));
          await refreshFromSupabase();
          setCurrentUser(masterEmp);
          redirectToIntended('SuperAdmin');
          showToast(
            'Masuk sebagai Akun Master',
            'Akses penuh SuperAdmin aktif (non-karyawan).'
          );
          return { ok: true };
        }

        return {
          ok: false,
          error: 'NIP/Email atau Password salah di Supabase Authentication.',
        };
      } catch {
        return {
          ok: false,
          error: 'Gagal menghubungi server autentikasi Supabase.',
        };
      }
    },
    [refreshFromSupabase, showToast, syncBrowserUrl]
  );

  const logout = useCallback(async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    window.localStorage.removeItem(SESSION_NIP_KEY);
    window.sessionStorage.removeItem(SESSION_MASTER_KEY);
    intendedPathRef.current = '/dashboard';
    setCurrentUser(null);
    setActiveMenuState('dashboard');
    window.history.replaceState({}, '', '/login');
    showToast('Keluar Sistem', 'Sesi Anda telah berakhir dengan aman.', 'info');
  }, [showToast]);

  const updatePassword = useCallback(
    async (newPassword: string): Promise<boolean> => {
      if (!currentUser || newPassword.trim().length < 6) {
        showToast('Validasi Gagal', 'Password minimal 6 karakter.', 'error');
        return false;
      }

      if (!isSupabaseConfigured || !supabase) {
        showToast('Gagal', 'Koneksi Supabase tidak tersedia.', 'error');
        return false;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        showToast(
          'Akun Master Secrets',
          'Password Akun Master dikelola melalui Secrets (MASTER_ADMIN_PASSWORD) atau Supabase Auth.',
          'info'
        );
        return false;
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword.trim() });
      if (error) {
        showToast('Gagal Mengubah Password', error.message, 'error');
        return false;
      }

      showToast('Password Diperbarui', 'Password akun Supabase Anda telah berhasil diubah.');
      return true;
    },
    [currentUser, showToast]
  );

  return (
    <AppContext.Provider
      value={{
        db,
        currentUser,
        activeMenu,
        activeConfigTab,
        setActiveMenu,
        setActiveConfigTab,
        isLoading,
        connectionMode,
        missingTables,
        tableErrors,
        refreshFromSupabase,
        login,
        logout,
        updatePassword,
        mutateDb,
        canAccessMenu,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
