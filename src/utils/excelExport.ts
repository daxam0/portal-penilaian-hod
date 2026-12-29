import * as XLSX from 'xlsx';
import type { GroupAssessmentMatrixRow, StandaloneScoreRow } from './scoringEngine';
import type { AppDatabaseState, ScheduledAssessment, UserRole } from '../types';
import { formatStoreLabel } from './formatters';
import { getScheduleMassStoreIds } from './massPlacement';

function canIncludePsychometricInExport(
  row: StandaloneScoreRow,
  viewerRole?: UserRole
): boolean {
  if (!row.psychometricProfile) return false;
  if (!viewerRole || viewerRole === 'SuperAdmin' || viewerRole === 'Admin') {
    return true;
  }
  return Boolean(row.psychometricProfile.show_profile_to_participant);
}

export function exportStandaloneToExcel(
  rows: StandaloneScoreRow[],
  filename = 'Rekap_Penilaian_HOD.xlsx',
  viewerRole?: UserRole
) {
  const hasVisiblePsychometric = rows.some((r) =>
    canIncludePsychometricInExport(r, viewerRole)
  );

  const sheetData = rows.map((r) => {
    const showPsych = canIncludePsychometricInExport(r, viewerRole);
    const prof = showPsych ? r.psychometricProfile : null;

    const base: Record<string, string | number> = {
      Rank: r.rank,
      NIP: r.employee.nip,
      Nama: r.employee.name,
      Jabatan: r.positionName,
      Toko: r.storeName,
      Area: r.areaName,
      Status: r.effectiveEmploymentStatus,
      'Kelompok Penilaian': r.assessmentGroupName,
      Penilaian: r.assessmentName,
      Periode: r.periodLabel,
      'Tahap / Urutan': r.stageLabel || '-',
      'Bulan ke-n': r.trackingMonthNumber ? `Bulan ke-${r.trackingMonthNumber}` : '-',
      'Skor Kuesioner': r.questionnaireScore,
      'Nilai Presensi': r.presenceScore ?? '-',
      'Skor Akhir': r.finalScore,
      'Skor Mentah (Psikotest)': r.psychometricProfile
        ? `${r.psychometricProfile.raw_total_score} / ${r.psychometricProfile.raw_max_score}`
        : '-',
      'Status Kelulusan': r.standardLabel,
      'Status Share': r.isShared ? 'Sudah Dibagikan' : 'Belum Dibagikan',
    };

    if (hasVisiblePsychometric) {
      base['Profil Dominan'] = prof ? prof.dominant_title : '-';
      base['Catatan Critical Factor'] = prof
        ? prof.critical_warnings.length > 0
          ? prof.critical_warnings.join(' | ')
          : 'Aman / Tidak ada pelanggaran'
        : '-';
      base['Interpretasi Profil'] = prof ? prof.interpretation : '-';
      base['Rekomendasi Pengembangan'] = prof ? prof.recommendation : '-';
    }

    return base;
  });

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Standalone');

  if (hasVisiblePsychometric) {
    const dimRows: Record<string, string | number>[] = [];
    for (const r of rows) {
      if (!canIncludePsychometricInExport(r, viewerRole) || !r.psychometricProfile) {
        continue;
      }
      const prof = r.psychometricProfile;
      for (const dim of prof.dimensions) {
        dimRows.push({
          NIP: r.employee.nip,
          Nama: r.employee.name,
          Jabatan: r.positionName,
          Toko: r.storeName,
          Penilaian: r.assessmentName,
          Periode: r.periodLabel,
          'Readiness Akhir': prof.final_readiness_label,
          'Kode Dimensi': dim.code,
          'Nama Dimensi': dim.name,
          'Jumlah Soal': dim.answered_count,
          'Skor Mentah': dim.raw_sum,
          'Skor Maks': dim.max_raw_sum,
          'Rata-Rata': dim.average_score,
          'Normalisasi (%)': dim.normalized_score,
          'Standar Dimensi': dim.standard_label,
          'Dimensi Kritis': dim.is_critical ? 'Ya' : 'Tidak',
          'Status Kritis': dim.critical_status || '-',
        });
      }
    }
    if (dimRows.length > 0) {
      const wsDims = XLSX.utils.json_to_sheet(dimRows);
      XLSX.utils.book_append_sheet(wb, wsDims, 'Rincian Dimensi Psikotest');
    }
  }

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
    const massIds = getScheduleMassStoreIds(s);
    const store = db.stores.find(
      (st) => st.id === (s.target_store_id || massIds[0])
    );
    const massStoreLabel =
      s.scheduling_mode === 'Penilai Massal per Penempatan' && massIds.length > 0
        ? massIds
            .map((sid) => {
              const ms = db.stores.find((st) => st.id === sid);
              return ms ? formatStoreLabel(ms) : sid;
            })
            .join(', ')
        : '';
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
      'Bulan ke-n': s.tracking_month_number ? `Bulan ke-${s.tracking_month_number}` : '-',
      'Mode Penjadwalan': s.scheduling_mode,
      Target: targetEmp || '-',
      Toko: store ? formatStoreLabel(store) : '-',
      'Lokasi Penilai Massal': massStoreLabel || '-',
      'Sertakan Presensi': s.include_presence ? 'Ya' : 'Tidak',
      'Mode Hitung Presensi': !s.include_presence
        ? '-'
        : s.presence_scoring_mode === 'equal_question'
          ? 'Setara 1 Soal (n+1)'
          : '80% / 20%',
      'Pengisi Presensi': (() => {
        if (!s.include_presence) return '-';
        const map = s.presence_assessor_by_store;
        if (!map || Object.keys(map).length === 0) return 'SuperUser (Default)';
        const labels = Object.entries(map)
          .filter(([, nip]) => Boolean(nip))
          .map(([storeId, nip]) => {
            const st = db.stores.find((x) => x.id === storeId);
            const em = db.employees.find((x) => x.nip === nip);
            return `${em?.name || nip}${st ? ` (${st.name})` : ''}`;
          });
        return labels.length > 0 ? labels.join('; ') : '-';
      })(),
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
