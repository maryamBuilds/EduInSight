/**
 * Pure helpers for the admin Teachers page (teacher accounts and feedback
 * trends).  Kept free of React and Supabase so they can be unit tested.
 */
import type { TeacherPerformanceRow, TeacherTrend } from './types'
import type { SentimentCounts } from './analytics'

/**
 * Sentiment counts for a teacher, or null below the response threshold.
 * Use with sentimentPercents() for whole-number shares.
 */
export function teacherSentimentCounts(
  row: Pick<TeacherPerformanceRow, 'enough_responses' | 'positive_count' | 'neutral_count' | 'negative_count'>,
): SentimentCounts | null {
  if (!row.enough_responses) return null
  const negative = row.negative_count ?? 0
  const neutral = row.neutral_count ?? 0
  const positive = row.positive_count ?? 0
  const total = negative + neutral + positive
  return total === 0 ? null : { negative, neutral, positive, total }
}

export const TREND_TEXT: Record<TeacherTrend, string> = {
  improving: 'Improving',
  steady: 'Steady',
  declining: 'Needs support',
}

/** Plain-language trend; null when there is not enough recent feedback. */
export function trendText(trend: TeacherTrend | null): string {
  return trend ? TREND_TEXT[trend] : 'Not enough recent feedback for a trend'
}

/** "3 of 5 responses needed" style progress for teachers below the threshold. */
export function responsesNeededText(row: Pick<TeacherPerformanceRow, 'analysed_count' | 'min_responses'>): string {
  const need = Math.max(row.min_responses - row.analysed_count, 0)
  return need === 1
    ? '1 more analysed response needed before trends are shown'
    : `${need} more analysed responses needed before trends are shown`
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Client-side check before inviting.  The database checks again. */
export function validateInvite(input: { email: string; fullName: string; departmentId: string }): string | null {
  const name = input.fullName.trim().replace(/\s+/g, ' ')
  if (name.length < 2 || name.length > 120) return "Enter the teacher's full name."
  if (!EMAIL_PATTERN.test(input.email.trim())) return 'Enter a valid email address.'
  if (!input.departmentId) return 'Choose a department.'
  return null
}

/** Link a teacher opens to create their password. */
export function activationLink(origin: string, email: string): string {
  return `${origin.replace(/\/$/, '')}/activate-teacher?email=${encodeURIComponent(email.trim().toLowerCase())}`
}

/** Turn a Supabase signup error into a message a teacher can act on. */
export function activationErrorMessage(raw: string): string {
  if (/already (been )?registered|already exists/i.test(raw)) {
    return 'An account already exists for this email. Sign in instead, or use "Forgot password".'
  }
  if (/database error|invitation/i.test(raw)) {
    return 'There is no open teacher invitation for this email. Use the exact email your administrator invited, or ask them to invite you.'
  }
  if (/password/i.test(raw)) return raw
  return 'We could not activate your account. Please try again.'
}
