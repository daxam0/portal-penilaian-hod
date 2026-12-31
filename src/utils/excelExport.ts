import * as XLSX from 'xlsx';
import {
  formatScoreInScale,
  getScaleLabel,
  type GroupAssessmentMatrixRow,
  type StandaloneScoreRow,
} from './scoringEngine';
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

function canIncludeSpecificPsychometric(
  prof: StandaloneScoreRow['psychometricProfile'] | null | undefined,
  viewerRole?: UserRole
): boolean {
  if (!prof) return false;
  if (!viewerRole || viewerRole === 'SuperAdmin' || viewerRole === 'Admin') {
    return true;
  }
  return Boolean(prof.show_profile_to_participant);
}

export function exportStandaloneToExcel(
  rows: StandaloneScoreRow[],
  filename = 'Rekap_Penilaian_HOD.xlsx',
  viewerRole?: UserRole
) {
  const hasVisiblePsychometric = rows.some((r) =>
    canIncludePsychometricInExport(r, viewerRole)
  );
  const hasAnyVisibleGroupPsych = rows.some((r) =>
    (r.groupBreakdowns || []).some((gb) =>
      canIncludeSpecificPsychometric(gb.psychometric_profile, viewerRole)
    )
  );
  const hasGroupBreakdowns = rows.some(
    (r) => Array.isArray(r.groupBreakdowns) && r.groupBreakdowns.length > 0
  );

  const sheetData = rows.map((r) => {
    const showPsych = canIncludePsychometricInExport(r, viewerRole);
    const prof = showPsych ? r.psychometricProfile : null;
    const scale = r.standardScale || '0-100';
    const failingGroups = (r.groupBreakdowns || []).filter(
      (b) => b.is_passing === false
    );
    const evaluatedCount = r.evaluatedGroupCount || 0;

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
      'Skor Akhir (Skala Standar)':
        scale !== '0-100' ? formatScoreInScale(r.finalScore, scale) : '-',
      'Skor Mentah (Psikotest)': r.psychometricProfile
        ? `${r.psychometricProfile.raw_total_score} / ${r.psychometricProfile.raw_max_score}`
        : '-',
      'Status Kelulusan': r.standardLabel,
      'Ringkasan Kel. Kurang':
        evaluatedCount === 0
          ? '-'
          : failingGroups.length > 0
            ? `${failingGroups.length}/${evaluatedCount} kurang: ${failingGroups.map((b) => b.group_name).join(', ')}`
            : `Semua ${evaluatedCount} memenuhi`,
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

  if (hasGroupBreakdowns) {
    const groupRows: Record<string, string | number>[] = [];
    for (const r of rows) {
      if (!r.groupBreakdowns || r.groupBreakdowns.length === 0) continue;
      for (const gb of r.groupBreakdowns) {
        const ruleLabel =
          gb.rule_type === 'custom'
            ? 'Standar Khusus'
            : gb.rule_type === 'excluded_qualitative'
              ? 'Kualitatif / Esai'
              : 'Ikuti Standar Utama';
        const statusIndicator =
          gb.is_passing === true
            ? 'Memenuhi'
            : gb.is_passing === false
              ? 'Kurang'
              : gb.rule_type === 'excluded_qualitative'
                ? 'Kualitatif'
                : 'Belum Ada Skor';
        const modeLabel =
          gb.rule_type === 'excluded_qualitative'
            ? 'Kualitatif / Esai'
            : gb.effective_mode || '-';
        groupRows.push({
          NIP: r.employee.nip,
          Nama: r.employee.name,
          Jabatan: r.positionName,
          Toko: r.storeName,
          Penilaian: r.assessmentName,
          Periode: r.periodLabel,
          'Status Utama (A)': r.standardLabel,
          'Kelompok Pertanyaan': gb.group_name,
          'Aturan Standar': ruleLabel,
          'Mode Standar': modeLabel,
          'Jumlah Soal Dinilai': gb.answered_count,
          'Esai Kualitatif': gb.excluded_essay_count,
          'Skor (0-100)': gb.score ?? '-',
          'Skala Standar': getScaleLabel(gb.score_scale),
          'Skor (Skala)':
            gb.score !== null && gb.score_scale !== '0-100'
              ? formatScoreInScale(gb.score, gb.score_scale)
              : gb.score ?? '-',
          'Target / Standar': gb.target_summary,
          'Status Indikator': statusIndicator,
        });
      }
    }
    if (groupRows.length > 0) {
      const wsGroups = XLSX.utils.json_to_sheet(groupRows);
      XLSX.utils.book_append_sheet(wb, wsGroups, 'Rincian Kelompok Pertanyaan');
    }
  }

  if (hasVisiblePsychometric || hasAnyVisibleGroupPsych) {
    const dimRows: Record<string, string | number>[] = [];
    for (const r of rows) {
      if (canIncludePsychometricInExport(r, viewerRole) && r.psychometricProfile) {
        const prof = r.psychometricProfile;
        for (const dim of prof.dimensions) {
          dimRows.push({
            NIP: r.employee.nip,
            Nama: r.employee.name,
            Jabatan: r.positionName,
            Toko: r.storeName,
            Penilaian: r.assessmentName,
            Periode: r.periodLabel,
            'Kelompok Pertanyaan': 'Standar Utama (A)',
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
      for (const gb of r.groupBreakdowns || []) {
        if (
          !gb.psychometric_profile ||
          !canIncludeSpecificPsychometric(gb.psychometric_profile, viewerRole)
        ) {
          continue;
        }
        const gProf = gb.psychometric_profile;
        for (const dim of gProf.dimensions) {
          dimRows.push({
            NIP: r.employee.nip,
            Nama: r.employee.name,
            Jabatan: r.positionName,
            Toko: r.storeName,
            Penilaian: r.assessmentName,
            Periode: r.periodLabel,
            'Kelompok Pertanyaan': gb.group_name,
            'Readiness Akhir': gProf.final_readiness_label,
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
