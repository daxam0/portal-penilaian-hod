import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import {
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
  hasActiveParallelRole,
} from '../utils/formatters';
import type {
  AssessmentAssignment,
  AssessmentQuestionAnswer,
  Employee,
  EmploymentStatus,
  MonthlyMonitoringResult,
  ScheduledAssessment,
} from '../types';
import {
  canUserViewAssessorNames,
  getRubricScale,
  getVisibleStoreIdsForUser,
  matchEmployeeRolePair,
  normalizePresenceScore,
  pickRandomAssessors,
  resolveAssignedQuestions,
  scoreAssignment,
} from '../utils/scoringEngine';
import { exportSchedulesToExcel } from '../utils/excelExport';
import { softDeleteMainEntity } from '../utils/trashVault';
import { stripHtmlToPlainText } from '../utils/richText';
import { RichTextContent } from '../components/RichText';
import {
  Card,
  ConfirmDeleteModal,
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

type SubTab = 'schedules' | 'my-tasks' | 'refresh-monitoring';

const SCHEDULED_TAB_KEY = 'portal_penilaian_tab_scheduled';

export const ScheduledAssessmentsPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [subTab, setSubTab] = useState<SubTab>(() => {
    if (currentUser?.role === 'User') return 'my-tasks';
    try {
      const saved = window.localStorage.getItem(SCHEDULED_TAB_KEY);
      if (
        saved === 'schedules' ||
        saved === 'my-tasks' ||
        saved === 'refresh-monitoring'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'schedules';
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SCHEDULED_TAB_KEY, subTab);
    } catch {
      // ignore storage errors
    }
  }, [subTab]);
  const [createOpen, setCreateOpen] = useState(false);

  // Schedule Form State
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('');
  const [periodLabel, setPeriodLabel] = useState('TW3 2026');
  const [yearNum, setYearNum] = useState(2026);
  const [quarterNum, setQuarterNum] = useState<1 | 2 | 3 | 4>(3);
  const [targetEmployeeNip, setTargetEmployeeNip] = useState('');
  const [selectedAssessorNips, setSelectedAssessorNips] = useState<string[]>([]);
  const [targetStatus, setTargetStatus] = useState<EmploymentStatus>(
    () => getEmploymentStatusOptions(db)[0] || ''
  );
  const [targetStoreId, setTargetStoreId] = useState('');
  const [targetPositionId, setTargetPositionId] = useState(
    () => db.positions[0]?.id || ''
  );
  const [includePresence, setIncludePresence] = useState(true);
  const [massAssessorStoreId, setMassAssessorStoreId] = useState('');
  const [startDate, setStartDate] = useState('2026-12-01');
  const [endDate, setEndDate] = useState('2026-12-31');
  const [detail, setDetail] = useState('');
  const [stageLabel, setStageLabel] = useState('');
  const [selfTargetMode, setSelfTargetMode] = useState<'individual' | 'bulk'>('individual');
  const [selfStatusFilter, setSelfStatusFilter] = useState<string>('ALL');
  const [selfStoreFilter, setSelfStoreFilter] = useState<string>('ALL');
  const [selfPositionFilter, setSelfPositionFilter] = useState<string>('ALL');
  const [targetRoleContext, setTargetRoleContext] = useState<'official' | 'parallel'>('official');
  const [deleteScheduleTarget, setDeleteScheduleTarget] =
    useState<ScheduledAssessment | null>(null);

  // Interactive Assessor Matrix & Detail Modal State
  const [matrixScheduleId, setMatrixScheduleId] = useState<string | null>(null);
  const [matrixStoreFilter, setMatrixStoreFilter] = useState<string>('ALL');
  const [matrixStatusFilter, setMatrixStatusFilter] = useState<'ALL' | 'completed' | 'pending'>('ALL');
  const [matrixSearch, setMatrixSearch] = useState('');
  const [selectedMatrixAssignment, setSelectedMatrixAssignment] = useState<{
    assignmentId: string;
    slotNumber: number;
  } | null>(null);

  // Swap Assessor Modal State (Ganti Penilai)
  const [swapAssignmentId, setSwapAssignmentId] = useState<string | null>(null);
  const [swapNewAssessorNip, setSwapNewAssessorNip] = useState('');
  const [swapSearch, setSwapSearch] = useState('');

  // Presence Fill Modal
  const [presenceModalSchedule, setPresenceModalSchedule] =
    useState<ScheduledAssessment | null>(null);
  const [presenceTargetNip, setPresenceTargetNip] = useState('');
  const [lateCount, setLateCount] = useState(0);
  const [unexcusedAbsence, setUnexcusedAbsence] = useState(0);

  // Questionnaire Execution Modal
  const [activeAssignment, setActiveAssignment] =
    useState<AssessmentAssignment | null>(null);
  const [answersMap, setAnswersMap] = useState<
    Record<
      string,
      {
        optionId?: string;
        customOptionId?: string;
        selectedOptionLabel?: string;
        essayText?: string;
        manualScore?: number;
      }
    >
  >({});

  // Refresh Monthly Monitoring Modal
  const [refreshProgramId, setRefreshProgramId] = useState<string | null>(null);
  const [monitoringMonth, setMonitoringMonth] = useState(3);
  const [actualAchievement, setActualAchievement] = useState('');
  const [monitoringNotes, setMonitoringNotes] = useState('');
  const [monthlyResult, setMonthlyResult] =
    useState<MonthlyMonitoringResult>('Tercapai / On Track');

  const visibleStoreIds = useMemo(
    () => (currentUser ? getVisibleStoreIdsForUser(currentUser, db) : null),
    [currentUser, db]
  );

  // Visibility rule for Assessment selection
  const availableAssessments = useMemo(() => {
    if (!currentUser) return [];
    return db.assessments.filter((a) => {
      if (!a.is_active) return false;
      if (currentUser.role === 'SuperUser') return a.allow_manual_add === true;
      return currentUser.role === 'SuperAdmin';
    });
  }, [db.assessments, currentUser]);

  // Scoped Schedules (also retains transferred employees visible in new store)
  const scopedSchedules = useMemo(() => {
    return db.scheduled_assessments.filter((s) => {
      if (!visibleStoreIds) return true;
      if (s.target_store_id && visibleStoreIds.includes(s.target_store_id))
        return true;
      if (
        s.mass_assessor_store_id &&
        visibleStoreIds.includes(s.mass_assessor_store_id)
      )
        return true;
      if (s.target_employee_nip) {
        const emp = db.employees.find((e) => e.nip === s.target_employee_nip);
        if (emp && visibleStoreIds.includes(emp.store_id)) return true;
      }
      return db.assessment_assignments.some((asg) => {
        if (asg.scheduled_assessment_id !== s.id) return false;
        const targetEmp = db.employees.find((e) => e.nip === asg.target_employee_nip);
        return targetEmp ? visibleStoreIds.includes(targetEmp.store_id) : false;
      });
    });
  }, [db.scheduled_assessments, db.employees, db.assessment_assignments, visibleStoreIds]);

  const scheduleFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'scheduling_mode',
        label: 'Mode Penjadwalan',
        options: [
          {
            value: 'Penilai Random sesuai Komposisi',
            label: 'Penilai Random sesuai Komposisi',
          },
          { value: 'Penilai Spesifik', label: 'Penilai Spesifik' },
          {
            value: 'Penilai Massal per Penempatan',
            label: 'Penilai Massal per Penempatan',
          },
          { value: 'Self Asesment', label: 'Self Asesment' },
        ],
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
        key: 'include_presence',
        label: 'Presensi',
        options: [
          { value: 'yes', label: 'Wajib Presensi' },
          { value: 'no', label: 'Tidak Aktif' },
        ],
      },
    ],
    [db.assessment_groups]
  );

  const schedulesTable = useTableState(scopedSchedules, {
    filterFn: (sch, searchLower, appliedFilters) => {
      const asm = db.assessments.find((a) => a.id === sch.assessment_id);
      if (
        appliedFilters.scheduling_mode &&
        sch.scheduling_mode !== appliedFilters.scheduling_mode
      ) {
        return false;
      }
      if (
        appliedFilters.assessment_group_id &&
        asm?.assessment_group_id !== appliedFilters.assessment_group_id
      ) {
        return false;
      }
      if (appliedFilters.include_presence === 'yes' && !sch.include_presence) {
        return false;
      }
      if (appliedFilters.include_presence === 'no' && sch.include_presence) {
        return false;
      }
      if (!searchLower) return true;

      const store = db.stores.find(
        (s) => s.id === (sch.target_store_id || sch.mass_assessor_store_id)
      );
      const targetEmp = sch.target_employee_nip
        ? db.employees.find((e) => e.nip === sch.target_employee_nip)
        : null;
      const targetPos = sch.target_position_id
        ? db.positions.find((p) => p.id === sch.target_position_id)
        : null;
      const empStore = targetEmp
        ? db.stores.find((s) => s.id === targetEmp.store_id)
        : null;
      const storeLabel = store
        ? formatStoreLabel(store)
        : empStore
          ? formatStoreLabel(empStore)
          : '';

      return [
        asm?.name || sch.assessment_id,
        sch.period_label,
        sch.stage_label || '',
        sch.detail,
        sch.scheduling_mode,
        targetEmp?.name || '',
        targetEmp?.nickname || '',
        targetEmp?.nip || '',
        sch.target_employment_status || '',
        targetPos ? formatPositionLabel(targetPos) : '',
        storeLabel,
        `${sch.start_date} ${sch.end_date}`,
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
  });

  // My Assessment Tasks
  const myAssignments = useMemo(() => {
    if (!currentUser) return [];
    return db.assessment_assignments.filter(
      (a) => a.assessor_nip === currentUser.nip
    );
  }, [db.assessment_assignments, currentUser]);

  // Scoped Refresh Programs
  const scopedRefreshPrograms = useMemo(() => {
    if (!currentUser) return [];
    return db.employee_refresh_programs.filter((rp) => {
      if (currentUser.role === 'User') return rp.employee_nip === currentUser.nip;
      if (visibleStoreIds && !visibleStoreIds.includes(rp.store_id)) return false;
      return true;
    });
  }, [db.employee_refresh_programs, currentUser, visibleStoreIds]);

  if (!currentUser) return null;

  const canCreateSchedule =
    currentUser.role === 'SuperAdmin' || currentUser.role === 'SuperUser';

  const activeAssessmentObj = db.assessments.find(
    (a) => a.id === (selectedAssessmentId || availableAssessments[0]?.id)
  );

  const detectDefaultTargetContext = (
    emp?: Employee,
    asm?: typeof activeAssessmentObj
  ): 'official' | 'parallel' => {
    if (!emp || !hasActiveParallelRole(emp)) return 'official';
    if (!asm) return 'official';
    const parallelTypeLower = (emp.parallel_role_type || '').trim().toLowerCase();
    const ag = db.assessment_groups.find((g) => g.id === asm.assessment_group_id);
    const hay = `${asm.name} ${ag?.name || ''}`.toLowerCase();
    if (parallelTypeLower && hay.includes(parallelTypeLower)) {
      return 'parallel';
    }
    const blockPosIds = new Set(
      asm.question_blocks.flatMap((b) =>
        b.position_ids?.length ? b.position_ids : b.position_id ? [b.position_id] : []
      )
    );
    if (
      blockPosIds.size > 0 &&
      emp.parallel_position_id &&
      blockPosIds.has(emp.parallel_position_id) &&
      !blockPosIds.has(emp.position_id)
    ) {
      return 'parallel';
    }
    return 'official';
  };

  const selectedTargetEmpObj = db.employees.find((e) => e.nip === targetEmployeeNip);
  const selectedTargetHasParallel = hasActiveParallelRole(selectedTargetEmpObj);

  const renderTargetContextSelector = () => {
    if (!selectedTargetEmpObj || !selectedTargetHasParallel) return null;
    const officialPos = db.positions.find((p) => p.id === selectedTargetEmpObj.position_id);
    const parallelPos = db.positions.find(
      (p) => p.id === selectedTargetEmpObj.parallel_position_id
    );
    return (
      <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3 space-y-1.5">
        <label className="block text-xs font-semibold text-slate-800">
          Konteks Penilaian Target (Karyawan dengan Peran Paralel)
        </label>
        <select
          value={targetRoleContext}
          onChange={(e) =>
            setTargetRoleContext(e.target.value as 'official' | 'parallel')
          }
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
        >
          <option value="official">
            Peran Resmi: {selectedTargetEmpObj.employment_status} ·{' '}
            {officialPos ? formatPositionLabel(officialPos) : selectedTargetEmpObj.position_id}
          </option>
          <option value="parallel">
            Peran Paralel: {selectedTargetEmpObj.parallel_role_type} ·{' '}
            {parallelPos
              ? formatPositionLabel(parallelPos)
              : selectedTargetEmpObj.parallel_position_id}
          </option>
        </select>
        <p className="text-[11px] text-slate-600">
          Menentukan butir soal posisi, pencocokan Standar Penilaian, serta tampilan konteks di Dashboard &amp; Grup Asesment.
        </p>
      </div>
    );
  };

  const openCreateModal = () => {
    const firstAsm = availableAssessments[0];
    if (!firstAsm) {
      showToast(
        'Tidak Ada Instrumen Tersedia',
        'Belum ada instrumen Penilaian aktif yang diizinkan untuk peran Anda.',
        'warning'
      );
      return;
    }
    setSelectedAssessmentId(firstAsm.id);
    setStageLabel(firstAsm.stage_options?.[0] || '');
    const defaultStore = visibleStoreIds ? visibleStoreIds[0] : db.stores[0]?.id || '';
    setTargetStoreId(defaultStore);
    setMassAssessorStoreId(defaultStore);
    const firstUser =
      db.employees.find(
        (e) =>
          e.is_active &&
          e.role === 'User' &&
          (!visibleStoreIds || visibleStoreIds.includes(e.store_id))
      ) ||
      db.employees.find(
        (e) =>
          e.is_active &&
          (!visibleStoreIds || visibleStoreIds.includes(e.store_id))
      );
    setTargetEmployeeNip(firstUser?.nip || '');
    setTargetRoleContext(detectDefaultTargetContext(firstUser, firstAsm));
    setTargetStatus(getEmploymentStatusOptions(db)[0] || '');
    setSelectedAssessorNips([]);
    setSelfTargetMode('individual');
    setSelfStatusFilter('ALL');
    setSelfStoreFilter(visibleStoreIds ? visibleStoreIds[0] || 'ALL' : 'ALL');
    setSelfPositionFilter('ALL');
    setCreateOpen(true);
  };

  const handleCreateSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssessmentObj) return;

    const mode = activeAssessmentObj.scheduling_mode;
    const newScheduleId = newUuid();
    const generatedAssignments: AssessmentAssignment[] = [];

    const hasStages = (activeAssessmentObj.stage_options?.length || 0) > 0;
    const resolvedStageLabel = hasStages
      ? stageLabel.trim() || activeAssessmentObj.stage_options![0]
      : undefined;

    let resolvedSelfSingleNip: string | undefined;
    let resolvedSingleTargetStatus: EmploymentStatus | undefined;
    let resolvedSingleTargetPosId: string | undefined;

    const resolveSingleContext = (emp: Employee) => {
      if (targetRoleContext === 'parallel' && hasActiveParallelRole(emp)) {
        return {
          positionId: emp.parallel_position_id!,
          status: emp.parallel_role_type as EmploymentStatus,
        };
      }
      return {
        positionId: emp.position_id,
        status: emp.employment_status,
      };
    };

    if (mode === 'Self Asesment') {
      const selfMatchedEntries: {
        emp: Employee;
        positionId: string;
        status: EmploymentStatus;
      }[] = [];

      if (selfTargetMode === 'individual') {
        const emp = db.employees.find(
          (em) =>
            em.is_active &&
            em.nip === targetEmployeeNip &&
            (!visibleStoreIds || visibleStoreIds.includes(em.store_id))
        );
        if (emp) {
          const ctx = resolveSingleContext(emp);
          selfMatchedEntries.push({ emp, ...ctx });
        }
      } else {
        for (const em of db.employees) {
          if (!em.is_active) continue;
          if (visibleStoreIds && !visibleStoreIds.includes(em.store_id)) continue;
          if (selfStoreFilter !== 'ALL' && em.store_id !== selfStoreFilter) continue;
          const matchedPair = matchEmployeeRolePair(
            em,
            selfStatusFilter === 'ALL' ? undefined : selfStatusFilter,
            selfPositionFilter === 'ALL' ? undefined : selfPositionFilter
          );
          if (matchedPair) {
            selfMatchedEntries.push({
              emp: em,
              positionId: matchedPair.position_id,
              status: matchedPair.status,
            });
          }
        }
      }

      if (selfMatchedEntries.length === 0) {
        showToast(
          'Peserta Tidak Ditemukan',
          'Pilih minimal 1 karyawan aktif untuk menerima tugas Self Asesment.',
          'warning'
        );
        return;
      }

      if (selfMatchedEntries.length === 1) {
        resolvedSelfSingleNip = selfMatchedEntries[0].emp.nip;
        resolvedSingleTargetStatus = selfMatchedEntries[0].status;
        resolvedSingleTargetPosId = selfMatchedEntries[0].positionId;
      }

      for (const item of selfMatchedEntries) {
        generatedAssignments.push({
          id: newUuid(),
          scheduled_assessment_id: newScheduleId,
          assessment_id: activeAssessmentObj.id,
          target_employee_nip: item.emp.nip,
          assessor_nip: item.emp.nip,
          assigned_question_ids: resolveAssignedQuestions(
            activeAssessmentObj,
            item.positionId,
            db.questions
          ),
          status: 'pending',
          answers: [],
          target_position_id_snapshot: item.positionId,
          target_store_id_snapshot: item.emp.store_id,
          target_employment_status_snapshot: item.status,
        });
      }
    } else if (mode === 'Penilai Spesifik') {
      const targetEmp = db.employees.find(
        (em) => em.nip === targetEmployeeNip && em.is_active
      );
      const activeAssessorNips = selectedAssessorNips.filter((nip) =>
        db.employees.some((em) => em.nip === nip && em.is_active)
      );
      if (!targetEmp || activeAssessorNips.length === 0) {
        showToast(
          'Lengkapi Data',
          'Pilih karyawan aktif yang dinilai dan minimal 1 penilai aktif.',
          'error'
        );
        return;
      }
      if (activeAssessorNips.length > activeAssessmentObj.assessor_quota) {
        showToast(
          'Melebihi Kuota Penilai',
          `Maksimal penilai untuk instrumen ini adalah ${activeAssessmentObj.assessor_quota} orang.`,
          'error'
        );
        return;
      }
      const ctx = resolveSingleContext(targetEmp);
      resolvedSingleTargetStatus = ctx.status;
      resolvedSingleTargetPosId = ctx.positionId;

      for (const assessorNip of activeAssessorNips) {
        generatedAssignments.push({
          id: newUuid(),
          scheduled_assessment_id: newScheduleId,
          assessment_id: activeAssessmentObj.id,
          target_employee_nip: targetEmployeeNip,
          assessor_nip: assessorNip,
          assigned_question_ids: resolveAssignedQuestions(
            activeAssessmentObj,
            ctx.positionId,
            db.questions
          ),
          status: 'pending',
          answers: [],
          target_position_id_snapshot: ctx.positionId,
          target_store_id_snapshot: targetEmp.store_id,
          target_employment_status_snapshot: ctx.status,
        });
      }
    } else if (mode === 'Penilai Random sesuai Komposisi') {
      if (!targetStatus.trim()) {
        showToast(
          'Lengkapi Data',
          'Pilih Status Karyawan target terlebih dahulu (tambahkan di Konfigurasi -> Status Karyawan).',
          'error'
        );
        return;
      }
      const targets = db.employees.filter((em) => {
        if (!em.is_active || em.store_id !== targetStoreId) return false;
        return Boolean(matchEmployeeRolePair(em, targetStatus, targetPositionId));
      });
      if (targets.length === 0) {
        showToast(
          'Target Tidak Ditemukan',
          'Tidak ada karyawan aktif yang sesuai dengan tipe, toko, dan jabatan target.',
          'warning'
        );
        return;
      }
      for (const targetEmp of targets) {
        const picked = pickRandomAssessors(
          targetEmp,
          { target_store_id: targetStoreId, target_position_id: targetPositionId },
          activeAssessmentObj,
          db,
          targetPositionId
        );
        for (const assessor of picked) {
          generatedAssignments.push({
            id: newUuid(),
            scheduled_assessment_id: newScheduleId,
            assessment_id: activeAssessmentObj.id,
            target_employee_nip: targetEmp.nip,
            assessor_nip: assessor.nip,
            assigned_question_ids: resolveAssignedQuestions(
              activeAssessmentObj,
              targetPositionId,
              db.questions
            ),
            status: 'pending',
            answers: [],
            target_position_id_snapshot: targetPositionId,
            target_store_id_snapshot: targetEmp.store_id,
            target_employment_status_snapshot: targetStatus,
          });
        }
      }
    } else if (mode === 'Penilai Massal per Penempatan') {
      const targetEmp = db.employees.find(
        (em) => em.nip === targetEmployeeNip && em.is_active
      );
      if (!targetEmp || !massAssessorStoreId) {
        showToast(
          'Lengkapi Data',
          'Pilih karyawan aktif yang dinilai dan lokasi penilai massal.',
          'error'
        );
        return;
      }
      const ctx = resolveSingleContext(targetEmp);
      resolvedSingleTargetStatus = ctx.status;
      resolvedSingleTargetPosId = ctx.positionId;
      const massAssessors = db.employees.filter(
        (em) =>
          em.is_active &&
          em.store_id === massAssessorStoreId &&
          em.nip !== targetEmployeeNip
      );
      for (const assessor of massAssessors) {
        generatedAssignments.push({
          id: newUuid(),
          scheduled_assessment_id: newScheduleId,
          assessment_id: activeAssessmentObj.id,
          target_employee_nip: targetEmployeeNip,
          assessor_nip: assessor.nip,
          assigned_question_ids: resolveAssignedQuestions(
            activeAssessmentObj,
            ctx.positionId,
            db.questions
          ),
          status: 'pending',
          answers: [],
          target_position_id_snapshot: ctx.positionId,
          target_store_id_snapshot: targetEmp.store_id,
          target_employment_status_snapshot: ctx.status,
        });
      }
    }

    const newSchedule: ScheduledAssessment = {
      id: newScheduleId,
      assessment_id: activeAssessmentObj.id,
      period_label: periodLabel,
      year: yearNum,
      quarter: quarterNum,
      scheduling_mode: mode,
      target_employee_nip:
        mode === 'Penilai Spesifik' || mode === 'Penilai Massal per Penempatan'
          ? targetEmployeeNip
          : mode === 'Self Asesment'
            ? resolvedSelfSingleNip
            : undefined,
      assessor_nips:
        mode === 'Penilai Spesifik' ? selectedAssessorNips : undefined,
      target_employment_status:
        mode === 'Penilai Random sesuai Komposisi'
          ? targetStatus
          : mode === 'Penilai Spesifik' || mode === 'Penilai Massal per Penempatan'
            ? resolvedSingleTargetStatus
            : mode === 'Self Asesment' && selfTargetMode === 'individual'
              ? resolvedSingleTargetStatus
              : mode === 'Self Asesment' &&
                  selfTargetMode === 'bulk' &&
                  selfStatusFilter !== 'ALL'
                ? (selfStatusFilter as EmploymentStatus)
                : undefined,
      target_store_id:
        mode === 'Penilai Random sesuai Komposisi'
          ? targetStoreId
          : mode === 'Self Asesment' &&
              selfTargetMode === 'bulk' &&
              selfStoreFilter !== 'ALL'
            ? selfStoreFilter
            : undefined,
      target_position_id:
        mode === 'Penilai Random sesuai Komposisi'
          ? targetPositionId
          : mode === 'Penilai Spesifik' || mode === 'Penilai Massal per Penempatan'
            ? resolvedSingleTargetPosId
            : mode === 'Self Asesment' && selfTargetMode === 'individual'
              ? resolvedSingleTargetPosId
              : mode === 'Self Asesment' &&
                  selfTargetMode === 'bulk' &&
                  selfPositionFilter !== 'ALL'
                ? selfPositionFilter
                : undefined,
      include_presence:
        mode === 'Penilai Random sesuai Komposisi' || mode === 'Self Asesment'
          ? includePresence
          : false,
      mass_assessor_store_id:
        mode === 'Penilai Massal per Penempatan' ? massAssessorStoreId : undefined,
      start_date: startDate,
      end_date: endDate,
      detail,
      stage_label: resolvedStageLabel,
      created_by_nip: currentUser.nip,
      created_at: new Date().toISOString(),
    };

    mutateDb((prev) => ({
      ...prev,
      scheduled_assessments: [newSchedule, ...prev.scheduled_assessments],
      assessment_assignments: [
        ...generatedAssignments,
        ...prev.assessment_assignments,
      ],
    }));

    setCreateOpen(false);
    showToast(
      'Jadwal Penilaian Dibuat',
      mode === 'Self Asesment'
        ? `${generatedAssignments.length} tugas Self Asesment berhasil dikirim ke akun peserta terkait.`
        : `${generatedAssignments.length} tugas penilai berhasil dikirim ke antrean.`
    );
  };

  const handleConfirmDeleteSchedule = () => {
    if (!deleteScheduleTarget) return;
    const targetId = deleteScheduleTarget.id;
    mutateDb((prev) =>
      softDeleteMainEntity(prev, 'scheduled_assessment', targetId, currentUser)
    );
    setDeleteScheduleTarget(null);
    showToast(
      'Dipindahkan ke Data Terhapus',
      'Jadwal penilaian beserta penugasan & presensi terkait dipindah ke Data Terhapus dan dapat di-Restore.',
      'info'
    );
  };

  // Presence Fill Logic with First-Fill Lock
  const handleSavePresence = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presenceModalSchedule || !presenceTargetNip) return;

    const alreadyFilled = db.store_presence_entries.find(
      (p) =>
        p.scheduled_assessment_id === presenceModalSchedule.id &&
        p.target_employee_nip === presenceTargetNip
    );
    if (alreadyFilled) {
      showToast(
        'Terkunci (First-Fill Lock)',
        `Nilai presensi sudah diisi oleh NIP ${alreadyFilled.filled_by_nip}.`,
        'warning'
      );
      return;
    }

    // Match rubric
    const sortedRubrics = [...db.presence_rubrics].sort(
      (a, b) => a.max_late_count - b.max_late_count
    );
    const matchedRubric =
      sortedRubrics.find(
        (r) =>
          lateCount <= r.max_late_count &&
          unexcusedAbsence <= r.max_unexcused_absence
      ) || sortedRubrics[sortedRubrics.length - 1];

    const matchedScale = matchedRubric ? getRubricScale(matchedRubric) : '0-100';
    const score = matchedRubric
      ? normalizePresenceScore(matchedRubric.score, matchedScale)
      : 75;
    const emp = db.employees.find((em) => em.nip === presenceTargetNip);

    mutateDb((prev) => ({
      ...prev,
      store_presence_entries: [
        ...prev.store_presence_entries,
        {
          id: newUuid(),
          scheduled_assessment_id: presenceModalSchedule.id,
          store_id: emp?.store_id || currentUser.store_id,
          target_employee_nip: presenceTargetNip,
          late_count: lateCount,
          unexcused_absence: unexcusedAbsence,
          rubric_id: matchedRubric?.id,
          presence_score: score,
          filled_by_nip: currentUser.nip,
          filled_at: new Date().toISOString(),
        },
      ],
    }));

    showToast(
      'Nilai Presensi Disimpan',
      matchedRubric && matchedScale === '1-4'
        ? `Skor rubrik ${matchedRubric.score} (Skala 1–4 → ${score}/100) terkunci untuk menghindari pengisian ganda.`
        : `Skor presensi (${score}) terkunci untuk menghindari pengisian ganda.`
    );
  };

  // Submit Questionnaire Answers
  const handleOpenAssignment = (asg: AssessmentAssignment) => {
    const initialMap: Record<
      string,
      {
        optionId?: string;
        customOptionId?: string;
        selectedOptionLabel?: string;
        essayText?: string;
        manualScore?: number;
      }
    > = {};
    for (const ans of asg.answers) {
      initialMap[ans.question_id] = {
        optionId: ans.selected_option_id,
        customOptionId: ans.custom_option_id,
        selectedOptionLabel: ans.selected_option_label,
        essayText: ans.essay_text,
        manualScore: ans.numeric_score,
      };
    }
    setAnswersMap(initialMap);
    setActiveAssignment(asg);
  };

  const handleSubmitAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;

    const finalAnswers: AssessmentQuestionAnswer[] = [];
    for (const qId of activeAssignment.assigned_question_ids) {
      const q = db.questions.find((item) => item.id === qId);
      const entry = answersMap[qId];
      if (!q) continue;

      if (q.type === 'Essay') {
        if (!entry?.essayText?.trim()) {
          showToast(
            'Jawaban Belum Lengkap',
            `Harap isi jawaban Essay untuk "${stripHtmlToPlainText(q.title)}".`,
            'error'
          );
          return;
        }
        const hasManual = typeof entry.manualScore === 'number' && !Number.isNaN(entry.manualScore);
        finalAnswers.push({
          question_id: q.id,
          essay_text: entry.essayText.trim(),
          numeric_score: hasManual ? entry.manualScore : undefined,
          is_essay_graded: hasManual,
        });
      } else if (q.answer_source === 'custom') {
        if (!entry?.customOptionId) {
          showToast(
            'Jawaban Belum Lengkap',
            `Harap pilih jawaban untuk "${stripHtmlToPlainText(q.title)}".`,
            'error'
          );
          return;
        }
        const customOpt = (q.custom_options || []).find(
          (o) => o.id === entry.customOptionId
        );
        const computedScore =
          q.custom_scoring_mode === 'key'
            ? customOpt?.is_correct
              ? Number(q.custom_correct_score ?? 100)
              : 0
            : Number(customOpt?.score ?? 0);
        finalAnswers.push({
          question_id: q.id,
          custom_option_id: entry.customOptionId,
          selected_option_label: customOpt?.label || entry.selectedOptionLabel || '',
          numeric_score: computedScore,
        });
      } else {
        if (!entry?.optionId) {
          showToast(
            'Jawaban Belum Lengkap',
            `Harap pilih jawaban untuk "${stripHtmlToPlainText(q.title)}".`,
            'error'
          );
          return;
        }
        const opt = db.answer_options.find((o) => o.id === entry.optionId);
        finalAnswers.push({
          question_id: q.id,
          selected_option_id: entry.optionId,
          selected_option_label: opt?.description,
          numeric_score: opt?.score ?? 0,
        });
      }
    }

    const targetEmp = db.employees.find(
      (e) => e.nip === activeAssignment.target_employee_nip
    );

    mutateDb((prev) => ({
      ...prev,
      assessment_assignments: prev.assessment_assignments.map((a) =>
        a.id === activeAssignment.id
          ? {
              ...a,
              status: 'completed',
              submitted_at: new Date().toISOString(),
              answers: finalAnswers,
              target_position_id_snapshot:
                a.target_position_id_snapshot || targetEmp?.position_id || '',
              target_store_id_snapshot:
                a.target_store_id_snapshot || targetEmp?.store_id || '',
              target_employment_status_snapshot:
                a.target_employment_status_snapshot ||
                targetEmp?.employment_status ||
                '',
            }
          : a
      ),
    }));

    setActiveAssignment(null);
    showToast('Penilaian Dikirim', 'Terima kasih, hasil evaluasi Anda telah tersimpan.');
  };

  // Swap Assessor (Ganti Penilai) permission & handler
  const getSwapEligibility = (
    asg: AssessmentAssignment,
    allScheduleAsgs: AssessmentAssignment[]
  ): { allowed: boolean; reason?: string } => {
    if (currentUser.role === 'User') {
      return { allowed: false };
    }
    const sch = db.scheduled_assessments.find(
      (s) => s.id === asg.scheduled_assessment_id
    );
    if (
      sch?.scheduling_mode === 'Self Asesment' ||
      asg.assessor_nip === asg.target_employee_nip
    ) {
      return {
        allowed: false,
        reason: 'Mode Self Asesment dikerjakan langsung oleh peserta yang bersangkutan.',
      };
    }
    const targetEmp = db.employees.find((e) => e.nip === asg.target_employee_nip);
    const storeId = targetEmp?.store_id || asg.target_store_id_snapshot || '';
    if (visibleStoreIds && storeId && !visibleStoreIds.includes(storeId)) {
      return { allowed: false, reason: 'Di luar cakupan toko Handling Anda.' };
    }
    const isScheduleDone =
      allScheduleAsgs.length > 0 &&
      allScheduleAsgs.every((a) => a.status === 'completed');

    if (currentUser.role === 'SuperAdmin') {
      if (isScheduleDone) {
        return {
          allowed: false,
          reason: 'Seluruh penugasan pada jadwal ini sudah selesai.',
        };
      }
      return { allowed: true };
    }

    if (asg.status !== 'pending') {
      return {
        allowed: false,
        reason:
          'Admin / SuperUser hanya dapat mengganti penilai yang berstatus Belum Menilai (Pending).',
      };
    }
    return { allowed: true };
  };

  const openSwapModal = (asg: AssessmentAssignment) => {
    setSwapAssignmentId(asg.id);
    setSwapNewAssessorNip('');
    setSwapSearch('');
  };

  const handleConfirmSwapAssessor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapAssignmentId || !swapNewAssessorNip) return;

    const targetAsg = db.assessment_assignments.find((a) => a.id === swapAssignmentId);
    if (!targetAsg) return;
    const schedule = db.scheduled_assessments.find(
      (s) => s.id === targetAsg.scheduled_assessment_id
    );
    const asm = db.assessments.find((a) => a.id === targetAsg.assessment_id);
    const allScheduleAsgs = db.assessment_assignments.filter(
      (a) => a.scheduled_assessment_id === targetAsg.scheduled_assessment_id
    );
    const eligibility = getSwapEligibility(targetAsg, allScheduleAsgs);
    if (!eligibility.allowed) {
      showToast(
        'Tidak Diizinkan',
        eligibility.reason || 'Anda tidak memiliki hak mengganti penilai ini.',
        'error'
      );
      return;
    }

    const oldAssessor = db.employees.find((em) => em.nip === targetAsg.assessor_nip);
    const newAssessor = db.employees.find((em) => em.nip === swapNewAssessorNip);
    const targetEmp = db.employees.find(
      (em) => em.nip === targetAsg.target_employee_nip
    );
    if (!newAssessor || !newAssessor.is_active) {
      showToast('Validasi', 'Penilai pengganti harus karyawan aktif.', 'error');
      return;
    }
    if (newAssessor.nip === targetAsg.target_employee_nip) {
      showToast(
        'Validasi',
        'Karyawan tidak dapat menjadi penilai bagi dirinya sendiri.',
        'error'
      );
      return;
    }
    const isDuplicateAssessor = allScheduleAsgs.some(
      (a) =>
        a.id !== targetAsg.id &&
        a.target_employee_nip === targetAsg.target_employee_nip &&
        a.assessor_nip === newAssessor.nip
    );
    if (isDuplicateAssessor) {
      showToast(
        'Penilai Duplikat',
        `${newAssessor.name} sudah terdaftar sebagai penilai lain untuk karyawan ini pada jadwal tersebut.`,
        'warning'
      );
      return;
    }

    const wasCompleted = targetAsg.status === 'completed';

    mutateDb(
      (prev) => ({
        ...prev,
        assessment_assignments: prev.assessment_assignments.map((a) =>
          a.id === targetAsg.id
            ? {
                ...a,
                assessor_nip: newAssessor.nip,
                status: 'pending',
                submitted_at: undefined,
                answers: [],
                target_position_id_snapshot:
                  a.target_position_id_snapshot || targetEmp?.position_id || '',
                target_store_id_snapshot:
                  a.target_store_id_snapshot || targetEmp?.store_id || '',
                target_employment_status_snapshot:
                  a.target_employment_status_snapshot ||
                  targetEmp?.employment_status ||
                  '',
              }
            : a
        ),
        scheduled_assessments: prev.scheduled_assessments.map((s) => {
          if (s.id !== targetAsg.scheduled_assessment_id || !s.assessor_nips) {
            return s;
          }
          return {
            ...s,
            assessor_nips: s.assessor_nips.map((nip) =>
              nip === targetAsg.assessor_nip ? newAssessor.nip : nip
            ),
          };
        }),
      }),
      {
        module_name: 'Penilaian Terjadwal',
        action_type: 'GANTI_PENILAI',
        summary: `Mengganti penilai untuk ${targetEmp?.name || targetAsg.target_employee_nip} (${asm?.name || ''} · ${schedule?.period_label || ''}${schedule?.stage_label ? ` · ${schedule.stage_label}` : ''}): ${oldAssessor?.name || targetAsg.assessor_nip} -> ${newAssessor.name}`,
        before_data: {
          assessor_nip: targetAsg.assessor_nip,
          assessor_name: oldAssessor?.name || targetAsg.assessor_nip,
          status: targetAsg.status,
        },
        after_data: {
          assessor_nip: newAssessor.nip,
          assessor_name: newAssessor.name,
          status: 'pending',
          reset_completed_answers: wasCompleted,
        },
        target_ref: targetAsg.id,
        store_id: targetEmp?.store_id || targetAsg.target_store_id_snapshot,
        area_id: targetEmp?.area_id,
      }
    );

    setSwapAssignmentId(null);
    showToast(
      'Penilai Diganti',
      `${oldAssessor?.name || targetAsg.assessor_nip} digantikan oleh ${newAssessor.name}.${
        wasCompleted ? ' Jawaban penilai sebelumnya di-reset agar penilai baru dapat mengisi ulang.' : ''
      }`
    );
  };

  // Save Refresh Monthly Monitoring (First-Fill Lock per month)
  const handleSaveRefreshLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!refreshProgramId) return;
    const prog = db.employee_refresh_programs.find((p) => p.id === refreshProgramId);
    if (!prog) return;

    const existingMonthLog = prog.logs.find(
      (l) => l.month_number === monitoringMonth
    );
    if (existingMonthLog) {
      showToast(
        'Bulan Sudah Terisi (First-Fill Lock)',
        `Monitoring Bulan ke-${monitoringMonth} telah diisi oleh NIP ${existingMonthLog.filled_by_nip}.`,
        'warning'
      );
      return;
    }

    const newConsecutive =
      monthlyResult === 'Tercapai / On Track' ? prog.consecutive_pass_count + 1 : 0;
    const ga = db.group_assessments.find((g) => g.id === prog.group_assessment_id);
    const recoveryTarget = ga?.recovery_consecutive_periods ?? 2;
    const isRecovered = newConsecutive >= recoveryTarget;

    mutateDb((prev) => ({
      ...prev,
      employee_refresh_programs: prev.employee_refresh_programs.map((p) =>
        p.id === refreshProgramId
          ? {
              ...p,
              consecutive_pass_count: newConsecutive,
              status: isRecovered ? 'Pulih Permanen' : p.status,
              logs: [
                ...p.logs,
                {
                  id: newUuid(),
                  refresh_program_id: prog.id,
                  month_number: monitoringMonth,
                  actual_achievement: actualAchievement.trim(),
                  monitoring_notes: monitoringNotes.trim(),
                  monthly_result: monthlyResult,
                  filled_by_nip: currentUser.nip,
                  filled_at: new Date().toISOString(),
                },
              ],
            }
          : p
      ),
    }));

    setRefreshProgramId(null);
    setActualAchievement('');
    setMonitoringNotes('');
    showToast(
      isRecovered ? 'Status Refresh Pulih Permanen!' : 'Log Monitoring Tersimpan',
      isRecovered
        ? 'Karyawan memenuhi target berturut-turut dan status Refresh teranulir permanen.'
        : `Capaian Bulan ke-${monitoringMonth} berhasil dicatat.`
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Penilaian Terjadwal & Tugas"
        subtitle="Kelola jadwal evaluasi, kerjakan kuesioner penilaian, isi presensi toko, serta pantau progres bulanan program Refresh."
        actions={
          <>
            {currentUser.role !== 'User' && (
              <button
                type="button"
                onClick={() => exportSchedulesToExcel(scopedSchedules, db)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                Export Excel
              </button>
            )}
            {canCreateSchedule && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                Buat Penilaian Terjadwal
              </button>
            )}
          </>
        }
      />

      {/* Sub-Tabs */}
      <div className="flex flex-wrap md:flex-nowrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 w-full">
        {currentUser.role !== 'User' && (
          <button
            type="button"
            onClick={() => setSubTab('schedules')}
            className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'schedules'
                ? 'bg-orange-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Daftar Jadwal Penilaian ({scopedSchedules.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => setSubTab('my-tasks')}
          className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'my-tasks'
              ? 'bg-orange-600 text-white'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Tugas Penilaian Saya ({myAssignments.filter((a) => a.status === 'pending').length} Pending)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('refresh-monitoring')}
          className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'refresh-monitoring'
              ? 'bg-orange-600 text-white'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Monitoring Refresh Bulanan ({scopedRefreshPrograms.length})
        </button>
      </div>

      {/* SUB-TAB 1: DAFTAR JADWAL */}
      {subTab === 'schedules' && currentUser.role !== 'User' && (
        <Card className="overflow-hidden">
          {scopedSchedules.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ClipboardCheck className="h-6 w-6" />}
                title="Belum Ada Jadwal Penilaian"
                description="Mulai jadwalkan evaluasi HOD dengan menekan tombol Buat Penilaian Terjadwal."
                actionLabel={canCreateSchedule ? 'Buat Jadwal Pertama' : undefined}
                onAction={canCreateSchedule ? openCreateModal : undefined}
              />
            </div>
          ) : (
            <>
              <TableToolbar
                search={schedulesTable.search}
                onSearchChange={schedulesTable.setSearch}
                searchPlaceholder="Cari instrumen, periode, toko, karyawan..."
                filterFields={scheduleFilterFields}
                appliedFilters={schedulesTable.appliedFilters}
                onApplyFilters={schedulesTable.setAppliedFilters}
                onResetFilters={schedulesTable.resetFilters}
              />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="min-w-[230px] px-4 py-3 font-semibold">
                        Instrumen &amp; Periode
                      </th>
                      <th className="min-w-[130px] px-4 py-3 font-semibold whitespace-nowrap">
                        Mode Penjadwalan
                      </th>
                      <th className="min-w-[240px] px-4 py-3 font-semibold">Target &amp; Toko</th>
                      <th className="min-w-[165px] px-4 py-3 font-semibold whitespace-nowrap">
                        Rentang Tanggal
                      </th>
                      <th className="min-w-[110px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                        Progres Tugas
                      </th>
                      <th className="min-w-[95px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                        Presensi
                      </th>
                      <th className="min-w-[115px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                        Matriks Penilai
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {schedulesTable.totalItems === 0 ? (
                      <EmptyTableRow colSpan={7} onReset={schedulesTable.resetAll} />
                    ) : (
                      schedulesTable.paginatedItems.map((sch) => {
                        const asm = db.assessments.find((a) => a.id === sch.assessment_id);
                        const store = db.stores.find(
                          (s) => s.id === (sch.target_store_id || sch.mass_assessor_store_id)
                        );
                        const targetEmp = sch.target_employee_nip
                          ? db.employees.find((e) => e.nip === sch.target_employee_nip)
                          : null;
                        const tasks = db.assessment_assignments.filter(
                          (a) => a.scheduled_assessment_id === sch.id
                        );
                        const done = tasks.filter((t) => t.status === 'completed').length;

                        const openMatrix = () => {
                          setMatrixScheduleId(sch.id);
                          setMatrixStoreFilter('ALL');
                          setMatrixStatusFilter('ALL');
                          setMatrixSearch('');
                          setSelectedMatrixAssignment(null);
                        };

                        return (
                          <tr
                            key={sch.id}
                            onClick={openMatrix}
                            className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">
                                {asm?.name || sch.assessment_id}
                                {sch.stage_label ? (
                                  <span className="ml-1.5 font-mono text-[11px] font-semibold text-orange-700">
                                    · {sch.stage_label}
                                  </span>
                                ) : null}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                Periode {sch.period_label} · {sch.detail || 'Tanpa catatan'}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-700">{sch.scheduling_mode}</td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800">
                                {targetEmp
                                  ? `${targetEmp.name} (NIP ${targetEmp.nip})`
                                  : sch.scheduling_mode === 'Self Asesment'
                                    ? `${tasks.length} Peserta (${sch.target_employment_status || 'Semua Status'} · ${(() => {
                                        const pos = db.positions.find(
                                          (p) => p.id === sch.target_position_id
                                        );
                                        return pos ? formatPositionLabel(pos) : 'Semua Posisi';
                                      })()})`
                                    : `${sch.target_employment_status || '-'} · ${(() => {
                                        const pos = db.positions.find(
                                          (p) => p.id === sch.target_position_id
                                        );
                                        return pos ? formatPositionLabel(pos) : '-';
                                      })()}`}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {store
                                  ? formatStoreLabel(store)
                                  : targetEmp
                                    ? formatStoreLabel(
                                        db.stores.find((s) => s.id === targetEmp.store_id),
                                        '-'
                                      )
                                    : sch.scheduling_mode === 'Self Asesment'
                                      ? 'Multi-Toko / Sesuai Filter'
                                      : '-'}
                              </p>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                              {sch.start_date} s.d. {sch.end_date}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {done}/{tasks.length}
                            </td>
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {sch.include_presence ? (
                                currentUser.role === 'SuperUser' ||
                                currentUser.role === 'SuperAdmin' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const firstTarget = tasks[0]?.target_employee_nip || '';
                                      setPresenceTargetNip(firstTarget);
                                      setLateCount(0);
                                      setUnexcusedAbsence(0);
                                      setPresenceModalSchedule(sch);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] font-semibold text-orange-700 hover:bg-orange-100 cursor-pointer"
                                  >
                                    Input Presensi
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-500">Wajib SuperUser</span>
                                )
                              ) : (
                                <span className="text-[11px] text-slate-400">Tidak aktif</span>
                              )}
                            </td>
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={openMatrix}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 cursor-pointer transition-colors"
                                >
                                  <Users className="h-3.5 w-3.5 text-orange-600" />
                                  Rekap Penilai
                                </button>
                                {currentUser.role === 'SuperAdmin' && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteScheduleTarget(sch)}
                                    title="Hapus jadwal penilaian"
                                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <TablePaginationFooter
                page={schedulesTable.page}
                pageSize={schedulesTable.pageSize}
                totalItems={schedulesTable.totalItems}
                onPageChange={schedulesTable.setPage}
                onPageSizeChange={schedulesTable.setPageSize}
              />
            </>
          )}
        </Card>
      )}

      {/* SUB-TAB 2: TUGAS PENILAIAN SAYA */}
      {subTab === 'my-tasks' && (
        <div className="space-y-4">
          {myAssignments.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-6 w-6" />}
              title="Belum Ada Tugas Penilaian"
              description="Anda belum memiliki formulir kuesioner yang harus diisi saat ini."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {myAssignments.map((asg) => {
                const sch = db.scheduled_assessments.find(
                  (s) => s.id === asg.scheduled_assessment_id
                );
                const asm = db.assessments.find((a) => a.id === asg.assessment_id);
                const target = db.employees.find(
                  (e) => e.nip === asg.target_employee_nip
                );
                const targetPos = db.positions.find(
                  (p) => p.id === target?.position_id
                );

                return (
                  <Card key={asg.id} className="p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium text-slate-500">
                            {asm?.name} · {sch?.period_label}
                            {sch?.stage_label ? ` · ${sch.stage_label}` : ''}
                          </p>
                          <h3 className="mt-1 text-base font-bold text-slate-900">
                            {asg.assessor_nip === asg.target_employee_nip
                              ? `Self Asesment: ${target?.name || asg.target_employee_nip}`
                              : `Menilai: ${target?.name || asg.target_employee_nip}`}
                          </h3>
                          <p className="text-xs text-slate-500">
                            NIP {target?.nip} · {formatPositionLabel(targetPos)} · Batas {sch?.end_date}
                          </p>
                        </div>
                        <SemanticStatusText
                          tone={asg.status === 'completed' ? 'success' : 'warning'}
                          label={asg.status === 'completed' ? 'Selesai' : 'Menunggu'}
                        />
                      </div>
                      <p className="mt-3 text-xs text-slate-600">
                        Total butir pertanyaan: {asg.assigned_question_ids.length} soal
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenAssignment(asg)}
                      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        asg.status === 'completed'
                          ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          : 'bg-orange-600 text-white hover:bg-orange-700'
                      }`}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {asg.status === 'completed' ? 'Tinjau / Ubah Jawaban' : 'Kerjakan Penilaian'}
                    </button>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: MONITORING REFRESH BULANAN */}
      {subTab === 'refresh-monitoring' && (
        <div className="space-y-4">
          {scopedRefreshPrograms.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-6 w-6" />}
              title="Tidak Ada Karyawan dalam Program Refresh"
              description="Saat ini tidak terdapat karyawan dalam status pembinaan Refresh di cakupan toko Anda."
            />
          ) : (
            scopedRefreshPrograms.map((prog) => {
              const emp = db.employees.find((e) => e.nip === prog.employee_nip);
              const store = db.stores.find((s) => s.id === prog.store_id);
              const ga = db.group_assessments.find(
                (g) => g.id === prog.group_assessment_id
              );

              return (
                <Card key={prog.id} className="p-5 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span>{formatStoreLabel(store)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Mulai {prog.start_period}</span>
                        <span aria-hidden="true">·</span>
                        <span>Durasi {prog.duration_months} Bulan</span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-slate-900">
                        {emp?.name} (NIP {emp?.nip}) — Sanksi {prog.sanction_level}
                      </h3>
                      <p className="text-xs text-slate-500">{ga?.name}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <SemanticStatusText
                        tone={prog.status === 'Pulih Permanen' ? 'success' : 'warning'}
                        label={prog.status}
                      />
                      {(currentUser.role === 'SuperUser' ||
                        currentUser.role === 'SuperAdmin') &&
                        prog.status === 'Aktif' && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextMonth = Math.min(
                                prog.duration_months,
                                prog.logs.length + 1
                              );
                              setMonitoringMonth(nextMonth);
                              setRefreshProgramId(prog.id);
                            }}
                            className="rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                          >
                            Isi Monitoring Bulan ke-{Math.min(prog.duration_months, prog.logs.length + 1)}
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Roadmap & Monthly Logs */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: prog.duration_months }).map((_, idx) => {
                      const mNum = idx + 1;
                      const roadmapItem = ga?.roadmap.find(
                        (r) => r.month_number === mNum
                      );
                      const log = prog.logs.find((l) => l.month_number === mNum);
                      const filler = log
                        ? db.employees.find((e) => e.nip === log.filled_by_nip)
                        : null;

                      return (
                        <div
                          key={mNum}
                          className={`rounded-xl border p-3.5 text-xs ${
                            log
                              ? 'border-slate-200 bg-slate-50/70'
                              : 'border-dashed border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">
                              Bulan ke-{mNum}
                            </span>
                            {log ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                                <Lock className="h-3 w-3 text-orange-600" />
                                Terkunci ({filler?.name || log.filled_by_nip})
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">Belum diisi</span>
                            )}
                          </div>
                          {roadmapItem && (
                            <p className="mt-1.5 font-medium text-slate-700">
                              {roadmapItem.activity_focus}
                            </p>
                          )}
                          {log ? (
                            <div className="mt-2 space-y-1 border-t border-slate-200 pt-2">
                              <p className="text-slate-600">{log.actual_achievement}</p>
                              <SemanticStatusText
                                tone={
                                  log.monthly_result === 'Tercapai / On Track'
                                    ? 'success'
                                    : log.monthly_result === 'Perlu Perhatian'
                                      ? 'warning'
                                      : 'danger'
                                }
                                label={log.monthly_result}
                              />
                            </div>
                          ) : (
                            <p className="mt-1 text-[11px] text-slate-400">
                              Target: {roadmapItem?.monthly_target || '-'}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Modal: Buat Penilaian Terjadwal (3 Mode Dinamis) */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat Penilaian Terjadwal"
        subtitle="Pilih instrumen penilaian; form menyesuaikan otomatis dengan mode penjadwalannya."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateSchedule} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Instrumen Penilaian
              </label>
              <select
                value={selectedAssessmentId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const nextAsm = availableAssessments.find((a) => a.id === nextId);
                  setSelectedAssessmentId(nextId);
                  setStageLabel(nextAsm?.stage_options?.[0] || '');
                  setSelectedAssessorNips([]);
                  const targetEmp = db.employees.find(
                    (em) => em.nip === targetEmployeeNip
                  );
                  setTargetRoleContext(
                    detectDefaultTargetContext(targetEmp, nextAsm)
                  );
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                required
              >
                {availableAssessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.scheduling_mode})
                  </option>
                ))}
              </select>
            </div>

            {(activeAssessmentObj?.stage_options?.length || 0) > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Urutan / Tahap Penilaian
                </label>
                <select
                  value={stageLabel}
                  onChange={(e) => setStageLabel(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  required
                >
                  {activeAssessmentObj!.stage_options!.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Label Periode
              </label>
              <input
                type="text"
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                placeholder="Contoh: TW3 2026"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tahun
                </label>
                <input
                  type="number"
                  value={yearNum}
                  onChange={(e) => setYearNum(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Triwulan
                </label>
                <select
                  value={quarterNum}
                  onChange={(e) =>
                    setQuarterNum(Number(e.target.value) as 1 | 2 | 3 | 4)
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value={1}>TW 1</option>
                  <option value={2}>TW 2</option>
                  <option value={3}>TW 3</option>
                  <option value={4}>TW 4</option>
                </select>
              </div>
            </div>
          </div>

          {/* MODE 1: PENILAI SPESIFIK */}
          {activeAssessmentObj?.scheduling_mode === 'Penilai Spesifik' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold text-slate-800">
                Mode: Penilai Spesifik (Kuota Maksimal {activeAssessmentObj.assessor_quota} Penilai)
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Karyawan yang Dinilai
                </label>
                <select
                  value={targetEmployeeNip}
                  onChange={(e) => {
                    const nip = e.target.value;
                    setTargetEmployeeNip(nip);
                    const nextEmp = db.employees.find((em) => em.nip === nip);
                    setTargetRoleContext(
                      detectDefaultTargetContext(nextEmp, activeAssessmentObj)
                    );
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  required
                >
                  {(() => {
                    const activeTargets = db.employees.filter(
                      (e) =>
                        e.is_active &&
                        (!visibleStoreIds || visibleStoreIds.includes(e.store_id))
                    );
                    if (activeTargets.length === 0) {
                      return <option value="">-- Tidak ada karyawan aktif --</option>;
                    }
                    return activeTargets.map((e) => (
                      <option key={e.nip} value={e.nip}>
                        {e.name}
                        {e.nickname?.trim() ? ` (${e.nickname.trim()})` : ''} (NIP {e.nip})
                      </option>
                    ));
                  })()}
                </select>
              </div>
              {renderTargetContextSelector()}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Pilih Penilai ({selectedAssessorNips.length}/
                  {activeAssessmentObj.assessor_quota})
                </label>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2.5">
                  {(() => {
                    const activeAssessors = db.employees.filter(
                      (e) => e.is_active && e.nip !== targetEmployeeNip
                    );
                    if (activeAssessors.length === 0) {
                      return (
                        <p className="col-span-2 text-xs text-slate-400">
                          Tidak ada penilai aktif yang tersedia.
                        </p>
                      );
                    }
                    return activeAssessors.map((e) => {
                      const checked = selectedAssessorNips.includes(e.nip);
                      return (
                        <label
                          key={e.nip}
                          className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(ev) => {
                              if (ev.target.checked) {
                                if (
                                  selectedAssessorNips.length >=
                                  activeAssessmentObj.assessor_quota
                                ) {
                                  showToast(
                                    'Batas Kuota Tercapai',
                                    `Maksimal ${activeAssessmentObj.assessor_quota} penilai.`,
                                    'warning'
                                  );
                                  return;
                                }
                                setSelectedAssessorNips((prev) => [...prev, e.nip]);
                              } else {
                                setSelectedAssessorNips((prev) =>
                                  prev.filter((n) => n !== e.nip)
                                );
                              }
                            }}
                            className="accent-orange-600"
                          />
                          <span>
                            {e.name}
                            {e.nickname?.trim() ? ` (${e.nickname.trim()})` : ''} ({e.role})
                          </span>
                        </label>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* MODE 2: PENILAI RANDOM SESUAI KOMPOSISI */}
          {activeAssessmentObj?.scheduling_mode ===
            'Penilai Random sesuai Komposisi' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold text-slate-800">
                Mode: Penilai Random sesuai Komposisi
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipe Karyawan Target
                  </label>
                  <select
                    value={targetStatus}
                    onChange={(e) =>
                      setTargetStatus(e.target.value as EmploymentStatus)
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    {getEmploymentStatusOptions(db).length === 0 && !targetStatus ? (
                      <option value="">-- Belum ada Status Karyawan --</option>
                    ) : (
                      Array.from(
                        new Set([
                          ...getEmploymentStatusOptions(db),
                          ...(targetStatus ? [targetStatus] : []),
                        ])
                      ).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Lokasi Target (Toko)
                  </label>
                  <select
                    value={targetStoreId}
                    onChange={(e) => setTargetStoreId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    {db.stores
                      .filter(
                        (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
                      )
                      .map((st) => (
                        <option key={st.id} value={st.id}>
                          {formatStoreLabel(st)}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jabatan Target
                  </label>
                  <select
                    value={targetPositionId}
                    onChange={(e) => setTargetPositionId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    {db.positions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {formatPositionLabel(p)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includePresence}
                  onChange={(e) => setIncludePresence(e.target.checked)}
                  className="accent-orange-600 h-4 w-4"
                />
                Sertakan Nilai Presensi (Wajib diisi 1x oleh SuperUser toko target)
              </label>
            </div>
          )}

          {/* MODE 3: PENILAI MASSAL PER PENEMPATAN */}
          {activeAssessmentObj?.scheduling_mode ===
            'Penilai Massal per Penempatan' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold text-slate-800">
                Mode: Penilai Massal per Penempatan
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Karyawan yang Dinilai
                  </label>
                  <select
                    value={targetEmployeeNip}
                    onChange={(e) => {
                      const nip = e.target.value;
                      setTargetEmployeeNip(nip);
                      const nextEmp = db.employees.find((em) => em.nip === nip);
                      setTargetRoleContext(
                        detectDefaultTargetContext(nextEmp, activeAssessmentObj)
                      );
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    {(() => {
                      const activeTargets = db.employees.filter(
                        (e) =>
                          e.is_active &&
                          (!visibleStoreIds || visibleStoreIds.includes(e.store_id))
                      );
                      if (activeTargets.length === 0) {
                        return <option value="">-- Tidak ada karyawan aktif --</option>;
                      }
                      return activeTargets.map((e) => (
                        <option key={e.nip} value={e.nip}>
                          {e.name}
                          {e.nickname?.trim() ? ` (${e.nickname.trim()})` : ''} (NIP {e.nip})
                        </option>
                      ));
                    })()}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Lokasi Penilai Massal (Toko)
                  </label>
                  <select
                    value={massAssessorStoreId}
                    onChange={(e) => setMassAssessorStoreId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    {db.stores
                      .filter(
                        (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
                      )
                      .map((st) => (
                        <option key={st.id} value={st.id}>
                          {formatStoreLabel(st)}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              {renderTargetContextSelector()}
              <p className="text-[11px] text-slate-500">
                Seluruh karyawan aktif di toko terpilih (selain karyawan target) akan otomatis ditugaskan sebagai penilai.
              </p>
            </div>
          )}

          {/* MODE 4: SELF ASESMENT */}
          {activeAssessmentObj?.scheduling_mode === 'Self Asesment' && (
            <div className="space-y-3 rounded-xl border border-orange-200 bg-orange-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">
                  Mode: Self Asesment (Peserta Menilai Diri Sendiri)
                </p>
                <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelfTargetMode('individual')}
                    className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      selfTargetMode === 'individual'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Per Karyawan
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelfTargetMode('bulk')}
                    className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      selfTargetMode === 'bulk'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Massal per Filter
                  </button>
                </div>
              </div>

              {selfTargetMode === 'individual' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Peserta Self Asesment
                    </label>
                    <select
                      value={targetEmployeeNip}
                      onChange={(e) => {
                        const nip = e.target.value;
                        setTargetEmployeeNip(nip);
                        const nextEmp = db.employees.find((em) => em.nip === nip);
                        setTargetRoleContext(
                          detectDefaultTargetContext(nextEmp, activeAssessmentObj)
                        );
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                      required
                    >
                      {(() => {
                        const activeTargets = db.employees.filter(
                          (e) =>
                            e.is_active &&
                            (!visibleStoreIds || visibleStoreIds.includes(e.store_id))
                        );
                        if (activeTargets.length === 0) {
                          return <option value="">-- Tidak ada karyawan aktif --</option>;
                        }
                        return activeTargets.map((e) => (
                          <option key={e.nip} value={e.nip}>
                            {e.name}
                            {e.nickname?.trim() ? ` (${e.nickname.trim()})` : ''} (NIP {e.nip})
                          </option>
                        ));
                      })()}
                    </select>
                  </div>
                  {renderTargetContextSelector()}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Filter Toko
                      </label>
                      <select
                        value={selfStoreFilter}
                        onChange={(e) => setSelfStoreFilter(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                      >
                        <option value="ALL">Semua Toko</option>
                        {db.stores
                          .filter(
                            (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
                          )
                          .map((st) => (
                            <option key={st.id} value={st.id}>
                              {formatStoreLabel(st)}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Filter Posisi
                      </label>
                      <select
                        value={selfPositionFilter}
                        onChange={(e) => setSelfPositionFilter(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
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
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Filter Status Karyawan
                      </label>
                      <select
                        value={selfStatusFilter}
                        onChange={(e) => setSelfStatusFilter(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                      >
                        <option value="ALL">Semua Status</option>
                        {getEmploymentStatusOptions(db).map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="text-[11px] font-medium text-orange-800">
                    {(() => {
                      const matchedCount = db.employees.filter((em) => {
                        if (!em.is_active) return false;
                        if (visibleStoreIds && !visibleStoreIds.includes(em.store_id)) {
                          return false;
                        }
                        if (selfStoreFilter !== 'ALL' && em.store_id !== selfStoreFilter) {
                          return false;
                        }
                        return Boolean(
                          matchEmployeeRolePair(
                            em,
                            selfStatusFilter === 'ALL' ? undefined : selfStatusFilter,
                            selfPositionFilter === 'ALL' ? undefined : selfPositionFilter
                          )
                        );
                      }).length;
                      return `${matchedCount} karyawan aktif cocok dengan filter ini dan akan menerima tugas di tab Tugas Penilaian Saya.`;
                    })()}
                  </p>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includePresence}
                  onChange={(e) => setIncludePresence(e.target.checked)}
                  className="accent-orange-600 h-4 w-4"
                />
                Sertakan Nilai Presensi (20% — wajib diisi 1x oleh SuperUser toko target)
              </label>
              <p className="text-[11px] text-slate-500">
                Sistem otomatis menetapkan peserta sebagai penilai bagi dirinya sendiri (hasil tetap menunggu Bagikan Hasil sebelum tampil di Dashboard peserta).
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Mulai
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Berakhir
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Detail / Keterangan Jadwal
            </label>
            <textarea
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              rows={2}
              placeholder="Catatan pelaksanaan jadwal penilaian..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Luncurkan Jadwal
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Input Nilai Presensi (First-Fill Lock) */}
      <Modal
        open={Boolean(presenceModalSchedule)}
        onClose={() => setPresenceModalSchedule(null)}
        title="Pengisian Nilai Presensi Toko"
        subtitle={`Periode ${presenceModalSchedule?.period_label || ''} · Dilindungi First-Fill Lock`}
        maxWidthClass="max-w-lg"
      >
        {presenceModalSchedule && (
          <form onSubmit={handleSavePresence} className="space-y-4">
            {(() => {
              const targetNips = Array.from(
                new Set(
                  db.assessment_assignments
                    .filter(
                      (a) =>
                        a.scheduled_assessment_id === presenceModalSchedule.id
                    )
                    .map((a) => a.target_employee_nip)
                )
              );
              const existingEntry = db.store_presence_entries.find(
                (p) =>
                  p.scheduled_assessment_id === presenceModalSchedule.id &&
                  p.target_employee_nip === presenceTargetNip
              );
              const filledBy = existingEntry
                ? db.employees.find((e) => e.nip === existingEntry.filled_by_nip)
                : null;

              return (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Karyawan Target
                    </label>
                    <select
                      value={presenceTargetNip}
                      onChange={(e) => setPresenceTargetNip(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    >
                      {targetNips.map((nip) => {
                        const emp = db.employees.find((e) => e.nip === nip);
                        return (
                          <option key={nip} value={nip}>
                            {emp?.name || nip} (NIP {nip})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {existingEntry ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1">
                      <p className="font-bold flex items-center gap-1.5">
                        <Lock className="h-4 w-4 text-amber-700" />
                        Terkunci (Sudah Diisi SuperUser Pertama)
                      </p>
                      <p>
                        Diisi oleh: <strong>{filledBy?.name || existingEntry.filled_by_nip}</strong>
                      </p>
                      <p>
                        Terlambat: {existingEntry.late_count}x · Tanpa Kabar:{' '}
                        {existingEntry.unexcused_absence}x · Skor Presensi:{' '}
                        <strong className="font-mono">
                          {(() => {
                            const r = existingEntry.rubric_id
                              ? db.presence_rubrics.find((x) => x.id === existingEntry.rubric_id)
                              : undefined;
                            if (r && getRubricScale(r) === '1-4') {
                              return `${normalizePresenceScore(existingEntry.presence_score <= 4 && existingEntry.presence_score > 0 ? existingEntry.presence_score : r.score, '1-4')}/100 (Rubrik ${r.name}: ${r.score} Skala 1–4)`;
                            }
                            return existingEntry.presence_score;
                          })()}
                        </strong>
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Jumlah Terlambat
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={lateCount}
                            onChange={(e) => setLateCount(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Tanpa Kabar (Alpa)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={unexcusedAbsence}
                            onChange={(e) =>
                              setUnexcusedAbsence(Number(e.target.value))
                            }
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                            required
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setPresenceModalSchedule(null)}
                          className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
                        >
                          Tutup
                        </button>
                        <button
                          type="submit"
                          className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                        >
                          Simpan & Kunci Presensi
                        </button>
                      </div>
                    </>
                  )}
                </>
              );
            })()}
          </form>
        )}
      </Modal>

      {/* Modal: Kerjakan Formulir Penilaian */}
      <Modal
        open={Boolean(activeAssignment)}
        onClose={() => setActiveAssignment(null)}
        title="Formulir Kuesioner Penilaian"
        subtitle={`Menilai: ${
          db.employees.find((e) => e.nip === activeAssignment?.target_employee_nip)
            ?.name || ''
        }`}
        maxWidthClass="max-w-2xl"
      >
        {activeAssignment && (
          <form onSubmit={handleSubmitAssignment} className="space-y-5">
            {activeAssignment.assigned_question_ids.map((qId, idx) => {
              const q = db.questions.find((item) => item.id === qId);
              if (!q) return null;
              const options = db.answer_options.filter((o) =>
                q.answer_option_ids.includes(o.id)
              );
              const val = answersMap[q.id] || {};

              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                >
                  <div>
                    <p className="text-[11px] font-semibold text-orange-600">
                      Pertanyaan {idx + 1} · {q.type}
                    </p>
                    <RichTextContent
                      html={q.title}
                      className="mt-0.5 text-sm font-bold text-slate-900"
                    />
                    <RichTextContent
                      html={q.description}
                      className="mt-1 text-xs text-slate-600"
                    />
                  </div>

                  {q.type === 'Essay' ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={val.essayText || ''}
                        onChange={(e) =>
                          setAnswersMap((prev) => ({
                            ...prev,
                            [q.id]: { ...prev[q.id], essayText: e.target.value },
                          }))
                        }
                        placeholder="Tuliskan evaluasi kualitatif atau catatan pembinaan..."
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        required
                      />
                      {(currentUser.role === 'SuperAdmin' ||
                        currentUser.role === 'Admin' ||
                        currentUser.role === 'SuperUser') && (
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] text-slate-600">
                            Skor Manual Essay (opsional, 0–100):
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={val.manualScore ?? ''}
                            onChange={(e) =>
                              setAnswersMap((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...prev[q.id],
                                  manualScore:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                },
                              }))
                            }
                            className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono"
                          />
                        </div>
                      )}
                    </div>
                  ) : q.answer_source === 'custom' ? (
                    <div className="space-y-2">
                      {(q.custom_options || []).map((customOpt) => (
                        <label
                          key={customOpt.id}
                          className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                            val.customOptionId === customOpt.id
                              ? 'border-orange-500 bg-orange-50 text-slate-900 font-medium'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q_${q.id}`}
                            checked={val.customOptionId === customOpt.id}
                            onChange={() =>
                              setAnswersMap((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...prev[q.id],
                                  customOptionId: customOpt.id,
                                  selectedOptionLabel: customOpt.label,
                                  optionId: undefined,
                                },
                              }))
                            }
                            className="mt-0.5 accent-orange-600"
                          />
                          <span>{customOpt.label}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {options.map((opt) => (
                        <label
                          key={opt.id}
                          className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                            val.optionId === opt.id
                              ? 'border-orange-500 bg-orange-50 text-slate-900 font-medium'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q_${q.id}`}
                            checked={val.optionId === opt.id}
                            onChange={() =>
                              setAnswersMap((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...prev[q.id],
                                  optionId: opt.id,
                                  customOptionId: undefined,
                                  selectedOptionLabel: opt.description,
                                },
                              }))
                            }
                            className="mt-0.5 accent-orange-600"
                          />
                          <span>{opt.description}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveAssignment(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                Kirim Penilaian
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Isi Monitoring Refresh Bulanan */}
      <Modal
        open={Boolean(refreshProgramId)}
        onClose={() => setRefreshProgramId(null)}
        title={`Monitoring Program Refresh — Bulan ke-${monitoringMonth}`}
        subtitle="Dilindungi First-Fill Lock agar tidak terjadi pengisian ganda oleh SuperUser lain."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveRefreshLog} className="space-y-4">
          {(() => {
            const prog = db.employee_refresh_programs.find(
              (p) => p.id === refreshProgramId
            );
            const ga = db.group_assessments.find(
              (g) => g.id === prog?.group_assessment_id
            );
            const roadmapItem = ga?.roadmap.find(
              (r) => r.month_number === monitoringMonth
            );
            return (
              roadmapItem && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                  <p className="font-bold text-slate-900">
                    Fokus: {roadmapItem.activity_focus}
                  </p>
                  <p className="text-slate-600">Target: {roadmapItem.monthly_target}</p>
                  {roadmapItem.simple_prompt && (
                    <p className="text-orange-700 font-medium">
                      Pertanyaan Monitoring: {roadmapItem.simple_prompt}
                    </p>
                  )}
                </div>
              )
            );
          })()}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Capaian Aktual
            </label>
            <textarea
              rows={3}
              value={actualAchievement}
              onChange={(e) => setActualAchievement(e.target.value)}
              placeholder="Deskripsikan realisasi target bulan ini..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Catatan Pembinaan Tambahan
            </label>
            <input
              type="text"
              value={monitoringNotes}
              onChange={(e) => setMonitoringNotes(e.target.value)}
              placeholder="Catatan evaluasi SuperUser..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Hasil Bulanan
            </label>
            <select
              value={monthlyResult}
              onChange={(e) =>
                setMonthlyResult(e.target.value as MonthlyMonitoringResult)
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="Tercapai / On Track">Tercapai / On Track</option>
              <option value="Perlu Perhatian">Perlu Perhatian</option>
              <option value="Tidak Tercapai">Tidak Tercapai</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRefreshProgramId(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Simpan &amp; Kunci Log Bulanan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Matriks Rekap Penilai per Toko */}
      <Modal
        open={Boolean(matrixScheduleId)}
        onClose={() => {
          setMatrixScheduleId(null);
          setSelectedMatrixAssignment(null);
        }}
        title={(() => {
          const sch = db.scheduled_assessments.find((s) => s.id === matrixScheduleId);
          const asm = db.assessments.find((a) => a.id === sch?.assessment_id);
          return `Matriks Rekap Penilai — ${asm?.name || 'Penilaian'}`;
        })()}
        subtitle={(() => {
          const sch = db.scheduled_assessments.find((s) => s.id === matrixScheduleId);
          const asm = db.assessments.find((a) => a.id === sch?.assessment_id);
          const ag = db.assessment_groups.find((g) => g.id === asm?.assessment_group_id);
          if (!sch) return '';
          return `Periode ${sch.period_label}${sch.stage_label ? ` · ${sch.stage_label}` : ''} · Kelompok ${ag?.name || '-'} · Mode ${sch.scheduling_mode}`;
        })()}
        maxWidthClass="max-w-6xl"
      >
        {(() => {
          const sch = db.scheduled_assessments.find((s) => s.id === matrixScheduleId);
          if (!sch) return null;
          const asm = db.assessments.find((a) => a.id === sch.assessment_id);
          const ag = db.assessment_groups.find((g) => g.id === asm?.assessment_group_id);
          const canSeeAssessorNames = canUserViewAssessorNames(
            currentUser,
            asm?.assessment_group_id,
            db
          );

          const allScheduleAssignments = db.assessment_assignments.filter(
            (a) => a.scheduled_assessment_id === sch.id
          );

          // Collect target employees scoped to currentUser's visible stores
          const targetMap = new Map<string, AssessmentAssignment[]>();
          for (const asg of allScheduleAssignments) {
            const emp = db.employees.find((e) => e.nip === asg.target_employee_nip);
            const storeId = emp?.store_id || sch.target_store_id || '';
            if (visibleStoreIds && storeId && !visibleStoreIds.includes(storeId)) {
              continue;
            }
            const list = targetMap.get(asg.target_employee_nip) || [];
            list.push(asg);
            targetMap.set(asg.target_employee_nip, list);
          }

          // Group by store_id
          const storeBuckets = new Map<
            string,
            {
              targetNip: string;
              employee: (typeof db.employees)[number] | undefined;
              positionCode: string;
              assignments: AssessmentAssignment[];
            }[]
          >();

          for (const [targetNip, rawList] of targetMap.entries()) {
            const emp = db.employees.find((e) => e.nip === targetNip);
            const frozenPosId =
              rawList.find((a) => a.target_position_id_snapshot)
                ?.target_position_id_snapshot ||
              sch.target_position_id ||
              emp?.position_id;
            const pos = db.positions.find((p) => p.id === frozenPosId);
            const positionCode =
              (pos?.code || '').trim() ||
              (pos?.name || '').trim().slice(0, 4).toUpperCase() ||
              '-';
            const sortedAssignments = [...rawList].sort((a, b) =>
              a.id.localeCompare(b.id)
            );

            // Apply status filter at row level when filtering Selesai/Belum
            if (
              matrixStatusFilter === 'completed' &&
              !sortedAssignments.some((a) => a.status === 'completed')
            ) {
              continue;
            }
            if (
              matrixStatusFilter === 'pending' &&
              !sortedAssignments.some((a) => a.status !== 'completed')
            ) {
              continue;
            }

            const storeKey = emp?.store_id || sch.target_store_id || 'UNASSIGNED';
            if (matrixStoreFilter !== 'ALL' && storeKey !== matrixStoreFilter) {
              continue;
            }
            const matrixSearchLower = matrixSearch.trim().toLowerCase();
            if (matrixSearchLower) {
              const targetMatch = [
                emp?.name || '',
                emp?.nickname || '',
                targetNip,
                positionCode,
              ].some((val) => val.toLowerCase().includes(matrixSearchLower));
              const assessorMatch =
                canSeeAssessorNames &&
                sortedAssignments.some((a) => {
                  const assessor = db.employees.find((e) => e.nip === a.assessor_nip);
                  return [
                    assessor?.name || '',
                    assessor?.nickname || '',
                    a.assessor_nip,
                  ].some((val) => val.toLowerCase().includes(matrixSearchLower));
                });
              if (!targetMatch && !assessorMatch) {
                continue;
              }
            }
            const bucket = storeBuckets.get(storeKey) || [];
            bucket.push({
              targetNip,
              employee: emp,
              positionCode,
              assignments: sortedAssignments,
            });
            storeBuckets.set(storeKey, bucket);
          }

          // Collect all distinct store IDs present in this schedule (before store filter) for the dropdown
          const availableStoreIds = Array.from(
            new Set(
              Array.from(targetMap.keys()).map((nip) => {
                const emp = db.employees.find((e) => e.nip === nip);
                return emp?.store_id || sch.target_store_id || 'UNASSIGNED';
              })
            )
          );

          const maxAssessorCols = Math.max(
            asm?.assessor_quota || 1,
            ...Array.from(targetMap.values()).map((arr) => arr.length),
            1
          );
          const slotColumns = Array.from({ length: maxAssessorCols }, (_, i) => i);

          const scopedAssignmentsAll = Array.from(targetMap.values()).flat();
          const totalDone = scopedAssignmentsAll.filter(
            (a) => a.status === 'completed'
          ).length;

          return (
            <div className="space-y-4">
              {!canSeeAssessorNames && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <EyeOff className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <p>
                    Identitas penilai pada kelompok <strong>{ag?.name || '-'}</strong> disamarkan sebagai{' '}
                    <strong>Penilai 1, Penilai 2 (Anonim)</strong> sesuai pengaturan Hak Akses Penilai. Anda tetap dapat melihat progres dan isi penilaian tiap penilai.
                  </p>
                </div>
              )}

              {/* Filter & Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={matrixSearch}
                      onChange={(e) => setMatrixSearch(e.target.value)}
                      placeholder={
                        canSeeAssessorNames
                          ? 'Cari karyawan atau penilai...'
                          : 'Cari karyawan atau NIP...'
                      }
                      aria-label="Cari karyawan dalam matriks penilai"
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                    />
                  </div>

                  <select
                    value={matrixStoreFilter}
                    onChange={(e) => setMatrixStoreFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="ALL">Semua Toko ({availableStoreIds.length})</option>
                    {availableStoreIds.map((stId) => {
                      const st = db.stores.find((s) => s.id === stId);
                      return (
                        <option key={stId} value={stId}>
                          {st ? formatStoreLabel(st) : 'Penempatan Umum'}
                        </option>
                      );
                    })}
                  </select>

                  <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 text-xs">
                    {(
                      [
                        { id: 'ALL', label: 'Semua' },
                        { id: 'completed', label: 'Sudah Menilai' },
                        { id: 'pending', label: 'Belum Menilai' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMatrixStatusFilter(opt.id)}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          matrixStatusFilter === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs text-slate-600 font-mono tabular-nums">
                  <span>{targetMap.size} Karyawan</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-900">
                    {totalDone}/{scopedAssignmentsAll.length} Selesai
                  </span>
                  {canSeeAssessorNames && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-sans text-emerald-700 font-medium">
                        <Eye className="h-3.5 w-3.5" />
                        Identitas Terbuka
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 px-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" />
                  </span>
                  Sudah Menilai (klik sel untuk lihat detail jawaban &amp; nilai)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-amber-200 bg-amber-50 text-amber-700">
                    <Clock className="h-3 w-3" />
                  </span>
                  Belum Menilai
                </span>
              </div>

              {storeBuckets.size === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-xs text-slate-500">
                  Tidak ada data penugasan penilai yang sesuai filter saat ini.
                </div>
              ) : (
                <div className="space-y-4">
                  {Array.from(storeBuckets.entries()).map(([storeId, rows]) => {
                    const st = db.stores.find((s) => s.id === storeId);
                    const sortedRows = [...rows].sort((a, b) =>
                      (a.employee?.name || a.targetNip).localeCompare(
                        b.employee?.name || b.targetNip
                      )
                    );
                    const storeAssignments = sortedRows.flatMap((r) => r.assignments);
                    const storeDone = storeAssignments.filter(
                      (a) => a.status === 'completed'
                    ).length;

                    return (
                      <div
                        key={storeId}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                          <h3 className="text-xs font-bold text-slate-900">
                            {st ? formatStoreLabel(st) : 'Penempatan Umum'}
                          </h3>
                          <div className="flex items-center gap-2 text-[11px] text-slate-600 font-mono tabular-nums">
                            <span>{sortedRows.length} karyawan</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-slate-800">
                              {storeDone}/{storeAssignments.length} selesai
                            </span>
                          </div>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                            <thead className="border-b border-slate-200 bg-slate-50/60 text-slate-600">
                              <tr>
                                <th className="min-w-[190px] bg-slate-50 px-3.5 py-2.5 font-semibold whitespace-nowrap border-r border-slate-200">
                                  Nama Karyawan
                                </th>
                                <th className="min-w-[80px] px-3 py-2.5 font-semibold text-center whitespace-nowrap border-r border-slate-200">
                                  Aktual
                                </th>
                                {slotColumns.map((colIdx) => (
                                  <th
                                    key={colIdx}
                                    className="px-3 py-2.5 font-semibold text-center whitespace-nowrap min-w-[125px]"
                                  >
                                    P{colIdx + 1}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {sortedRows.map((row) => {
                                const displayEmpName = row.employee?.nickname?.trim()
                                  ? `${row.employee.name} (${row.employee.nickname.trim()})`
                                  : row.employee?.name || row.targetNip;

                                return (
                                  <tr key={row.targetNip} className="hover:bg-slate-50/50">
                                    <td className="bg-white px-3.5 py-2.5 border-r border-slate-200 min-w-[190px]">
                                      <p className="font-semibold text-slate-900 leading-snug">
                                        {displayEmpName}
                                      </p>
                                      <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                                        NIP {row.targetNip}
                                      </p>
                                    </td>
                                    <td className="px-3 py-2.5 text-center border-r border-slate-200 bg-slate-50/40">
                                      <span className="font-mono text-[11px] font-semibold text-slate-700">
                                        {row.positionCode}
                                      </span>
                                    </td>
                                    {slotColumns.map((colIdx) => {
                                      const asg = row.assignments[colIdx];
                                      if (!asg) {
                                        return (
                                          <td
                                            key={colIdx}
                                            className="px-2.5 py-2 text-center text-slate-300"
                                          >
                                            —
                                          </td>
                                        );
                                      }
                                      const assessor = db.employees.find(
                                        (e) => e.nip === asg.assessor_nip
                                      );
                                      const assessorLabel = canSeeAssessorNames
                                        ? assessor?.nickname?.trim() ||
                                          assessor?.name ||
                                          asg.assessor_nip
                                        : `Penilai ${colIdx + 1}`;
                                      const isDone = asg.status === 'completed';
                                      const evalScore = isDone
                                        ? scoreAssignment(asg, db).score
                                        : null;
                                      const isDimmed =
                                        (matrixStatusFilter === 'completed' && !isDone) ||
                                        (matrixStatusFilter === 'pending' && isDone);

                                      return (
                                        <td key={asg.id} className="p-1.5 align-middle">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setSelectedMatrixAssignment({
                                                assignmentId: asg.id,
                                                slotNumber: colIdx + 1,
                                              })
                                            }
                                            className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                                              isDone
                                                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                                : 'border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100'
                                            } ${isDimmed ? 'opacity-35' : ''}`}
                                          >
                                            <div className="flex items-center justify-between gap-1.5">
                                              <span className="truncate text-[11px] font-semibold">
                                                {assessorLabel}
                                              </span>
                                              {isDone ? (
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                              ) : (
                                                <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                              )}
                                            </div>
                                            <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono tabular-nums">
                                              <span
                                                className={
                                                  isDone ? 'text-emerald-700' : 'text-amber-700'
                                                }
                                              >
                                                {isDone ? 'Selesai' : 'Belum'}
                                              </span>
                                              {isDone && evalScore !== null && (
                                                <span className="font-bold text-emerald-800">
                                                  {evalScore}
                                                </span>
                                              )}
                                            </div>
                                          </button>
                                        </td>
                                      );
                                    })}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Popup: Detail Jawaban & Skor dari Sel Penilai yang Diklik */}
      <Modal
        open={Boolean(selectedMatrixAssignment)}
        onClose={() => setSelectedMatrixAssignment(null)}
        title="Detail Penilaian Penilai"
        subtitle={(() => {
          if (!selectedMatrixAssignment) return '';
          const asg = db.assessment_assignments.find(
            (a) => a.id === selectedMatrixAssignment.assignmentId
          );
          if (!asg) return '';
          const targetEmp = db.employees.find(
            (e) => e.nip === asg.target_employee_nip
          );
          const frozenPosId =
            asg.target_position_id_snapshot || targetEmp?.position_id;
          const pos = db.positions.find((p) => p.id === frozenPosId);
          return `Dinilai: ${targetEmp?.name || asg.target_employee_nip}${pos ? ` · ${formatPositionLabel(pos)}` : ''}`;
        })()}
        maxWidthClass="max-w-2xl"
      >
        {(() => {
          if (!selectedMatrixAssignment) return null;
          const asg = db.assessment_assignments.find(
            (a) => a.id === selectedMatrixAssignment.assignmentId
          );
          if (!asg) return null;
          const asm = db.assessments.find((a) => a.id === asg.assessment_id);
          const assessor = db.employees.find((e) => e.nip === asg.assessor_nip);
          const assessorPos = db.positions.find((p) => p.id === assessor?.position_id);
          const canSeeAssessorNames = canUserViewAssessorNames(
            currentUser,
            asm?.assessment_group_id,
            db
          );
          const scoreResult = scoreAssignment(asg, db);
          const allScheduleAssignments = db.assessment_assignments.filter(
            (a) => a.scheduled_assessment_id === asg.scheduled_assessment_id
          );
          const swapEligibility = getSwapEligibility(asg, allScheduleAssignments);

          const questionIds = Array.from(
            new Set([
              ...asg.assigned_question_ids,
              ...asg.answers.map((ans) => ans.question_id),
            ])
          );

          return (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div>
                  <p className="text-slate-500">Penilai (P{selectedMatrixAssignment.slotNumber})</p>
                  <p className="mt-0.5 font-semibold text-slate-900">
                    {canSeeAssessorNames
                      ? assessor?.name || asg.assessor_nip
                      : `Penilai ${selectedMatrixAssignment.slotNumber} (Anonim)`}
                  </p>
                  {canSeeAssessorNames && (
                    <p className="font-mono text-[11px] text-slate-500">
                      NIP {asg.assessor_nip}
                      {assessorPos ? ` · ${formatPositionLabel(assessorPos)}` : ''}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-slate-500">Status Pengisian</p>
                  <p
                    className={`mt-0.5 font-semibold ${
                      asg.status === 'completed' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {asg.status === 'completed' ? 'Sudah Menilai' : 'Belum Menilai'}
                  </p>
                  {asg.submitted_at && (
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {new Date(asg.submitted_at).toLocaleString('id-ID')}
                    </p>
                  )}
                </div>
                <div className="sm:text-right">
                  <p className="text-slate-500">Skor Penilai Ini</p>
                  <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
                    {scoreResult.score !== null ? scoreResult.score : '—'}
                  </p>
                  {scoreResult.pendingEssayCount > 0 && (
                    <p className="text-[11px] text-amber-700">
                      {scoreResult.pendingEssayCount} essay belum dinilai
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-800">
                  Daftar Pertanyaan &amp; Jawaban ({questionIds.length} butir)
                </h4>
                {questionIds.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-4 text-xs text-slate-500">
                    Belum ada butir pertanyaan yang ditugaskan.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {questionIds.map((qId, qIdx) => {
                      const q = db.questions.find((qq) => qq.id === qId);
                      const ans = asg.answers.find((a) => a.question_id === qId);
                      const opt = ans?.selected_option_id
                        ? db.answer_options.find((o) => o.id === ans.selected_option_id)
                        : null;
                      const customOpt =
                        q?.answer_source === 'custom' && ans?.custom_option_id
                          ? (q.custom_options || []).find(
                              (o) => o.id === ans.custom_option_id
                            )
                          : null;

                      return (
                        <div key={qId} className="p-3.5 text-xs space-y-1.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-1.5 font-semibold text-slate-900 min-w-0">
                              <span className="font-mono shrink-0">{qIdx + 1}.</span>
                              <div className="min-w-0 space-y-0.5">
                                <RichTextContent html={q?.title || qId} />
                                {q?.description && (
                                  <RichTextContent
                                    html={q.description}
                                    className="font-normal text-[11px] text-slate-500"
                                  />
                                )}
                              </div>
                            </div>
                            <span className="shrink-0 text-[11px] text-slate-500">
                              {q?.type || 'Pertanyaan'}
                            </span>
                          </div>

                          {!ans ? (
                            <p className="text-slate-400 italic">Belum diisi oleh penilai.</p>
                          ) : q?.type === 'Essay' ? (
                            <div className="space-y-1">
                              <p className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2 text-slate-700">
                                {ans.essay_text || '(Kosong)'}
                              </p>
                              <p className="font-mono text-[11px] text-slate-600 tabular-nums">
                                {ans.is_essay_graded
                                  ? `Skor manual: ${ans.numeric_score}`
                                  : 'Belum diberi skor numerik'}
                              </p>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                              <span className="text-slate-800">
                                {opt?.description ||
                                  customOpt?.label ||
                                  ans.selected_option_label ||
                                  ans.selected_option_id ||
                                  ans.custom_option_id ||
                                  'Terisi'}
                              </span>
                              <span className="font-mono font-bold tabular-nums text-slate-900 shrink-0">
                                Skor: {ans.numeric_score ?? opt?.score ?? customOpt?.score ?? '—'}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div>
                  {swapEligibility.allowed ? (
                    <button
                      type="button"
                      onClick={() => openSwapModal(asg)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Ganti Penilai
                    </button>
                  ) : (
                    swapEligibility.reason && (
                      <p className="text-[11px] text-slate-400">{swapEligibility.reason}</p>
                    )
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMatrixAssignment(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modal: Ganti Penilai pada Tugas Terjadwal */}
      <Modal
        open={Boolean(swapAssignmentId)}
        onClose={() => setSwapAssignmentId(null)}
        title="Ganti Penilai"
        subtitle="Pilih karyawan aktif sebagai penilai pengganti. Aktivitas ini dicatat otomatis di Riwayat Perubahan."
        maxWidthClass="max-w-lg"
      >
        {(() => {
          if (!swapAssignmentId) return null;
          const targetAsg = db.assessment_assignments.find(
            (a) => a.id === swapAssignmentId
          );
          if (!targetAsg) return null;
          const targetEmp = db.employees.find(
            (e) => e.nip === targetAsg.target_employee_nip
          );
          const oldAssessor = db.employees.find(
            (e) => e.nip === targetAsg.assessor_nip
          );
          const siblingAssessorNips = db.assessment_assignments
            .filter(
              (a) =>
                a.scheduled_assessment_id === targetAsg.scheduled_assessment_id &&
                a.target_employee_nip === targetAsg.target_employee_nip &&
                a.id !== targetAsg.id
            )
            .map((a) => a.assessor_nip);

          const candidates = db.employees
            .filter((e) => {
              if (!e.is_active) return false;
              if (e.nip === targetAsg.target_employee_nip) return false;
              if (e.nip === targetAsg.assessor_nip) return false;
              if (siblingAssessorNips.includes(e.nip)) return false;
              const q = swapSearch.trim().toLowerCase();
              if (!q) return true;
              const st = db.stores.find((s) => s.id === e.store_id);
              const pos = db.positions.find((p) => p.id === e.position_id);
              return (
                e.name.toLowerCase().includes(q) ||
                (e.nickname || '').toLowerCase().includes(q) ||
                e.nip.toLowerCase().includes(q) ||
                (st ? formatStoreLabel(st).toLowerCase().includes(q) : false) ||
                (pos ? formatPositionLabel(pos).toLowerCase().includes(q) : false)
              );
            })
            .sort((a, b) => {
              const aSameStore = a.store_id === targetEmp?.store_id ? 0 : 1;
              const bSameStore = b.store_id === targetEmp?.store_id ? 0 : 1;
              if (aSameStore !== bSameStore) return aSameStore - bSameStore;
              return a.name.localeCompare(b.name);
            });

          return (
            <form onSubmit={handleConfirmSwapAssessor} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p>
                  Karyawan Dinilai:{' '}
                  <strong className="text-slate-900">
                    {targetEmp?.name || targetAsg.target_employee_nip}
                  </strong>
                </p>
                <p>
                  Penilai Saat Ini:{' '}
                  <strong className="text-slate-900">
                    {oldAssessor?.name || targetAsg.assessor_nip} (NIP {targetAsg.assessor_nip})
                  </strong>
                </p>
              </div>

              {targetAsg.status === 'completed' && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Penugasan ini sudah berstatus <strong>Selesai</strong>. Mengganti penilai (hak khusus SuperAdmin) akan mengatur ulang status penugasan ini menjadi <strong>Pending</strong> dan menghapus jawaban penilai sebelumnya agar penilai baru dapat mengisi ulang.
                </div>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={swapSearch}
                  onChange={(e) => setSwapSearch(e.target.value)}
                  placeholder="Cari nama, panggilan, NIP, toko, atau posisi pengganti..."
                  className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-2 text-xs text-slate-800 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {candidates.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-400">
                    Tidak ada penilai pengganti aktif yang memenuhi kriteria.
                  </p>
                ) : (
                  candidates.map((cand) => {
                    const st = db.stores.find((s) => s.id === cand.store_id);
                    const pos = db.positions.find((p) => p.id === cand.position_id);
                    const selected = swapNewAssessorNip === cand.nip;
                    return (
                      <label
                        key={cand.nip}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                          selected ? 'bg-orange-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="radio"
                            name="swap_new_assessor"
                            checked={selected}
                            onChange={() => setSwapNewAssessorNip(cand.nip)}
                            className="accent-orange-600 h-4 w-4 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {cand.name}
                              {cand.nickname?.trim() ? ` (${cand.nickname.trim()})` : ''}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 truncate">
                              NIP {cand.nip} · {pos ? formatPositionLabel(pos) : cand.position_id} ·{' '}
                              {st ? formatStoreLabel(st) : cand.store_id}
                            </p>
                          </div>
                        </div>
                        {cand.store_id === targetEmp?.store_id && (
                          <span className="shrink-0 text-[10px] font-semibold text-emerald-700">
                            Satu Toko
                          </span>
                        )}
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSwapAssignmentId(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!swapNewAssessorNip}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
                >
                  Simpan Penggantian Penilai
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteScheduleTarget)}
        onClose={() => setDeleteScheduleTarget(null)}
        onConfirm={handleConfirmDeleteSchedule}
        title="Hapus Jadwal Penilaian?"
        itemName={
          deleteScheduleTarget
            ? `${
                db.assessments.find((a) => a.id === deleteScheduleTarget.assessment_id)
                  ?.name || deleteScheduleTarget.assessment_id
              } · ${deleteScheduleTarget.period_label}`
            : undefined
        }
        description="Jadwal penilaian beserta seluruh tugas penilai dan catatan presensi yang terhubung akan dipindahkan ke Data Terhapus (Riwayat Perubahan) dan dapat dipulihkan oleh SuperAdmin."
      />
    </div>
  );
};
