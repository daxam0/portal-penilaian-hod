import * as XLSX from 'xlsx';
import type { GroupAssessmentMatrixRow, StandaloneScoreRow } from './scoringEngine';
import type { AppDatabaseState, ScheduledAssessment } from '../types';
import { formatStoreLabel } from './formatters';

export function exportStandaloneToExcel(rows: StandaloneScoreRow[], filename = 'Rekap_Penilaian_HOD.xlsx') {
  const sheetData = rows.map((r) => ({
    Rank: r.rank,
    NIP: r.employee.nip,
    Nama: r.employee.name,
    Jabatan: r.positionName,
    Toko: r.storeName,
    Area: r.areaName,
    Status: r.employee.employment_status,
    'Kelompok Penilaian': r.assessmentGroupName,
    Penilaian: r.assessmentName,
    Periode: r.periodLabel,
    'Tahap / Urutan': r.stageLabel || '-',
    'Skor Kuesioner': r.questionnaireScore,
    'Nilai Presensi': r.presenceScore ?? '-',
    'Skor Akhir': r.finalScore,
    'Status Kelulusan': r.standardLabel,
    'Status Share': r.isShared ? 'Sudah Dibagikan' : 'Belum Dibagikan',
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Standalone');
  XLSX.writeFile(wb, filename);
}

export function exportGroupMatrixToExcel(
  rows: GroupAssessmentMatrixRow[],
  periods: string[],
  filename = 'Rekap_Grup_Asesment_HOD.xlsx'
) {
  const sheetData = rows.map((r) => {
    const base: Record<string, string | number> = {
      NIP: r.employee.nip,
      Nama: r.employee.name,
      Toko: r.storeName,
      Jabatan: r.positionName,
    };
    for (const p of periods) {
      base[p] = r.periodCells[p]?.score ?? '-';
    }
    base['Rata Tahun 1'] = r.year1Average ?? '-';
    base['Rata Tahun 2'] = r.year2Average ?? '-';
    base['Skor Akhir Siklus'] = r.cycleFinalScore ?? '-';
    base['Jumlah Trigger'] = r.triggerCount;
    base['Sanksi Aktif'] = r.activeSanction ?? 'Normal';
    base['Status Pemulihan'] = r.recoveryStatus;
    base['Rekomendasi'] = r.recommendation;
    base['Log Monitoring Bulanan'] = r.monthlyLogsSummary;
    return base;
  });

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Grup Asesment');
  XLSX.writeFile(wb, filename);
}

export function exportSchedulesToExcel(
  schedules: ScheduledAssessment[],
  db: AppDatabaseState,
  filename = 'Daftar_Penilaian_Terjadwal.xlsx'
) {
  const sheetData = schedules.map((s) => {
    const asm = db.assessments.find((a) => a.id === s.assessment_id);
    const store = db.stores.find((st) => st.id === (s.target_store_id || s.mass_assessor_store_id));
    const targetEmp = s.target_employee_nip
      ? db.employees.find((e) => e.nip === s.target_employee_nip)?.name
      : 'Komposisi Massal/Random';
    const taskCount = db.assessment_assignments.filter(
      (a) => a.scheduled_assessment_id === s.id
    ).length;
    const completedCount = db.assessment_assignments.filter(
      (a) => a.scheduled_assessment_id === s.id && a.status === 'completed'
    ).length;

    return {
      ID: s.id,
      Penilaian: asm?.name || s.assessment_id,
      Periode: s.period_label,
      'Tahap / Urutan': s.stage_label || '-',
      'Mode Penjadwalan': s.scheduling_mode,
      Target: targetEmp || '-',
      Toko: store ? formatStoreLabel(store) : '-',
      'Sertakan Presensi': s.include_presence ? 'Ya' : 'Tidak',
      'Mulai': s.start_date,
      'Berakhir': s.end_date,
      Progres: `${completedCount}/${taskCount} Selesai`,
      Detail: s.detail,
    };
  });

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Penilaian Terjadwal');
  XLSX.writeFile(wb, filename);
}
