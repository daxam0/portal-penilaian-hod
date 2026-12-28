import type { EssaySubAnswer, EssaySubQuestion, Question } from '../types';

export function isCaseStudyEssay(q?: Question): boolean {
  return Boolean(
    q &&
      q.type === 'Essay' &&
      q.essay_mode === 'case_study' &&
      Array.isArray(q.essay_sub_questions) &&
      q.essay_sub_questions.length > 0
  );
}

/**
 * Compute aggregate plain-text summary for Essay Custom (Case Study) answers
 * so legacy views, audit logs, and Excel exports remain readable.
 */
export function formatCaseStudySummaryText(
  subQuestions: EssaySubQuestion[],
  subAnswers: EssaySubAnswer[]
): string {
  const byId = new Map(subAnswers.map((a) => [a.sub_question_id, a]));
  return subQuestions
    .map((sq, idx) => {
      const text = (byId.get(sq.id)?.text || '').trim() || '(Kosong)';
      return `${idx + 1}. ${sq.prompt}\nJawaban: ${text}`;
    })
    .join('\n\n');
}

/**
 * Compute rounded average score (0-100) across sub-questions only once ALL
 * sub-questions have valid graded numeric scores.
 */
export function computeCaseStudyAverageScore(
  subQuestions: EssaySubQuestion[],
  subAnswers: EssaySubAnswer[]
): { average: number | undefined; gradedCount: number; totalCount: number; allGraded: boolean } {
  const totalCount = subQuestions.length;
  if (totalCount === 0) {
    return { average: undefined, gradedCount: 0, totalCount: 0, allGraded: false };
  }
  const byId = new Map(subAnswers.map((a) => [a.sub_question_id, a]));
  let sum = 0;
  let gradedCount = 0;
  for (const sq of subQuestions) {
    const ans = byId.get(sq.id);
    if (
      ans &&
      ans.is_graded &&
      typeof ans.numeric_score === 'number' &&
      Number.isFinite(ans.numeric_score)
    ) {
      sum += ans.numeric_score;
      gradedCount += 1;
    }
  }
  const allGraded = gradedCount === totalCount;
  const average =
    gradedCount > 0 ? Math.round((sum / gradedCount) * 100) / 100 : undefined;
  return { average, gradedCount, totalCount, allGraded };
}

/**
 * Parse sub-question prompts from Excel import cell separated by `||` or newlines.
 * Strips leading numbering prefixes like "1. " or "2) ".
 */
export function parseEssaySubQuestionsText(raw: string): string[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];
  const parts = trimmed.includes('||')
    ? trimmed.split('||')
    : trimmed.split(/\r?\n+/);
  return parts
    .map((p) => p.trim().replace(/^\d+[\.\)]\s*/, '').trim())
    .filter(Boolean);
}
