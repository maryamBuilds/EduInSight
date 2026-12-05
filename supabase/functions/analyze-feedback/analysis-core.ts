// Shared, dependency-free analysis logic for the analyze-feedback Edge
// Function.  Pure TypeScript with no Deno APIs, so it runs identically in
// Deno and in Node-based unit tests.

export type AnalysisStatus = 'pending' | 'processing' | 'completed' | 'failed'
export type DetectedLanguage = 'en' | 'ur' | 'roman_ur' | 'mixed'
export type AnalysisSentiment = 'negative' | 'neutral' | 'positive'
export type AnalysisPriority = 'high' | 'medium' | 'low'

/** Safe machine-readable failure reasons; never raw provider output. */
export type AnalysisErrorCode =
  | 'ai_not_configured'
  | 'ai_timeout'
  | 'ai_provider_error'
  | 'ai_invalid_response'
  | 'analysis_storage_error'
  | 'sensitive_requires_human_review'

// Catalogue values mirror src/lib/constants.ts (FEEDBACK_AREAS and
// ADMIN_DEPARTMENTS).  The edge runtime cannot import frontend constants, so
// the lists are duplicated here.  Validation rejects anything outside these
// lists rather than storing unknown or conflicting values.
export const ALLOWED_LANGUAGES = ['en', 'ur', 'roman_ur', 'mixed'] as const
export const ALLOWED_SENTIMENTS = ['negative', 'neutral', 'positive'] as const
export const ALLOWED_PRIORITIES = ['high', 'medium', 'low'] as const
export const ALLOWED_CATEGORIES = [
  'Difficulty understanding a concept',
  'Difficulty applying knowledge',
  'Teaching pace or explanation',
  'Course content or organisation',
  'Learning materials and resources',
  'Assignment instructions',
  'Assessment design or fairness',
  'Grading clarity',
  'Timetable or scheduling',
  'Staff communication or availability',
  'Technical access or system failure',
  'Service availability or delay',
  'Facilities or equipment condition',
  'Accessibility or inclusion',
  'Student wellbeing or support',
  'Positive experience',
  'Suggestion for improvement',
  'Concern about a teacher or staff member',
  'Sensitive or serious concern',
] as const
export const SENSITIVE_CATEGORY = 'Sensitive or serious concern'
/**
 * Concerns about how a teacher or staff member behaves.  They go to
 * administrators only and are never shown to the teacher they are about.
 */
export const TEACHER_CONCERN_CATEGORY = 'Concern about a teacher or staff member'
export const ALLOWED_RESPONSIBLE_AREAS = [
  'IT Department',
  'Examination Office',
  'Academic Department',
  'Student Affairs',
  'Library Management',
  'Facilities Department',
  'Transport Office',
  'Finance Department',
  'University Administration',
] as const

export const MAX_SUMMARY_LENGTH = 800
export const MAX_KEY_TOPICS = 8
export const MAX_TOPIC_LENGTH = 80

// ---------------------------------------------------------------------------
// Authorisation (all inputs are read server-side; nothing trusts the browser)
// ---------------------------------------------------------------------------

export interface AnalysisCaller {
  userId: string
  role: string
  institutionId: string
}

export interface AnalysisFeedbackRef {
  studentId: string
  institutionId: string
  isSensitive: boolean
}

export type AuthorisationDecision = 'denied' | 'sensitive' | 'allowed'

/**
 * Decide whether the caller may request an analysis of this feedback.
 * Owner students and same-institution administrators are authorised; teachers
 * are not (they consume results through their restricted view).  Sensitivity
 * is only revealed to callers who are already authorised, so an
 * unauthorised caller cannot learn that a submission is sensitive.
 */
export function authoriseAnalysis(
  caller: AnalysisCaller,
  feedback: AnalysisFeedbackRef,
): AuthorisationDecision {
  let authorised = false
  if (caller.role === 'student') {
    authorised = feedback.studentId === caller.userId
  } else if (caller.role === 'admin') {
    authorised = feedback.institutionId === caller.institutionId
  }
  if (!authorised) return 'denied'
  if (feedback.isSensitive) return 'sensitive'
  return 'allowed'
}

// ---------------------------------------------------------------------------
// Duplicate, concurrent, stale and attempt-limit protection
// ---------------------------------------------------------------------------

/**
 * A processing row older than this is considered stale — left behind by an
 * interrupted or crashed function — and may be reclaimed by an authorised
 * later request.  Generous relative to the 30 s provider timeout so a
 * genuinely active analysis is never duplicated.
 */
export const PROCESSING_STALE_AFTER_MS = 5 * 60_000

/** Conservative provider-call limit before human review is required. */
export const MAX_ANALYSIS_ATTEMPTS = 3

export interface ExistingAnalysisSnapshot {
  status: AnalysisStatus
  attempts?: number
  /** ISO timestamp of the analysis row's last update, if known. */
  updatedAt?: string
}

export type ProgressionDecision =
  | { action: 'return-existing' }
  | { action: 'proceed' }
  | { action: 'attempt-limit' }

/**
 * A completed analysis is never requested again, and a genuinely active
 * (recent) processing analysis returns safely without another provider
 * call.  A stale processing row from an interrupted function may be
 * reclaimed.  Once the attempt limit is reached, no further provider call
 * is made and the outcome requires human review instead.
 */
export function decideProgression(
  existing: ExistingAnalysisSnapshot | null,
  now: Date = new Date(),
): ProgressionDecision {
  if (!existing) return { action: 'proceed' }
  if (existing.status === 'completed') return { action: 'return-existing' }
  if (existing.status === 'processing') {
    const updatedAtMs =
      existing.updatedAt === undefined ? Number.NaN : Date.parse(existing.updatedAt)
    if (Number.isNaN(updatedAtMs)) return { action: 'return-existing' }
    if (now.getTime() - updatedAtMs < PROCESSING_STALE_AFTER_MS) {
      return { action: 'return-existing' }
    }
    // Stale processing row: fall through to the attempt limit before
    // allowing a reclaim.
  }
  if ((existing.attempts ?? 0) >= MAX_ANALYSIS_ATTEMPTS) {
    return { action: 'attempt-limit' }
  }
  return { action: 'proceed' }
}

// ---------------------------------------------------------------------------
// Sensitive feedback outcome
// ---------------------------------------------------------------------------

export interface SensitiveAnalysisOutcome {
  status: 'failed'
  error_code: 'sensitive_requires_human_review'
  requires_human_review: true
  key_topics: string[]
}

/**
 * Safe outcome for sensitive feedback: never sent to the AI provider, never
 * analysed, always flagged for human review.  Contains no feedback text.
 */
export function sensitiveAnalysisRow(): SensitiveAnalysisOutcome {
  return {
    status: 'failed',
    error_code: 'sensitive_requires_human_review',
    requires_human_review: true,
    key_topics: [],
  }
}

// ---------------------------------------------------------------------------
// Keyword safety net
// ---------------------------------------------------------------------------

// Mirrors private.text_mentions_serious_concern in migration 019 so the
// screen also works where that migration is not applied.  Deliberately
// narrow so ordinary academic complaints still reach teachers.
const SERIOUS_CONCERN_WORDS = new RegExp(
  '\\b(' +
    // English
    'harass\\w*|sexual\\w*|molest\\w*|rape|raped|raping|rapist|grop(e|ed|es|ing)' +
    '|assault\\w*|stalk(s|ed|er|ers|ing)?|blackmail\\w*|threaten(s|ed|ing)?' +
    '|abus(e|ed|es|ing|ive)|bull(y|ied|ies|ying)|ragging|discriminat\\w*' +
    '|brib(e|ed|es|ery|ing)|violen(ce|t)|suicid\\w*|self[- ]?harm\\w*' +
    '|kill(ing)? myself|end my life|hurt(ing)? myself|touched me|inappropriate(ly)? touch\\w*' +
    // Roman Urdu
    '|tang kart[aei]|chh?e[dr]h?(t[aei]|n[aei]|kh?ani|[ -]?chh?aa?r)?|ched ?khani|dhamk\\w*|khud ?kushi|jinsi' +
    '|maar ?pee?t|mar ?pee?t|rishwat|gaali(yan|an)?' +
    ')\\b',
  'i',
)
const SERIOUS_CONCERN_URDU = [
  'ہراس', 'جنسی', 'دھمک', 'خودکشی', 'خود کشی', 'بلیک میل', 'رشوت', 'چھیڑ', 'مار پیٹ', 'تشدد',
]

/**
 * True when the text plainly describes a serious concern (harassment,
 * threats, self-harm, bribery…) in English, Roman Urdu or Urdu, whatever
 * feedback area the student chose.  Runs before any AI call.
 */
export function mentionsSeriousConcern(text: string | null | undefined): boolean {
  const value = text ?? ''
  return SERIOUS_CONCERN_WORDS.test(value) ||
    SERIOUS_CONCERN_URDU.some((term) => value.includes(term))
}

// ---------------------------------------------------------------------------
// Teacher-conduct keyword screen
// ---------------------------------------------------------------------------

// Mirrors private.text_mentions_teacher_conduct in migration 021.  Keep the
// two lists in step.  Strong terms describe a person's conduct on their own;
// weaker terms (absent, comes late, unfair marking, shouting…) count only
// when the text also refers to a teacher, so "the bus comes late" or "the
// exam felt unfair" still reach teachers as ordinary feedback.
const TEACHER_CONDUCT_STRONG = new RegExp(
  '\\b(' +
    // English
    'rude(ly|ness)?|insult\\w*|humiliat\\w*|disrespect\\w*|belittl\\w*' +
    '|mock(s|ed|ing)? (me|us|students?)|makes? fun of|favou?ritism|favou?rite students?' +
    '|retaliat\\w*|revenge|victimi[sz]\\w*|picks? on (me|us)|grudge against' +
    // Roman Urdu
    '|bad ?tameez\\w*|batameez\\w*|be ?izzat\\w*|beizzat\\w*|zaleel|zalil' +
    '|pasandida (students?|bachon|bacho|larkon|larkiyon)|apni pasand ke|apne pasand ke' +
    '|badla le\\w*|intiqam' +
    ')\\b',
  'i',
)
const TEACHER_CONDUCT_STRONG_URDU = [
  'بدتمیز', 'بے عزت', 'بےعزت', 'توہین', 'ذلیل', 'جانبدار', 'طرفداری', 'انتقام', 'بدلہ لے', 'پسندیدہ طلب',
]
const TEACHER_CONDUCT_WEAK = new RegExp(
  '\\b(' +
    // English
    'unfair(ly)? (mark|grad)\\w*|(mark|grad)\\w* unfair(ly)?|biased|partial(ity)?|absent' +
    '|never (comes|shows up|takes (the )?class(es)?)' +
    "|does ?n[o'’]?t (come|show up|take (the )?class(es)?)" +
    '|skips? (the )?(class|classes|lectures?)|cancel\\w* (the )?(class|classes|lectures?)' +
    '|late (to|for) (class|lectures?)|comes? late|shout\\w*|yell\\w*|scold\\w*|angry' +
    '|(cut|cuts|cutting|deduct\\w*) (my |our )?marks' +
    // Roman Urdu
    '|(number|numbers|nambar|marks?) kaat\\w*|ghair ?haa?zir|class (nahi|nahin|nai) (le|aa|parha)\\w*' +
    '|late aa\\w*|chill?a(ta|te|ti|tay|ny|ne)|daa?nt\\w*|gh?ussa|naraz|na ?insafi|be ?insafi' +
    ')\\b',
  'i',
)
const TEACHER_CONDUCT_WEAK_URDU = [
  'نمبر کاٹ', 'غیر حاضر', 'کلاس نہیں', 'ناانصافی', 'نا انصافی', 'بے انصافی', 'ڈانٹ', 'چلات', 'غصہ',
]
const TEACHER_REFERENCE = new RegExp(
  '\\b(' +
    "teachers?|sir|ma['’]?am|mam|madam|miss|professors?|prof|lecturers?|instructors?" +
    '|tutors?|faculty|ustaa?d|ustaa?ni|sahab|sahib' +
    ')\\b',
  'i',
)
const TEACHER_REFERENCE_URDU = ['استاد', 'اُستاد', 'استانی', 'ٹیچر', 'میڈم', 'پروفیسر', 'لیکچرر']

/**
 * True when the text complains about how a teacher or staff member behaves
 * (rudeness, insults, favouritism, unfair marking, retaliation, absence) in
 * English, Roman Urdu or Urdu, whatever feedback area the student chose.
 * Such feedback is restricted to administrators and never shown to the
 * teacher.  Runs before any AI call.
 */
export function mentionsTeacherConductConcern(text: string | null | undefined): boolean {
  const value = text ?? ''
  if (TEACHER_CONDUCT_STRONG.test(value) || TEACHER_CONDUCT_STRONG_URDU.some((term) => value.includes(term))) {
    return true
  }
  const weak = TEACHER_CONDUCT_WEAK.test(value) || TEACHER_CONDUCT_WEAK_URDU.some((term) => value.includes(term))
  if (!weak) return false
  return TEACHER_REFERENCE.test(value) || TEACHER_REFERENCE_URDU.some((term) => value.includes(term))
}

// ---------------------------------------------------------------------------
// Provider response validation and normalisation
// ---------------------------------------------------------------------------

export interface NormalisedAnalysis {
  detectedLanguage: DetectedLanguage
  englishSummary: string
  category: string | null
  sentiment: AnalysisSentiment
  priority: AnalysisPriority
  responsibleArea: string | null
  keyTopics: string[]
  requiresHumanReview: boolean
  confidence: number | null
  /**
   * The text describes a serious or safety concern, whatever feedback area
   * the student chose.  Such feedback is restricted to the admin-only path
   * and never clustered.
   */
  seriousConcern: boolean
  /**
   * The text complains about how a teacher or staff member behaves.  Such
   * feedback goes to administrators only, is never shown to that teacher
   * and is never clustered.
   */
  teacherConductConcern: boolean
}

export type ValidationResult =
  | { ok: true; value: NormalisedAnalysis }
  | { ok: false; error: 'ai_invalid_response' }

/**
 * Validate and normalise a provider JSON object.  Unknown category or
 * responsible-area values are dropped (never stored as conflicting
 * duplicates); everything else outside the allowed enums is rejected so an
 * invalid response can never be marked completed.
 */
export function validateProviderAnalysis(raw: unknown): ValidationResult {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: 'ai_invalid_response' }
  }
  const record = raw as Record<string, unknown>

  const detectedLanguage = record.detected_language
  if (!isOneOf(detectedLanguage, ALLOWED_LANGUAGES)) {
    return { ok: false, error: 'ai_invalid_response' }
  }

  const englishSummary = record.english_summary
  if (typeof englishSummary !== 'string' || englishSummary.trim() === '') {
    return { ok: false, error: 'ai_invalid_response' }
  }

  const sentiment = record.sentiment
  if (!isOneOf(sentiment, ALLOWED_SENTIMENTS)) {
    return { ok: false, error: 'ai_invalid_response' }
  }

  const priority = record.priority
  if (!isOneOf(priority, ALLOWED_PRIORITIES)) {
    return { ok: false, error: 'ai_invalid_response' }
  }

  const rawCategory = record.category
  const category = isOneOf(rawCategory, ALLOWED_CATEGORIES) ? rawCategory : null

  const rawResponsibleArea = record.responsible_area
  const responsibleArea = isOneOf(rawResponsibleArea, ALLOWED_RESPONSIBLE_AREAS)
    ? rawResponsibleArea
    : null

  const seriousConcern =
    record.serious_concern === true || category === SENSITIVE_CATEGORY

  const teacherConductConcern =
    !seriousConcern &&
    (record.teacher_conduct_concern === true || category === TEACHER_CONCERN_CATEGORY)

  let requiresHumanReview =
    typeof record.requires_human_review === 'boolean' ? record.requires_human_review : true
  if (category === null || seriousConcern || teacherConductConcern) requiresHumanReview = true

  return {
    ok: true,
    value: {
      detectedLanguage,
      englishSummary: englishSummary.trim().slice(0, MAX_SUMMARY_LENGTH),
      category,
      sentiment,
      priority,
      responsibleArea,
      keyTopics: normaliseKeyTopics(record.key_topics),
      requiresHumanReview,
      confidence: normaliseConfidence(record.confidence),
      seriousConcern,
      teacherConductConcern,
    },
  }
}

// ---------------------------------------------------------------------------
// Feedback status update (success path only)
// ---------------------------------------------------------------------------

export interface FeedbackStatusUpdate {
  status: 'analysed'
  analysed_at: string
  language_detected: DetectedLanguage
}

/**
 * The only feedback modification the pipeline may ever make: record a
 * successful analysis, and only while the feedback is still 'submitted'.
 * Returns null for every other status, so AI failures and already-processed
 * feedback can never alter the stored submission.
 */
export function buildFeedbackUpdate(
  currentFeedbackStatus: string,
  detectedLanguage: DetectedLanguage,
): FeedbackStatusUpdate | null {
  if (currentFeedbackStatus !== 'submitted') return null
  return {
    status: 'analysed',
    analysed_at: new Date().toISOString(),
    language_detected: detectedLanguage,
  }
}

/**
 * Repair path for a completed analysis whose parent feedback row was never
 * updated (for example a transient update failure): reconcile only while the
 * feedback is still 'submitted', using the stored analysis language.  Never
 * triggers another provider call.
 */
export function buildReconciliationUpdate(
  existing: { status: AnalysisStatus; detected_language: string | null },
  feedbackStatus: string,
): FeedbackStatusUpdate | null {
  if (existing.status !== 'completed') return null
  if (!isOneOf(existing.detected_language, ALLOWED_LANGUAGES)) return null
  return buildFeedbackUpdate(feedbackStatus, existing.detected_language)
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
}

function normaliseKeyTopics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((topic): topic is string => typeof topic === 'string')
    .map((topic) => topic.trim().slice(0, MAX_TOPIC_LENGTH))
    .filter((topic) => topic !== '')
    .slice(0, MAX_KEY_TOPICS)
}

function normaliseConfidence(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  return Math.min(1, Math.max(0, raw))
}
