import { midSentence } from '@/lib/founder/text'
import type { FounderReport as Report, Quote, ReportTheme } from '@/lib/founder/types'
import type { ReactNode } from 'react'
import s from './FounderReport.module.css'

const MAX_STARS = 5

const formatDay = (date: string | null) => date
  ? new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
  : 'unknown date'

function QuoteCard({ quote }: { quote: Quote }) {
  const stars = quote.rating ?? 0
  return (
    <blockquote className={s.quote}>
      <p>{quote.text}</p>
      <footer>
        {stars > 0 && <span className={s.stars} role="img" aria-label={`${stars} out of 5 stars`}>{'★'.repeat(stars)}<i>{'★'.repeat(MAX_STARS - stars)}</i></span>} {formatDay(quote.date)}
      </footer>
    </blockquote>
  )
}

function Quotes({ quotes, show = 2 }: { quotes: Quote[]; show?: number }) {
  const hidden = quotes.slice(show)
  return (
    <>
      {quotes.slice(0, show).map(q => <QuoteCard key={q.reviewId} quote={q} />)}
      {hidden.length > 0 && (
        <details className={s.more}>
          <summary>Show {hidden.length} more {hidden.length === 1 ? 'review' : 'reviews'}</summary>
          {hidden.map(q => <QuoteCard key={q.reviewId} quote={q} />)}
        </details>
      )}
    </>
  )
}

function Section({ id, title, sub, children }: { id: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <section id={id} className={s.section}>
      <h2>{title}</h2>
      {sub && <p className={s.sub}>{sub}</p>}
      {children}
    </section>
  )
}

function Thin({ title, children }: { title: string; children?: ReactNode }) {
  return <div className={s.thin}><b>{title}</b> {children}</div>
}

function ThemeList({ themes, kind, read, largest }: { themes: ReportTheme[]; kind: 'praise' | 'complaint'; read: number; largest: number }) {
  if (!themes.length) return <Thin title="Not enough evidence to say.">No single {kind === 'praise' ? 'reason' : 'problem'} came up in enough reviews.</Thin>
  return themes.map(t => (
    <article key={t.name} className={s.item}>
      <div className={s.row}>
        <h3>{t.name}</h3>
        <span className={s.count}>{t.count} <small>of {read} reviews</small></span>
      </div>
      <div className={s.bar} aria-hidden="true"><span className={s[kind]} style={{ width: `${(t.count / largest) * 100}%` }} /></div>
      {t.finding && <p>{t.finding}</p>}
      <Quotes quotes={t.quotes} />
    </article>
  ))
}

function Fixes({ report }: { report: Report }) {
  if (!report.fixes.length) return <Thin title="No fix to suggest.">We could not prove a specific problem from these reviews.</Thin>
  return report.fixes.map((fix, i) => (
    <article key={fix.theme} className={s.item}>
      <h3>{i + 1}. {fix.action}</h3>
      <p><b>Why:</b> {fix.count} of {report.sample.read} reviews mention {midSentence(fix.theme)}. {fix.why}</p>
      {fix.check && <p><b>How to tell it worked:</b> {fix.check}</p>}
      <Quotes quotes={fix.quotes} show={1} />
    </article>
  ))
}

function Rivals({ app, report }: { app: string; report: Report }) {
  const { people, apps, quotes } = report.rivals
  if (!apps.length) return <Thin title="No rivals named.">None of the reviews we read compare {app} with another app.</Thin>
  return (
    <>
      <p className={s.sub}>{people} of {report.sample.read} reviewers {people === 1 ? 'says' : 'say'} another app is better than {app}, or that they are moving to it. A reviewer can name more than one.</p>
      <table className={s.table}>
        <thead><tr><th scope="col">App</th><th scope="col">Better, or moving to it</th><th scope="col">Worse</th></tr></thead>
        <tbody>{apps.map(a => <tr key={a.name}><th scope="row">{a.name}</th><td>{a.better}</td><td>{a.worse}</td></tr>)}</tbody>
      </table>
      <Quotes quotes={quotes} />
    </>
  )
}

export default function FounderReport({ app, category, report }: { app: string; category: string | null; report: Report }) {
  const { sample, staying, leaving, openings } = report
  const largest = Math.max(1, ...[...report.praise, ...report.complaints].map(t => t.count))
  const share   = (star: '1' | '5') => `${Math.round((sample.stars[star] / Math.max(1, sample.fetched)) * 100)}%`

  return (
    <div className={s.page}>
      <header className={s.header}>
        {category && <div className={s.category}>{category}</div>}
        <h1>{app}</h1>
        <p className={s.verdict}>{report.verdict}</p>
        <ul className={s.facts}>
          <li><b>{sample.read}</b> written reviews read</li>
          <li>Posted <b>{formatDay(sample.oldestDate)} to {formatDay(sample.newestDate)}</b></li>
          <li>Latest {sample.fetched} ratings: <b>{share('5')}</b> five-star, <b>{share('1')}</b> one-star</li>
        </ul>
      </header>
      <nav className={s.contents} aria-label="Report sections">
        <a href="#fix">What to fix first</a><a href="#choose">Why people choose it</a><a href="#complain">What makes them angry</a><a href="#rivals">Rivals</a><a href="#limits">What we can&apos;t tell</a>
      </nav>

      <Section id="fix" title="What to fix first" sub="Ranked by how many reviewers mention the problem. The fixes are our suggestions; the problems come from the reviews.">
        <Fixes report={report} />
      </Section>
      <Section id="choose" title="Why people choose it">
        <ThemeList themes={report.praise} kind="praise" read={sample.read} largest={largest} />
      </Section>
      <Section id="stay" title="Why they stay" sub={staying.isEnough ? `${staying.count} of ${sample.read} reviewers gave 4 or 5 stars and say they use ${app} regularly or have for a long time. In their words:` : undefined}>
        {staying.isEnough ? <Quotes quotes={staying.quotes} show={3} /> : (
          <Thin title="Not enough evidence to say.">
            Only {staying.count} of {sample.read} reviewers gave 4 or 5 stars and {staying.count === 1 ? 'says they use' : 'say they use'} {app} regularly or have for a long time. That&apos;s too few to explain why people stay.
          </Thin>
        )}
      </Section>
      <Section id="complain" title="What makes them angry">
        <ThemeList themes={report.complaints} kind="complaint" read={sample.read} largest={largest} />
      </Section>
      <Section id="leaving" title="Who says they are leaving" sub={leaving.count ? `At least ${leaving.count} of ${sample.read} reviewers ${leaving.count === 1 ? 'says they have' : 'say they have'} quit or switched, or are about to. Most people leave without writing a review, so treat these as examples, not a rate.` : undefined}>
        {leaving.count ? <Quotes quotes={leaving.quotes} show={3} /> : <Thin title="Nobody said so.">Most people leave without writing a review, so this does not mean nobody is.</Thin>}
      </Section>
      <Section id="rivals" title="Rivals people name"><Rivals app={app} report={report} /></Section>
      {openings.length > 0 && (
        <Section id="openings" title="Where a rival could win these users" sub={`Moments when ${app} lets people down, with an ad line a rival could use. Only use a line if your app really solves the problem.`}>
          {openings.map(o => (
            <article key={o.situation} className={s.item}>
              <p><b>Situation:</b> {o.situation}</p>
              {o.line && <p className={s.adLine}>“{o.line}”</p>}
              <Quotes quotes={o.quotes} show={1} />
            </article>
          ))}
        </Section>
      )}
      <Section id="limits" title="What we can't tell from reviews">
        <ul className={s.unknowns}>
          {report.unknowns.map(u => <li key={u}>{u}</li>)}
          <li>Whether any complaint is getting better or worse. This is one snapshot in time.</li>
        </ul>
        <p className={s.sub}>
          We took the latest {sample.fetched} Google Play ratings in India and read {sample.read} of the written ones, keeping the same mix of stars. We favour detailed reviews, so the counts describe the reviews we read, not all {app} users. AI sorted the reviews and wrote the short summaries. Quotes are full reviews, unedited except that phone numbers, emails and order numbers are hidden.
        </p>
      </Section>
    </div>
  )
}
