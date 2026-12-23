import type { MenuId } from '../types';

export type ConfigTab =
  | 'areas'
  | 'location-types'
  | 'divisions'
  | 'stores'
  | 'positions'
  | 'employment-statuses'
  | 'presence-rubrics'
  | 'assessor-access';

export const MENU_ROUTES: Record<MenuId, string> = {
  dashboard: '/dashboard',
  employees: '/karyawan',
  'my-assessments': '/penilaian',
  'scheduled-assessments': '/penilaian-terjadwal',
  'group-assessments': '/grup-asesment',
  assessments: '/configure/instrumen-penilaian',
  'assessment-standards': '/configure/standar-penilaian',
  'assessment-groups': '/configure/kelompok-penilaian',
  questions: '/configure/pertanyaan',
  'question-groups': '/configure/kelompok-pertanyaan',
  'answer-options': '/configure/pilihan-jawaban',
  'activity-logs': '/riwayat-perubahan',
  configuration: '/configure/sistem',
};

export const CONFIG_TAB_ROUTES: Record<ConfigTab, string> = {
  areas: '/configure/sistem/area',
  'location-types': '/configure/sistem/jenis-lokasi',
  divisions: '/configure/sistem/divisi',
  stores: '/configure/sistem/toko',
  positions: '/configure/sistem/posisi',
  'employment-statuses': '/configure/sistem/status-karyawan',
  'presence-rubrics': '/configure/sistem/nilai-presensi',
  'assessor-access': '/configure/sistem/hak-akses',
};

export const MENU_TITLES: Record<MenuId, string> = {
  dashboard: 'Dashboard Penilaian',
  employees: 'Karyawan',
  'my-assessments': 'Penilaian',
  'scheduled-assessments': 'Penilaian Terjadwal',
  'group-assessments': 'Grup Asesment',
  assessments: 'Instrumen Penilaian',
  'assessment-standards': 'Standar Penilaian',
  'assessment-groups': 'Kelompok Penilaian',
  questions: 'Pertanyaan',
  'question-groups': 'Kelompok Pertanyaan',
  'answer-options': 'Pilihan Jawaban',
  'activity-logs': 'Riwayat Perubahan',
  configuration: 'Konfigurasi Sistem',
};

export interface ParsedRoute {
  menu: MenuId;
  configTab?: ConfigTab;
}

export function parseRouteFromPathname(pathname: string): ParsedRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';

  if (clean === '/' || clean === '/login' || clean === '/dashboard') {
    return { menu: 'dashboard' };
  }
  if (
    clean.startsWith('/karyawan') ||
    clean === '/configure/sistem/karyawan' ||
    clean.startsWith('/configure/sistem/karyawan/')
  ) {
    return { menu: 'employees' };
  }
  if (clean.startsWith('/penilaian-terjadwal')) {
    return { menu: 'scheduled-assessments' };
  }
  if (clean === '/penilaian' || clean.startsWith('/penilaian/')) {
    return { menu: 'my-assessments' };
  }
  if (clean.startsWith('/grup-asesment')) {
    return { menu: 'group-assessments' };
  }
  if (clean.startsWith('/riwayat-perubahan')) {
    return { menu: 'activity-logs' };
  }
  if (clean.startsWith('/configure/instrumen-penilaian')) {
    return { menu: 'assessments' };
  }
  if (clean.startsWith('/configure/standar-penilaian')) {
    return { menu: 'assessment-standards' };
  }
  if (clean.startsWith('/configure/kelompok-penilaian')) {
    return { menu: 'assessment-groups' };
  }
  if (clean.startsWith('/configure/pertanyaan')) {
    return { menu: 'questions' };
  }
  if (clean.startsWith('/configure/kelompok-pertanyaan')) {
    return { menu: 'question-groups' };
  }
  if (clean.startsWith('/configure/pilihan-jawaban')) {
    return { menu: 'answer-options' };
  }
  if (clean.startsWith('/configure/sistem') || clean === '/configure') {
    for (const [tab, route] of Object.entries(CONFIG_TAB_ROUTES) as Array<
      [ConfigTab, string]
    >) {
      if (clean === route || clean.startsWith(`${route}/`)) {
        return { menu: 'configuration', configTab: tab };
      }
    }
    return { menu: 'configuration', configTab: 'areas' };
  }

  return { menu: 'dashboard' };
}
