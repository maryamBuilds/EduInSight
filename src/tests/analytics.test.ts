import { describe, expect, it } from 'vitest'
import {
  countPriorities,
  countSentiments,
  feedbackByTeacher,
  sentimentPercents,
  weeklySentimentTrend,
} from '@/lib/analytics'

describe('countSentiments', () => {
  it('counts each sentiment and ignores missing or unknown values', () => {
    const counts = countSentiments([
      { sentiment: 'negative' },
      { sentiment: 'negative' },
      { sentiment: 'positive' },
      { sentiment: 'neutral' },
      { sentiment: null },
      { sentiment: 'angry' },
      {},
    ])
    expect(counts).toEqual({ negative: 2, neutral: 1, positive: 1, total: 4 })
  })
})

describe('sentimentPercents', () => {
  it('always adds up to 100', () => {
    const percents = sentimentPercents({ negative: 1, neutral: 1, positive: 1, total: 3 })
    expect(percents.negative + percents.neutral + percents.positive).toBe(100)
  })

  it('returns zeros when nothing is analysed', () => {
    expect(sentimentPercents({ negative: 0, neutral: 0, positive: 0, total: 0 })).toEqual({
      negative: 0,
      neutral: 0,
      positive: 0,
    })
  })
})

describe('weeklySentimentTrend', () => {
  // Saturday 5 Dec 2026; that week starts Monday 30 Nov.
  const now = new Date('2026-12-05T12:00:00Z')

  it('returns every week, oldest first, including empty ones', () => {
    const buckets = weeklySentimentTrend([], 4, now)
    expect(buckets.map((bucket) => bucket.weekStart)).toEqual([
      '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30',
    ])
    expect(buckets.every((bucket) => bucket.total === 0)).toBe(true)
    expect(buckets[3].label).toBe('30 Nov')
  })

  it('puts each row in the week it was submitted and skips older rows', () => {
    const buckets = weeklySentimentTrend([
      { sentiment: 'negative', date: '2026-11-30T00:00:00Z' }, // Monday, this week
      { sentiment: 'positive', date: '2026-12-06T23:59:00Z' }, // Sunday, this week
      { sentiment: 'neutral', date: '2026-11-29T23:59:00Z' }, // Sunday, previous week
      { sentiment: 'negative', date: '2026-01-01T00:00:00Z' }, // outside the window
      { sentiment: null, date: '2026-12-01T00:00:00Z' },
      { sentiment: 'positive', date: 'not a date' },
    ], 2, now)
    expect(buckets[0]).toMatchObject({ weekStart: '2026-11-23', neutral: 1, total: 1 })
    expect(buckets[1]).toMatchObject({ weekStart: '2026-11-30', negative: 1, positive: 1, total: 2 })
  })
})

describe('countPriorities', () => {
  it('counts issue groups by priority', () => {
    expect(countPriorities([
      { priority_level: 'high' },
      { priority_level: 'high' },
      { priority_level: 'low' },
      { priority_level: null },
    ])).toEqual({ high: 2, medium: 0, low: 1, total: 3 })
  })
})

describe('feedbackByTeacher', () => {
  const now = new Date('2026-12-05T12:00:00Z')
  const teachers = [
    { id: 't1', full_name: 'Ayesha Khan' },
    { id: 't2', full_name: 'Bilal Ahmed' },
    { id: 't3', full_name: 'Unassigned Teacher' },
  ]
  const assignments = [
    { teacher_id: 't1', course_section_id: 's1' },
    { teacher_id: 't1', course_section_id: 's2' },
    { teacher_id: 't2', course_section_id: 's2' },
  ]
  const feedbacks = [
    { id: 'f1', course_section_id: 's1', submitted_at: '2026-12-01T00:00:00Z' },
    { id: 'f2', course_section_id: 's1', submitted_at: '2026-09-01T00:00:00Z' },
    { id: 'f3', course_section_id: 's2', submitted_at: '2026-12-02T00:00:00Z' },
    // A restricted concern about a teacher: must never be counted.
    { id: 'f4', course_section_id: 's1', submitted_at: '2026-12-03T00:00:00Z', is_sensitive: true },
    { id: 'f5', course_section_id: null, submitted_at: '2026-12-03T00:00:00Z' },
  ]
  const sentimentByFeedback = new Map([
    ['f1', 'negative'],
    ['f3', 'positive'],
    ['f4', 'negative'],
  ])

  const rows = feedbackByTeacher({ feedbacks, assignments, teachers, sentimentByFeedback, now })

  it('counts feedback through each teacher’s sections, busiest first', () => {
    expect(rows.map((row) => row.teacherName)).toEqual(['Ayesha Khan', 'Bilal Ahmed'])
    expect(rows[0]).toMatchObject({ sectionCount: 2, total: 3, last30Days: 2, negativePercent: 50 })
    expect(rows[1]).toMatchObject({ sectionCount: 1, total: 1, last30Days: 1, negativePercent: 0 })
  })

  it('never counts restricted feedback such as teacher concerns', () => {
    expect(rows[0].sentiment).toEqual({ negative: 1, neutral: 0, positive: 1, total: 2 })
  })

  it('leaves out teachers with no sections', () => {
    expect(rows.find((row) => row.teacherId === 't3')).toBeUndefined()
  })

  it('reports no negative share when nothing is analysed', () => {
    const [row] = feedbackByTeacher({
      feedbacks: [{ id: 'x', course_section_id: 's1', submitted_at: '2026-12-01T00:00:00Z' }],
      assignments,
      teachers,
      sentimentByFeedback: new Map(),
      now,
    })
    expect(row.negativePercent).toBeNull()
  })
})
