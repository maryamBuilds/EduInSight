import { useState, useCallback, useRef, useEffect, useMemo, type FormEvent } from 'react'
import {
  FileText,
  AlertTriangle,
  Flag,
  CheckCircle,
  Loader2,
  AlertCircle,
} from 'lucide-react'
import type { TeacherClusterRow, TeacherFeedbackRow, TeacherActionRow, TeacherAnalysisRow, ActionUpdate } from '@/lib/types'
import {
  PRIORITY_LABELS,
  TREND_LABELS,
  TREND_ARROWS,
  TREND_COLOURS,
  SENTIMENT_LABELS,
} from '@/lib/constants'
import {
  LANGUAGE_LABELS,
  analysisStatusLabel,
  loadTeacherAnalyses,
} from '@/lib/aiAnalysis'
import {
  buildClusterMembership,
  clusterSharePercent,
  linkedClusterFeedback,
  type ClusterMembershipRow,
} from '@/lib/clusterEvidence'
import {
  MetricCard,
  Panel,
  PriorityBadge,
  IdentityBadge,
  FilterButtons,
  ProgressBar,
  EvidenceQuote,
  PriorityReasons,
  OverlayDialog,
  Toast,
  ActionTrackingCard,
  TeacherConcernThemes,
  type ActionEditValues,
} from '@/components'
import { TeacherAnalyticsSection } from '@/components/AnalyticsSections'
import { supabase } from '@/lib/supabase'
import { callRpc, callRpcNoArgs, friendlyError } from '@/lib/rpc'
import { countLabel, formatShortDate } from '@/lib/utils'
import { Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'

/** Bottlenecks shown on the teacher overview before "See all". */
const OVERVIEW_BOTTLENECK_LIMIT = 5

// ---------------------------------------------------------------------------
// Filter constants
// ---------------------------------------------------------------------------

type TeacherFilter = 'all' | 'high' | 'medium'
export type TeacherDashboardView = 'overview' | 'insights' | 'feedback' | 'actions' | 'reports'

const VIEW_COPY: Record<TeacherDashboardView, { title: string; description: string }> = {
  overview: {
    title: 'Teaching Overview',
    description: 'A summary of feedback, learning concerns, and action progress.',
  },
  insights: {
    title: 'Learning Insights',
    description: 'Explore recurring learning bottlenecks, priorities, and recent trends.',
  },
  feedback: {
    title: 'Student Feedback',
    description: 'Review feedback from your assigned course sections. Names appear only when a student chose to share theirs.',
  },
  actions: {
    title: 'Teaching Actions',
    description: 'Track the improvements created in response to student feedback.',
  },
  reports: {
    title: 'Teaching Reports',
    description: 'Review feedback coverage, analysis progress, and action outcomes for your assigned sections.',
  },
}

const FILTER_OPTIONS: { value: TeacherFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
]

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const TEACHER_ACTION_STATUSES = ['planned', 'in_progress', 'completed'] as const

const DASHBOARD_OPENED_AT = new Date().getTime()

// ---------------------------------------------------------------------------
// Teacher Dashboard
// ---------------------------------------------------------------------------

export default function TeacherDashboard({
  view = 'overview',
}: {
  view?: TeacherDashboardView
}) {
  const { loading: authLoading, profile } = useAuth()

  // ── Data state ──────────────────────────────────────────────────────────
  const [clusters, setClusters] = useState<TeacherClusterRow[]>([])
  const [feedbacks, setFeedbacks] = useState<TeacherFeedbackRow[]>([])
  const [actions, setActions] = useState<TeacherActionRow[]>([])
  const [actionUpdates, setActionUpdates] = useState<ActionUpdate[]>([])
  const [analyses, setAnalyses] = useState<TeacherAnalysisRow[]>([])
  const [membershipRows, setMembershipRows] = useState<ClusterMembershipRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // ── UI state ────────────────────────────────────────────────────────────
  const [priorityFilter, setPriorityFilter] = useState<TeacherFilter>('all')
  const [search, setSearch] = useState('')
  const [selectedCluster, setSelectedCluster] = useState<TeacherClusterRow | null>(null)
  const [selectedFeedback, setSelectedFeedback] = useState<TeacherFeedbackRow | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [actionFormOpen, setActionFormOpen] = useState(false)
  const [toastOpen, setToastOpen] = useState(false)
  const [toastMsg, setToastMsg] = useState('')
  const [formTitle, setFormTitle] = useState('')
  const [formStatus, setFormStatus] = useState('Planned')
  const [formUpdate, setFormUpdate] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const actionPanelRef = useRef<HTMLElement>(null)

  // ── Fetch data from Supabase (after auth ready + teacher role) ─────
  useEffect(() => {
    let cancelled = false

    if (authLoading) return
    if (!profile || profile.role !== 'teacher') return

    async function load() {
      setLoading(true)
      setError(null)

      const [clustersRes, feedbackRes, actionsRes] = await Promise.all([
        supabase
          .from('clusters_for_teacher')
          .select('*')
          .order('priority_score', { ascending: false }),
        supabase
          .from('feedback_for_teacher')
          .select('*')
          .order('submitted_at', { ascending: false }),
        callRpcNoArgs('teacher_read_my_actions'),
      ])

      if (cancelled) return

      if (clustersRes.error || feedbackRes.error || actionsRes.error) {
        setError(
          friendlyError(
            clustersRes.error?.message ??
              feedbackRes.error?.message ??
              actionsRes.error?.message ??
              'Failed to load dashboard data.',
          ),
        )
        setLoading(false)
        return
      }

      setClusters(clustersRes.data ?? [])
      setFeedbacks(feedbackRes.data ?? [])
      setActions(actionsRes.data ?? [])
      // Analysis rows are supplementary: any failure here returns an empty
      // list and leaves the rest of the dashboard fully usable.
      setAnalyses(await loadTeacherAnalyses())
      // Cluster membership is supplementary too: without it the dashboard
      // shows no evidence rather than unlinked look-alike feedback.
      const membershipRes = await supabase
        .from('cluster_feedback_for_teacher')
        .select('cluster_id, feedback_id')
      if (cancelled) return
      setMembershipRows(membershipRes.error ? [] : membershipRes.data ?? [])
      setLoading(false)
    }

    load()
    return () => {
      cancelled = true
    }
  }, [authLoading, profile])

  // Follow-up history is only needed on the tracking page. A failure leaves
  // the history empty without blocking the rest of the dashboard.
  useEffect(() => {
    let cancelled = false
    if (view !== 'actions' || authLoading || profile?.role !== 'teacher') return
    callRpcNoArgs('teacher_read_my_updates').then(({ data }) => {
      if (!cancelled) setActionUpdates(data ?? [])
    })
    return () => {
      cancelled = true
    }
  }, [view, authLoading, profile])

  // ── Computed: metric counts ─────────────────────────────────────────────
  const metrics = useMemo(() => {
    const totalFeedback = feedbacks.length
    let learningConcerns = 0
    for (const f of feedbacks) {
      if (f.feedback_types.includes('Learning difficulty')) learningConcerns++
    }
    let highPriority = 0
    let resolved = 0
    for (const c of clusters) {
      if (c.priority_level === 'high') highPriority++
      if (c.status === 'closed') resolved++
    }
    return { totalFeedback, learningConcerns, highPriority, resolved }
  }, [feedbacks, clusters])

  // ── Computed: trend bars (last 7 days, oldest → today) ──────────────────
  const trendBars = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today)
      d.setDate(today.getDate() - (6 - i))
      return d
    })
    const counts = new Array<number>(7).fill(0)
    for (const f of feedbacks) {
      const submitted = new Date(f.submitted_at)
      submitted.setHours(0, 0, 0, 0)
      const index = 6 - Math.round((today.getTime() - submitted.getTime()) / 86_400_000)
      if (index >= 0 && index < 7) counts[index]++
    }
    const maxCount = Math.max(...counts)
    return days.map((d, i) => ({
      label: i === 6 ? 'Today' : DAY_LABELS[d.getDay()],
      date: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
      height: maxCount > 0 ? Math.round((counts[i] / maxCount) * 100) : 0,
      count: counts[i],
      isPeak: maxCount > 0 && counts[i] === maxCount,
    }))
  }, [feedbacks])

  const trendTotal = trendBars.reduce((sum, bar) => sum + bar.count, 0)
  const trendPeak = trendBars.find((bar) => bar.isPeak)

  // ── Computed: distribution by feedback area ─────────────────────────────
  const distributions = useMemo(() => {
    const areaCounts: Record<string, number> = {}
    for (const f of feedbacks) {
      const key = f.feedback_area || f.university_service || 'Other'
      areaCounts[key] = (areaCounts[key] ?? 0) + 1
    }
    const total = feedbacks.length || 1
    return Object.entries(areaCounts)
      .map(([label, count]) => ({
        label,
        percent: Math.round((count / total) * 100),
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
  }, [feedbacks])

  // ── Analysis lookup by feedback ID (teacher-visible rows only) ─────────
  const analysisById = useMemo(() => {
    return new Map(analyses.map((item) => [item.feedback_id, item]))
  }, [analyses])

  const selectedFeedbackAnalysis = selectedFeedback
    ? analysisById.get(selectedFeedback.id)
    : undefined

  // ── Cluster evidence (feedback actually linked to each cluster) ───────
  const membership = useMemo(() => buildClusterMembership(membershipRows), [membershipRows])

  const linkedFeedbackFor = useCallback(
    (clusterId: string) => linkedClusterFeedback(clusterId, membership, feedbacks),
    [membership, feedbacks],
  )

  const sharePercentFor = useCallback(
    (clusterId: string) => clusterSharePercent(linkedFeedbackFor(clusterId).length, feedbacks.length),
    [linkedFeedbackFor, feedbacks.length],
  )

  // ── Filtered bottlenecks ────────────────────────────────────────────────
  // Clusters are grouped per course, so a cluster can also hold feedback from
  // other sections of the same course. Count only feedback from this
  // teacher's own sections, and hide clusters with none of it.
  const sectionReportsFor = useCallback(
    (clusterId: string) => linkedFeedbackFor(clusterId).length,
    [linkedFeedbackFor],
  )

  const filteredBottlenecks = useMemo(() => {
    return clusters
      .filter((c) => {
        const matchPriority =
          priorityFilter === 'all' || c.priority_level === priorityFilter
        const matchSearch = c.title.toLowerCase().includes(search.toLowerCase())
        return matchPriority && matchSearch && sectionReportsFor(c.id) > 0
      })
      .sort((a, b) => sectionReportsFor(b.id) - sectionReportsFor(a.id))
  }, [clusters, priorityFilter, search, sectionReportsFor])

  // The overview shows the top bottlenecks only; Learning Insights lists them all.
  const visibleBottlenecks = view === 'overview'
    ? filteredBottlenecks.slice(0, OVERVIEW_BOTTLENECK_LIMIT)
    : filteredBottlenecks

  const linkedEvidence = useMemo(
    () => (selectedCluster ? linkedFeedbackFor(selectedCluster.id) : []),
    [selectedCluster, linkedFeedbackFor],
  )
  const clusterEvidence = linkedEvidence.slice(0, 4)
  const selectedSharePercent = selectedCluster ? sharePercentFor(selectedCluster.id) : null

  // ── Priority reasons (built from cluster metadata) ─────────────────────
  const priorityReasons = useMemo(() => {
    if (!selectedCluster) return []
    const reasons: string[] = []
    reasons.push(`${sectionReportsFor(selectedCluster.id)} related submissions from your sections`)
    if (selectedCluster.trend === 'increasing') {
      reasons.push('Reports have been increasing recently')
    } else if (selectedCluster.trend === 'stable') {
      reasons.push('The issue has been persistent')
    } else {
      reasons.push('Reports are improving')
    }
    if (selectedSharePercent != null) {
      reasons.push(
        `Represents ${selectedSharePercent}% of feedback from your assigned sections`,
      )
    }
    if (selectedCluster.ai_suggested_department) {
      reasons.push(
        `Affects ${selectedCluster.ai_suggested_department}`,
      )
    }
    return reasons
  }, [selectedCluster, selectedSharePercent, sectionReportsFor])

  // ── Handlers ────────────────────────────────────────────────────────────
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    setToastOpen(true)
  }, [])

  const openDialog = useCallback((cluster: TeacherClusterRow) => {
    setSelectedCluster(cluster)
    setAcknowledged(cluster.status === 'acknowledged' || cluster.status === 'action_created')
    setActionFormOpen(false)
    setFormTitle('')
    setFormStatus('Planned')
    setFormUpdate('')
  }, [])

  const closeDialog = useCallback(() => {
    setSelectedCluster(null)
    setActionFormOpen(false)
  }, [])

  const handleAcknowledge = useCallback(async () => {
    if (!selectedCluster || submitting) return
    setSubmitting(true)
    const { error: err } = await callRpc('teacher_acknowledge_cluster', {
      p_cluster_id: selectedCluster.id,
    })
    setSubmitting(false)
    if (err) {
      showToast(friendlyError(err.message))
      return
    }
    setAcknowledged(true)
    setClusters((prev) =>
      prev.map((c) =>
        c.id === selectedCluster.id ? { ...c, status: 'acknowledged' } : c,
      ),
    )
    showToast('Issue acknowledged.')
  }, [selectedCluster, submitting, showToast])

  const handleActionSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()
      if (!selectedCluster || submitting) return
      setSubmitting(true)

      // 1. Create the teaching action
      const { data: actionData, error: createErr } = await callRpc(
        'teacher_create_action',
        {
          p_cluster_id: selectedCluster.id,
          p_title: formTitle,
        },
      )
      if (createErr || !actionData?.length) {
        setSubmitting(false)
        showToast(friendlyError(createErr?.message ?? 'Could not create action'))
        return
      }

      const actionId = actionData[0].id

      // 2. Update status if not default ('planned')
      if (formStatus !== 'Planned') {
        const statusMap: Record<string, string> = {
          'In progress': 'in_progress',
          Completed: 'completed',
        }
        await callRpc('teacher_update_my_action', {
          p_action_id: actionId,
          p_status: statusMap[formStatus] ?? null,
        })
      }

      // 3. Publish student-facing update if provided
      if (formUpdate.trim()) {
        const { error: pubErr } = await callRpc('teacher_publish_update', {
          p_action_id: actionId,
          p_student_facing_message: formUpdate.trim(),
        })
        if (pubErr) {
          setSubmitting(false)
          showToast(`Action created but update failed: ${friendlyError(pubErr.message)}`)
          return
        }
      }

      // 4. Refresh actions list
      const { data: refreshed } = await callRpcNoArgs('teacher_read_my_actions')
      if (refreshed) setActions(refreshed)

      setSubmitting(false)
      setActionFormOpen(false)
      showToast('Action saved successfully.')
      setTimeout(closeDialog, 700)
    },
    [selectedCluster, formTitle, formStatus, formUpdate, submitting, showToast, closeDialog],
  )

  const handleActionSave = useCallback(
    async (actionId: string, values: ActionEditValues): Promise<string | null> => {
      // The teacher RPC keeps existing values for empty optional fields.
      const { data, error: err } = await callRpc('teacher_update_my_action', {
        p_action_id: actionId,
        p_title: values.title.trim(),
        p_status: values.status,
        p_responsible_person: values.responsible_person.trim() || null,
        p_deadline: values.deadline || null,
      })
      if (err || !data?.length) {
        return friendlyError(err?.message ?? 'Could not update action.')
      }
      setActions((prev) => prev.map((a) => (a.id === actionId ? data[0] : a)))
      showToast('Action updated.')
      return null
    },
    [showToast],
  )

  const handleFollowUpPublish = useCallback(
    async (actionId: string, message: string): Promise<string | null> => {
      const { error: err } = await callRpc('teacher_publish_update', {
        p_action_id: actionId,
        p_student_facing_message: message,
      })
      if (err) return friendlyError(err.message)
      const { data } = await callRpcNoArgs('teacher_read_my_updates')
      if (data) setActionUpdates(data)
      showToast('Follow-up published to students.')
      return null
    },
    [showToast],
  )

  const scrollToActions = useCallback(() => {
    actionPanelRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  // ── Auth / role guard (render-time, no setState) ───────────────────────
  if (!authLoading && (!profile || profile.role !== 'teacher')) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="max-w-md rounded-xl border border-danger/20 bg-soft-red p-6 text-center">
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-danger" aria-hidden="true" />
          <h2 className="mb-2 text-lg font-bold text-navy">Teacher access required</h2>
          <p className="text-sm text-muted">
            You must be signed in with a teacher account to view this dashboard.
          </p>
        </div>
      </div>
    )
  }

  // ── Loading state ───────────────────────────────────────────────────────
  if (authLoading || loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-muted">
          <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
          <p className="text-sm">Loading teaching analytics…</p>
        </div>
      </div>
    )
  }

  // ── Error state ─────────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="max-w-md rounded-xl border border-danger/20 bg-soft-red p-6 text-center">
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-danger" aria-hidden="true" />
          <h2 className="mb-2 text-lg font-bold text-navy">Unable to load dashboard</h2>
          <p className="text-sm text-muted">{error}</p>
        </div>
      </div>
    )
  }

  // ── Populated dashboard ─────────────────────────────────────────────────
  const topCluster = clusters[0] ?? null
  const hasData = feedbacks.length > 0
  const actionCounts = {
    planned: actions.filter((action) => action.status === 'planned' || action.status === 'assigned').length,
    inProgress: actions.filter((action) => action.status === 'in_progress').length,
    completed: actions.filter((action) => action.status === 'completed').length,
  }
  const completedAnalyses = analyses.filter((analysis) => analysis.status === 'completed').length
  const pendingAnalyses = analyses.filter(
    (analysis) => analysis.status === 'pending' || analysis.status === 'processing',
  ).length
  const reviewRequiredAnalyses = analyses.filter(
    (analysis) => analysis.requires_human_review,
  ).length

  return (
    <>
      {view !== 'overview' && <div className="mb-5">
        <h2 className="text-2xl font-bold text-navy">{VIEW_COPY[view].title}</h2>
        <p className="mt-1 text-sm text-muted">{VIEW_COPY[view].description}</p>
      </div>}

      {/* ── Status banner ── */}
      {!hasData && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-soft-amber px-4 py-2 text-center text-sm font-semibold text-warning">
          No feedback data available for your assigned sections yet.
        </div>
      )}

      {/* ── Metric cards ── */}
      {view === 'overview' && (
        <section id="teacher-overview" className="mb-5 scroll-mt-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <MetricCard icon={<FileText className="h-5 w-5" />} label="Total Feedback" value={metrics.totalFeedback} iconBg="bg-soft-blue" iconColour="text-ocean" />
          <MetricCard icon={<AlertTriangle className="h-5 w-5" />} label="Learning Concerns" value={metrics.learningConcerns} iconBg="bg-soft-amber" iconColour="text-[#B66A00]" />
          <MetricCard icon={<Flag className="h-5 w-5" />} label="High Priority" value={metrics.highPriority} iconBg="bg-soft-red" iconColour="text-danger" />
          <MetricCard icon={<CheckCircle className="h-5 w-5" />} label="Resolved" value={metrics.resolved} iconBg="bg-soft-teal" iconColour="text-teal-dark" />
        </section>
      )}

      {/* ── Dashboard grid ── */}
      <div className={`grid grid-cols-1 gap-5 ${view === 'overview' || view === 'insights' || view === 'feedback' ? 'xl:grid-cols-[1.3fr_0.9fr]' : ''}`}>

        {/* ── Top Learning Bottlenecks ── */}
        {(view === 'overview' || view === 'insights') && (
        <section id="teacher-insights" className="scroll-mt-4 overflow-hidden rounded-xl border border-border bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-[18px]">
            <h3 className="m-0 text-[19px] text-navy">Top Learning Bottlenecks</h3>
            <FilterButtons options={FILTER_OPTIONS} active={priorityFilter} onChange={setPriorityFilter} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse max-md:block">
              <thead className="max-md:hidden">
                <tr>
                  {['Learning problem', 'Reports', 'Share', 'Trend', 'Priority'].map((h) => (
                    <th key={h} className="border-b border-[#E8E2D9] px-3 py-3.5 text-left text-[12px] uppercase text-muted">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="max-md:block">
                {visibleBottlenecks.map((c) => (
                  <tr
                    key={c.id}
                    className="cursor-pointer transition-colors hover:bg-[#F7FAF9] max-md:grid max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-3 max-md:border-b max-md:border-[#E8E2D9] max-md:px-5 max-md:py-4"
                    onClick={() => openDialog(c)}
                  >
                    <td className="border-b border-[#E8E2D9] px-3 py-3.5 max-md:col-span-2 max-md:border-0 max-md:p-0 text-sm font-bold text-ocean">{c.title}</td>
                    <td data-label="Reports" className="border-b border-[#E8E2D9] px-3 py-3.5 max-md:border-0 max-md:p-0 max-md:before:mb-1 max-md:before:block max-md:before:text-[11px] max-md:before:font-normal max-md:before:uppercase max-md:before:text-muted max-md:before:content-[attr(data-label)] text-sm">{sectionReportsFor(c.id)}</td>
                    <td data-label="Share" className="border-b border-[#E8E2D9] px-3 py-3.5 max-md:border-0 max-md:p-0 max-md:before:mb-1 max-md:before:block max-md:before:text-[11px] max-md:before:font-normal max-md:before:uppercase max-md:before:text-muted max-md:before:content-[attr(data-label)] text-sm">
                      {(() => {
                        const share = sharePercentFor(c.id)
                        return share != null ? `${share}%` : '—'
                      })()}
                    </td>
                    <td data-label="Trend" className={`border-b border-[#E8E2D9] px-3 py-3.5 max-md:border-0 max-md:p-0 max-md:before:mb-1 max-md:before:block max-md:before:text-[11px] max-md:before:font-normal max-md:before:uppercase max-md:before:text-muted max-md:before:content-[attr(data-label)] text-sm font-semibold ${TREND_COLOURS[c.trend]}`}>
                      {TREND_ARROWS[c.trend]} {TREND_LABELS[c.trend]}
                    </td>
                    <td data-label="Priority" className="border-b border-[#E8E2D9] px-3 py-3.5 max-md:border-0 max-md:p-0 max-md:before:mb-1 max-md:before:block max-md:before:text-[11px] max-md:before:font-normal max-md:before:uppercase max-md:before:text-muted max-md:before:content-[attr(data-label)]">
                      <PriorityBadge level={c.priority_level} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredBottlenecks.length === 0 && (
              <p className="py-7 text-center text-muted">
                {clusters.length === 0
                  ? 'No learning bottlenecks identified yet.'
                  : 'No matching learning problems.'}
              </p>
            )}
          </div>
          {view === 'overview' && filteredBottlenecks.length > OVERVIEW_BOTTLENECK_LIMIT && (
            <div className="border-t border-border px-5 py-3 text-center">
              <Link to="/teacher/insights" className="inline-flex items-center gap-1 text-sm font-bold text-teal-dark hover:underline">
                See all {filteredBottlenecks.length} learning problems →
              </Link>
            </div>
          )}
          {/* Search row below table */}
          <div className="border-t border-border px-5 py-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by topic…"
              className="h-9 w-full rounded-lg border border-[#CAD3D6] bg-white px-3 text-sm text-text outline-none transition-colors focus:border-teal focus:shadow-[0_0_0_4px_rgba(42,157,143,0.12)]"
            />
          </div>
        </section>
        )}

        {/* ── Feedback Trend ── */}
        {(view === 'overview' || view === 'insights' || view === 'feedback') && (
        <Panel title="Feedback Trend">
          {/* Bar chart: bars are scaled to the busiest day so differences stand out */}
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-sm text-muted">
              <strong className="text-2xl text-navy">{trendTotal}</strong> in the last 7 days
            </p>
            {trendPeak && (
              <p className="text-xs font-semibold text-teal-dark">
                Busiest: {trendPeak.label} ({trendPeak.count})
              </p>
            )}
          </div>
          <div
            className="flex h-56 items-stretch gap-1.5 border-b border-[#CCD6D9] sm:gap-3"
            role="img"
            aria-label={`Feedback per day: ${trendBars.map((bar) => `${bar.label} ${bar.count}`).join(', ')}`}
          >
            {trendBars.map((bar) => (
              <div key={bar.label} className="flex min-w-0 flex-1 flex-col justify-end" title={`${bar.date}: ${bar.count}`}>
                <span className={`mb-1 text-center text-xs font-bold ${bar.count > 0 ? 'text-navy' : 'text-[#A9B5B8]'}`}>
                  {bar.count}
                </span>
                <div
                  className={`motion-grow-y w-full rounded-t-md ${
                    bar.count === 0
                      ? 'bg-[#E3E9EA]'
                      : bar.isPeak
                        ? 'bg-gradient-to-b from-teal to-teal-dark'
                        : 'bg-gradient-to-b from-aqua to-teal'
                  }`}
                  style={{ height: bar.count > 0 ? `max(${bar.height * 0.85}%, 6px)` : 3 }}
                />
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5 sm:gap-3">
            {trendBars.map((bar) => (
              <span
                key={bar.label}
                className={`min-w-0 flex-1 truncate text-center text-[11px] ${bar.label === 'Today' ? 'font-bold text-navy' : 'text-muted'}`}
              >
                {bar.label}
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Feedback received by day · last 7 days</p>

        </Panel>
        )}

        {/* ── Feedback Distribution ── */}
        {view === 'feedback' && (
        <Panel title="Feedback Distribution">
          {distributions.length > 0 ? (
            <div className="grid gap-3">
              {distributions.map((d) => (
                <ProgressBar key={d.label} label={d.label} value={d.percent} valueText={`${d.percent}% (${d.count})`} />
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-sm text-muted">No feedback data yet.</p>
          )}
        </Panel>
        )}

        {view === 'overview' && (
          <Panel className="border-teal/40 bg-gradient-to-br from-white to-[#EFF8F6]">
            <div className="flex items-center gap-3 text-teal-dark">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-teal text-xl text-white">✦</span>
              <h3 className="text-[19px]">AI Insight</h3>
            </div>
            {topCluster ? (
              <>
                <p className="mt-4 text-lg leading-7 text-navy">
                  {topCluster.ai_suggested_response ?? topCluster.summary}
                </p>
                <p className="mt-3 text-xs font-semibold text-muted">AI-generated · Human review required</p>
                <button type="button" className="mt-5 inline-flex items-center rounded-lg bg-teal px-5 py-3 font-bold text-white hover:bg-teal-dark" onClick={() => openDialog(topCluster)}>
                  View Evidence →
                </button>
              </>
            ) : (
              <p className="py-7 text-center text-sm text-muted">No AI insight is available until feedback has been analysed.</p>
            )}
          </Panel>
        )}

        {view === 'feedback' && (
          <section className="overflow-hidden rounded-xl border border-border bg-white xl:col-span-2">
            <div className="flex items-center justify-between border-b border-border px-5 py-[18px]">
              <h3 className="m-0 text-[19px] text-navy">Recent Feedback</h3>
              <span className="text-sm font-semibold text-muted">
                {feedbacks.length} {feedbacks.length === 1 ? 'submission' : 'submissions'}
              </span>
            </div>
            <div className="divide-y divide-border">
              {feedbacks.length > 0 ? (
                feedbacks.map((feedback) => {
                  const analysis = analysisById.get(feedback.id)
                  return (
                  <button
                    key={feedback.id}
                    type="button"
                    onClick={() => setSelectedFeedback(feedback)}
                    className="block w-full p-5 text-left transition-colors hover:bg-[#F7FAF9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal"
                    aria-label={`View feedback details for ${feedback.reference_number}`}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-ocean">
                          {feedback.feedback_area || feedback.university_service || 'General feedback'}
                        </strong>
                        {feedback.language_detected && (
                          <span className="rounded-full bg-soft-blue px-2 py-1 text-xs font-semibold text-ocean">
                            {LANGUAGE_LABELS[feedback.language_detected]}
                          </span>
                        )}
                        <IdentityBadge
                          isAnonymous={feedback.is_anonymous}
                          name={feedback.student_name}
                          department={feedback.student_department}
                        />
                      </div>
                      <span className="text-xs text-muted">
                        {formatShortDate(feedback.submitted_at)}
                      </span>
                    </div>
                    <p className="leading-relaxed text-text">{feedback.original_text}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {feedback.feedback_types.map((type) => (
                        <span key={type} className="rounded-full bg-soft-teal px-2.5 py-1 text-xs font-semibold text-teal-dark">
                          {type}
                        </span>
                      ))}
                    </div>
                    {analysis && (
                      <div className="mt-3 rounded-lg border border-border bg-[#F7FAF9] p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wide text-muted">AI analysis</span>
                          {analysis.status === 'completed' ? (
                            <>
                              {analysis.detected_language && (
                                <span className="rounded-full bg-soft-blue px-2 py-1 text-xs font-semibold text-ocean">
                                  {LANGUAGE_LABELS[analysis.detected_language]}
                                </span>
                              )}
                              {analysis.sentiment && (
                                <span className="rounded-full bg-soft-teal px-2 py-1 text-xs font-semibold text-teal-dark">
                                  {SENTIMENT_LABELS[analysis.sentiment]}
                                </span>
                              )}
                              {analysis.priority && <PriorityBadge level={analysis.priority} />}
                            </>
                          ) : (
                            <span className="rounded-full bg-soft-amber px-2 py-1 text-xs font-semibold text-warning">
                              {analysisStatusLabel(analysis)}
                            </span>
                          )}
                        </div>
                        {analysis.english_summary && (
                          <p className="mt-2 text-sm leading-relaxed text-text">{analysis.english_summary}</p>
                        )}
                        {analysis.key_topics && analysis.key_topics.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {analysis.key_topics.map((topic) => (
                              <span key={topic} className="rounded-full bg-soft-teal px-2 py-0.5 text-[11px] font-semibold text-teal-dark">
                                {topic}
                              </span>
                            ))}
                          </div>
                        )}
                        {analysis.status === 'completed' && (
                          <p className="mt-2 text-xs text-muted">
                            {analysis.requires_human_review
                              ? 'AI-generated · human review required'
                              : 'AI-generated'}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                      <span>Reference: {feedback.reference_number}</span>
                      <span className="font-semibold text-teal-dark">View details →</span>
                    </div>
                  </button>
                  )
                })
              ) : (
                <p className="p-8 text-center text-sm text-muted">
                  No feedback is available for your assigned sections yet.
                </p>
              )}
            </div>
          </section>
        )}

        {/* ── Action Progress ── */}
        {(view === 'overview' || view === 'actions') && (
        <section id="teacher-actions" ref={actionPanelRef} className="scroll-mt-4 overflow-hidden rounded-xl border border-border bg-white">
          <div className="flex items-center justify-between border-b border-border px-5 py-[18px]">
            <h3 className="m-0 text-[19px] text-navy">Action Progress</h3>
            {view === 'overview' && (
              <button type="button" className="font-bold text-teal-dark hover:underline" onClick={scrollToActions}>
                View all →
              </button>
            )}
          </div>
          <div className="grid gap-3 p-5">
            {view === 'overview' ? (
              <div className="grid grid-cols-3 divide-x divide-border text-center">
                {[
                  ['Planned', actionCounts.planned, 'text-ocean'],
                  ['In Progress', actionCounts.inProgress, 'text-warning'],
                  ['Resolved', actionCounts.completed, 'text-teal-dark'],
                ].map(([label, count, colour]) => (
                  <div key={String(label)} className="px-2 py-5">
                    <strong className={`block text-3xl ${colour}`}>{count}</strong>
                    <span className="mt-2 block text-sm text-muted">{label}</span>
                  </div>
                ))}
              </div>
            ) : actions.length > 0 ? (
              actions.map((a) => (
                <ActionTrackingCard
                  key={`${a.id}-${a.updated_at}`}
                  action={a}
                  linkedIssue={clusters.find((c) => c.id === a.cluster_id)?.title}
                  updates={actionUpdates.filter((u) => u.action_id === a.id)}
                  statusOptions={[...TEACHER_ACTION_STATUSES]}
                  now={DASHBOARD_OPENED_AT}
                  onSave={(values) => handleActionSave(a.id, values)}
                  onPublish={(message) => handleFollowUpPublish(a.id, message)}
                />
              ))
            ) : (
              <p className="py-4 text-center text-sm text-muted">
                No teaching actions created yet.
              </p>
            )}
          </div>
        </section>
        )}
      </div>

      {/* ── Anonymised themes from concerns about the teacher ── */}
      {(view === 'overview' || view === 'reports') && (
        <div className="mt-5">
          <TeacherConcernThemes />
        </div>
      )}

      {view === 'reports' && (
        <div className="mt-5 grid gap-5">
          <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label="Teaching report summary">
            <MetricCard icon={<FileText className="h-5 w-5" />} label="Visible Feedback" value={feedbacks.length} iconBg="bg-soft-blue" iconColour="text-ocean" />
            <MetricCard icon={<CheckCircle className="h-5 w-5" />} label="AI Analysed" value={completedAnalyses} iconBg="bg-soft-teal" iconColour="text-teal-dark" />
            <MetricCard icon={<AlertTriangle className="h-5 w-5" />} label="Human Review" value={reviewRequiredAnalyses} iconBg="bg-soft-amber" iconColour="text-warning" />
            <MetricCard icon={<Flag className="h-5 w-5" />} label="Active Actions" value={actionCounts.planned + actionCounts.inProgress} iconBg="bg-soft-red" iconColour="text-danger" />
          </section>

          {/* ── Sentiment, priority and per-teacher analysis ── */}
          <TeacherAnalyticsSection feedbacks={feedbacks} analyses={analyses} clusters={clusters} />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Panel title="Feedback by Area">
              {distributions.length > 0 ? (
                <div className="grid gap-4">
                  {distributions.map((distribution) => (
                    <ProgressBar
                      key={distribution.label}
                      label={distribution.label}
                      value={distribution.percent}
                      valueText={`${distribution.percent}% · ${distribution.count}`}
                    />
                  ))}
                </div>
              ) : (
                <p className="py-8 text-center text-sm text-muted">No feedback data is available for reporting yet.</p>
              )}
            </Panel>

            <Panel title="Analysis Coverage">
              <div className="grid gap-4">
                <ProgressBar
                  label="Completed"
                  value={feedbacks.length ? Math.round((completedAnalyses / feedbacks.length) * 100) : 0}
                  valueText={countLabel(completedAnalyses, 'record')}
                />
                <ProgressBar
                  label="Pending or processing"
                  value={feedbacks.length ? Math.round((pendingAnalyses / feedbacks.length) * 100) : 0}
                  valueText={countLabel(pendingAnalyses, 'record')}
                />
                <ProgressBar
                  label="Human review required"
                  value={feedbacks.length ? Math.round((reviewRequiredAnalyses / feedbacks.length) * 100) : 0}
                  valueText={countLabel(reviewRequiredAnalyses, 'record')}
                />
              </div>
              <p className="mt-5 text-xs leading-relaxed text-muted">
                AI-generated results remain suggestions. Teachers should review the supporting evidence before creating an action.
              </p>
            </Panel>
          </div>

          <section className="overflow-hidden rounded-xl border border-border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-[18px]">
              <h3 className="m-0 text-[19px] text-navy">Recent Feedback Activity</h3>
              <span className="text-sm font-semibold text-muted">Last 5 visible submissions</span>
            </div>
            {feedbacks.length > 0 ? (
              <div className="divide-y divide-border">
                {feedbacks.slice(0, 5).map((feedback) => {
                  const analysis = analysisById.get(feedback.id)
                  return (
                    <article key={feedback.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <strong className="text-sm text-navy">{feedback.feedback_area || feedback.university_service || 'General feedback'}</strong>
                        <p className="mt-1 text-xs text-muted">{feedback.reference_number} · {formatShortDate(feedback.submitted_at)}</p>
                      </div>
                      <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${analysis?.status === 'completed' ? 'bg-soft-teal text-success' : 'bg-soft-amber text-warning'}`}>
                        {analysis ? analysisStatusLabel(analysis) : 'Analysis not started'}
                      </span>
                    </article>
                  )
                })}
              </div>
            ) : (
              <p className="p-8 text-center text-sm text-muted">No feedback activity is available for your assigned sections yet.</p>
            )}
          </section>
        </div>
      )}

      {/* ── Feedback Detail Dialog ── */}
      <OverlayDialog
        open={!!selectedFeedback}
        onClose={() => setSelectedFeedback(null)}
        title={selectedFeedback?.feedback_area || selectedFeedback?.university_service || 'Feedback details'}
        subtitle={
          selectedFeedback
            ? `${selectedFeedback.is_anonymous || !selectedFeedback.student_name ? 'Anonymous feedback' : `From ${selectedFeedback.student_name}${selectedFeedback.student_department ? ` (${selectedFeedback.student_department})` : ''}`} · ${selectedFeedback.reference_number}`
            : undefined
        }
        maxWidth="min(760px, 100%)"
        footer={
          <button
            type="button"
            onClick={() => setSelectedFeedback(null)}
            className="rounded-lg bg-teal px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-dark"
          >
            Close
          </button>
        }
      >
        {selectedFeedback && (
          <div className="space-y-5">
            <div>
              <h3 className="mb-2 text-base text-ocean">Original feedback</h3>
              <div className="rounded-lg border-l-4 border-aqua bg-[#F7FAF9] p-4 leading-relaxed text-text">
                {selectedFeedback.original_text}
              </div>
              <p className="mt-2 text-xs text-muted">
                {selectedFeedback.is_anonymous || !selectedFeedback.student_name
                  ? 'Sent anonymously. Student identity is protected. Original wording is preserved.'
                  : `${selectedFeedback.student_name} chose to share their details so you can follow up. Original wording is preserved.`}
              </p>
            </div>

            {!selectedFeedback.is_anonymous && selectedFeedback.student_name && (
              <div className="rounded-lg border border-teal/40 bg-soft-teal/50 p-4">
                <h3 className="mb-2 text-base text-ocean">Student details</h3>
                <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                  {[
                    ['Name', selectedFeedback.student_name],
                    ['Department', selectedFeedback.student_department],
                    ['Programme', selectedFeedback.programme],
                    ['Study stage', selectedFeedback.study_stage],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs text-muted">{label}</dt>
                      <dd className="font-semibold text-text">{value || '—'}</dd>
                    </div>
                  ))}
                  {selectedFeedback.student_email && (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-muted">Email</dt>
                      <dd className="font-semibold">
                        <a href={`mailto:${selectedFeedback.student_email}`} className="break-all text-teal-dark underline">
                          {selectedFeedback.student_email}
                        </a>
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="rounded-lg bg-soft-blue p-3">
                <small className="text-muted">Submitted</small>
                <strong className="mt-1 block">
                  {formatShortDate(selectedFeedback.submitted_at)}
                </strong>
              </div>
              <div className="rounded-lg bg-soft-blue p-3">
                <small className="text-muted">Study stage</small>
                <strong className="mt-1 block">{selectedFeedback.study_stage}</strong>
              </div>
              <div className="rounded-lg bg-soft-blue p-3">
                <small className="text-muted">Status</small>
                <strong className="mt-1 block capitalize">{selectedFeedback.status.replace('_', ' ')}</strong>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-base text-ocean">Feedback type</h3>
              <div className="flex flex-wrap gap-2">
                {selectedFeedback.feedback_types.map((type) => (
                  <span key={type} className="rounded-full bg-soft-teal px-2.5 py-1 text-xs font-semibold text-teal-dark">
                    {type}
                  </span>
                ))}
              </div>
            </div>

            {selectedFeedbackAnalysis && (
              <div className="rounded-lg border border-border bg-[#F7FAF9] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="mr-1 text-base text-ocean">AI analysis</h3>
                  {selectedFeedbackAnalysis.detected_language && (
                    <span className="rounded-full bg-soft-blue px-2 py-1 text-xs font-semibold text-ocean">
                      {LANGUAGE_LABELS[selectedFeedbackAnalysis.detected_language]}
                    </span>
                  )}
                  {selectedFeedbackAnalysis.sentiment && (
                    <span className="rounded-full bg-soft-teal px-2 py-1 text-xs font-semibold text-teal-dark">
                      {SENTIMENT_LABELS[selectedFeedbackAnalysis.sentiment]}
                    </span>
                  )}
                  {selectedFeedbackAnalysis.priority && (
                    <PriorityBadge level={selectedFeedbackAnalysis.priority} />
                  )}
                </div>
                {selectedFeedbackAnalysis.english_summary && (
                  <p className="mt-3 leading-relaxed text-text">
                    {selectedFeedbackAnalysis.english_summary}
                  </p>
                )}
                {selectedFeedbackAnalysis.key_topics && selectedFeedbackAnalysis.key_topics.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {selectedFeedbackAnalysis.key_topics.map((topic) => (
                      <span key={topic} className="rounded-full bg-soft-teal px-2 py-0.5 text-[11px] font-semibold text-teal-dark">
                        {topic}
                      </span>
                    ))}
                  </div>
                )}
                <p className="mt-3 text-xs font-semibold text-muted">
                  AI-generated · human review required
                </p>
              </div>
            )}
          </div>
        )}
      </OverlayDialog>

      {/* ── Issue Detail Dialog ── */}
      <OverlayDialog
        open={!!selectedCluster}
        onClose={closeDialog}
        title={selectedCluster?.title ?? ''}
        subtitle="Learning bottleneck"
        maxWidth="min(760px, 100%)"
        footer={
          <>
            <button
              type="button"
              disabled={acknowledged || submitting}
              onClick={handleAcknowledge}
              className="rounded-lg border border-border bg-white px-4 py-2.5 text-sm font-bold text-ocean transition-colors hover:bg-ivory disabled:opacity-60"
            >
              {submitting
                ? 'Saving…'
                : acknowledged
                  ? '✓ Acknowledged'
                  : 'Acknowledge'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setActionFormOpen((v) => !v)}
              className="rounded-lg bg-teal px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-dark disabled:opacity-60"
            >
              {actionFormOpen ? 'Close Form' : 'Create Action'}
            </button>
          </>
        }
      >
        {selectedCluster && (
          <div className="space-y-5">
            {/* Summary */}
            <p className="leading-relaxed text-text">{selectedCluster.summary}</p>

            {/* Summary grid */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="rounded-lg bg-soft-blue p-3">
                <small className="text-muted">Related feedback</small>
                <strong className="mt-1 block">{sectionReportsFor(selectedCluster.id)} reports</strong>
              </div>
              <div className="rounded-lg bg-soft-blue p-3">
                <small className="text-muted">Feedback share</small>
                <strong className="mt-1 block">
                  {selectedSharePercent != null
                    ? `${selectedSharePercent}% of your section feedback`
                    : '—'}
                </strong>
              </div>
              <div className="rounded-lg bg-soft-blue p-3">
                <small className="text-muted">Priority</small>
                <strong className={`mt-1 block ${TREND_COLOURS[selectedCluster.priority_level === 'high' ? 'increasing' : selectedCluster.priority_level === 'medium' ? 'stable' : 'improving']}`}>
                  {PRIORITY_LABELS[selectedCluster.priority_level]}
                </strong>
              </div>
            </div>

            {/* Evidence: only submissions linked to this cluster */}
            {clusterEvidence.length > 0 ? (
              <>
                <h4 className="text-ocean">Supporting evidence</h4>
                <p className="text-xs text-muted">
                  Showing {clusterEvidence.length} of {linkedEvidence.length} linked{' '}
                  {linkedEvidence.length === 1 ? 'submission' : 'submissions'} from your assigned sections.
                </p>
                {clusterEvidence.map((ev) => (
                  <EvidenceQuote
                    key={ev.id}
                    text={ev.original_text}
                    language={ev.language_detected ?? undefined}
                  />
                ))}
              </>
            ) : (
              <p className="text-sm text-muted">
                No linked submissions from your assigned sections are available for this cluster yet.
              </p>
            )}

            {/* Priority reasons */}
            {priorityReasons.length > 0 && (
              <PriorityReasons reasons={priorityReasons} />
            )}

            {/* AI suggestion */}
            {selectedCluster.ai_suggested_response && (
              <div>
                <h4 className="mb-2 text-ocean">AI-suggested response</h4>
                <div className="rounded-[9px] bg-soft-teal p-3.5 leading-relaxed text-text">
                  {selectedCluster.ai_suggested_response}
                </div>
              </div>
            )}

            {/* Action form (toggle) */}
            {actionFormOpen && (
              <form className="grid gap-2.5 rounded-[9px] border border-border p-4" onSubmit={handleActionSubmit}>
                <strong className="text-navy">Create teaching action</strong>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Action title"
                  className="w-full rounded-lg border border-[#C9D2D5] p-2.5 text-sm outline-none focus:border-teal"
                />
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value)}
                  className="w-full rounded-lg border border-[#C9D2D5] p-2.5 text-sm outline-none focus:border-teal"
                >
                  <option>Planned</option>
                  <option>In progress</option>
                  <option>Completed</option>
                </select>
                <textarea
                  value={formUpdate}
                  onChange={(e) => setFormUpdate(e.target.value)}
                  placeholder="Student-facing update…"
                  className="min-h-[80px] w-full resize-y rounded-lg border border-[#C9D2D5] p-2.5 text-sm outline-none focus:border-teal"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-teal px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-dark disabled:opacity-60"
                >
                  {submitting ? 'Saving…' : 'Save Action'}
                </button>
              </form>
            )}
          </div>
        )}
      </OverlayDialog>

      {/* ── Toast ── */}
      <Toast open={toastOpen} message={toastMsg} onClose={() => setToastOpen(false)} />
    </>
  )
}
