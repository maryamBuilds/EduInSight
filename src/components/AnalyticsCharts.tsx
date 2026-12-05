import { useState, type ReactNode } from 'react'
import { PRIORITY_LABELS, SENTIMENT_LABELS } from '@/lib/constants'
import {
  PRIORITY_CHART_COLOURS,
  PRIORITY_ORDER,
  SENTIMENT_COLOURS,
  SENTIMENT_ORDER,
  sentimentPercents,
  type PriorityCounts,
  type SentimentCounts,
  type TeacherFeedbackSummary,
  type WeeklySentimentBucket,
} from '@/lib/analytics'

// Shared pieces ---------------------------------------------------------------

function ChartCard({
  title,
  subtitle,
  children,
  table,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  /** Accessible table view of the same numbers. */
  table?: ReactNode
}) {
  const [showTable, setShowTable] = useState(false)
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-[18px]">
        <div>
          <h3 className="m-0 text-[19px] text-navy">{title}</h3>
          {subtitle && <p className="mt-1 text-xs text-muted">{subtitle}</p>}
        </div>
        {table && (
          <button
            type="button"
            onClick={() => setShowTable((value) => !value)}
            aria-pressed={showTable}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-ocean hover:bg-gray-50"
          >
            {showTable ? 'Show chart' : 'Show table'}
          </button>
        )}
      </div>
      <div className="p-5">{showTable && table ? table : children}</div>
    </section>
  )
}

function Legend({ items }: { items: { label: string; colour: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text" aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: item.colour }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

function EmptyChart({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted">{children}</p>
}

const tableClass = 'w-full border-collapse text-sm'
const thClass = 'border-b border-border px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-muted'
const tdClass = 'border-b border-border px-2 py-2 text-text'

const SENTIMENT_LEGEND = SENTIMENT_ORDER.map((key) => ({
  label: SENTIMENT_LABELS[key],
  colour: SENTIMENT_COLOURS[key],
}))

// Sentiment breakdown -----------------------------------------------------------

export function SentimentBreakdownCard({
  counts,
  subtitle = 'AI-analysed feedback · AI labels are suggestions for human review',
}: {
  counts: SentimentCounts
  subtitle?: string
}) {
  const percents = sentimentPercents(counts)
  const table = (
    <table className={tableClass}>
      <thead>
        <tr><th className={thClass}>Sentiment</th><th className={thClass}>Feedback</th><th className={thClass}>Share</th></tr>
      </thead>
      <tbody>
        {SENTIMENT_ORDER.map((key) => (
          <tr key={key}>
            <td className={tdClass}>{SENTIMENT_LABELS[key]}</td>
            <td className={tdClass}>{counts[key]}</td>
            <td className={tdClass}>{percents[key]}%</td>
          </tr>
        ))}
        <tr><td className={`${tdClass} font-bold`}>Total</td><td className={`${tdClass} font-bold`}>{counts.total}</td><td className={tdClass}>100%</td></tr>
      </tbody>
    </table>
  )

  return (
    <ChartCard title="Sentiment Breakdown" subtitle={subtitle} table={counts.total > 0 ? table : undefined}>
      {counts.total === 0 ? (
        <EmptyChart>No analysed feedback yet.</EmptyChart>
      ) : (
        <>
          <p className="mb-4 text-sm text-muted">
            <strong className="text-2xl text-navy">{percents.negative}%</strong> negative · {counts.total} analysed
          </p>
          <div
            className="flex h-6 w-full gap-[2px] overflow-hidden rounded"
            role="img"
            aria-label={SENTIMENT_ORDER.map((key) => `${SENTIMENT_LABELS[key]} ${counts[key]} (${percents[key]}%)`).join(', ')}
          >
            {SENTIMENT_ORDER.filter((key) => counts[key] > 0).map((key) => (
              <div
                key={key}
                className="motion-grow-x h-full first:rounded-l last:rounded-r"
                style={{ width: `${(counts[key] / counts.total) * 100}%`, background: SENTIMENT_COLOURS[key] }}
                title={`${SENTIMENT_LABELS[key]}: ${counts[key]} (${percents[key]}%)`}
              />
            ))}
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-3">
            {SENTIMENT_ORDER.map((key) => (
              <div key={key} className="rounded-lg bg-[#F7F8F6] p-3">
                <dt className="flex items-center gap-1.5 text-xs font-bold text-muted">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SENTIMENT_COLOURS[key] }} aria-hidden="true" />
                  {SENTIMENT_LABELS[key]}
                </dt>
                <dd className="mt-1 text-lg font-bold text-navy">
                  {counts[key]} <span className="text-xs font-semibold text-muted">· {percents[key]}%</span>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </ChartCard>
  )
}

// Sentiment trend ---------------------------------------------------------------

export function SentimentTrendCard({ buckets }: { buckets: WeeklySentimentBucket[] }) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.total))
  const total = buckets.reduce((sum, bucket) => sum + bucket.total, 0)
  const table = (
    <table className={tableClass}>
      <thead>
        <tr>
          <th className={thClass}>Week of</th>
          {SENTIMENT_ORDER.map((key) => <th key={key} className={thClass}>{SENTIMENT_LABELS[key]}</th>)}
          <th className={thClass}>Total</th>
        </tr>
      </thead>
      <tbody>
        {buckets.map((bucket) => (
          <tr key={bucket.weekStart}>
            <td className={tdClass}>{bucket.label}</td>
            {SENTIMENT_ORDER.map((key) => <td key={key} className={tdClass}>{bucket[key]}</td>)}
            <td className={`${tdClass} font-bold`}>{bucket.total}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )

  return (
    <ChartCard
      title="Sentiment Over Time"
      subtitle={`Analysed feedback per week · last ${buckets.length} weeks`}
      table={table}
    >
      {total === 0 ? (
        <EmptyChart>No analysed feedback in the last {buckets.length} weeks.</EmptyChart>
      ) : (
        <>
          <div className="mb-3"><Legend items={SENTIMENT_LEGEND} /></div>
          <div
            className="flex h-56 items-stretch gap-1.5 border-b border-[#CCD6D9] sm:gap-3"
            role="img"
            aria-label={buckets.map((bucket) => `Week of ${bucket.label}: ${bucket.negative} negative, ${bucket.neutral} neutral, ${bucket.positive} positive`).join('; ')}
          >
            {buckets.map((bucket) => (
              <div
                key={bucket.weekStart}
                className="group flex min-w-0 flex-1 flex-col justify-end"
                title={`Week of ${bucket.label}: ${bucket.negative} negative, ${bucket.neutral} neutral, ${bucket.positive} positive`}
              >
                <span className={`mb-1 text-center text-xs font-bold ${bucket.total > 0 ? 'text-navy' : 'text-[#A9B5B8]'}`}>
                  {bucket.total}
                </span>
                <div
                  className="motion-grow-y flex w-full flex-col-reverse gap-[2px] group-hover:opacity-90"
                  style={{ height: bucket.total > 0 ? `${(bucket.total / max) * 85}%` : 3 }}
                >
                  {bucket.total === 0 ? (
                    <div className="h-full w-full bg-[#E3E9EA]" />
                  ) : (
                    SENTIMENT_ORDER.filter((key) => bucket[key] > 0).map((key) => (
                      <div
                        key={key}
                        className="w-full last:rounded-t"
                        style={{ flexGrow: bucket[key], flexBasis: 0, minHeight: 3, background: SENTIMENT_COLOURS[key] }}
                      />
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5 sm:gap-3">
            {buckets.map((bucket) => (
              <span key={bucket.weekStart} className="min-w-0 flex-1 truncate text-center text-[11px] text-muted">
                {bucket.label}
              </span>
            ))}
          </div>
        </>
      )}
    </ChartCard>
  )
}

// Priority breakdown ------------------------------------------------------------

export function PriorityBreakdownCard({
  counts,
  subtitle = 'Grouped issues by priority',
}: {
  counts: PriorityCounts
  subtitle?: string
}) {
  const max = Math.max(1, ...PRIORITY_ORDER.map((key) => counts[key]))
  const table = (
    <table className={tableClass}>
      <thead>
        <tr><th className={thClass}>Priority</th><th className={thClass}>Issues</th><th className={thClass}>Share</th></tr>
      </thead>
      <tbody>
        {PRIORITY_ORDER.map((key) => (
          <tr key={key}>
            <td className={tdClass}>{PRIORITY_LABELS[key]}</td>
            <td className={tdClass}>{counts[key]}</td>
            <td className={tdClass}>{counts.total > 0 ? Math.round((counts[key] / counts.total) * 100) : 0}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )

  return (
    <ChartCard title="Issues by Priority" subtitle={subtitle} table={counts.total > 0 ? table : undefined}>
      {counts.total === 0 ? (
        <EmptyChart>No grouped issues yet.</EmptyChart>
      ) : (
        <div className="grid gap-3">
          {PRIORITY_ORDER.map((key) => (
            <div key={key} className="grid grid-cols-[64px_1fr_40px] items-center gap-3 text-sm">
              <strong className="text-text">{PRIORITY_LABELS[key]}</strong>
              <div className="h-5 rounded bg-[#F1F4F4]">
                {counts[key] > 0 && (
                  <div
                    className="motion-grow-x h-full rounded-r"
                    style={{ width: `${(counts[key] / max) * 100}%`, background: PRIORITY_CHART_COLOURS[key] }}
                    title={`${PRIORITY_LABELS[key]}: ${counts[key]}`}
                  />
                )}
              </div>
              <span className="text-right font-bold text-navy">{counts[key]}</span>
            </div>
          ))}
          <p className="mt-1 text-xs text-muted">{counts.total} grouped issues in total</p>
        </div>
      )}
    </ChartCard>
  )
}

// Feedback by teacher -----------------------------------------------------------

export function TeacherFeedbackCard({ rows }: { rows: TeacherFeedbackSummary[] }) {
  const max = Math.max(1, ...rows.map((row) => row.total))
  return (
    <ChartCard
      title="Feedback by Teacher"
      subtitle="Feedback from each teacher's assigned sections. Concerns about teachers and other restricted feedback are never counted."
    >
      {rows.length === 0 ? (
        <EmptyChart>No teachers are assigned to sections yet.</EmptyChart>
      ) : (
        <>
          <div className="mb-3"><Legend items={SENTIMENT_LEGEND} /></div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Teacher</th>
                  <th className={thClass}>Sections</th>
                  <th className={thClass}>Feedback</th>
                  <th className={thClass}>Last 30 days</th>
                  <th className={`${thClass} min-w-[180px]`}>Sentiment</th>
                  <th className={thClass}>Negative</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.teacherId}>
                    <td className={`${tdClass} font-semibold`}>{row.teacherName}</td>
                    <td className={tdClass}>{row.sectionCount}</td>
                    <td className={tdClass}>
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-16 rounded-full bg-[#E8EEEE]" aria-hidden="true">
                          <div className="h-full rounded-full bg-teal" style={{ width: `${(row.total / max) * 100}%` }} />
                        </div>
                        <strong className="text-navy">{row.total}</strong>
                      </div>
                    </td>
                    <td className={tdClass}>{row.last30Days}</td>
                    <td className={tdClass}>
                      {row.sentiment.total === 0 ? (
                        <span className="text-xs text-muted">Not analysed yet</span>
                      ) : (
                        <div
                          className="flex h-3 w-full gap-[2px] overflow-hidden rounded"
                          role="img"
                          aria-label={`${row.sentiment.negative} negative, ${row.sentiment.neutral} neutral, ${row.sentiment.positive} positive`}
                          title={`${row.sentiment.negative} negative · ${row.sentiment.neutral} neutral · ${row.sentiment.positive} positive`}
                        >
                          {SENTIMENT_ORDER.filter((key) => row.sentiment[key] > 0).map((key) => (
                            <div
                              key={key}
                              className="h-full"
                              style={{ width: `${(row.sentiment[key] / row.sentiment.total) * 100}%`, background: SENTIMENT_COLOURS[key] }}
                            />
                          ))}
                        </div>
                      )}
                    </td>
                    <td className={tdClass}>{row.negativePercent == null ? '—' : `${row.negativePercent}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </ChartCard>
  )
}
