// Deterministic option shuffle & localStorage draft persistence helpers

export interface AssignmentDraftEntry {
  optionId?: string;
  customOptionId?: string;
  selectedOptionLabel?: string;
  essayText?: string;
  manualScore?: number;
  essaySubAnswers?: Record<
    string,
    { text: string; manualScore?: number; graderNote?: string }
  >;
}

export type AssignmentAnswersMap = Record<string, AssignmentDraftEntry>;

export interface AssignmentDraftPayload {
  version: 1;
  assignmentId: string;
  userNip: string;
  savedAt: string; // ISO string
  answers: AssignmentAnswersMap;
}

const DRAFT_KEY_PREFIX = 'portal_penilaian_draft_';

/**
 * 32-bit FNV-1a hash for converting string seeds into numeric PRNG seeds.
 */
function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Mulberry32 deterministic PRNG returning values in [0, 1).
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically shuffles a shallow copy of `items` based on `seed`.
 * Same seed + same input order always produces the exact same output order.
 */
export function deterministicShuffle<T>(items: T[], seed: string): T[] {
  if (items.length <= 1) return [...items];
  const copy = [...items];
  const rand = createSeededRandom(hashSeed(seed));
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function getAssignmentDraftKey(assignmentId: string): string {
  return `${DRAFT_KEY_PREFIX}${assignmentId}`;
}

export function hasMeaningfulDraftAnswers(answers: AssignmentAnswersMap): boolean {
  if (!answers || typeof answers !== 'object') return false;
  for (const entry of Object.values(answers)) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.optionId || entry.customOptionId) return true;
    if (typeof entry.essayText === 'string' && entry.essayText.trim().length > 0) {
      return true;
    }
    if (typeof entry.manualScore === 'number' && Number.isFinite(entry.manualScore)) {
      return true;
    }
    if (entry.essaySubAnswers && typeof entry.essaySubAnswers === 'object') {
      for (const sa of Object.values(entry.essaySubAnswers)) {
        if (!sa || typeof sa !== 'object') continue;
        if (typeof sa.text === 'string' && sa.text.trim().length > 0) return true;
        if (typeof sa.manualScore === 'number' && Number.isFinite(sa.manualScore)) {
          return true;
        }
        if (typeof sa.graderNote === 'string' && sa.graderNote.trim().length > 0) {
          return true;
        }
      }
    }
  }
  return false;
}

function isValidDraftPayload(
  raw: unknown,
  assignmentId: string,
  userNip?: string
): raw is AssignmentDraftPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return false;
  if (obj.assignmentId !== assignmentId) return false;
  if (typeof obj.userNip !== 'string') return false;
  if (userNip && obj.userNip !== userNip) return false;
  if (typeof obj.savedAt !== 'string') return false;
  if (!obj.answers || typeof obj.answers !== 'object') return false;
  return true;
}

export function readAssignmentDraft(
  assignmentId: string,
  userNip?: string
): AssignmentDraftPayload | null {
  try {
    const raw = window.localStorage.getItem(getAssignmentDraftKey(assignmentId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDraftPayload(parsed, assignmentId, userNip)) return null;
    if (!hasMeaningfulDraftAnswers(parsed.answers)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeAssignmentDraft(
  assignmentId: string,
  userNip: string,
  answers: AssignmentAnswersMap
): AssignmentDraftPayload | null {
  try {
    if (!hasMeaningfulDraftAnswers(answers)) {
      window.localStorage.removeItem(getAssignmentDraftKey(assignmentId));
      return null;
    }
    const payload: AssignmentDraftPayload = {
      version: 1,
      assignmentId,
      userNip,
      savedAt: new Date().toISOString(),
      answers,
    };
    window.localStorage.setItem(
      getAssignmentDraftKey(assignmentId),
      JSON.stringify(payload)
    );
    return payload;
  } catch {
    return null;
  }
}

export function clearAssignmentDraft(assignmentId: string): void {
  try {
    window.localStorage.removeItem(getAssignmentDraftKey(assignmentId));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function listActiveDraftIds(
  assignments: Array<{ id: string; status: string }>,
  userNip?: string
): Set<string> {
  const result = new Set<string>();
  for (const asg of assignments) {
    if (asg.status === 'completed') continue;
    if (readAssignmentDraft(asg.id, userNip)) {
      result.add(asg.id);
    }
  }
  return result;
}

export function formatDraftTimeLabel(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}
