import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { callRpc, friendlyError } from '@/lib/rpc'
import {
  TEACHER_CONCERN_THEMES,
  TEACHER_CONCERN_THEME_THRESHOLD,
} from '@/lib/constants'
import { formatShortDate } from '@/lib/utils'
import type { TeacherConcernRow } from '@/lib/types'
import { Toast } from '@/components'

const REASON_LABELS: Record<string, string> = {
  teacher_concern_selected: 'Student chose "Concern about a teacher or staff member"',
  teacher_conduct_keyword: 'Restricted automatically: wording describes a teacher’s conduct',
  teacher_conduct_ai: 'Restricted automatically: AI flagged a teacher’s conduct (needs human review)',
}

interface ReviewDraft {
  theme: string
  teacherId: string
  share: boolean
  note: string
}

function draftFrom(row: TeacherConcernRow): ReviewDraft {
  return {
    theme: row.theme ?? '',
    teacherId: row.concerned_teacher_id
      ?? (row.section_teachers.length === 1 ? row.section_teachers[0].id : ''),
    share: row.share_with_teacher,
    note: row.admin_note ?? '',
  }
}

/**
 * Administrator queue for concerns about teachers and staff.
 *
 * These submissions are restricted in the database the moment they are
 * saved: teachers never see them and they are never clustered. Here an
 * administrator (acting for the head of department) reads the original
 * text, records an anonymised theme and decides whether that theme may be
 * shared with the teacher. The teacher sees a theme only after at least
 * TEACHER_CONCERN_THEME_THRESHOLD different students in the section raise it.
 */
export default function TeacherConcerns() {
  const [rows, setRows] = useState<TeacherConcernRow[]>([])
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([])
  const [departmentId, setDepartmentId] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  const [drafts, setDrafts] = useState<Record<string, ReviewDraft>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [toast, setToast] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: rpcError } = await callRpc('teacher_concerns_for_admin', {
      p_department_id: departmentId || null,
    })
    if (rpcError) {
      setError(friendlyError(rpcError.message))
      setLoading(false)
      return
    }
    const list = data ?? []
    setRows(list)
    setDrafts(Object.fromEntries(list.map((row) => [row.id, draftFrom(row)])))

    // Names only for students who chose to share them with the admin.
    const identified = [...new Set(list.map((row) => row.student_id).filter((id): id is string => !!id))]
    if (identified.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name')
        .in('id', identified)
      setNames(Object.fromEntries(((profiles ?? []) as { id: string; full_name: string }[])
        .map((profile) => [profile.id, profile.full_name])))
    } else {
      setNames({})
    }
    setLoading(false)
  }, [departmentId])

  useEffect(() => {
    // Loading from the database is the external system this effect syncs with.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  useEffect(() => {
    supabase
      .from('departments')
      .select('id, name')
      .order('name')
      .then(({ data }) => setDepartments((data ?? []) as { id: string; name: string }[]))
  }, [])

  const unreviewed = useMemo(() => rows.filter((row) => !row.reviewed_at).length, [rows])

  const updateDraft = (id: string, patch: Partial<ReviewDraft>) => {
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }))
  }

  const save = async (row: TeacherConcernRow) => {
    const draft = drafts[row.id]
    if (!draft) return
    setSavingId(row.id)
    const { error: rpcError } = await callRpc('review_teacher_concern', {
      p_feedback_id: row.id,
      p_theme: draft.theme || null,
      p_share_with_teacher: draft.share,
      p_concerned_teacher_id: draft.teacherId || null,
      p_admin_note: draft.note || null,
    })
    setSavingId(null)
    if (rpcError) {
      setToast(friendlyError(rpcError.message))
      return
    }
    setToast('Review saved.')
    await load()
  }

  return (
    <>
      <header className="mb-5">
        <h2 className="text-2xl font-semibold text-navy">Concerns about teachers and staff</h2>
        <p className="mt-1 text-sm text-muted">
          These concerns are never shown to the teacher or staff member they are about, and never appear in their grouped issues.
        </p>
      </header>

      <section className="mb-5 rounded-r-lg border-l-4 border-teal bg-soft-teal/50 p-4 text-sm leading-relaxed text-text">
        <strong className="flex items-center gap-2 text-navy">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" /> How sharing works
        </strong>
        Pick a general theme for each concern. If you allow sharing, the teacher sees only that theme and a student count, and only once at least{' '}
        {TEACHER_CONCERN_THEME_THRESHOLD} different students in the same section have raised it. The original words, dates and names are never shared.
      </section>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <label className="grid gap-1.5 text-[13px] font-bold text-text">
          Department
          <select
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
            className="min-w-[220px] rounded-lg border border-[#C9D2D5] bg-white p-2.5 text-sm font-normal outline-none focus:border-teal"
          >
            <option value="">All departments</option>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>{department.name}</option>
            ))}
          </select>
        </label>
        <p className="text-sm text-muted">
          {rows.length} concerns · {unreviewed} waiting for review
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading concerns…
        </div>
      ) : error ? (
        <p role="alert" className="rounded-lg bg-soft-red p-4 text-sm text-danger">{error}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-white py-12 text-center text-sm text-muted">
          No concerns about teachers or staff have been raised.
        </p>
      ) : (
        <div className="grid gap-4">
          {rows.map((row) => {
            const draft = drafts[row.id] ?? draftFrom(row)
            const where = [
              row.course_name ?? row.custom_course_name,
              row.section_name ? `Section ${row.section_name}${row.semester ? ` · ${row.semester}` : ''}` : null,
            ].filter(Boolean).join(' · ') || row.university_service
            return (
              <article key={row.id} className="overflow-hidden rounded-xl border border-border bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
                  <div>
                    <h3 className="m-0 text-[17px] text-navy">{where}</h3>
                    <p className="mt-1 text-xs text-muted">
                      {row.reference_number} · {formatShortDate(row.submitted_at)} · {row.department_name ?? 'Department not set'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {row.also_serious && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-soft-red px-3 py-1 text-xs font-bold text-danger">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Also mentions a serious concern
                      </span>
                    )}
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${row.reviewed_at ? 'bg-soft-teal text-teal-dark' : 'bg-soft-amber text-[#7A4D0F]'}`}>
                      {row.reviewed_at ? `Reviewed ${formatShortDate(row.reviewed_at)}` : 'Needs review'}
                    </span>
                  </div>
                </div>

                <div className="grid gap-4 p-5 lg:grid-cols-[1.2fr_1fr]">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-muted">
                      {row.is_anonymous || !row.student_id
                        ? 'Anonymous student'
                        : `From ${names[row.student_id] ?? 'identified student'} (shared with admin only)`}
                    </p>
                    <p dir="auto" className="mt-2 whitespace-pre-wrap rounded-lg border-l-4 border-teal bg-[#F5F8F7] p-3 leading-relaxed text-text">
                      {row.original_text}
                    </p>
                    <p className="mt-2 text-xs text-muted">
                      Area: {row.feedback_area}
                      {row.topic ? ` · Topic: ${row.topic}` : ''}
                    </p>
                    <p className="mt-1 text-xs text-muted">{REASON_LABELS[row.sensitive_reason ?? ''] ?? 'Restricted'}</p>
                  </div>

                  <form
                    className="grid content-start gap-3"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void save(row)
                    }}
                  >
                    <label className="grid gap-1.5 text-[13px] font-bold text-text">
                      Anonymised theme
                      <select
                        value={draft.theme}
                        onChange={(event) => updateDraft(row.id, { theme: event.target.value })}
                        className="rounded-lg border border-[#C9D2D5] bg-white p-2.5 text-sm font-normal outline-none focus:border-teal"
                      >
                        <option value="">Not set</option>
                        {TEACHER_CONCERN_THEMES.map((theme) => <option key={theme}>{theme}</option>)}
                      </select>
                    </label>

                    <label className="grid gap-1.5 text-[13px] font-bold text-text">
                      Teacher this is about
                      <select
                        value={draft.teacherId}
                        onChange={(event) => updateDraft(row.id, { teacherId: event.target.value })}
                        disabled={row.section_teachers.length === 0}
                        className="rounded-lg border border-[#C9D2D5] bg-white p-2.5 text-sm font-normal outline-none focus:border-teal disabled:bg-gray-100"
                      >
                        <option value="">
                          {row.section_teachers.length === 0 ? 'No section teacher (staff or other)' : 'Not set'}
                        </option>
                        {row.section_teachers.map((teacher) => (
                          <option key={teacher.id} value={teacher.id}>{teacher.full_name}</option>
                        ))}
                      </select>
                    </label>

                    <label className="flex items-start gap-2 text-sm text-text">
                      <input
                        type="checkbox"
                        checked={draft.share}
                        onChange={(event) => updateDraft(row.id, { share: event.target.checked })}
                        disabled={!draft.theme || !draft.teacherId}
                        className="mt-1 accent-teal-dark"
                      />
                      <span>
                        Allow this theme to count towards what the teacher sees
                        <small className="block text-muted">
                          Shown only after {TEACHER_CONCERN_THEME_THRESHOLD} or more students in this section share the same theme.
                        </small>
                      </span>
                    </label>

                    <label className="grid gap-1.5 text-[13px] font-bold text-text">
                      Private admin note <span className="font-normal text-muted">(never shared)</span>
                      <textarea
                        value={draft.note}
                        maxLength={2000}
                        onChange={(event) => updateDraft(row.id, { note: event.target.value })}
                        className="min-h-[64px] resize-y rounded-lg border border-[#C9D2D5] p-2.5 text-sm font-normal outline-none focus:border-teal"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={savingId === row.id}
                      className="justify-self-start rounded-lg bg-teal px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-dark disabled:opacity-60"
                    >
                      {savingId === row.id ? 'Saving…' : 'Save review'}
                    </button>
                  </form>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <Toast open={toast !== ''} message={toast} onClose={() => setToast('')} />
    </>
  )
}
