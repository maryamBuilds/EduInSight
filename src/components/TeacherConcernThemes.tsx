import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { callRpcNoArgs, friendlyError } from '@/lib/rpc'
import { TEACHER_CONCERN_THEME_THRESHOLD } from '@/lib/constants'
import type { TeacherConcernThemeRow } from '@/lib/types'

/**
 * Teacher-facing summary of concerns raised about the teacher.
 *
 * Shows only anonymised themes chosen by an administrator, and only once at
 * least TEACHER_CONCERN_THEME_THRESHOLD different students in a section have
 * raised the same theme. The database (teacher_concern_themes) enforces
 * this; no text, dates or identities ever reach the browser.
 */
export function TeacherConcernThemes() {
  const [themes, setThemes] = useState<TeacherConcernThemeRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    callRpcNoArgs('teacher_concern_themes').then(({ data, error: rpcError }) => {
      if (!active) return
      if (rpcError) setError(friendlyError(rpcError.message))
      else setThemes(data ?? [])
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-white" aria-labelledby="concern-themes-heading">
      <div className="flex items-center gap-2 border-b border-border px-5 py-[18px]">
        <ShieldCheck className="h-5 w-5 text-teal-dark" aria-hidden="true" />
        <h3 id="concern-themes-heading" className="m-0 text-[19px] text-navy">Themes from student concerns</h3>
      </div>
      <div className="p-5">
        <p className="mb-4 text-sm leading-relaxed text-muted">
          Concerns about a teacher go to the head of department, not to the teacher. You see a general theme only after at least{' '}
          {TEACHER_CONCERN_THEME_THRESHOLD} students in a section raise it and an admin reviews it. Individual comments and names are never shown.
        </p>
        {loading ? (
          <p className="py-4 text-center text-sm text-muted">Loading…</p>
        ) : error ? (
          <p role="alert" className="rounded-lg bg-soft-red p-3 text-sm text-danger">{error}</p>
        ) : themes.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted">No themes to show.</p>
        ) : (
          <ul className="grid gap-3">
            {themes.map((item) => (
              <li
                key={`${item.course_section_id}-${item.theme}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-[#F7F8F6] px-4 py-3"
              >
                <span>
                  <strong className="block text-text">{item.theme}</strong>
                  <small className="text-muted">
                    {item.course_code ? `${item.course_code} — ` : ''}{item.course_name} · Section {item.section_name} · {item.semester}
                  </small>
                </span>
                <span className="rounded-full bg-soft-amber px-3 py-1 text-xs font-bold text-[#7A4D0F]">
                  Raised by {item.student_count} students
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
