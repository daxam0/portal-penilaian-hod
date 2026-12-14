import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Award,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  GitCompare,
  Printer,
  RotateCcw,
  Share2,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { RichTextContent } from '../components/RichText';
import {
  formatAreaLabel,
  formatEmployeeParallelSummary,
  formatEmployeeStatusWithPosition,
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
} from '../utils/formatters';
import {
  assignRanks,
  canUserViewAssessorNames,
  computeGroupAssessmentMatrix,
  computeStandaloneRecap,
  getVisibleStoreIdsForUser,
  type StandaloneScoreRow,
} from '../utils/scoringEngine';
import {
  exportGroupMatrixToExcel,
  exportStandaloneToExcel,
} from '../utils/excelExport';
import {
  Card,
  EmptyState,
  Modal,
  PageHeader,
  SemanticStatusText,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

type DashboardTab = 'overview' | 'standalone' | 'group-matrix';
type CompareModeType = 'employees' | 'stores' | 'periods';

const DONUT_COLORS = ['#EA580C', '#16A34A', '#DC2626'];

const DASHBOARD_TAB_KEY = 'portal_penilaian_tab_dashboard';

export const DashboardPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<DashboardTab>(() => {
    try {
      const saved = window.localStorage.getItem(DASHBOARD_TAB_KEY);
      if (saved === 'overview' || saved === 'standalone' || saved === 'group-matrix') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'overview';
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(DASHBOARD_TAB_KEY, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  // Selected Group Assessment ID for Tab 3
  const [selectedGaId, setSelectedGaId] = useState(
    db.group_assessments[0]?.id || ''
  );

  // Modals
  const [detailRow, setDetailRow] = useState<StandaloneScoreRow | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [sharePeriod, setSharePeriod] = useState('TW2 2026');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareType, setCompareType] = useState<CompareModeType>('employees');
  const [compareEmployeeNips, setCompareEmployeeNips] = useState<string[]>(() =>
    db.employees.slice(0, 2).map((e) => e.nip)
  );
  const [compareStoreIds, setCompareStoreIds] = useState<string[]>(() =>
    db.stores.slice(0, 2).map((s) => s.id)
  );
  const [printEmployeeNip, setPrintEmployeeNip] = useState<string | null>(null);

  // Manual Essay Grading inside Detail Modal
  const [essayGradeInputs, setEssayGradeInputs] = useState<Record<string, string>>({});

  // Top Dashboard Filter Panel state (for SuperAdmin, Admin, SuperUser)
  const [dashStoreId, setDashStoreId] = useState('ALL');
  const [dashGroupId, setDashGroupId] = useState('ALL');
  const [dashAssessmentId, setDashAssessmentId] = useState('ALL');
  const [dashEmployeeNip, setDashEmployeeNip] = useState('ALL');
  const [dashPositionId, setDashPositionId] = useState('ALL');
  const [dashPeriod, setDashPeriod] = useState('ALL');
  const [dashStageLabel, setDashStageLabel] = useState('ALL');

  const visibleStoreIds = useMemo(
    () => (currentUser ? getVisibleStoreIdsForUser(currentUser, db) : null),
    [currentUser, db]
  );
  const scopedStores = useMemo(
    () =>
      db.stores.filter((s) => !visibleStoreIds || visibleStoreIds.includes(s.id)),
    [db.stores, visibleStoreIds]
  );

  const rawStandalone = useMemo(
    () => (currentUser ? computeStandaloneRecap(db, currentUser) : []),
    [db, currentUser]
  );

  const uniquePeriods = useMemo(
    () => Array.from(new Set(rawStandalone.map((r) => r.periodLabel))),
    [rawStandalone]
  );

  // Scoped employees for Top Filter dropdown (further filtered by dashStoreId if chosen)
  const filterEmployees = useMemo(() => {
    return db.employees.filter((e) => {
      if (visibleStoreIds && !visibleStoreIds.includes(e.store_id)) return false;
      if (dashStoreId !== 'ALL' && e.store_id !== dashStoreId) return false;
      return true;
    });
  }, [db.employees, visibleStoreIds, dashStoreId]);

  // Available assessments filtered by dashGroupId if chosen
  const filterAssessments = useMemo(() => {
    return db.assessments.filter(
      (a) => dashGroupId === 'ALL' || a.assessment_group_id === dashGroupId
    );
  }, [db.assessments, dashGroupId]);

  // Dynamic Stage / Sequence options: ONLY shown when selected Penilaian or Kelompok Penilaian has stages configured or staged schedules
  const dynamicStageOptions = useMemo(() => {
    if (dashAssessmentId === 'ALL' && dashGroupId === 'ALL') return [];

    const candidateAssessments = db.assessments.filter((a) => {
      if (dashAssessmentId !== 'ALL') return a.id === dashAssessmentId;
      if (dashGroupId !== 'ALL') return a.assessment_group_id === dashGroupId;
      return false;
    });

    const configuredStages = candidateAssessments.flatMap(
      (a) => a.stage_options || []
    );
    const candidateIds = new Set(candidateAssessments.map((a) => a.id));
    const scheduledStages = db.scheduled_assessments
      .filter((s) => candidateIds.has(s.assessment_id) && Boolean(s.stage_label?.trim()))
      .map((s) => s.stage_label!.trim());

    return Array.from(new Set([...configuredStages, ...scheduledStages]));
  }, [db.assessments, db.scheduled_assessments, dashAssessmentId, dashGroupId]);

  const effectiveStageFilter =
    dynamicStageOptions.length > 0 && dynamicStageOptions.includes(dashStageLabel)
      ? dashStageLabel
      : 'ALL';

  const filteredDashboardRows = useMemo(() => {
    if (!currentUser || currentUser.role === 'User') return rawStandalone;
    return rawStandalone.filter((r) => {
      if (dashStoreId !== 'ALL' && r.employee.store_id !== dashStoreId) return false;
      if (dashGroupId !== 'ALL' && r.assessmentGroupId !== dashGroupId) return false;
      if (dashAssessmentId !== 'ALL' && r.assessmentId !== dashAssessmentId)
        return false;
      if (dashEmployeeNip !== 'ALL' && r.employee.nip !== dashEmployeeNip)
        return false;
      if (dashPositionId !== 'ALL' && r.effectivePositionId !== dashPositionId)
        return false;
      if (dashPeriod !== 'ALL' && r.periodLabel !== dashPeriod) return false;
      if (
        effectiveStageFilter !== 'ALL' &&
        (r.stageLabel || '') !== effectiveStageFilter
      ) {
        return false;
      }
      return true;
    });
  }, [
    currentUser,
    rawStandalone,
    dashStoreId,
    dashGroupId,
    dashAssessmentId,
    dashEmployeeNip,
    dashPositionId,
    dashPeriod,
    effectiveStageFilter,
  ]);

  const standaloneFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'area_id',
        label: 'Area',
        options: db.areas.map((a) => ({ value: a.id, label: formatAreaLabel(a) })),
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
        label: 'Posisi / Jabatan',
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
      },
      {
        key: 'employment_status',
        label: 'Status Karyawan',
        options: getEmploymentStatusOptions(db).map((st) => ({
          value: st,
          label: st,
        })),
      },
      {
        key: 'assessment_group_id',
        label: 'Kelompok Penilaian',
        options: db.assessment_groups.map((ag) => ({
          value: ag.id,
          label: ag.name,
        })),
      },
      {
        key: 'assessment_id',
        label: 'Instrumen Penilaian',
        options: db.assessments.map((a) => ({ value: a.id, label: a.name })),
      },
      {
        key: 'period',
        label: 'Periode',
        options: uniquePeriods.map((p) => ({ value: p, label: p })),
      },
    ],
    [db, scopedStores, uniquePeriods]
  );

  const standaloneTable = useTableState(filteredDashboardRows, {
    filterFn: (r, searchLower, appliedFilters) => {
      if (appliedFilters.area_id && r.employee.area_id !== appliedFilters.area_id) {
        return false;
      }
      if (appliedFilters.store_id && r.employee.store_id !== appliedFilters.store_id) {
        return false;
      }
      if (
        appliedFilters.position_id &&
        r.effectivePositionId !== appliedFilters.position_id
      ) {
        return false;
      }
      if (
        appliedFilters.employment_status &&
        r.effectiveEmploymentStatus !== appliedFilters.employment_status
      ) {
        return false;
      }
      if (
        appliedFilters.assessment_group_id &&
        r.assessmentGroupId !== appliedFilters.assessment_group_id
      ) {
        return false;
      }
      if (
        appliedFilters.assessment_id &&
        r.assessmentId !== appliedFilters.assessment_id
      ) {
        return false;
      }
      if (appliedFilters.period && r.periodLabel !== appliedFilters.period) {
        return false;
      }
      if (!searchLower) return true;

      return [
        r.employee.name,
        r.employee.nickname || '',
        r.employee.nip,
        r.effectiveEmploymentStatus,
        r.employee.employment_status,
        r.storeName,
        r.positionName,
        r.assessmentName,
        r.assessmentGroupName,
        r.periodLabel,
        r.stageLabel || '',
        r.standardLabel,
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
  });

  const rankedStandalone = useMemo(
    () => assignRanks(standaloneTable.filteredItems),
    [standaloneTable.filteredItems]
  );

  const paginatedStandalone = useMemo(() => {
    const start = (standaloneTable.page - 1) * standaloneTable.pageSize;
    return rankedStandalone.slice(start, start + standaloneTable.pageSize);
  }, [rankedStandalone, standaloneTable.page, standaloneTable.pageSize]);

  // KPI Metrics for Tab 1 (responds to top Dashboard Filter Panel)
  const kpiStats = useMemo(() => {
    if (!currentUser) {
      return {
        completionPct: 0,
        completed: 0,
        totalTasks: 0,
        avgScore: 0,
        activeRefreshCount: 0,
        topPerformer: null,
      };
    }
    const scopedAssignments = db.assessment_assignments.filter((asg) => {
      const targetEmp = db.employees.find((e) => e.nip === asg.target_employee_nip);
      if (!targetEmp) return false;
      if (currentUser.role === 'User') return targetEmp.nip === currentUser.nip;
      if (visibleStoreIds && !visibleStoreIds.includes(targetEmp.store_id))
        return false;
      if (dashStoreId !== 'ALL' && targetEmp.store_id !== dashStoreId) return false;
      if (dashEmployeeNip !== 'ALL' && targetEmp.nip !== dashEmployeeNip) return false;
      if (
        dashPositionId !== 'ALL' &&
        (asg.target_position_id_snapshot || targetEmp.position_id) !== dashPositionId
      ) {
        return false;
      }
      const sch = db.scheduled_assessments.find(
        (s) => s.id === asg.scheduled_assessment_id
      );
      const asm = db.assessments.find((a) => a.id === asg.assessment_id);
      if (dashGroupId !== 'ALL' && asm?.assessment_group_id !== dashGroupId)
        return false;
      if (dashAssessmentId !== 'ALL' && asg.assessment_id !== dashAssessmentId)
        return false;
      if (dashPeriod !== 'ALL' && sch?.period_label !== dashPeriod) return false;
      if (
        effectiveStageFilter !== 'ALL' &&
        (sch?.stage_label || '') !== effectiveStageFilter
      ) {
        return false;
      }
      return true;
    });
    const completed = scopedAssignments.filter((a) => a.status === 'completed').length;
    const completionPct =
      scopedAssignments.length > 0
        ? Math.round((completed / scopedAssignments.length) * 100)
        : 0;

    const avgScore =
      filteredDashboardRows.length > 0
        ? Number(
            (
              filteredDashboardRows.reduce((sum, r) => sum + r.finalScore, 0) /
              filteredDashboardRows.length
            ).toFixed(1)
          )
        : 0;

    const activeRefreshCount = db.employee_refresh_programs.filter((rp) => {
      if (rp.status !== 'Aktif') return false;
      if (currentUser.role === 'User') return rp.employee_nip === currentUser.nip;
      if (visibleStoreIds && !visibleStoreIds.includes(rp.store_id)) return false;
      if (dashStoreId !== 'ALL' && rp.store_id !== dashStoreId) return false;
      if (dashEmployeeNip !== 'ALL' && rp.employee_nip !== dashEmployeeNip)
        return false;
      return true;
    }).length;

    const topPerformer = filteredDashboardRows[0] || null;

    return {
      completionPct,
      completed,
      totalTasks: scopedAssignments.length,
      avgScore,
      activeRefreshCount,
      topPerformer,
    };
  }, [
    db,
    currentUser,
    visibleStoreIds,
    filteredDashboardRows,
    dashStoreId,
    dashGroupId,
    dashAssessmentId,
    dashEmployeeNip,
    dashPositionId,
    dashPeriod,
    effectiveStageFilter,
  ]);

  // Charts Data for Tab 1
  const donutData = useMemo(() => {
    const sangatLayak = filteredDashboardRows.filter((r) => r.finalScore >= 85).length;
    const layak = filteredDashboardRows.filter(
      (r) => r.finalScore >= 70 && r.finalScore < 85
    ).length;
    const trigger = filteredDashboardRows.filter((r) => r.finalScore < 70).length;
    return [
      { name: 'Sangat Layak (>=85)', value: sangatLayak },
      { name: 'Layak (70–84.9)', value: layak },
      { name: 'Perlu Pembinaan (<70)', value: trigger },
    ].filter((d) => d.value > 0);
  }, [filteredDashboardRows]);

  const trendLineData = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const r of filteredDashboardRows) {
      const label = r.stageLabel ? `${r.periodLabel} (${r.stageLabel})` : r.periodLabel;
      const cur = map.get(label) || { sum: 0, count: 0 };
      cur.sum += r.finalScore;
      cur.count += 1;
      map.set(label, cur);
    }
    return Array.from(map.entries()).map(([period, val]) => ({
      period,
      rataRata: Number((val.sum / val.count).toFixed(1)),
    }));
  }, [filteredDashboardRows]);

  const storeBarData = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const r of filteredDashboardRows) {
      const cur = map.get(r.storeName) || { sum: 0, count: 0 };
      cur.sum += r.finalScore;
      cur.count += 1;
      map.set(r.storeName, cur);
    }
    return Array.from(map.entries()).map(([toko, val]) => ({
      toko: toko.replace('Toko ', ''),
      skor: Number((val.sum / val.count).toFixed(1)),
    }));
  }, [filteredDashboardRows]);

  // Group Assessment Matrix for Tab 3
  const selectedGa = db.group_assessments.find((g) => g.id === selectedGaId);
  const groupPeriods = useMemo(() => {
    if (!selectedGa) return [];
    const list: string[] = [];
    for (let y = 0; y < selectedGa.max_reset_years; y++) {
      const yr = selectedGa.start_year + y;
      list.push(`TW1 ${yr}`, `TW2 ${yr}`, `TW3 ${yr}`, `TW4 ${yr}`);
    }
    return list;
  }, [selectedGa]);

  const groupMatrixRows = useMemo(() => {
    if (!currentUser || !selectedGaId) return [];
    return computeGroupAssessmentMatrix(db, currentUser, selectedGaId).filter((r) => {
      if (dashStoreId !== 'ALL' && r.employee.store_id !== dashStoreId) return false;
      if (dashEmployeeNip !== 'ALL' && r.employee.nip !== dashEmployeeNip)
        return false;
      if (dashPositionId !== 'ALL' && r.effectivePositionId !== dashPositionId)
        return false;
      return true;
    });
  }, [db, currentUser, selectedGaId, dashStoreId, dashEmployeeNip, dashPositionId]);

  const groupMatrixFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'store',
        label: 'Toko',
        options: scopedStores.map((s) => ({
          value: s.id,
          label: formatStoreLabel(s),
        })),
      },
      {
        key: 'trigger_status',
        label: 'Status Trigger',
        options: [
          { value: 'triggered', label: 'Sedang Sanksi / Trigger' },
          { value: 'safe', label: 'Aman / Pulih' },
        ],
      },
    ],
    [scopedStores]
  );

  const groupMatrixTable = useTableState(groupMatrixRows, {
    filterFn: (row, searchLower, appliedFilters) => {
      if (appliedFilters.store && row.employee.store_id !== appliedFilters.store) {
        return false;
      }
      if (appliedFilters.trigger_status === 'triggered' && !row.activeSanction) {
        return false;
      }
      if (appliedFilters.trigger_status === 'safe' && row.activeSanction) {
        return false;
      }
      if (!searchLower) return true;

      return [
        row.employee.name,
        row.employee.nickname || '',
        row.employee.nip,
        row.storeName,
        row.positionName,
        row.activeSanction || '',
        row.recoveryStatus,
        row.recommendation,
        row.monthlyLogsSummary,
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
  });

  // Share Results handler (SuperUser)
  const handleShareStoreResults = () => {
    if (!currentUser) return;
    const storeId = scopedStores[0]?.id || currentUser.store_id;
    const storeEmployees = db.employees
      .filter((e) => e.is_active && e.store_id === storeId && e.role === 'User')
      .map((e) => e.nip);

    mutateDb((prev) => ({
      ...prev,
      assessment_share_logs: [
        ...prev.assessment_share_logs.filter(
          (l) => !(l.store_id === storeId && l.period_label === sharePeriod)
        ),
        {
          id: newUuid(),
          store_id: storeId,
          period_label: sharePeriod,
          shared_by_nip: currentUser.nip,
          shared_at: new Date().toISOString(),
          target_employee_nips: storeEmployees,
        },
      ],
    }));

    setShareModalOpen(false);
    showToast(
      'Hasil Penilaian Dibagikan',
      `Karyawan di ${scopedStores[0] ? formatStoreLabel(scopedStores[0]) : storeId} kini dapat melihat rapor periode ${sharePeriod}.`
    );
  };

  // Manual Essay Grading Save
  const handleSaveManualEssayGrade = (
    scheduleId: string,
    targetNip: string,
    assessorNip: string,
    questionId: string
  ) => {
    const rawVal = Number(essayGradeInputs[`${assessorNip}_${questionId}`]);
    if (Number.isNaN(rawVal) || rawVal < 0 || rawVal > 100) {
      showToast('Nilai Tidak Valid', 'Masukkan skor Essay antara 0 sampai 100.', 'error');
      return;
    }

    mutateDb((prev) => ({
      ...prev,
      assessment_assignments: prev.assessment_assignments.map((asg) => {
        if (
          asg.scheduled_assessment_id === scheduleId &&
          asg.target_employee_nip === targetNip &&
          asg.assessor_nip === assessorNip
        ) {
          return {
            ...asg,
            answers: asg.answers.map((ans) =>
              ans.question_id === questionId
                ? { ...ans, numeric_score: rawVal, is_essay_graded: true }
                : ans
            ),
          };
        }
        return asg;
      }),
    }));

    showToast('Nilai Essay Disimpan', `Skor manual ${rawVal} berhasil diperbarui.`);
  };

  // Compare Mode Datasets
  const compareEmployeesRadarData = useMemo(() => {
    const groups = db.assessment_groups.map((ag) => ag.name);
    return groups.map((gName) => {
      const point: Record<string, string | number> = { kategori: gName };
      for (const nip of compareEmployeeNips) {
        const emp = db.employees.find((e) => e.nip === nip);
        const empScores = rawStandalone.filter(
          (r) => r.employee.nip === nip && r.assessmentGroupName === gName
        );
        const avg =
          empScores.length > 0
            ? Number(
                (
                  empScores.reduce((s, x) => s + x.finalScore, 0) /
                  empScores.length
                ).toFixed(1)
              )
            : 0;
        point[emp ? emp.name : nip] = avg;
      }
      return point;
    });
  }, [compareEmployeeNips, db.assessment_groups, db.employees, rawStandalone]);

  const compareStoresBarData = useMemo(() => {
    return compareStoreIds.map((stId) => {
      const store = db.stores.find((s) => s.id === stId);
      const rows = rawStandalone.filter((r) => r.employee.store_id === stId);
      const avg =
        rows.length > 0
          ? Number(
              (rows.reduce((s, r) => s + r.finalScore, 0) / rows.length).toFixed(1)
            )
          : 0;
      const passRate =
        rows.length > 0
          ? Math.round(
              (rows.filter((r) => r.isPassing).length / rows.length) * 100
            )
          : 0;
      return {
        toko: store ? formatStoreLabel(store).replace('Toko ', '') : stId,
        rataSkor: avg,
        kelulusanPct: passRate,
      };
    });
  }, [compareStoreIds, db.stores, rawStandalone]);

  const handlePrintRapor = (nip?: string) => {
    const targetNip =
      nip || rawStandalone[0]?.employee.nip || currentUser?.nip || '';
    setPrintEmployeeNip(targetNip);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const printTargetEmp = db.employees.find((e) => e.nip === printEmployeeNip);
  const printTargetScores = rawStandalone.filter(
    (r) => r.employee.nip === printEmployeeNip
  );

  if (!currentUser) return null;

  // Assessor visibility check per Kelompok Penilaian for Detail Modal
  const canSeeAssessorNames = (row: StandaloneScoreRow) =>
    canUserViewAssessorNames(currentUser, row.assessmentGroupId, db);

  const currentUserStore = db.stores.find((s) => s.id === currentUser.store_id);
  const currentUserStoreLabel = currentUserStore
    ? formatStoreLabel(currentUserStore)
    : currentUser.store_id;
  const isUserRole = currentUser.role === 'User';
  const hasTopFilterActive =
    dashStoreId !== 'ALL' ||
    dashGroupId !== 'ALL' ||
    dashAssessmentId !== 'ALL' ||
    dashEmployeeNip !== 'ALL' ||
    dashPositionId !== 'ALL' ||
    dashPeriod !== 'ALL' ||
    effectiveStageFilter !== 'ALL';

  const resetTopFilters = () => {
    setDashStoreId('ALL');
    setDashGroupId('ALL');
    setDashAssessmentId('ALL');
    setDashEmployeeNip('ALL');
    setDashPositionId('ALL');
    setDashPeriod('ALL');
    setDashStageLabel('ALL');
  };

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <PageHeader
          title="Dashboard Penilaian"
          subtitle={
            isUserRole
              ? 'Rapor hasil penilaian pribadi yang telah dibagikan oleh pengelola toko Anda.'
              : 'Rekapitulasi skor kinerja, peringkat dinamis, matriks grup asesment, serta pemantauan program pembinaan.'
          }
          actions={
            <>
              {currentUser.role === 'SuperUser' && (
                <button
                  type="button"
                  onClick={() => setShareModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Bagikan Hasil ke Karyawan
                </button>
              )}
              {!isUserRole && (
                <button
                  type="button"
                  onClick={() => setCompareOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <GitCompare className="h-3.5 w-3.5 text-orange-600" />
                  Mode Compare
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  !isUserRole && activeTab === 'group-matrix'
                    ? exportGroupMatrixToExcel(groupMatrixTable.filteredItems, groupPeriods)
                    : exportStandaloneToExcel(rankedStandalone)
                }
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                Export Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  handlePrintRapor(
                    isUserRole ? currentUser.nip : rankedStandalone[0]?.employee.nip
                  )
                }
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5 text-slate-600" />
                Cetak Rapor PDF
              </button>
            </>
          }
        />

        {/* Account Identity Banner (ALL Roles) */}
        <Card className="px-5 py-4 border-l-4 border-l-orange-600">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 border border-orange-200">
                <UserIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold text-slate-900 tracking-tight break-words">
                  {currentUser.name}{' '}
                  <span className="font-mono font-semibold text-slate-700">
                    ({currentUser.nip})
                  </span>{' '}
                  - {currentUserStoreLabel}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Nama Panggilan:{' '}
                  <strong className="font-semibold text-slate-800">
                    {currentUser.nickname?.trim() || currentUser.name}
                  </strong>
                  <span className="mx-2 text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  Akses:{' '}
                  <strong className="font-semibold text-orange-700">
                    {currentUser.role}
                  </strong>
                </p>
              </div>
            </div>
          </div>
        </Card>

        {/* Role User: Langsung Tampilkan Rekap Rapor Nilai Pribadi */}
        {isUserRole ? (
          <div className="space-y-4">
            {rawStandalone.length === 0 ? (
              <EmptyState
                icon={<Award className="h-6 w-6" />}
                title="Belum Ada Rapor Penilaian"
                description="Rapor penilaian Anda belum dibagikan oleh Store Manager / pengelola toko atau belum tersedia."
              />
            ) : (
              <Card className="overflow-hidden">
                <div className="border-b border-slate-200 bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Rekap Rapor Nilai Pribadi ({rankedStandalone.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Seluruh riwayat nilai resmi Anda tersimpan berdasarkan NIP dan tetap utuh lintas mutasi toko atau jabatan.
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="min-w-[210px] px-4 py-3 font-semibold">
                          Penilaian &amp; Kelompok
                        </th>
                        <th className="min-w-[140px] px-4 py-3 font-semibold">
                          Periode &amp; Tahap
                        </th>
                        <th className="min-w-[170px] px-4 py-3 font-semibold">
                          Posisi Saat Penilaian
                        </th>
                        <th className="min-w-[90px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Kuesioner
                        </th>
                        <th className="min-w-[85px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Presensi
                        </th>
                        <th className="min-w-[90px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Skor Akhir
                        </th>
                        <th className="min-w-[155px] px-4 py-3 font-semibold">
                          Status Kelulusan
                        </th>
                        <th className="min-w-[125px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rankedStandalone.map((row) => (
                        <tr
                          key={`${row.scheduleId}_${row.employee.nip}`}
                          className="hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">
                              {row.assessmentName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {row.assessmentGroupName}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-800">{row.periodLabel}</p>
                            {row.stageLabel && (
                              <p className="font-mono text-[11px] font-semibold text-orange-700">
                                {row.stageLabel}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <p className="text-slate-800">{row.positionName}</p>
                            <p className="text-[11px] text-slate-500">
                              {row.effectiveEmploymentStatus}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                            {row.questionnaireScore}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                            {row.presenceScore !== null ? row.presenceScore : '-'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-orange-600">
                            {row.finalScore}
                          </td>
                          <td className="px-4 py-3">
                            <SemanticStatusText
                              tone={row.isPassing ? 'success' : 'danger'}
                              label={row.standardLabel}
                            />
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setDetailRow(row)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5 text-orange-600" />
                              Rincian Nilai
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        ) : (
          <>
            {/* Top Dashboard Filter Panel for SuperAdmin / Admin / SuperUser */}
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Filter Dashboard Penilaian
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Menyaring grafik infografis dan rekap skor sesuai toko Handling Anda.
                  </p>
                </div>
                {hasTopFilterActive && (
                  <button
                    type="button"
                    onClick={resetTopFilters}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Filter
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Toko {currentUser.role !== 'SuperAdmin' ? '(Handling)' : ''}
                  </label>
                  <select
                    value={dashStoreId}
                    onChange={(e) => {
                      setDashStoreId(e.target.value);
                      setDashEmployeeNip('ALL');
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Toko ({scopedStores.length})</option>
                    {scopedStores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatStoreLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Kelompok Penilaian
                  </label>
                  <select
                    value={dashGroupId}
                    onChange={(e) => {
                      setDashGroupId(e.target.value);
                      setDashAssessmentId('ALL');
                      setDashStageLabel('ALL');
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Kelompok</option>
                    {db.assessment_groups.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Penilaian
                  </label>
                  <select
                    value={dashAssessmentId}
                    onChange={(e) => {
                      setDashAssessmentId(e.target.value);
                      setDashStageLabel('ALL');
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Penilaian</option>
                    {filterAssessments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                {dynamicStageOptions.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-semibold text-orange-700 mb-1">
                      Urutan / Magang Ke-
                    </label>
                    <select
                      value={effectiveStageFilter}
                      onChange={(e) => setDashStageLabel(e.target.value)}
                      className="w-full rounded-lg border border-orange-300 bg-orange-50/40 px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="ALL">Semua Tahap ({dynamicStageOptions.length})</option>
                      {dynamicStageOptions.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Karyawan
                  </label>
                  <select
                    value={dashEmployeeNip}
                    onChange={(e) => setDashEmployeeNip(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Karyawan ({filterEmployees.length})</option>
                    {filterEmployees.map((emp) => (
                      <option key={emp.nip} value={emp.nip}>
                        {emp.name} ({emp.nip})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Posisi
                  </label>
                  <select
                    value={dashPositionId}
                    onChange={(e) => setDashPositionId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Posisi</option>
                    {db.positions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {formatPositionLabel(p)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Periode
                  </label>
                  <select
                    value={dashPeriod}
                    onChange={(e) => setDashPeriod(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Periode</option>
                    {uniquePeriods.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </Card>

            {/* Segmented Sub-Tab Navigation */}
            <div className="flex flex-wrap md:flex-nowrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 w-full">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'overview'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                Ringkasan &amp; Infografis
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('standalone')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'standalone'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                Rekap Penilaian Standalone ({rankedStandalone.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('group-matrix')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'group-matrix'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                Rekap Grup Asesment &amp; Log Pembinaan
              </button>
            </div>

        {/* TAB 1: RINGKASAN & INFOGRAFIS */}
        {!isUserRole && activeTab === 'overview' && (
          <div className="space-y-6">
            {/* 4 KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500">Tingkat Penyelesaian</p>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {kpiStats.completionPct}%
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {kpiStats.completed} dari {kpiStats.totalTasks} tugas penilai selesai
                </p>
              </Card>

              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500">Rata-rata Skor Akhir</p>
                <p className="mt-2 font-mono text-2xl font-bold text-orange-600 tabular-nums">
                  {kpiStats.avgScore}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Skala ternormalisasi 0–100
                </p>
              </Card>

              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500">
                  Karyawan Status Trigger / Refresh
                </p>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {kpiStats.activeRefreshCount}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Aktif dalam pemantauan bulanan
                </p>
              </Card>

              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500">Top Performer</p>
                <p className="mt-2 text-base font-bold text-slate-900 truncate">
                  {kpiStats.topPerformer?.employee.name || 'Belum tersedia'}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums truncate">
                  {kpiStats.topPerformer
                    ? `Skor ${kpiStats.topPerformer.finalScore} · ${kpiStats.topPerformer.storeName}`
                    : 'Menunggu hasil penilaian'}
                </p>
              </Card>
            </div>

            {/* Charts Grid */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-4 p-5">
                <h2 className="text-sm font-bold text-slate-900">
                  Distribusi Matriks Kelayakan
                </h2>
                <p className="text-xs text-slate-500">
                  Proporsi hasil evaluasi berdasarkan ambang kelulusan
                </p>
                <div className="mt-4 h-64">
                  {donutData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={donutData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={80}
                          paddingAngle={3}
                        >
                          {donutData.map((entry, idx) => (
                            <Cell
                              key={entry.name}
                              fill={DONUT_COLORS[idx % DONUT_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">
                      Belum ada data untuk ditampilkan
                    </div>
                  )}
                </div>
              </Card>

              <Card className="lg:col-span-4 p-5">
                <h2 className="text-sm font-bold text-slate-900">
                  Tren Skor Lintas Periode
                </h2>
                <p className="text-xs text-slate-500">
                  Perkembangan rata-rata nilai antar triwulan
                </p>
                <div className="mt-4 h-64">
                  {trendLineData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trendLineData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="rataRata"
                          name="Rata-rata Skor"
                          stroke="#EA580C"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: '#EA580C' }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">
                      Belum ada data tren periode
                    </div>
                  )}
                </div>
              </Card>

              <Card className="lg:col-span-4 p-5">
                <h2 className="text-sm font-bold text-slate-900">
                  Perbandingan Rata-rata Antar Toko
                </h2>
                <p className="text-xs text-slate-500">
                  Skor rata-rata gabungan dalam cakupan akses Anda
                </p>
                <div className="mt-4 h-64">
                  {storeBarData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={storeBarData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="toko" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar
                          dataKey="skor"
                          name="Skor Rata-rata"
                          fill="#F97316"
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">
                      Belum ada data toko
                    </div>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* TAB 2: REKAP PENILAIAN STANDALONE */}
        {!isUserRole && activeTab === 'standalone' && (
          <div className="space-y-4">
            {filteredDashboardRows.length === 0 ? (
              <EmptyState
                icon={<Award className="h-6 w-6" />}
                title="Belum Ada Data Penilaian"
                description={
                  hasTopFilterActive
                    ? 'Tidak ada hasil penilaian yang cocok dengan filter Dashboard saat ini.'
                    : 'Belum ada data hasil penilaian yang selesai dikerjakan.'
                }
                actionLabel={hasTopFilterActive ? 'Reset Filter Dashboard' : undefined}
                onAction={hasTopFilterActive ? resetTopFilters : undefined}
              />
            ) : (
              <Card className="overflow-hidden">
                <TableToolbar
                  search={standaloneTable.search}
                  onSearchChange={standaloneTable.setSearch}
                  searchPlaceholder="Cari karyawan, NIP, toko, penilaian, periode..."
                  filterFields={standaloneFilterFields}
                  appliedFilters={standaloneTable.appliedFilters}
                  onApplyFilters={standaloneTable.setAppliedFilters}
                  onResetFilters={standaloneTable.resetFilters}
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1140px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="min-w-[60px] px-4 py-3 font-semibold text-center whitespace-nowrap">
                          Rank
                        </th>
                        <th className="min-w-[180px] px-4 py-3 font-semibold">Karyawan</th>
                        <th className="min-w-[170px] px-4 py-3 font-semibold">Toko / Posisi</th>
                        <th className="min-w-[200px] px-4 py-3 font-semibold">
                          Penilaian &amp; Periode
                        </th>
                        <th className="min-w-[90px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Kuesioner
                        </th>
                        <th className="min-w-[85px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Presensi
                        </th>
                        <th className="min-w-[90px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Skor Akhir
                        </th>
                        <th className="min-w-[165px] px-4 py-3 font-semibold">
                          Status Kelulusan
                        </th>
                        <th className="min-w-[150px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedStandalone.length === 0 ? (
                        <EmptyTableRow colSpan={9} onReset={standaloneTable.resetAll} />
                      ) : (
                        paginatedStandalone.map((row) => (
                          <tr
                            key={`${row.scheduleId}_${row.employee.nip}`}
                            className="hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-3 text-center font-mono font-bold text-slate-900 tabular-nums">
                              #{row.rank}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">
                                {row.employee.name}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                                NIP {row.employee.nip} · {row.effectiveEmploymentStatus}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="text-slate-800">{row.storeName}</p>
                              <p className="text-[11px] text-slate-500">{row.positionName}</p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800">
                                {row.assessmentName}
                                {row.stageLabel ? (
                                  <span className="ml-1.5 font-mono text-[11px] font-semibold text-orange-700">
                                    · {row.stageLabel}
                                  </span>
                                ) : null}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {row.assessmentGroupName} · {row.periodLabel}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                              {row.questionnaireScore}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                              {row.presenceScore !== null ? row.presenceScore : '-'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-orange-600">
                              {row.finalScore}
                            </td>
                            <td className="px-4 py-3">
                              <SemanticStatusText
                                tone={row.isPassing ? 'success' : 'danger'}
                                label={row.standardLabel}
                              />
                              {row.pendingEssayCount > 0 && (
                                <p className="mt-0.5 text-[11px] text-amber-700">
                                  {row.pendingEssayCount} Essay menunggu nilai manual
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setDetailRow(row)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5 text-orange-600" />
                                  Detail Penilai
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePrintRapor(row.employee.nip)}
                                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                                  title="Cetak Rapor Karyawan"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter
                  page={standaloneTable.page}
                  pageSize={standaloneTable.pageSize}
                  totalItems={rankedStandalone.length}
                  onPageChange={standaloneTable.setPage}
                  onPageSizeChange={standaloneTable.setPageSize}
                />
              </Card>
            )}
          </div>
        )}

        {/* TAB 3: REKAP GRUP ASESMENT & LOG PEMBINAAN */}
        {!isUserRole && activeTab === 'group-matrix' && (
          <div className="space-y-4">
            <Card className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                  Pilih Grup Asesment:
                </label>
                <select
                  value={selectedGaId}
                  onChange={(e) => setSelectedGaId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900"
                >
                  {db.group_assessments.map((ga) => (
                    <option key={ga.id} value={ga.id}>
                      {ga.name}
                    </option>
                  ))}
                </select>
              </div>
              {selectedGa && (
                <p className="text-xs text-slate-500">
                  Pembacaan: <strong className="text-slate-800">{selectedGa.reading_frequency}</strong> · Siklus{' '}
                  <strong className="text-slate-800">{selectedGa.max_reset_years} Tahun</strong>
                </p>
              )}
            </Card>

            {groupMatrixRows.length === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="Belum Ada Data Grup Asesment"
                description="Pastikan terdapat karyawan dengan jabatan yang sesuai dan grup asesment aktif."
              />
            ) : (
              <Card className="overflow-hidden">
                <TableToolbar
                  search={groupMatrixTable.search}
                  onSearchChange={groupMatrixTable.setSearch}
                  searchPlaceholder="Cari karyawan, NIP, toko, rekomendasi..."
                  filterFields={groupMatrixFilterFields}
                  appliedFilters={groupMatrixTable.appliedFilters}
                  onApplyFilters={groupMatrixTable.setAppliedFilters}
                  onResetFilters={groupMatrixTable.resetFilters}
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="min-w-[200px] px-4 py-3 font-semibold">
                          Karyawan &amp; Toko
                        </th>
                        {groupPeriods.map((p) => (
                          <th
                            key={p}
                            className="min-w-[85px] px-3 py-3 font-semibold text-right whitespace-nowrap"
                          >
                            {p}
                          </th>
                        ))}
                        <th className="min-w-[80px] px-3 py-3 font-semibold text-right whitespace-nowrap">
                          Thn ke-1
                        </th>
                        <th className="min-w-[80px] px-3 py-3 font-semibold text-right whitespace-nowrap">
                          Thn ke-2
                        </th>
                        <th className="min-w-[90px] px-3 py-3 font-semibold text-right whitespace-nowrap">
                          Skor Siklus
                        </th>
                        <th className="min-w-[200px] px-4 py-3 font-semibold">
                          Status Trigger &amp; Pemulihan
                        </th>
                        <th className="min-w-[240px] px-4 py-3 font-semibold">
                          Log Monitoring Bulanan
                        </th>
                        <th className="min-w-[180px] px-4 py-3 font-semibold">
                          Rekomendasi Otomatis
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {groupMatrixTable.totalItems === 0 ? (
                        <EmptyTableRow
                          colSpan={groupPeriods.length + 7}
                          onReset={groupMatrixTable.resetAll}
                        />
                      ) : (
                        groupMatrixTable.paginatedItems.map((row) => (
                          <tr key={row.employee.nip} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="font-semibold text-slate-900">
                                {row.employee.name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {row.storeName} · {row.positionName}
                              </p>
                            </td>
                            {groupPeriods.map((p) => {
                              const cell = row.periodCells[p];
                              return (
                                <td
                                  key={p}
                                  title={cell?.redistributedWeightNote}
                                  className="px-3 py-3 text-right font-mono tabular-nums"
                                >
                                  {cell && cell.score !== null ? (
                                    <span
                                      className={
                                        cell.triggeredSanction
                                          ? 'font-bold text-red-600'
                                          : 'font-semibold text-slate-800'
                                      }
                                    >
                                      {cell.score}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300">-</span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-800">
                              {row.year1Average ?? '-'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-800">
                              {row.year2Average ?? '-'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-orange-600">
                              {row.cycleFinalScore ?? '-'}
                            </td>
                            <td className="px-4 py-3">
                              {row.activeSanction ? (
                                <SemanticStatusText
                                  tone="danger"
                                  label={`${row.activeSanction} (${row.triggerCount}x Trigger)`}
                                />
                              ) : (
                                <SemanticStatusText tone="success" label={row.recoveryStatus} />
                              )}
                            </td>
                            <td className="min-w-[240px] px-4 py-3 text-[11px] text-slate-600 whitespace-normal break-words leading-relaxed">
                              {row.monthlyLogsSummary}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`text-xs font-bold ${
                                  row.recommendation === 'Pertahankan / Promosi'
                                    ? 'text-emerald-700'
                                    : 'text-orange-700'
                                }`}
                              >
                                {row.recommendation.toUpperCase()}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter
                  page={groupMatrixTable.page}
                  pageSize={groupMatrixTable.pageSize}
                  totalItems={groupMatrixTable.totalItems}
                  onPageChange={groupMatrixTable.setPage}
                  onPageSizeChange={groupMatrixTable.setPageSize}
                />
              </Card>
            )}
          </div>
        )}
        </>
        )}
      </div>

      {/* Modal: Detail Penilai + Manual Essay Grading */}
      <Modal
        open={Boolean(detailRow)}
        onClose={() => setDetailRow(null)}
        title={`Detail Penilai — ${detailRow?.employee.name || ''}`}
        subtitle={`${detailRow?.assessmentName || ''} · Periode ${detailRow?.periodLabel || ''}${detailRow?.stageLabel ? ` · ${detailRow.stageLabel}` : ''} · Posisi ${detailRow?.positionName || ''}`}
        maxWidthClass="max-w-3xl"
      >
        {detailRow && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div>
                <p className="text-slate-500">Skor Kuesioner</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                  {detailRow.questionnaireScore}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Nilai Presensi</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                  {detailRow.presenceScore ?? '-'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Skor Akhir</p>
                <p className="mt-1 font-mono text-base font-bold text-orange-600 tabular-nums">
                  {detailRow.finalScore}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-800 mb-2">
                Daftar Penilai & Kontribusi Skor
              </h4>
              {!canSeeAssessorNames(detailRow) && (
                <p className="mb-2 text-xs text-amber-700">
                  Identitas penilai disamarkan sesuai Konfigurasi Hak Akses Penilai.
                </p>
              )}
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {detailRow.assessors.map((as, idx) => (
                  <div
                    key={as.nip}
                    className="flex items-center justify-between px-4 py-2.5 text-xs"
                  >
                    <span className="font-medium text-slate-800">
                      {canSeeAssessorNames(detailRow)
                        ? `${as.name} (NIP ${as.nip})`
                        : `Penilai ${idx + 1} (Anonim)`}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {as.score !== null ? as.score : 'Belum selesai'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Essay Responses & Manual Grading */}
            {(() => {
              const matchingSchedule = db.scheduled_assessments.find(
                (s) => s.id === detailRow.scheduleId
              );
              if (!matchingSchedule) return null;
              const essayEntries = db.assessment_assignments
                .filter(
                  (a) =>
                    a.scheduled_assessment_id === matchingSchedule.id &&
                    a.target_employee_nip === detailRow.employee.nip
                )
                .flatMap((a) =>
                  a.answers
                    .filter((ans) => {
                      const q = db.questions.find((qq) => qq.id === ans.question_id);
                      return q?.type === 'Essay';
                    })
                    .map((ans) => ({
                      assessorNip: a.assessor_nip,
                      answer: ans,
                      question: db.questions.find((qq) => qq.id === ans.question_id)!,
                    }))
                );

              if (essayEntries.length === 0) return null;

              return (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <h4 className="text-xs font-bold text-slate-800">
                    Jawaban Kualitatif / Essay & Penilaian Manual
                  </h4>
                  {essayEntries.map((item) => {
                    const inputKey = `${item.assessorNip}_${item.question.id}`;
                    const canGrade =
                      currentUser.role === 'SuperAdmin' ||
                      currentUser.role === 'Admin' ||
                      currentUser.role === 'SuperUser';
                    return (
                      <div
                        key={inputKey}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2"
                      >
                        <RichTextContent
                          html={item.question.title}
                          className="font-semibold text-slate-900"
                        />
                        <p className="text-slate-700 bg-white rounded border border-slate-200 p-2.5">
                          {item.answer.essay_text || '(Tidak ada teks jawaban)'}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-slate-500">
                            Status:{' '}
                            <strong className="text-slate-800">
                              {item.answer.is_essay_graded
                                ? `Dinilai Manual (${item.answer.numeric_score})`
                                : 'Kualitatif (Belum diberi skor numerik)'}
                            </strong>
                          </span>
                          {canGrade && (
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                placeholder="Skor 0-100"
                                value={
                                  essayGradeInputs[inputKey] ??
                                  (item.answer.numeric_score ?? '')
                                }
                                onChange={(e) =>
                                  setEssayGradeInputs((prev) => ({
                                    ...prev,
                                    [inputKey]: e.target.value,
                                  }))
                                }
                                className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleSaveManualEssayGrade(
                                    matchingSchedule.id,
                                    detailRow.employee.nip,
                                    item.assessorNip,
                                    item.question.id
                                  )
                                }
                                className="rounded-lg bg-orange-600 px-3 py-1 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                              >
                                Simpan Nilai
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Modal: Share Results (SuperUser) */}
      <Modal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        title="Bagikan Hasil Penilaian ke Karyawan"
        subtitle={`Toko: ${scopedStores[0] ? formatStoreLabel(scopedStores[0]) : currentUser.store_id}`}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Karyawan hanya dapat melihat rapor penilaian pribadi mereka setelah Anda membagikan hasil untuk periode terkait.
          </p>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Pilih Periode untuk Dibagikan
            </label>
            <select
              value={sharePeriod}
              onChange={(e) => setSharePeriod(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              {Array.from(
                new Set(db.scheduled_assessments.map((s) => s.period_label))
              ).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShareModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleShareStoreResults}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Bagikan Sekarang
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Mode Compare (2-5 Karyawan Radar, Antar Toko, Antar Tahun) */}
      <Modal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title="Mode Compare Head-to-Head"
        subtitle="Bandingkan performa antar 2–5 karyawan, antar toko, atau lintas periode."
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 w-fit">
            {[
              { id: 'employees', label: 'Compare 2–5 Karyawan' },
              { id: 'stores', label: 'Compare Antar Toko' },
              { id: 'periods', label: 'Compare Antar Periode' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCompareType(item.id as CompareModeType)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  compareType === item.id
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {compareType === 'employees' && (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Pilih 2 hingga 5 Karyawan:
                </p>
                <div className="flex flex-wrap gap-2">
                  {db.employees
                    .filter((e) => e.role === 'User')
                    .map((emp) => {
                      const active = compareEmployeeNips.includes(emp.nip);
                      return (
                        <button
                          key={emp.nip}
                          type="button"
                          onClick={() => {
                            setCompareEmployeeNips((prev) => {
                              if (prev.includes(emp.nip)) {
                                return prev.length > 2
                                  ? prev.filter((id) => id !== emp.nip)
                                  : prev;
                              }
                              if (prev.length >= 5) return prev;
                              return [...prev, emp.nip];
                            });
                          }}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                            active
                              ? 'border-orange-500 bg-orange-50 text-orange-700 font-semibold'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {emp.name}
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="h-80 rounded-xl border border-slate-200 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={compareEmployeesRadarData}>
                    <PolarGrid />
                    <PolarAngleAxis dataKey="kategori" tick={{ fontSize: 11 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} />
                    {compareEmployeeNips.map((nip, idx) => {
                      const empName =
                        db.employees.find((e) => e.nip === nip)?.name || nip;
                      const colors = ['#EA580C', '#0F172A', '#16A34A', '#2563EB', '#D97706'];
                      return (
                        <Radar
                          key={nip}
                          name={empName}
                          dataKey={empName}
                          stroke={colors[idx % colors.length]}
                          fill={colors[idx % colors.length]}
                          fillOpacity={0.18}
                        />
                      );
                    })}
                    <Legend />
                    <Tooltip />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {compareType === 'stores' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {scopedStores.map((st) => {
                  const active = compareStoreIds.includes(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        setCompareStoreIds((prev) =>
                          prev.includes(st.id)
                            ? prev.filter((x) => x !== st.id)
                            : [...prev, st.id]
                        )
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        active
                          ? 'border-orange-500 bg-orange-50 text-orange-700 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {formatStoreLabel(st)}
                    </button>
                  );
                })}
              </div>
              <div className="h-72 rounded-xl border border-slate-200 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={compareStoresBarData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="toko" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="rataSkor" name="Rata-rata Skor" fill="#EA580C" />
                    <Bar dataKey="kelulusanPct" name="% Kelulusan" fill="#0F172A" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {compareType === 'periods' && (
            <div className="h-72 rounded-xl border border-slate-200 p-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendLineData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="rataRata" name="Rata-rata Skor Periode" fill="#EA580C" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Modal>

      {/* Print-Only PDF Rapor View */}
      <div className="hidden print-only p-8 bg-white text-slate-900">
        <div className="border-b-2 border-orange-600 pb-4 flex justify-between items-start">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              RAPOR EVALUASI KINERJA HOD
            </h1>
            <p className="text-sm text-slate-500">
              Dokumen Resmi Penilaian & Pembinaan Karyawan
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <p>Tanggal Cetak: {new Date().toLocaleDateString('id-ID')}</p>
            <p>Sistem Penilaian HOD</p>
          </div>
        </div>

        {printTargetEmp && (
          <div className="mt-6 grid grid-cols-2 gap-4 rounded-lg border border-slate-200 p-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Nama Karyawan</p>
              <p className="font-bold">{printTargetEmp.name}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">NIP</p>
              <p className="font-mono font-bold">{printTargetEmp.nip}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Toko</p>
              <p>
                {(() => {
                  const st = db.stores.find((s) => s.id === printTargetEmp.store_id);
                  return st ? formatStoreLabel(st) : printTargetEmp.store_id;
                })()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Jabatan & Status</p>
              <p>
                {(() => {
                  const pos = db.positions.find(
                    (p) => p.id === printTargetEmp.position_id
                  );
                  const parallelText = formatEmployeeParallelSummary(
                    printTargetEmp,
                    db.positions
                  );
                  return `${pos ? formatPositionLabel(pos) : printTargetEmp.position_id} · ${formatEmployeeStatusWithPosition(printTargetEmp.employment_status, pos?.name)}${parallelText ? ` · ${parallelText}` : ''}`;
                })()}
              </p>
            </div>
          </div>
        )}

        <table className="mt-6 w-full border-collapse border border-slate-300 text-xs">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-slate-300 px-3 py-2 text-left">Periode</th>
              <th className="border border-slate-300 px-3 py-2 text-left">Penilaian</th>
              <th className="border border-slate-300 px-3 py-2 text-right">Kuesioner</th>
              <th className="border border-slate-300 px-3 py-2 text-right">Presensi</th>
              <th className="border border-slate-300 px-3 py-2 text-right">Skor Akhir</th>
              <th className="border border-slate-300 px-3 py-2 text-left">Predikat</th>
            </tr>
          </thead>
          <tbody>
            {printTargetScores.map((r) => (
              <tr key={`${r.scheduleId}_${r.employee.nip}`}>
                <td className="border border-slate-300 px-3 py-2">
                  {r.periodLabel}
                  {r.stageLabel ? ` (${r.stageLabel})` : ''}
                </td>
                <td className="border border-slate-300 px-3 py-2">
                  {r.assessmentName} ({r.effectiveEmploymentStatus} · {r.positionName})
                </td>
                <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                  {r.questionnaireScore}
                </td>
                <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                  {r.presenceScore ?? '-'}
                </td>
                <td className="border border-slate-300 px-3 py-2 text-right font-mono font-bold">
                  {r.finalScore}
                </td>
                <td className="border border-slate-300 px-3 py-2">{r.standardLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
