import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Copy, Loader2, MailPlus, ShieldCheck, UserX, UserCheck, Pencil } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { callRpc, callRpcNoArgs, friendlyError } from '@/lib/rpc'
import { SENTIMENT_COLOURS, SENTIMENT_ORDER, sentimentPercents } from '@/lib/analytics'
import { SENTIMENT_LABELS } from '@/lib/constants'
import {
  activationLink,
  responsesNeededText,
  teacherSentimentCounts,
  trendText,
  validateInvite,
} from '@/lib/teacherTrends'
import { formatShortDate } from '@/lib/utils'
import type {
  AdminSectionRow,
  TeacherInviteRow,
  TeacherPerformanceRow,
  TeacherTrend,
} from '@/lib/types'
import { Panel, Toast } from '@/components'

const inputClass =
  'rounded-lg border border-[#C9D2D5] bg-white p-2.5 text-sm font-normal outline-none focus:border-teal'

const TREND_CLASS: Record<TeacherTrend, string> = {
  improving: 'bg-soft-teal text-teal-dark',
  steady: 'bg-soft-blue text-ocean',
  declining: 'bg-soft-amber text-[#7A4D0F]',
}

function sectionLabel(section: AdminSectionRow) {
  return `${section.course_name} · Section ${section.section_name} · ${section.semester}`
}

/** Checkbox list of course sections, grouped by course. */
function SectionPicker({
  sections,
  selected,
  onChange,
}: {
  sections: AdminSectionRow[]
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  if (sections.length === 0) {
    return <p className="text-sm text-muted">No course sections in this department yet.</p>
  }
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id])
  return (
    <div className="max-h-56 overflow-y-auto rounded-lg border border-[#C9D2D5] bg-white p-2">
      {sections.map((section) => (
        <label key={section.section_id} className="flex items-start gap-2 rounded px-1.5 py-1 text-sm hover:bg-[#F5F8F7]">
          <input
            type="checkbox"
            className="mt-1 accent-teal-dark"
            checked={selected.includes(section.section_id)}
            onChange={() => toggle(section.section_id)}
          />
          <span>
            {sectionLabel(section)}
            {section.teacher_names.length > 0 && (
              <small className="block text-muted">Taught by {section.teacher_names.join(', ')}</small>
            )}
          </span>
        </label>
      ))}
    </div>
  )
}

/**
 * Administrator page for teacher accounts and teacher feedback trends.
 *
 * Teachers cannot sign themselves up: an administrator invites them by email
 * with their sections, and the teacher activates the account with that email
 * (the database only creates a teacher when an open invitation matches).
 *
 * Trends exclude every restricted submission (serious concerns and concerns
 * about a teacher) and stay hidden until a teacher has enough analysed
 * responses.  Teachers are listed alphabetically: this is a support view, not
 * a ranking.
 */
export default function Teachers() {
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([])
  const [departmentId, setDepartmentId] = useState('')
  const [sections, setSections] = useState<AdminSectionRow[]>([])
  const [rows, setRows] = useState<TeacherPerformanceRow[]>([])
  const [invites, setInvites] = useState<TeacherInviteRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState('')

  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteSections, setInviteSections] = useState<string[]>([])
  const [inviting, setInviting] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editSections, setEditSections] = useState<string[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('departments')
      .select('id, name')
      .order('name')
      .then(({ data }) => {
        const list = (data ?? []) as { id: string; name: string }[]
        setDepartments(list)
        const cs = list.find((department) => department.name === 'Computer Science')
        if (cs) setDepartmentId((current) => current || cs.id)
      })
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [performance, inviteList, sectionList] = await Promise.all([
      callRpc('admin_teacher_performance', { p_department_id: departmentId || null }),
      callRpcNoArgs('admin_teacher_invites'),
      callRpc('admin_department_sections', { p_department_id: null }),
    ])
    const failure = performance.error ?? inviteList.error ?? sectionList.error
    if (failure) {
      setError(friendlyError(failure.message))
      setLoading(false)
      return
    }
    setRows(performance.data ?? [])
    setInvites((inviteList.data ?? []).filter((invite) => !departmentId || invite.department_id === departmentId))
    setSections(sectionList.data ?? [])
    setLoading(false)
  }, [departmentId])

  useEffect(() => {
    // Loading from the database is the external system this effect syncs with.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const departmentSections = useMemo(
    () => sections.filter((section) => !departmentId || section.department_id === departmentId),
    [sections, departmentId],
  )

  const summary = useMemo(() => {
    const withTrends = rows.filter((row) => row.enough_responses).length
    const responses = rows.reduce((sum, row) => sum + row.response_count, 0)
    return { teachers: rows.length, withTrends, responses }
  }, [rows])

  const invite = async (event: FormEvent) => {
    event.preventDefault()
    const problem = validateInvite({ email: inviteEmail, fullName: inviteName, departmentId })
    if (problem) {
      setToast(problem)
      return
    }
    setInviting(true)
    const { data, error: rpcError } = await callRpc('admin_invite_teacher', {
      p_email: inviteEmail,
      p_full_name: inviteName,
      p_department_id: departmentId,
      p_section_ids: inviteSections,
    })
    setInviting(false)
    if (rpcError) {
      setToast(friendlyError(rpcError.message))
      return
    }
    const result = data?.[0]?.result
    if (result === 'updated') {
      setToast('This teacher already has an account. Their sections were updated.')
    } else {
      const link = activationLink(window.location.origin, inviteEmail)
      await navigator.clipboard?.writeText(link).catch(() => undefined)
      setToast('Invitation saved. The activation link was copied: send it to the teacher.')
    }
    setInviteName('')
    setInviteEmail('')
    setInviteSections([])
    await load()
  }

  const copyLink = async (email: string) => {
    const link = activationLink(window.location.origin, email)
    try {
      await navigator.clipboard.writeText(link)
      setToast('Activation link copied.')
    } catch {
      setToast(link)
    }
  }

  const revoke = async (inviteId: string) => {
    setBusyId(inviteId)
    const { error: rpcError } = await callRpc('admin_revoke_teacher_invite', { p_invite_id: inviteId })
    setBusyId(null)
    setToast(rpcError ? friendlyError(rpcError.message) : 'Invitation cancelled.')
    if (!rpcError) await load()
  }

  const saveSections = async (teacherId: string) => {
    setBusyId(teacherId)
    const { error: rpcError } = await callRpc('admin_set_teacher_sections', {
      p_teacher_id: teacherId,
      p_section_ids: editSections,
    })
    setBusyId(null)
    if (rpcError) {
      setToast(friendlyError(rpcError.message))
      return
    }
    setEditingId(null)
    setToast('Sections updated.')
    await load()
  }

  const setActive = async (row: TeacherPerformanceRow) => {
    setBusyId(row.teacher_id)
    const { error: rpcError } = await callRpc('admin_set_teacher_active', {
      p_teacher_id: row.teacher_id,
      p_active: !row.is_active,
    })
    setBusyId(null)
    setToast(rpcError ? friendlyError(rpcError.message) : row.is_active ? 'Teacher access paused.' : 'Teacher access restored.')
    if (!rpcError) await load()
  }

  return (
    <>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-navy">Teachers</h2>
          <p className="mt-1 text-sm text-muted">
            Invite teachers, choose their sections and follow the feedback trends of their classes.
          </p>
        </div>
        <label className="grid gap-1.5 text-[13px] font-bold text-text">
          Department
          <select
            value={departmentId}
            onChange={(event) => {
              setDepartmentId(event.target.value)
              setInviteSections([])
            }}
            className={`min-w-[220px] ${inputClass}`}
          >
            <option value="">All departments</option>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>{department.name}</option>
            ))}
          </select>
        </label>
      </header>

      <section className="mb-5 rounded-r-lg border-l-4 border-teal bg-soft-teal/50 p-4 text-sm leading-relaxed text-text">
        <strong className="flex items-center gap-2 text-navy">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Trends to support teaching, not a ranking
        </strong>
        Teachers are listed alphabetically. Shares and top issues appear only after a teacher has{' '}
        {rows[0]?.min_responses ?? 5} analysed responses, so one or two students cannot define the picture.
        Restricted submissions, including every concern about a teacher, are never counted here. Review those under Teacher Concerns.
      </section>

      <div className="mb-5 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Panel title="Invite a teacher">
          <form className="grid gap-3" onSubmit={invite}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 text-[13px] font-bold text-text">
                Full name
                <input
                  value={inviteName}
                  onChange={(event) => setInviteName(event.target.value)}
                  maxLength={120}
                  placeholder="e.g. Dr. Ayesha Siddiqui"
                  className={inputClass}
                />
              </label>
              <label className="grid gap-1.5 text-[13px] font-bold text-text">
                University email
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="name@university.edu.pk"
                  className={inputClass}
                />
              </label>
            </div>
            <div className="grid gap-1.5 text-[13px] font-bold text-text">
              Sections they teach
              {departmentId ? (
                <SectionPicker sections={departmentSections} selected={inviteSections} onChange={setInviteSections} />
              ) : (
                <p className="text-sm font-normal text-muted">Choose a department above first.</p>
              )}
            </div>
            <button
              type="submit"
              disabled={inviting || !departmentId}
              className="inline-flex items-center gap-2 justify-self-start rounded-lg bg-teal px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-dark disabled:opacity-60"
            >
              <MailPlus className="h-4 w-4" aria-hidden="true" />
              {inviting ? 'Saving…' : 'Invite teacher'}
            </button>
            <p className="text-xs text-muted">
              The teacher opens the activation link, confirms the same email address and sets a password.
              Only invited emails can become teacher accounts.
            </p>
          </form>
        </Panel>

        <Panel title={`Waiting to activate (${invites.length})`}>
          {invites.length === 0 ? (
            <p className="text-sm text-muted">No open invitations.</p>
          ) : (
            <ul className="grid gap-3">
              {invites.map((item) => (
                <li key={item.id} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <strong className="block text-navy">{item.full_name}</strong>
                      <span className="block break-all text-xs text-muted">
                        {item.email} · invited {formatShortDate(item.created_at)}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void copyLink(item.email)}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-bold text-teal-dark hover:bg-soft-teal"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy link
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void revoke(item.id)}
                        className="rounded-md border border-border px-2.5 py-1.5 text-xs font-bold text-danger hover:bg-soft-red disabled:opacity-60"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  {item.sections.length > 0 && (
                    <p className="mt-2 text-xs text-muted">{item.sections.map((section) => section.label).join(' · ')}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-[19px] text-navy">Feedback trends by teacher</h3>
        <p className="text-sm text-muted">
          {summary.teachers} teachers · {summary.withTrends} with enough responses · {summary.responses} responses counted
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading teachers…
        </div>
      ) : error ? (
        <p role="alert" className="rounded-lg bg-soft-red p-4 text-sm text-danger">{error}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-white py-12 text-center text-sm text-muted">
          No teacher accounts yet. Invite a teacher above.
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((row) => {
            const counts = teacherSentimentCounts(row)
            const percents = counts ? sentimentPercents(counts) : null
            const editing = editingId === row.teacher_id
            return (
              <article
                key={row.teacher_id}
                className={`overflow-hidden rounded-xl border border-border bg-white ${row.is_active ? '' : 'opacity-70'}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
                  <div className="min-w-0">
                    <h4 className="m-0 text-[17px] text-navy">
                      {row.full_name}
                      {!row.is_active && (
                        <span className="ml-2 rounded-full bg-soft-red px-2 py-0.5 text-xs font-bold text-danger">Access paused</span>
                      )}
                    </h4>
                    <p className="mt-1 break-all text-xs text-muted">
                      {row.email}{row.department_name ? ` · ${row.department_name}` : ''}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${row.trend ? TREND_CLASS[row.trend] : 'bg-[#EEF1F2] text-muted'}`}
                    title="Last 30 days compared with the 30 days before"
                  >
                    {row.trend ? trendText(row.trend) : 'No trend yet'}
                  </span>
                </div>

                <div className="grid gap-4 p-5">
                  <div className="flex flex-wrap gap-1.5">
                    {row.sections.length === 0 ? (
                      <span className="text-xs text-muted">No sections assigned</span>
                    ) : (
                      row.sections.map((section) => (
                        <span key={section.id} className="rounded-full bg-soft-blue px-2.5 py-1 text-xs text-ocean">{section.label}</span>
                      ))
                    )}
                  </div>

                  <div>
                    <p className="mb-1.5 text-sm text-text">
                      <strong className="text-navy">{row.response_count}</strong> responses
                      {row.last_feedback_at ? ` · latest ${formatShortDate(row.last_feedback_at)}` : ''}
                    </p>
                    {percents ? (
                      <>
                        <div
                          className="flex h-3 w-full gap-[2px] overflow-hidden rounded"
                          role="img"
                          aria-label={SENTIMENT_ORDER.map((key) => `${SENTIMENT_LABELS[key]} ${percents[key]}%`).join(', ')}
                        >
                          {[...SENTIMENT_ORDER].reverse().filter((key) => (counts?.[key] ?? 0) > 0).map((key) => (
                            <div key={key} className="h-full" style={{ width: `${percents[key]}%`, background: SENTIMENT_COLOURS[key] }} />
                          ))}
                        </div>
                        <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted">
                          {[...SENTIMENT_ORDER].reverse().map((key) => (
                            <span key={key} className="inline-flex items-center gap-1">
                              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SENTIMENT_COLOURS[key] }} aria-hidden="true" />
                              {SENTIMENT_LABELS[key]} {percents[key]}%
                            </span>
                          ))}
                        </p>
                      </>
                    ) : (
                      <p className="rounded-lg bg-[#F5F8F7] p-2.5 text-xs text-muted">{responsesNeededText(row)}</p>
                    )}
                  </div>

                  {row.top_issues && row.top_issues.length > 0 && (
                    <div>
                      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">Most raised by students</p>
                      <ul className="grid gap-1 text-sm text-text">
                        {row.top_issues.map((issue) => (
                          <li key={issue.category} className="flex justify-between gap-3">
                            <span>{issue.category}</span>
                            <span className="text-muted">{issue.count}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-sm text-text">
                    Actions on their feedback: <strong className="text-navy">{row.actions_completed}</strong> of{' '}
                    {row.actions_total} completed
                  </p>

                  {editing && (
                    <div className="grid gap-2">
                      <SectionPicker
                        sections={sections.filter((section) => !row.department_id || section.department_id === row.department_id)}
                        selected={editSections}
                        onChange={setEditSections}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === row.teacher_id}
                          onClick={() => void saveSections(row.teacher_id)}
                          className="rounded-lg bg-teal px-3 py-2 text-xs font-bold text-white hover:bg-teal-dark disabled:opacity-60"
                        >
                          Save sections
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-border px-3 py-2 text-xs font-bold text-text"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                    {!editing && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(row.teacher_id)
                          setEditSections(row.sections.map((section) => section.id))
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-bold text-teal-dark hover:bg-soft-teal"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit sections
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === row.teacher_id}
                      onClick={() => void setActive(row)}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-bold text-text hover:bg-[#F5F8F7] disabled:opacity-60"
                    >
                      {row.is_active ? (
                        <><UserX className="h-3.5 w-3.5" aria-hidden="true" /> Pause access</>
                      ) : (
                        <><UserCheck className="h-3.5 w-3.5" aria-hidden="true" /> Restore access</>
                      )}
                    </button>
                  </div>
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
