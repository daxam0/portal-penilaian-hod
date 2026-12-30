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
import { markOwnPasswordChanged } from '../utils/authSync';
import { backfillMissingEmployeeTracks } from '../utils/employeeTracks';
import {
  clearLocalDummyStorage,
  EMPTY_DATABASE_STATE,
  fetchActivityLogsPageFromSupabase,
  fetchDatabaseFromSupabase,
  fetchDeletedRecordsFromSupabase,
  isSupabaseConfigured,
  normalizeRole,
  supabase,
  syncDatabaseDiffToSupabase,
  type DeletedRecordMeta,
} from '../lib/supabase';
import {
  CONFIG_TAB_ROUTES,
  MENU_ROUTES,
  MENU_TITLES,
  parseRouteFromPathname,
  type ConfigTab,
} from '../utils/routes';
import { useToast } from './ToastContext';

export interface PendingNavTarget {
  nonce: number;
  menu: MenuId;
  configTab?: ConfigTab;
  entityId?: string;
  searchQuery?: string;
}

interface AppContextValue {
  db: AppDatabaseState;
  currentUser: Employee | null;
  activeMenu: MenuId;
  activeConfigTab: ConfigTab;
  setActiveMenu: (menu: MenuId) => void;
  setActiveConfigTab: (tab: ConfigTab) => void;
  pendingNavTarget: PendingNavTarget | null;
  navigateToTarget: (target: Omit<PendingNavTarget, 'nonce'>) => void;
  clearPendingNavTarget: (nonce?: number) => void;
  isLoading: boolean;
  connectionMode: 'supabase' | 'unconfigured';
  missingTables: string[];
  tableErrors: string[];
  refreshFromSupabase: () => Promise<void>;
  activityLogsLoaded: boolean;
  activityLogsLoading: boolean;
  activityLogsTotalCount: number | null;
  hasMoreActivityLogs: boolean;
  loadActivityLogs: (options?: { reset?: boolean; pageSize?: number }) => Promise<void>;
  trashVaultLoaded: boolean;
  trashVaultLoading: boolean;
  loadTrashVault: (options?: { force?: boolean }) => Promise<void>;
  login: (identifier: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  updatePassword: (newPassword: string) => Promise<boolean>;
  mutateDb: (
    updater: (prev: AppDatabaseState) => AppDatabaseState,
    auditMeta?: AuditMutationMeta | AuditMutationMeta[]
  ) => Promise<{ ok: boolean; errors: string[] }>;
  canAccessMenu: (menu: MenuId, role?: UserRole) => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

const MENU_PERMISSIONS: Record<MenuId, UserRole[]> = {
  dashboard: ['SuperAdmin', 'Admin', 'SuperUser', 'User'],
  employees: ['SuperAdmin', 'Admin', 'SuperUser'],
  'my-assessments': ['SuperAdmin', 'Admin', 'SuperUser', 'User'],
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

function resolveNonEmployeeSupabaseUser(
  authUser: SupabaseAuthUser
): Employee | null {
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

  return null;
}

const LAST_ROUTE_STORAGE_KEY = 'portal_penilaian_last_route';
const PAGE_TAB_STORAGE_KEYS = [
  'portal_penilaian_tab_dashboard',
  'portal_penilaian_tab_scheduled',
  'portal_penilaian_tab_activity_logs',
];

function loadLastRoute(): string | null {
  try {
    const raw = window.localStorage.getItem(LAST_ROUTE_STORAGE_KEY);
    if (!raw || raw === '/' || raw === '/login') return null;
    return raw;
  } catch {
    return null;
  }
}

function saveLastRoute(path: string): void {
  try {
    if (!path || path === '/' || path === '/login') return;
    window.localStorage.setItem(LAST_ROUTE_STORAGE_KEY, path);
  } catch {
    // ignore storage errors
  }
}

function clearSavedNavigation(): void {
  try {
    window.localStorage.removeItem(LAST_ROUTE_STORAGE_KEY);
    for (const k of PAGE_TAB_STORAGE_KEYS) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

const PORTAL_SESSION_MARKER_KEY = 'portal_penilaian_via_portal';
const PORTAL_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const PORTAL_HEARTBEAT_THROTTLE_MS = 5 * 60 * 1000;

function readPortalSessionMarker(): boolean {
  try {
    return localStorage.getItem(PORTAL_SESSION_MARKER_KEY) === '1';
  } catch {
    return false;
  }
}

function writePortalSessionMarker(active: boolean) {
  try {
    if (active) {
      localStorage.setItem(PORTAL_SESSION_MARKER_KEY, '1');
    } else {
      localStorage.removeItem(PORTAL_SESSION_MARKER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useToast();
  const rawPathname = window.location.pathname;
  const isRootOrLogin = rawPathname === '/' || rawPathname === '/login';
  const initialTargetPath = !isRootOrLogin
    ? rawPathname
    : loadLastRoute() || '/dashboard';
  const initialParsed = parseRouteFromPathname(initialTargetPath);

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
  const [pendingNavTarget, setPendingNavTarget] = useState<PendingNavTarget | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [missingTables, setMissingTables] = useState<string[]>([]);
  const [tableErrors, setTableErrors] = useState<string[]>([]);
  const [activityLogsLoaded, setActivityLogsLoaded] = useState<boolean>(false);
  const [activityLogsLoading, setActivityLogsLoading] = useState<boolean>(false);
  const [activityLogsTotalCount, setActivityLogsTotalCount] = useState<number | null>(null);
  const activityLogsOffsetRef = useRef<number>(0);
  const [trashVaultLoaded, setTrashVaultLoaded] = useState<boolean>(false);
  const [trashVaultLoading, setTrashVaultLoading] = useState<boolean>(false);
  const intendedPathRef = useRef<string>(initialTargetPath);
  const isPortalSessionRef = useRef<boolean>(false);
  const lastActivityTsRef = useRef<number>(Date.now());
  const lastHeartbeatTsRef = useRef<number>(0);

  const connectionMode: 'supabase' | 'unconfigured' =
    isSupabaseConfigured && supabase ? 'supabase' : 'unconfigured';

  const canAccessMenu = useCallback(
    (menu: MenuId, roleOverride?: UserRole) => {
      const rawRole = roleOverride || currentUser?.role;
      if (!rawRole && !currentUser) return false;
      const role = normalizeRole(rawRole);
      if (!(MENU_PERMISSIONS[menu]?.includes(role) ?? false)) return false;
      if (menu === 'scheduled-assessments' && role === 'User') {
        const nip = currentUser?.nip;
        if (!nip) return false;
        return db.employee_refresh_programs.some((rp) => rp.employee_nip === nip);
      }
      return true;
    },
    [currentUser, db.employee_refresh_programs]
  );

  const syncBrowserUrl = useCallback(
    (menu: MenuId, configTab?: ConfigTab, replace = false) => {
      const targetPath =
        menu === 'configuration' && configTab
          ? CONFIG_TAB_ROUTES[configTab]
          : MENU_ROUTES[menu] || '/dashboard';

      saveLastRoute(targetPath);
      intendedPathRef.current = targetPath;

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

  const navigateToTarget = useCallback(
    (target: Omit<PendingNavTarget, 'nonce'>) => {
      const next: PendingNavTarget = {
        ...target,
        nonce: Date.now() + Math.random(),
      };
      setPendingNavTarget(next);
      if (target.menu === 'configuration' && target.configTab) {
        setActiveConfigTabState(target.configTab);
        setActiveMenuState('configuration');
        syncBrowserUrl('configuration', target.configTab, false);
      } else {
        setActiveMenuState(target.menu);
        syncBrowserUrl(
          target.menu,
          target.menu === 'configuration' ? activeConfigTab : undefined,
          false
        );
      }
    },
    [activeConfigTab, syncBrowserUrl]
  );

  const clearPendingNavTarget = useCallback((nonce?: number) => {
    setPendingNavTarget((prev) => {
      if (!prev) return null;
      if (nonce !== undefined && prev.nonce !== nonce) return prev;
      return null;
    });
  }, []);

  // Sync on browser Back / Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseRouteFromPathname(window.location.pathname);
      setActiveMenuState(parsed.menu);
      if (parsed.configTab) {
        setActiveConfigTabState(parsed.configTab);
      }
      if (currentUser) {
        if (window.location.pathname !== '/' && window.location.pathname !== '/login') {
          saveLastRoute(window.location.pathname);
          intendedPathRef.current = window.location.pathname;
        }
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
        if (window.location.pathname !== '/') {
          intendedPathRef.current = window.location.pathname;
          saveLastRoute(window.location.pathname);
        }
        window.history.replaceState({}, '', '/login');
      }
      document.title = 'Masuk — Portal Penilaian';
      return;
    }

    const isAtRootOrLogin =
      window.location.pathname === '/' || window.location.pathname === '/login';

    if (isAtRootOrLogin) {
      const postLogin = parseRouteFromPathname(intendedPathRef.current);
      const safePostMenu = canAccessMenu(postLogin.menu, currentUser.role)
        ? postLogin.menu
        : 'dashboard';
      const safePostTab =
        safePostMenu === 'configuration'
          ? postLogin.configTab || activeConfigTab || 'areas'
          : undefined;
      if (safePostMenu !== activeMenu) {
        setActiveMenuState(safePostMenu);
      }
      if (safePostTab && safePostTab !== activeConfigTab) {
        setActiveConfigTabState(safePostTab);
      }
      syncBrowserUrl(safePostMenu, safePostTab, true);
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
    syncBrowserUrl(targetMenu, targetTab, true);
  }, [activeConfigTab, activeMenu, canAccessMenu, currentUser, isLoading, syncBrowserUrl]);

  const applyTrackBackfill = useCallback(
    async (
      rawData: AppDatabaseState,
      missing: string[],
      allowRemoteSync: boolean,
      deletedRecordMeta: DeletedRecordMeta[] = []
    ): Promise<AppDatabaseState> => {
      if (
        missing.includes('employee_role_tracks') ||
        (rawData.employees || []).length === 0
      ) {
        return rawData;
      }
      const extraDeletedTrackIds = deletedRecordMeta
        .filter((d) => d.entity_type === 'employee_role_track' && d.entity_key)
        .map((d) => d.entity_key);
      const { tracks, addedCount } = backfillMissingEmployeeTracks(
        rawData,
        extraDeletedTrackIds
      );
      if (addedCount === 0) return rawData;

      const nextData: AppDatabaseState = {
        ...rawData,
        employee_role_tracks: tracks,
      };
      if (allowRemoteSync && isSupabaseConfigured && supabase) {
        void syncDatabaseDiffToSupabase(rawData, nextData).then(({ errors }) => {
          if (errors.length > 0) {
            console.warn('Auto-backfill Linimasa gagal sinkron:', errors[0]);
          }
        });
      }
      return nextData;
    },
    []
  );

  const resetLazyHistoryFlags = useCallback(() => {
    setActivityLogsLoaded(false);
    setActivityLogsTotalCount(null);
    activityLogsOffsetRef.current = 0;
    setTrashVaultLoaded(false);
  }, []);

  const loadActivityLogs = useCallback(
    async (options?: { reset?: boolean; pageSize?: number }) => {
      if (!isSupabaseConfigured || !supabase) return;
      const reset = options?.reset ?? false;
      const pageSize = options?.pageSize ?? 200;
      const offset = reset ? 0 : activityLogsOffsetRef.current;

      setActivityLogsLoading(true);
      try {
        const res = await fetchActivityLogsPageFromSupabase({
          limit: pageSize,
          offset,
        });
        if (res.error) {
          showToast('Gagal Memuat Log Aktivitas', res.error, 'error');
          return;
        }
        activityLogsOffsetRef.current = offset + res.logs.length;
        setActivityLogsTotalCount(res.totalCount);
        setActivityLogsLoaded(true);

        const prev = dbRef.current;
        const mergedMap = new Map<string, AppDatabaseState['activity_logs'][number]>();
        for (const row of prev.activity_logs || []) {
          if (row.id) mergedMap.set(row.id, row);
        }
        for (const row of res.logs) {
          if (row.id) mergedMap.set(row.id, row);
        }
        const merged = Array.from(mergedMap.values()).sort((a, b) =>
          b.occurred_at.localeCompare(a.occurred_at)
        );
        const nextDb = { ...prev, activity_logs: merged };
        dbRef.current = nextDb;
        setDb(nextDb);
      } finally {
        setActivityLogsLoading(false);
      }
    },
    [showToast]
  );

  const loadTrashVault = useCallback(
    async (options?: { force?: boolean }) => {
      if (!isSupabaseConfigured || !supabase) return;
      if (trashVaultLoaded && !options?.force) return;

      setTrashVaultLoading(true);
      try {
        const res = await fetchDeletedRecordsFromSupabase();
        if (res.error) {
          showToast('Gagal Memuat Data Terhapus', res.error, 'error');
          return;
        }
        setTrashVaultLoaded(true);

        const prev = dbRef.current;
        const mergedMap = new Map<string, AppDatabaseState['deleted_records'][number]>();
        for (const row of res.records) {
          if (row.id) mergedMap.set(row.id, row);
        }
        for (const row of prev.deleted_records || []) {
          if (row.id && !mergedMap.has(row.id)) mergedMap.set(row.id, row);
        }
        const merged = Array.from(mergedMap.values()).sort((a, b) =>
          b.deleted_at.localeCompare(a.deleted_at)
        );
        const nextDb = { ...prev, deleted_records: merged };
        dbRef.current = nextDb;
        setDb(nextDb);
      } finally {
        setTrashVaultLoading(false);
      }
    },
    [showToast, trashVaultLoaded]
  );

  const hasMoreActivityLogs =
    activityLogsTotalCount !== null &&
    activityLogsOffsetRef.current < activityLogsTotalCount;

  const refreshFromSupabase = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    const res = await fetchDatabaseFromSupabase();
    const { data: sessionData } = await supabase.auth.getSession();
    const hydrated = await applyTrackBackfill(
      res.data,
      res.missingTables,
      Boolean(sessionData.session),
      res.deletedRecordMeta
    );
    resetLazyHistoryFlags();
    dbRef.current = hydrated;
    setDb(hydrated);
    setMissingTables(res.missingTables);
    setTableErrors(res.tableErrors);
  }, [applyTrackBackfill, resetLazyHistoryFlags]);

  // Wipe local dummy data & initialize session directly from Supabase
  useEffect(() => {
    let active = true;
    clearLocalDummyStorage();

    async function init() {
      setIsLoading(true);
      let loadedDb = structuredClone(EMPTY_DATABASE_STATE);

      if (isSupabaseConfigured && supabase) {
        // Hydrate Portal SSO session first so it completely replaces any previous browser session
        let portalHandled = false;
        try {
          const portalRes = await fetch('/api/auth/portal-session', {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (portalRes.ok) {
            const portalData = (await portalRes.json()) as {
              active?: boolean;
              session?: { access_token?: string; refresh_token?: string } | null;
            };
            if (
              portalData.active &&
              portalData.session?.access_token &&
              portalData.session?.refresh_token
            ) {
              const { error: setErr } = await supabase.auth.setSession({
                access_token: portalData.session.access_token,
                refresh_token: portalData.session.refresh_token,
              });
              if (!setErr) {
                isPortalSessionRef.current = true;
                writePortalSessionMarker(true);
                lastActivityTsRef.current = Date.now();
                lastHeartbeatTsRef.current = Date.now();
                portalHandled = true;
              }
            } else if (portalData.active === false && readPortalSessionMarker()) {
              // Previous Portal session expired (2h idle) or ended server-side
              await supabase.auth.signOut().catch(() => {});
              isPortalSessionRef.current = false;
              writePortalSessionMarker(false);
            }
          }
        } catch {
          // Ignore network errors probing Portal session endpoint
        }
        if (!active) return;

        // Restore/refresh active Supabase Auth session first so table queries carry a fresh JWT
        const { data: sessionData } = await supabase.auth.getSession();
        if (!active) return;
        if (!portalHandled && !sessionData.session && readPortalSessionMarker()) {
          isPortalSessionRef.current = false;
          writePortalSessionMarker(false);
        }

        if (sessionData.session) {
          const res = await fetchDatabaseFromSupabase();
          if (!active) return;
          loadedDb = await applyTrackBackfill(
            res.data,
            res.missingTables,
            true,
            res.deletedRecordMeta
          );
          if (!active) return;
          resetLazyHistoryFlags();
          dbRef.current = loadedDb;
          setDb(loadedDb);
          setMissingTables(res.missingTables);
          setTableErrors(res.tableErrors);

          if (res.tableErrors.length > 0) {
            showToast('Gagal Memuat Data Supabase', res.tableErrors[0], 'error');
          }

          const authUser = sessionData.session.user;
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
            const masterProfile = resolveNonEmployeeSupabaseUser(authUser);
            if (masterProfile) {
              if (active) {
                setCurrentUser(masterProfile);
                setIsLoading(false);
              }
              return;
            }
          }
        }
      }

      if (active) setIsLoading(false);
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  // Synchronize 2-hour sliding idle timeout for Portal SSO sessions
  useEffect(() => {
    if (!currentUser || !isPortalSessionRef.current) return;

    let cancelled = false;

    const expirePortalSession = async () => {
      if (cancelled) return;
      isPortalSessionRef.current = false;
      writePortalSessionMarker(false);
      await fetch('/api/auth/portal-logout', {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => {});
      if (isSupabaseConfigured && supabase) {
        await supabase.auth.signOut().catch(() => {});
      }
      if (cancelled) return;
      clearSavedNavigation();
      intendedPathRef.current = '/dashboard';
      setPendingNavTarget(null);
      setCurrentUser(null);
      setActiveMenuState('dashboard');
      window.history.replaceState({}, '', '/login');
      showToast(
        'Sesi Portal Berakhir',
        'Sesi tidak aktif selama 2 jam. Buka ulang dari menu Penilaian di Portal.',
        'info'
      );
    };

    const sendHeartbeat = async (force = false) => {
      if (cancelled || !isPortalSessionRef.current) return;
      const now = Date.now();
      if (!force && now - lastHeartbeatTsRef.current < PORTAL_HEARTBEAT_THROTTLE_MS) {
        return;
      }
      lastHeartbeatTsRef.current = now;
      try {
        let payload: Record<string, string> | undefined;
        if (isSupabaseConfigured && supabase) {
          const { data } = await supabase.auth.getSession();
          if (data.session?.access_token && data.session?.refresh_token) {
            payload = {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
            };
          }
        }
        const res = await fetch('/api/auth/portal-session', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload || {}),
        });
        if (!res.ok) return;
        const json = (await res.json()) as { active?: boolean };
        if (json.active === false) {
          await expirePortalSession();
        }
      } catch {
        // Ignore transient network errors during heartbeat
      }
    };

    const onActivity = () => {
      lastActivityTsRef.current = Date.now();
      void sendHeartbeat(false);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const idleMs = Date.now() - lastActivityTsRef.current;
        if (idleMs >= PORTAL_IDLE_TIMEOUT_MS) {
          void expirePortalSession();
        } else {
          lastActivityTsRef.current = Date.now();
          void sendHeartbeat(false);
        }
      }
    };

    const intervalId = window.setInterval(() => {
      if (Date.now() - lastActivityTsRef.current >= PORTAL_IDLE_TIMEOUT_MS) {
        void expirePortalSession();
      }
    }, 60_000);

    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    window.addEventListener('scroll', onActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('scroll', onActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [currentUser, showToast]);

  const mutateDb = useCallback(
    async (
      updater: (prev: AppDatabaseState) => AppDatabaseState,
      auditMeta?: AuditMutationMeta | AuditMutationMeta[]
    ): Promise<{ ok: boolean; errors: string[] }> => {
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
        const { errors } = await syncDatabaseDiffToSupabase(prev, next);
        if (errors.length > 0) {
          // Immediately rollback local state to the pre-mutation snapshot
          dbRef.current = prev;
          setDb(prev);

          const rawMsg = errors[0] || '';
          const friendlyMsg = /stack depth limit exceeded/i.test(rawMsg)
            ? `${rawMsg} — Perubahan dibatalkan & dikembalikan otomatis. Periksa trigger rekursif pada tabel questions / question_groups di Supabase SQL Editor.`
            : `${rawMsg} — Perubahan dibatalkan & tampilan dikembalikan otomatis.`;

          showToast('Gagal Sinkron ke Supabase', friendlyMsg, 'error');
          await refreshFromSupabase();
          return { ok: false, errors };
        }
      }
      return { ok: true, errors: [] };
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

        // 1. Jika input berupa NIP, cari email langsung dari tabel employees via Supabase client
        if (!resolvedEmail) {
          const { data: empRows, error: lookupError } = await supabase
            .from('employees')
            .select('email, nip, is_active')
            .eq('nip', cleanId)
            .limit(1);

          if (lookupError) {
            return {
              ok: false,
              error: `Gagal memeriksa NIP ke Supabase: ${lookupError.message}`,
            };
          }

          const empRow = empRows?.[0];
          if (!empRow) {
            return {
              ok: false,
              error: 'NIP tidak ditemukan di tabel employees Supabase.',
            };
          }

          if (empRow.is_active === false) {
            return { ok: false, error: 'Akun karyawan berstatus non-aktif.' };
          }

          resolvedEmail = String(empRow.email || '').trim();
          if (!resolvedEmail) {
            return {
              ok: false,
              error: 'Email karyawan pada NIP tersebut belum diisi di tabel employees.',
            };
          }
        }

        const redirectToIntended = (
          role: UserRole,
          userNip: string,
          refreshPrograms: AppDatabaseState['employee_refresh_programs']
        ) => {
          const post = parseRouteFromPathname(intendedPathRef.current);
          const allowedByRole = MENU_PERMISSIONS[post.menu]?.includes(role) ?? false;
          const allowedScheduled =
            post.menu !== 'scheduled-assessments' ||
            role !== 'User' ||
            refreshPrograms.some((rp) => rp.employee_nip === userNip);
          const nextMenu = allowedByRole && allowedScheduled ? post.menu : 'dashboard';
          const nextTab =
            nextMenu === 'configuration' ? post.configTab || 'areas' : undefined;
          setActiveMenuState(nextMenu);
          if (nextTab) setActiveConfigTabState(nextTab);
          syncBrowserUrl(nextMenu, nextTab, true);
        };

        // 2. Autentikasi langsung via Supabase Auth client-side
        const { data: authData, error: authErr } =
          await supabase.auth.signInWithPassword({
            email: resolvedEmail,
            password: cleanPw,
          });

        if (authErr || !authData.user) {
          const msg = authErr?.message || '';
          const friendlyError =
            msg.toLowerCase().includes('invalid login credentials') || !msg
              ? 'NIP/Email atau Password salah, atau akun tidak ditemukan.'
              : msg;
          return { ok: false, error: friendlyError };
        }

        // 3. Ambil profil lengkap karyawan + daftar toko handling dari Supabase
        const latest = await fetchDatabaseFromSupabase();
        const hydratedLatest = await applyTrackBackfill(
          latest.data,
          latest.missingTables,
          true,
          latest.deletedRecordMeta
        );
        resetLazyHistoryFlags();
        dbRef.current = hydratedLatest;
        setDb(hydratedLatest);
        setMissingTables(latest.missingTables);
        setTableErrors(latest.tableErrors);

        const employeeMatch = hydratedLatest.employees.find(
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
          isPortalSessionRef.current = false;
          writePortalSessionMarker(false);
          setCurrentUser(normalizedUser);
          redirectToIntended(
            normalizedUser.role,
            normalizedUser.nip,
            latest.data.employee_refresh_programs
          );
          showToast('Berhasil Masuk', `Selamat datang, ${normalizedUser.name}.`);
          return { ok: true };
        }

        // 4. Cek apakah akun Master non-karyawan via metadata Supabase Auth
        const masterProfile = resolveNonEmployeeSupabaseUser(authData.user);
        if (masterProfile) {
          isPortalSessionRef.current = false;
          writePortalSessionMarker(false);
          setCurrentUser(masterProfile);
          redirectToIntended(
            masterProfile.role,
            masterProfile.nip,
            latest.data.employee_refresh_programs
          );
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
            'Email terverifikasi di Supabase Auth, namun belum terdaftar di tabel employees atau belum diberi metadata role "SuperAdmin" di Supabase.',
        };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error && err.message
              ? `Gagal menghubungi Supabase: ${err.message}`
              : 'Gagal menghubungi layanan autentikasi Supabase.',
        };
      }
    },
    [applyTrackBackfill, showToast, syncBrowserUrl]
  );

  const logout = useCallback(async () => {
    if (isPortalSessionRef.current || readPortalSessionMarker()) {
      await fetch('/api/auth/portal-logout', {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => {});
    }
    isPortalSessionRef.current = false;
    writePortalSessionMarker(false);
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    clearSavedNavigation();
    resetLazyHistoryFlags();
    const emptyDb = structuredClone(EMPTY_DATABASE_STATE);
    dbRef.current = emptyDb;
    setDb(emptyDb);
    intendedPathRef.current = '/dashboard';
    setPendingNavTarget(null);
    setCurrentUser(null);
    setActiveMenuState('dashboard');
    window.history.replaceState({}, '', '/login');
    showToast('Keluar Sistem', 'Sesi Anda telah berakhir dengan aman.', 'info');
  }, [resetLazyHistoryFlags, showToast]);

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
          'Sesi Tidak Aktif',
          'Silakan login ulang menggunakan akun Supabase Auth Anda sebelum mengubah password.',
          'info'
        );
        return false;
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword.trim() });
      if (error) {
        showToast('Gagal Mengubah Password', error.message, 'error');
        return false;
      }

      const markRes = await markOwnPasswordChanged();
      const updatedAt = markRes.passwordUpdatedAt || new Date().toISOString();
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              is_default_password: false,
              password_updated_at: updatedAt,
            }
          : prev
      );
      setDb((prev) => ({
        ...prev,
        employees: prev.employees.map((em) =>
          em.nip === currentUser.nip
            ? {
                ...em,
                is_default_password: false,
                password_updated_at: updatedAt,
              }
            : em
        ),
      }));

      showToast(
        'Password Diperbarui',
        'Password akun Supabase Anda berhasil diubah. Tanggal lahir (TTL) tetap tidak berubah.'
      );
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
        pendingNavTarget,
        navigateToTarget,
        clearPendingNavTarget,
        isLoading,
        connectionMode,
        missingTables,
        tableErrors,
        refreshFromSupabase,
        activityLogsLoaded,
        activityLogsLoading,
        activityLogsTotalCount,
        hasMoreActivityLogs,
        loadActivityLogs,
        trashVaultLoaded,
        trashVaultLoading,
        loadTrashVault,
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
