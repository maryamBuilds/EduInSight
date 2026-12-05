import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import {
  countPriorities,
  countSentiments,
  feedbackByTeacher,
  weeklySentimentTrend,
} from '@/lib/analytics'
import {
  PriorityBreakdownCard,
  SentimentBreakdownCard,
  SentimentTrendCard,
  TeacherFeedbackCard,
} from './AnalyticsCharts'

interface FeedbackLike {
  id: string
  course_section_id: string | null
  submitted_at: string
  is_sensitive?: boolean
}

interface ClusterLike {
  priority_level?: string | null
}

/** Joins sentiment (from analyses) to submission dates (from feedback). */
function datedSentiments(
  feedbacks: readonly FeedbackLike[],
  sentimentByFeedback: ReadonlyMap<string, string | null | undefined>,
) {
  return feedbacks
    .filter((feedback) => !feedback.is_sensitive)
    .map((feedback) => ({ sentiment: sentimentByFeedback.get(feedback.id), date: feedback.submitted_at }))
}

// Admin ------------------------------------------------------------------------

/**
 * Institution-wide analysis charts for administrators: sentiment breakdown,
 * sentiment over time, issues by priority and feedback by teacher.
 *
 * Every query runs under the admin's own RLS, which already excludes
 * restricted feedback (including every concern about a teacher); the
 * aggregation also drops is_sensitive rows as a second guard.
 */
export function AdminAnalyticsSection({
  feedbacks,
  clusters,
}: {
  feedbacks: readonly FeedbackLike[]
  clusters: readonly ClusterLike[]
}) {
  const [sentimentByFeedback, setSentimentByFeedback] = useState<Map<string, string | null>>(new Map())
  const [assignments, setAssignments] = useState<{ teacher_id: string; course_section_id: string }[]>([])
  const [teachers, setTeachers] = useState<{ id: string; full_name: string }[]>([])
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const [analysisRes, assignmentRes, teacherRes] = await Promise.all([
        supabase.from('feedback_analysis').select('feedback_id, sentiment').eq('status', 'completed'),
        supabase.from('teacher_assignments').select('teacher_id, course_section_id'),
        supabase.from('profiles').select('id, full_name').eq('role', 'teacher'),
      ])
      if (cancelled) return
      if (analysisRes.error || assignmentRes.error || teacherRes.error) setLoadError(true)
      setSentimentByFeedback(new Map(
        ((analysisRes.data ?? []) as { feedback_id: string; sentiment: string | null }[])
          .map((row) => [row.feedback_id, row.sentiment]),
      ))
      setAssignments((assignmentRes.data ?? []) as { teacher_id: string; course_section_id: string }[])
      setTeachers((teacherRes.data ?? []) as { id: string; full_name: string }[])
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const dated = useMemo(() => datedSentiments(feedbacks, sentimentByFeedback), [feedbacks, sentimentByFeedback])
  const sentimentCounts = useMemo(() => countSentiments(dated), [dated])
  const trend = useMemo(() => weeklySentimentTrend(dated, 8), [dated])
  const priorityCounts = useMemo(() => countPriorities(clusters), [clusters])
  const teacherRows = useMemo(
    () => feedbackByTeacher({ feedbacks, assignments, teachers, sentimentByFeedback }),
    [feedbacks, assignments, teachers, sentimentByFeedback],
  )

  return (
    <div className="grid gap-5">
      {loadError && (
        <p role="status" className="rounded-lg bg-soft-amber p-3 text-sm text-[#7A4D0F]">
          Some analysis data could not be loaded, so these charts may be incomplete.
        </p>
      )}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <SentimentBreakdownCard counts={sentimentCounts} />
        <PriorityBreakdownCard counts={priorityCounts} subtitle="Grouped institutional issues by priority" />
      </div>
      <SentimentTrendCard buckets={trend} />
      <TeacherFeedbackCard rows={teacherRows} />
    </div>
  )
}

// Teacher ----------------------------------------------------------------------

/**
 * Analysis charts for a teacher's own sections.  Uses only data the teacher
 * dashboard already loaded through the teacher-safe views.
 */
export function TeacherAnalyticsSection({
  feedbacks,
  analyses,
  clusters,
}: {
  feedbacks: readonly FeedbackLike[]
  analyses: readonly { feedback_id: string; status: string; sentiment: string | null }[]
  clusters: readonly ClusterLike[]
}) {
  const sentimentByFeedback = useMemo(
    () => new Map(analyses.filter((row) => row.status === 'completed').map((row) => [row.feedback_id, row.sentiment])),
    [analyses],
  )
  const dated = useMemo(() => datedSentiments(feedbacks, sentimentByFeedback), [feedbacks, sentimentByFeedback])
  const sentimentCounts = useMemo(() => countSentiments(dated), [dated])
  const trend = useMemo(() => weeklySentimentTrend(dated, 8), [dated])
  const priorityCounts = useMemo(() => countPriorities(clusters), [clusters])

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <SentimentBreakdownCard counts={sentimentCounts} subtitle="Analysed feedback from your sections · AI labels are suggestions for human review" />
        <PriorityBreakdownCard counts={priorityCounts} subtitle="Learning issues in your courses by priority" />
      </div>
      <SentimentTrendCard buckets={trend} />
    </div>
  )
}
