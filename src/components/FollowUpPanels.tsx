import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardList,
  GitCompareArrows,
  UserCheck,
  Clock,
} from 'lucide-react';
import type {
  AppDatabaseState,
  AssessmentAssignment,
  Question,
  ScheduledAssessment,
} from '../types';
import { isCaseStudyEssay } from '../utils/essayHelpers';
import { stripHtmlToPlainText } from '../utils/richText';
import {
  computeAssignmentScoreSummary,
  getLinkedScheduleChain,
  getParentReferenceForSchedule,
} from '../utils/followUpEngine';

function renderAnswerReadOnly(
  asg: AssessmentAssignment,
  q: Question | undefined,
  qId: string,
  index: number
) {
  const ans = (asg.answers || []).find((a) => a.question_id === qId);
  const title = q ? stripHtmlToPlainText(q.title) : `Pertanyaan #${index + 1}`;

  if (!ans) {
    return (
      <div
        key={qId}
        className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-2.5"
      >
        <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
          {index + 1}. {title}
        </p>
        <p className="mt-1 text-[11px] italic text-slate-400 dark:text-slate-500">
          Belum ada jawaban.
        </p>
      </div>
    );
  }

  return (
    <div
      key={qId}
      className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-2.5 space-y-1.5"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
          {index + 1}. {title}
        </p>
        {typeof ans.numeric_score === 'number' &&
          Number.isFinite(ans.numeric_score) && (
            <span className="shrink-0 font-mono text-[11px] font-bold text-orange-700 dark:text-orange-400 tabular-nums">
              {ans.numeric_score}
            </span>
          )}
      </div>

      {q && isCaseStudyEssay(q) && (ans.essay_sub_answers || []).length > 0 ? (
        <div className="space-y-1.5 pl-2 border-l-2 border-orange-200 dark:border-orange-800/70">
          {(q.essay_sub_questions || []).map((sq, sIdx) => {
            const subAns = (ans.essay_sub_answers || []).find(
              (sa) => sa.sub_question_id === sq.id
            );
            return (
              <div key={sq.id} className="text-[11px]">
                <p className="font-medium text-slate-700 dark:text-slate-300">
                  {sIdx + 1}) {sq.prompt}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-600 dark:text-slate-400">
                  {subAns?.text || '-'}
                  {typeof subAns?.numeric_score === 'number' && (
                    <span className="ml-2 font-mono font-semibold text-orange-700 dark:text-orange-400 tabular-nums">
                      (Skor: {subAns.numeric_score})
                    </span>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      ) : q?.type === 'Essay' ? (
        <p className="whitespace-pre-wrap text-[11px] text-slate-600 dark:text-slate-400">
          {ans.essay_text || '-'}
        </p>
      ) : (
        <p className="text-[11px] text-slate-600 dark:text-slate-400">
          {ans.selected_option_label || '-'}
        </p>
      )}
    </div>
  );
}

interface ParentReferencePanelProps {
  db: AppDatabaseState;
  schedule: ScheduledAssessment | undefined;
}

/**
 * Collapsible Stage-1 answer reference panel shown while a reviewer fills out Stage 2.
 */
export const ParentReferencePanel: React.FC<ParentReferencePanelProps> = ({
  db,
  schedule,
}) => {
  const [expanded, setExpanded] = useState(true);
  const refInfo = getParentReferenceForSchedule(db, schedule);

  if (!refInfo || !refInfo.shouldShowAnswers || refInfo.parentAssignments.length === 0) {
    return null;
  }

  const { parentSchedule, parentAssessment, parentAssignments } = refInfo;
  const qMap = new Map(db.questions.map((q) => [q.id, q]));

  return (
    <div className="rounded-xl border border-orange-200 dark:border-orange-800/70 bg-orange-50/40 dark:bg-orange-950/20 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-orange-50/80 dark:hover:bg-orange-950/40 transition-colors cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-2">
          <ClipboardList className="h-4 w-4 shrink-0 text-orange-600 dark:text-orange-400" />
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
              Referensi Hasil Tahap {parentSchedule.follow_up_step ?? 1} ·{' '}
              {parentAssessment.name}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Gunakan jawaban berikut sebagai acuan saat mengisi penilaian lanjutan ini.
            </p>
          </div>
        </div>
        <span className="shrink-0 text-slate-500 dark:text-slate-400">
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-orange-200/80 dark:border-orange-800/60 p-3.5 space-y-3 max-h-80 overflow-y-auto">
          {parentAssignments.map((asg) => {
            const assessor = db.employees.find((e) => e.nip === asg.assessor_nip);
            const scoreSum = computeAssignmentScoreSummary(asg, db.questions);
            return (
              <div key={asg.id} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Diisi oleh: {assessor?.name || asg.assessor_nip}
                    {asg.submitted_at && (
                      <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                        · {new Date(asg.submitted_at).toLocaleDateString('id-ID')}
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-bold text-orange-700 dark:text-orange-400 tabular-nums">
                    {scoreSum.averageScore !== null
                      ? `Skor Rata-rata: ${scoreSum.averageScore}`
                      : scoreSum.hasPendingEssay
                        ? 'Menunggu nilai essay'
                        : 'Selesai'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {asg.assigned_question_ids.map((qId, idx) =>
                    renderAnswerReadOnly(asg, qMap.get(qId), qId, idx)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface LinkedChainComparisonPanelProps {
  db: AppDatabaseState;
  scheduleId: string;
  targetEmployeeNip?: string;
}

/**
 * Side-by-side comparison card for linked assessment chains (Stage 1 vs Stage 2...).
 */
export const LinkedChainComparisonPanel: React.FC<
  LinkedChainComparisonPanelProps
> = ({ db, scheduleId, targetEmployeeNip }) => {
  const chain = getLinkedScheduleChain(db, scheduleId, targetEmployeeNip);
  if (chain.length <= 1) return null;

  const qMap = new Map(db.questions.map((q) => [q.id, q]));

  const stepScores = chain.map((sch) => {
    const asgs = db.assessment_assignments.filter(
      (a) => a.scheduled_assessment_id === sch.id && a.status === 'completed'
    );
    const nums = asgs
      .map((a) => computeAssignmentScoreSummary(a, db.questions).averageScore)
      .filter((v): v is number => v !== null);
    const avg =
      nums.length > 0
        ? Math.round((nums.reduce((s, n) => s + n, 0) / nums.length) * 100) /
          100
        : null;
    return { schedule: sch, completedAsgs: asgs, avg };
  });

  const firstScore = stepScores[0]?.avg;
  const secondScore = stepScores[1]?.avg;
  const gap =
    typeof firstScore === 'number' && typeof secondScore === 'number'
      ? Math.round((secondScore - firstScore) * 100) / 100
      : null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitCompareArrows className="h-4 w-4 text-orange-600 dark:text-orange-400" />
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
            Perbandingan Rangkaian Penilaian ({chain.length} Tahap)
          </p>
        </div>
        {gap !== null && (
          <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
            Selisih Tahap 2 − Tahap 1:{' '}
            <strong
              className={
                gap >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
              }
            >
              {gap > 0 ? `+${gap}` : gap}
            </strong>
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {stepScores.map(({ schedule: sch, completedAsgs, avg }, idx) => {
          const asm = db.assessments.find((a) => a.id === sch.assessment_id);
          const allAsgs = db.assessment_assignments.filter(
            (a) => a.scheduled_assessment_id === sch.id
          );
          const isCurrent = sch.id === scheduleId;

          return (
            <div
              key={sch.id}
              className={`rounded-xl border p-3 space-y-2.5 ${
                isCurrent
                  ? 'border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-900'
                  : 'border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                    Tahap {sch.follow_up_step ?? idx + 1}
                    {sch.follow_up_label ? ` · ${sch.follow_up_label}` : ''}
                    {isCurrent ? ' (Sedang Dibuka)' : ''}
                  </p>
                  <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                    {asm?.name || '-'}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {avg !== null ? avg : '-'}
                </span>
              </div>

              {sch.follow_up_assignment_note && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {sch.follow_up_assignment_note}
                </p>
              )}

              {completedAsgs.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {allAsgs.length === 0
                      ? 'Perlu penetapan penilai oleh Admin.'
                      : 'Menunggu pengisian dari pengoreksi.'}
                  </span>
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                  {completedAsgs.map((asg) => {
                    const reviewer = db.employees.find(
                      (e) => e.nip === asg.assessor_nip
                    );
                    const reviewerPos = db.positions.find(
                      (p) =>
                        p.id ===
                        (asg.assessor_position_id_snapshot ||
                          reviewer?.position_id)
                    );
                    return (
                      <div key={asg.id} className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                          <UserCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {reviewer?.name || asg.assessor_nip}
                          </span>
                          {reviewerPos && (
                            <span>· {reviewerPos.code || reviewerPos.name}</span>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {asg.assigned_question_ids.map((qId, qIdx) =>
                            renderAnswerReadOnly(asg, qMap.get(qId), qId, qIdx)
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
