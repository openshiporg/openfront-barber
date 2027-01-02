import { PageContainer } from '@/features/dashboard/components/PageContainer'
import { keystoneClient } from '@/features/dashboard/lib/keystoneClient'
import { businessDateParts } from '@/features/shared/business-time'
import { Notice, money } from '../lib/ui'
import { TodayControls } from './TodayControls'
import { RefundControls } from './RefundControls'
import Link from 'next/link'

type Row = { id: string; startsAt: string; serviceNameSnapshot: string | null; priceCents: number; depositCents: number; status: string; paymentStatus: string; source: string; clientNotes: string | null; client: { fullName: string | null; phone: string | null; preferences: string | null } | null }
type Done = { id: string; startsAt: string; serviceNameSnapshot: string | null; paymentStatus: string; client: { fullName: string | null } | null; payments: Array<{ kind: string; amountCents: number; productsCents: number; tipCents: number; method: string; reason: string | null }>; productSales: Array<{ id: string }> }
const sum = (rows: Done['payments']) => rows.reduce((n, r) => n + r.amountCents + r.productsCents + r.tipCents, 0)

const crumbs = [{ type: 'link' as const, label: 'Dashboard', href: '/dashboard' }, { type: 'page' as const, label: 'Today' }]

type PageParams = { open?: string | string[]; completed?: string | string[] }
function pageNumber(value: string | string[] | undefined) {
  return typeof value === 'string' && /^[1-9]\d{0,6}$/.test(value) ? Number(value) : 1
}

function visitPage<T>(rows: T[], size: number, section: 'open' | 'completed', pages: Record<'open' | 'completed', number>) {
  const current = pages[section]
  const href = (page: number) => {
    const next = { ...pages, [section]: page }
    return `?open=${next.open}&completed=${next.completed}#${section}`
  }
  return {
    rows: rows.slice(0, size),
    previous: current > 1 ? href(current - 1) : null,
    next: rows.length > size ? href(current + 1) : null,
    first: current > 2 ? href(1) : null,
    current,
  }
}

export default async function TodayPage({ searchParams }: { searchParams?: Promise<PageParams> }) {
  const params = await searchParams
  const pages = { open: pageNumber(params?.open), completed: pageNumber(params?.completed) }
  const result = await keystoneClient<{ barberProfiles: Array<{ businessName: string; slug: string; timezone: string }>; appointments: Row[]; completed: Done[]; products: Array<{ id: string; name: string; priceCents: number; stock: number }> }>(`
    query($openSkip: Int!, $completedSkip: Int!) {
      barberProfiles { businessName slug timezone }
      appointments(where: { status: { in: [requested, confirmed] } }, orderBy: [{ startsAt: asc }, { id: asc }], take: 61, skip: $openSkip) {
        id startsAt serviceNameSnapshot priceCents depositCents status paymentStatus source clientNotes
        client { fullName phone preferences }
      }
      completed: appointments(where: { status: { equals: completed } }, orderBy: [{ startsAt: desc }, { id: desc }], take: 16, skip: $completedSkip) {
        id startsAt serviceNameSnapshot paymentStatus client { fullName }
        payments(where: { status: { equals: paid } }) { kind amountCents productsCents tipCents method reason }
        productSales { id }
      }
      products(where: { active: { equals: true } }, orderBy: { name: asc }) { id name priceCents stock }
    }`, { openSkip: (pages.open - 1) * 60, completedSkip: (pages.completed - 1) * 15 })
  const profile = result.success ? result.data.barberProfiles[0] : null
  // A failed read does not mean the business is missing: never send an existing barber to setup.
  if (!result.success) {
    return (
      <PageContainer title="Today" breadcrumbs={crumbs}>
        <div className="flex flex-col gap-3 px-4 pb-24 md:px-6">
          <h1 className="text-xl font-semibold tracking-tight">Today</h1>
          <Notice tone="alert">Appointments could not be loaded. <a className="underline" href={`?open=${pages.open}&completed=${pages.completed}`}>Try again</a></Notice>
        </div>
      </PageContainer>
    )
  }
  if (!profile) {
    return (
      <PageContainer title="Today" breadcrumbs={crumbs}>
        <div className="flex flex-col gap-3 px-4 pb-24 md:px-6">
          <h1 className="text-xl font-semibold tracking-tight">Today</h1>
          <Notice>Set up your business to take bookings. <Link className="underline" href="/dashboard/platform/setup">Set up business</Link></Notice>
        </div>
      </PageContainer>
    )
  }
  const tz = profile.timezone
  // Both lists reach into other years, where a day and month alone could be either one.
  const day = (iso: string) => {
    const thisYear = businessDateParts(iso, tz).year === businessDateParts(new Date(), tz).year
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: thisYear ? undefined : 'numeric' }).format(new Date(iso))
  }
  const time = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
  const active = visitPage(result.data.appointments, 60, 'open', pages)
  const rows = active.rows
  const finished = visitPage(result.data.completed, 15, 'completed', pages)
  const completed = finished.rows
  const products = result.data.products
  return (
    <PageContainer title="Today" breadcrumbs={crumbs}>
      <div className="flex min-w-0 flex-col gap-4 px-4 pb-24 md:px-6">
        <div className="flex flex-col gap-1">
          <h1 id="open" tabIndex={-1} className="scroll-mt-20 text-xl font-semibold tracking-tight">Open appointments</h1>
          <p className="text-sm text-muted-foreground">Your booking page: <Link className="underline" href={`/book/${profile.slug}`}>/book/{profile.slug}</Link></p>
        </div>
        {!rows.length ? <p className="py-4 text-sm text-muted-foreground">{active.previous ? 'No open appointments on this page.' : 'No open appointments. Share your booking page or add one from Models → Appointments.'}</p> : (
          <ul className="grid gap-3">
            {rows.map((a) => (
              <li key={a.id} id={`visit-${a.id}`} tabIndex={-1} className="grid min-w-0 scroll-mt-20 gap-3 rounded-md border p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="min-w-0 font-medium">{day(a.startsAt)} · {time(a.startsAt)} · {a.serviceNameSnapshot || 'Appointment'}</p>
                  <p className="text-sm tabular-nums">{money(a.priceCents)}{a.paymentStatus === 'deposit_paid' ? ` · ${money(a.depositCents)} deposit paid` : ''}</p>
                </div>
                <p className="text-sm text-muted-foreground">{a.client?.fullName || 'Client'}{a.client?.phone ? ` · ${a.client.phone}` : ''}{a.status === 'requested' ? (a.paymentStatus === 'unpaid' && a.depositCents > 0 && a.source === 'online' ? ' · waiting on deposit' : ' · requested') : ''}</p>
                {a.clientNotes ? <p className="text-sm">“{a.clientNotes}”</p> : null}
                {a.client?.preferences ? <p className="text-sm text-muted-foreground">Remember: {a.client.preferences}</p> : null}
                <TodayControls id={a.id} priceCents={a.priceCents} depositPaid={a.paymentStatus === 'deposit_paid'} products={products} />
              </li>
            ))}
          </ul>
        )}
        <VisitLinks label="Open appointments" page={active} />
        {completed.length || finished.previous ? (
          <div className="grid gap-3">
            <h2 id="completed" className="scroll-mt-20 text-lg font-semibold tracking-tight">Completed visits</h2>
            {!completed.length ? <p>No completed visits on this page.</p> : null}
            <ul className="grid gap-3">
              {completed.map((a) => {
                const paid = sum(a.payments.filter((p) => p.kind !== 'refund')); const back = sum(a.payments.filter((p) => p.kind === 'refund'))
                return (
                  <li key={a.id} className="grid min-w-0 gap-2 rounded-md border p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="min-w-0 font-medium">{day(a.startsAt)} · {time(a.startsAt)} · {a.serviceNameSnapshot || 'Appointment'} · {a.client?.fullName || 'Client'}</p>
                      <p className="text-sm tabular-nums">Paid {money(paid)}{back ? ` · Refunded ${money(back)}` : ''}</p>
                    </div>
                    <RefundControls id={a.id} remainingCents={paid - back} hasProducts={a.productSales.length > 0} />
                  </li>
                )
              })}
            </ul>
            <VisitLinks label="Completed visits" page={finished} />
          </div>
        ) : null}
      </div>
    </PageContainer>
  )
}

function VisitLinks({ label, page }: { label: string; page: ReturnType<typeof visitPage> }) {
  if (!page.previous && !page.next) return null
  const link = 'inline-flex min-h-11 items-center px-3 underline'
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-2 text-sm">
      {page.first && <Link href={page.first} prefetch={false} className={link}>First</Link>}
      {page.previous && <Link href={page.previous} prefetch={false} className={link}>Previous</Link>}
      <span aria-current="page">Page {page.current}</span>
      {page.next && <Link href={page.next} prefetch={false} className={link}>Next</Link>}
    </nav>
  )
}
