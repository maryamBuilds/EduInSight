// Pure aggregation helpers for the analysis charts and tables.  No Supabase
// calls here, so every number shown on a chart is unit-tested.

import type { PriorityLevel, Sentiment } from './types'

export const SENTIMENT_ORDER: readonly Sentiment[] = ['negative', 'neutral', 'positive']
export const PRIORITY_ORDER: readonly PriorityLevel[] = ['high', 'medium', 'low']

/**
 * Diverging sentiment colours: warm for negative, a gray midpoint for
 * neutral and the brand teal for positive.  The poles were checked with the
 * dataviz palette validator; the gray midpoint is below 3:1 contrast by
 * design, so every chart also shows direct labels and a table.
 */
export const SENTIMENT_COLOURS: Record<Sentiment, string> = {
  negative: '#C4553A',
  neutral: '#B8C2C6',
  positive: '#2A9D8F',
}

/** Ordinal navy ramp (one hue, light to dark) for low → high priority. */
export const PRIORITY_CHART_COLOURS: Record<PriorityLevel, string> = {
  high: '#12344D',
  medium: '#3E7CA6',
  low: '#8DB8D6',
}

export type SentimentCounts = Record<Sentiment, number> & { total: number }

export function emptySentimentCounts(): SentimentCounts {
  return { negative: 0, neutral: 0, positive: 0, total: 0 }
}

function isSentiment(value: unknown): value is Sentiment {
  return value === 'negative' || value === 'neutral' || value === 'positive'
}

/** Counts rows by sentiment; rows without a sentiment are ignored. */
export function countSentiments(rows: readonly { sentiment?: string | null }[]): SentimentCounts {
  const counts = emptySentimentCounts()
  for (const row of rows) {
    if (!isSentiment(row.sentiment)) continue
    counts[row.sentiment] += 1
    counts.total += 1
  }
  return counts
}

/** Whole-number percentages that always add up to 100 (largest remainder). */
export function sentimentPercents(counts: SentimentCounts): Record<Sentiment, number> {
  if (counts.total === 0) return { negative: 0, neutral: 0, positive: 0 }
  const raw = SENTIMENT_ORDER.map((key) => (counts[key] / counts.total) * 100)
  const floors = raw.map(Math.floor)
  let remaining = 100 - floors.reduce((sum, value) => sum + value, 0)
  const order = raw
    .map((value, index) => ({ index, remainder: value - floors[index] }))
    .sort((a, b) => b.remainder - a.remainder)
  for (const { index } of order) {
    if (remaining <= 0) break
    floors[index] += 1
    remaining -= 1
  }
  return { negative: floors[0], neutral: floors[1], positive: floors[2] }
}

export interface WeeklySentimentBucket extends SentimentCounts {
  /** ISO date (YYYY-MM-DD) of the Monday that starts the week, UTC. */
  weekStart: string
  /** Short label such as "1 Dec". */
  label: string
}

function startOfUtcWeek(date: Date): Date {
  const day = date.getUTCDay() // 0 = Sunday
  const offset = (day + 6) % 7 // days since Monday
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - offset))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * Sentiment per week for the last `weeks` weeks (oldest first), including
 * empty weeks so the time axis has no gaps.  Rows are dated by when the
 * feedback was submitted.
 */
export function weeklySentimentTrend(
  rows: readonly { sentiment?: string | null; date?: string | null }[],
  weeks = 8,
  now: Date = new Date(),
): WeeklySentimentBucket[] {
  const thisWeek = startOfUtcWeek(now)
  const buckets: WeeklySentimentBucket[] = []
  for (let index = weeks - 1; index >= 0; index -= 1) {
    const start = new Date(thisWeek.getTime() - index * 7 * 86_400_000)
    buckets.push({
      ...emptySentimentCounts(),
      weekStart: start.toISOString().slice(0, 10),
      label: `${start.getUTCDate()} ${MONTHS[start.getUTCMonth()]}`,
    })
  }
  const byStart = new Map(buckets.map((bucket) => [bucket.weekStart, bucket]))
  for (const row of rows) {
    if (!isSentiment(row.sentiment) || !row.date) continue
    const time = Date.parse(row.date)
    if (Number.isNaN(time)) continue
    const bucket = byStart.get(startOfUtcWeek(new Date(time)).toISOString().slice(0, 10))
    if (!bucket) continue
    bucket[row.sentiment] += 1
    bucket.total += 1
  }
  return buckets
}

export type PriorityCounts = Record<PriorityLevel, number> & { total: number }

/** Counts issue groups by priority level. */
export function countPriorities(
  clusters: readonly { priority_level?: string | null }[],
): PriorityCounts {
  const counts: PriorityCounts = { high: 0, medium: 0, low: 0, total: 0 }
  for (const cluster of clusters) {
    const level = cluster.priority_level
    if (level !== 'high' && level !== 'medium' && level !== 'low') continue
    counts[level] += 1
    counts.total += 1
  }
  return counts
}

export interface TeacherFeedbackSummary {
  teacherId: string
  teacherName: string
  sectionCount: number
  total: number
  last30Days: number
  sentiment: SentimentCounts
  /** Share of analysed feedback that is negative, 0–100, or null if none analysed. */
  negativePercent: number | null
}

export interface TeacherBreakdownInput {
  feedbacks: readonly {
    id: string
    course_section_id: string | null
    submitted_at: string
    is_sensitive?: boolean
  }[]
  assignments: readonly { teacher_id: string; course_section_id: string }[]
  teachers: readonly { id: string; full_name: string }[]
  /** Sentiment by feedback id, from completed AI analyses. */
  sentimentByFeedback: ReadonlyMap<string, string | null | undefined>
  now?: Date
}

/**
 * Feedback per teacher, through the sections each teacher is assigned to.
 * Feedback in a section taught by two teachers counts for both.  Restricted
 * feedback (is_sensitive, which includes every concern about a teacher) is
 * always left out, so the counts can never hint at who raised a concern.
 * Sorted by total feedback, busiest first.
 */
export function feedbackByTeacher(input: TeacherBreakdownInput): TeacherFeedbackSummary[] {
  const now = input.now ?? new Date()
  const cutoff = now.getTime() - 30 * 86_400_000
  const sectionsByTeacher = new Map<string, Set<string>>()
  for (const assignment of input.assignments) {
    const sections = sectionsByTeacher.get(assignment.teacher_id) ?? new Set<string>()
    sections.add(assignment.course_section_id)
    sectionsByTeacher.set(assignment.teacher_id, sections)
  }

  const feedbackBySection = new Map<string, TeacherBreakdownInput['feedbacks'][number][]>()
  for (const feedback of input.feedbacks) {
    if (feedback.is_sensitive || !feedback.course_section_id) continue
    const list = feedbackBySection.get(feedback.course_section_id) ?? []
    list.push(feedback)
    feedbackBySection.set(feedback.course_section_id, list)
  }

  return input.teachers
    .filter((teacher) => sectionsByTeacher.has(teacher.id))
    .map((teacher) => {
      const sections = sectionsByTeacher.get(teacher.id) ?? new Set<string>()
      const sentiment = emptySentimentCounts()
      let total = 0
      let last30Days = 0
      for (const sectionId of sections) {
        for (const feedback of feedbackBySection.get(sectionId) ?? []) {
          total += 1
          if (Date.parse(feedback.submitted_at) >= cutoff) last30Days += 1
          const value = input.sentimentByFeedback.get(feedback.id)
          if (isSentiment(value)) {
            sentiment[value] += 1
            sentiment.total += 1
          }
        }
      }
      return {
        teacherId: teacher.id,
        teacherName: teacher.full_name,
        sectionCount: sections.size,
        total,
        last30Days,
        sentiment,
        negativePercent: sentiment.total > 0 ? Math.round((sentiment.negative / sentiment.total) * 100) : null,
      }
    })
    .sort((a, b) => b.total - a.total || a.teacherName.localeCompare(b.teacherName))
}
