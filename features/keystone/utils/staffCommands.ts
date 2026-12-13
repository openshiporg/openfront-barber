import type { Prisma, PrismaClient } from '@prisma/client'

import type { Session } from '../access'
import { CommandError, requireOwnProfile } from './business'
import { refundDeposit } from './commands'
import { refundPayment } from './paymentProviderAdapter'
import { money } from './business'

const METHODS = ['cash', 'card', 'transfer'] as const
type Method = (typeof METHODS)[number]
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

function cents(value: unknown, label: string) {
  const n = Number(value ?? 0)
  if (!Number.isSafeInteger(n) || n < 0 || n > 10_000_000) throw new CommandError(`${label} is not a valid amount.`)
  return n
}

/** The usual menu of an independent barber, offered at setup so the booking page is ready to share. Prices are editable. */
const STARTER_SERVICES = [
  { name: 'Haircut', description: 'Scissor or clipper cut, styled and lined up.', priceCents: 3500, durationMinutes: 30, depositCents: 1000, photoPath: '/images/barber/scissor-cut.webp' },
  { name: 'Skin fade', description: 'Fade down to the skin, blended by hand, with a line-up.', priceCents: 4000, durationMinutes: 45, depositCents: 1000, photoPath: '/images/barber/clipper-fade.webp' },
  { name: 'Cut and beard', description: 'Full haircut plus beard shape-up with a hot towel.', priceCents: 5500, durationMinutes: 60, depositCents: 1500, photoPath: '/images/barber/barber-at-work.webp' },
  { name: 'Beard trim', description: 'Beard shaped, lined and finished with oil.', priceCents: 2000, durationMinutes: 20, depositCents: 0, photoPath: '/images/barber/beard-detail.webp' },
  { name: 'Hot towel shave', description: 'Straight-razor shave with hot towels and balm.', priceCents: 4500, durationMinutes: 45, depositCents: 1500, photoPath: '/images/barber/chair-service.webp' },
]
const STARTER_PRODUCTS = [
  { name: 'Matte clay', priceCents: 2200, stock: 12 },
  { name: 'Beard oil', priceCents: 1800, stock: 10 },
  { name: 'Sea salt spray', priceCents: 1600, stock: 8 },
]

/** First-run setup: the signed-in user gets their business, weekly hours, a way to be paid and, if they want it, a starter menu. */
export async function setupBusiness(prisma: PrismaClient, session: Session | undefined, input: { businessName: string; slug: string; timezone: string; phone: string; location: string; workStyle: string; starterMenu?: boolean }) {
  if (!session) throw new CommandError('Sign in first.')
  const name = input.businessName.trim().slice(0, 120)
  const slug = input.slug.trim().toLowerCase()
  if (!name) throw new CommandError('Enter your business name.')
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) throw new CommandError('Booking address: 2 to 41 lowercase letters, numbers or hyphens.')
  try { new Intl.DateTimeFormat('en-US', { timeZone: input.timezone }) } catch { throw new CommandError('Choose a valid timezone.') }
  const workStyle = ['own_space', 'chair_rental', 'mobile'].includes(input.workStyle) ? input.workStyle : 'own_space'
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    if (await tx.barberProfile.findFirst({ where: { ownerId: session.itemId } })) throw new CommandError('Your business is already set up.')
    if (await tx.barberProfile.findUnique({ where: { slug } })) throw new CommandError('That booking address is taken. Try another.')
    const profile = await tx.barberProfile.create({
      data: {
        ownerId: session.itemId, businessName: name, slug, timezone: input.timezone, phone: input.phone.trim() || undefined, location: input.location.trim() || undefined, workStyle: workStyle as never,
        ...(input.starterMenu ? { photoPath: '/images/barber/barber-chair.webp' } : {}),
      },
    })
    if (input.starterMenu) {
      await tx.service.createMany({ data: STARTER_SERVICES.map((service, sortOrder) => ({ ...service, sortOrder, profileId: profile.id })) })
      await tx.product.createMany({ data: STARTER_PRODUCTS.map((product) => ({ ...product, profileId: profile.id })) })
    }
    await tx.weeklyHours.createMany({
      data: DAYS.map((dayOfWeek, i) => ({ profileId: profile.id, dayOfWeek: dayOfWeek as never, isWorking: i >= 2 && i <= 6, startMinute: 600, endMinute: 1080 })),
    })
    await tx.paymentProvider.create({ data: { profileId: profile.id, name: 'In person', code: 'pp_manual' } })
    await tx.paymentProvider.create({ data: { profileId: profile.id, name: 'Card online', code: 'pp_stripe', createPaymentFunction: 'stripe', capturePaymentFunction: 'stripe', refundPaymentFunction: 'stripe', getPaymentStatusFunction: 'stripe', generatePaymentLinkFunction: 'stripe', handleWebhookFunction: 'stripe' } })
    await tx.user.update({ where: { id: session.itemId }, data: { onboardingStatus: 'done' } })
    return { slug: profile.slug }
  }, { timeout: 30_000, maxWait: 10_000 })
}

/** Takes payment for a visit: service, products sold, tip. One payment per visit. */
export async function checkoutAppointment(prisma: PrismaClient, session: Session | undefined, input: { appointmentId: string; method: string; tipCents: number; products: Array<{ productId: string; quantity: number }>; priceCents?: number }) {
  if (!METHODS.includes(input.method as Method)) throw new CommandError('Choose how the client paid.')
  const tip = cents(input.tipCents, 'Tip')
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const profile = await requireOwnProfile(tx, session, 'canManagePayments')
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', 'barber-checkout', input.appointmentId)
    const a = await tx.appointment.findFirst({ where: { id: input.appointmentId, profileId: profile.id } })
    if (!a) throw new CommandError('Appointment not found.')
    if (!['requested', 'confirmed'].includes(a.status)) throw new CommandError('Only an open appointment can be checked out.')
    const price = input.priceCents === undefined ? a.priceCents : cents(input.priceCents, 'Price')
    const deposit = a.paymentStatus === 'deposit_paid' ? a.depositCents : 0
    let productsTotal = 0
    for (const line of input.products) {
      const qty = Number(line.quantity)
      if (!Number.isInteger(qty) || qty < 1 || qty > 100) throw new CommandError('Product quantity is not valid.')
      const product = await tx.product.findFirst({ where: { id: line.productId, profileId: profile.id, active: true } })
      if (!product) throw new CommandError('A product was not found.')
      const taken = await tx.product.updateMany({ where: { id: product.id, stock: { gte: qty } }, data: { stock: { decrement: qty } } })
      if (!taken.count) throw new CommandError(`Not enough ${product.name} in stock.`)
      const total = product.priceCents * qty
      productsTotal += total
      await tx.productSale.create({ data: { profileId: profile.id, productId: product.id, clientId: a.clientId, appointmentId: a.id, productNameSnapshot: product.name, quantity: qty, unitPriceCents: product.priceCents, totalCents: total } })
    }
    const due = Math.max(0, price - deposit)
    await tx.payment.create({ data: { profileId: profile.id, appointmentId: a.id, method: input.method as never, kind: 'service', amountCents: due, productsCents: productsTotal, tipCents: tip } })
    await tx.appointment.update({ where: { id: a.id }, data: { status: 'completed', paymentStatus: 'paid', priceCents: price } })
    if (a.clientId) await tx.client.update({ where: { id: a.clientId }, data: { lastVisitAt: new Date() } })
    return { due, tip, productsTotal }
  }, { isolationLevel: 'Serializable', timeout: 30_000, maxWait: 10_000 })
}

/** No-show: keeps a Stripe deposit; charges nothing else automatically. */
export async function markNoShow(prisma: PrismaClient, session: Session | undefined, appointmentId: string) {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const profile = await requireOwnProfile(tx, session, 'canManageAppointments')
    const a = await tx.appointment.findFirst({ where: { id: appointmentId, profileId: profile.id } })
    if (!a) throw new CommandError('Appointment not found.')
    if (!['requested', 'confirmed'].includes(a.status)) throw new CommandError('Only an open appointment can be marked a no-show.')
    await tx.appointment.update({ where: { id: a.id }, data: { status: 'no_show' } })
    return { depositKept: a.paymentStatus === 'deposit_paid' }
  })
}

/** Cancel by the barber; an online deposit is refunded through the provider. */
export async function cancelByBarber(prisma: PrismaClient, session: Session | undefined, appointmentId: string, reason: string) {
  const profile = await requireOwnProfile(prisma, session, 'canManageAppointments')
  const a = await prisma.appointment.findFirst({ where: { id: appointmentId, profileId: profile.id } })
  if (!a) throw new CommandError('Appointment not found.')
  if (!['requested', 'confirmed'].includes(a.status)) throw new CommandError('Only an open appointment can be cancelled.')
  if (a.paymentStatus === 'deposit_paid') await refundDeposit(prisma, a.id, profile.id)
  await prisma.appointment.update({ where: { id: a.id }, data: { status: 'cancelled', cancellationReason: reason.trim().slice(0, 300) || 'Cancelled by barber' } })
  return { refunded: a.paymentStatus === 'deposit_paid' }
}

/**
 * Earnings from settled payments, minus refunds given in the range, minus chair rent. A refund counts on the day it
 * was given (as card processors and E-commerce report it), against the same line it returns: services, then
 * products, then tips. Chair rent is a flat charge for the days a rental ran, so a refund does not change it.
 */
export async function earnings(prisma: PrismaClient, session: Session | undefined, from: Date, to: Date) {
  const profile = await requireOwnProfile(prisma, session, 'canViewEarnings')
  const where = { profileId: profile.id, status: 'paid' as const, paidAt: { gte: from, lt: to } }
  const taken = { ...where, kind: { not: 'refund' as const } }
  const given = { ...where, kind: 'refund' as const }
  const sums = { _sum: { amountCents: true as const, tipCents: true as const, productsCents: true as const } }
  const [sum, refundSum, byMethod, refundByMethod, visits, rentals] = await Promise.all([
    prisma.payment.aggregate({ where: taken, ...sums }),
    prisma.payment.aggregate({ where: given, ...sums }),
    prisma.payment.groupBy({ by: ['method'], where: taken, ...sums }),
    prisma.payment.groupBy({ by: ['method'], where: given, ...sums }),
    prisma.appointment.count({ where: { profileId: profile.id, status: 'completed', startsAt: { gte: from, lt: to } } }),
    prisma.chairRental.findMany({ where: { profileId: profile.id } }),
  ])
  // Rent counts only for the days a rental ran inside the range: from its start (or its creation) to its end. An
  // ended rental with no end date is taken to have ended when it was last changed.
  const rent = rentals.reduce((total, r) => {
    const runsFrom = Math.max(from.getTime(), (r.startsOn ?? r.createdAt).getTime())
    const runsTo = Math.min(to.getTime(), (r.endsOn ?? (r.status === 'ended' ? r.updatedAt : to)).getTime())
    const days = Math.max(0, (runsTo - runsFrom) / 86_400_000)
    return total + Math.round(r.rentCents * (days / (r.period === 'weekly' ? 7 : 30)))
  }, 0)
  const total = (row: { _sum?: { amountCents?: number | null; tipCents?: number | null; productsCents?: number | null } }) => (row._sum?.amountCents ?? 0) + (row._sum?.tipCents ?? 0) + (row._sum?.productsCents ?? 0)
  const methods = new Map<string, number>()
  for (const row of byMethod) methods.set(row.method, (methods.get(row.method) ?? 0) + total(row))
  for (const row of refundByMethod) methods.set(row.method, (methods.get(row.method) ?? 0) - total(row))
  return {
    servicesCents: (sum._sum.amountCents ?? 0) - (refundSum._sum.amountCents ?? 0),
    tipsCents: (sum._sum.tipCents ?? 0) - (refundSum._sum.tipCents ?? 0),
    productsCents: (sum._sum.productsCents ?? 0) - (refundSum._sum.productsCents ?? 0),
    refundedCents: total(refundSum), visits, rentCents: rent,
    byMethod: [...methods].map(([method, cents]) => ({ method, cents })),
  }
}

/**
 * Refunds money on a visit that is already completed and paid (an unhappy client after the cut). Full or partial,
 * any number of times, never more than was paid. Card money goes back through Stripe first (the deposit); the rest was
 * taken in person, so it is recorded as handed back. Each refund is its own Payment row linked to the payment it
 * returns, so earnings fall by exactly that amount. A service has no stock to return; products sold on the visit go
 * back on the shelf only when the whole visit is refunded and the barber chose to restock. The idempotency key makes
 * a double press refund once.
 */
export async function refundVisit(prisma: PrismaClient, session: Session | undefined, input: { appointmentId: string; amountCents: number; reason: string; idempotencyKey: string; restock?: boolean }) {
  const amount = Number(input.amountCents)
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 10_000_000) throw new CommandError('Enter a refund amount above zero.')
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  if (!reason) throw new CommandError('Say why you are refunding.')
  const key = String(input.idempotencyKey ?? '').trim()
  if (!/^[A-Za-z0-9-]{8,80}$/.test(key)) throw new CommandError('This refund could not be started. Reload and try again.')
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const profile = await requireOwnProfile(tx, session, 'canManagePayments')
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', 'barber-refund', input.appointmentId)
    const a = await tx.appointment.findFirst({ where: { id: input.appointmentId, profileId: profile.id } })
    if (!a) throw new CommandError('Appointment not found.')
    if (a.status !== 'completed') throw new CommandError('Only a completed visit can be refunded here. Cancel an open visit instead.')
    const rows = await tx.payment.findMany({ where: { appointmentId: a.id, profileId: profile.id, status: 'paid' }, orderBy: { paidAt: 'asc' } })
    const refunds = rows.filter((r) => r.kind === 'refund')
    const replay = refunds.filter((r) => r.idempotencyKey?.startsWith(`${key}:`))
    const sum = (list: typeof rows) => list.reduce((n, r) => n + r.amountCents + r.productsCents + r.tipCents, 0)
    const remainingOf = (source: (typeof rows)[number]) => {
      const back = refunds.filter((r) => r.refundOfId === source.id)
      return {
        amountCents: source.amountCents - back.reduce((n, r) => n + r.amountCents, 0),
        productsCents: source.productsCents - back.reduce((n, r) => n + r.productsCents, 0),
        tipCents: source.tipCents - back.reduce((n, r) => n + r.tipCents, 0),
      }
    }
    if (replay.length) {
      const refundedCents = sum(replay)
      return { refundedCents, remainingCents: sum(rows.filter((r) => r.kind !== 'refund')) - sum(refunds), fullyRefunded: a.paymentStatus === 'refunded', stripeRefundId: replay.find((r) => r.method === 'stripe')?.providerReference ?? null, alreadyDone: true }
    }
    // Card money first (the deposit), then what was taken in person.
    const sources = rows.filter((r) => r.kind === 'deposit' || r.kind === 'service').sort((x, y) => Number(y.method === 'stripe') - Number(x.method === 'stripe') || x.paidAt!.getTime() - y.paidAt!.getTime())
    const remaining = sources.reduce((n, r) => { const left = remainingOf(r); return n + left.amountCents + left.productsCents + left.tipCents }, 0)
    if (remaining <= 0) throw new CommandError('This visit is already fully refunded.')
    if (amount > remaining) throw new CommandError(`You can refund at most ${money(remaining, profile.currencyCode)} more on this visit.`)
    let left = amount
    let stripeRefundId: string | null = null
    for (const source of sources) {
      if (left <= 0) break
      const room = remainingOf(source)
      const take = Math.min(left, room.amountCents + room.productsCents + room.tipCents)
      if (take <= 0) continue
      const services = Math.min(take, room.amountCents)
      const products = Math.min(take - services, room.productsCents)
      const tip = take - services - products
      let reference: string | undefined
      if (source.method === 'stripe') {
        if (!source.providerReference) throw new CommandError('This online payment has no Stripe reference to refund.')
        try {
          const result = await refundPayment({ provider: { code: 'pp_stripe' }, paymentId: source.providerReference, amount: take, idempotencyKey: `visit-refund-${key}-${source.id}` }) as { status?: string; amount?: number; data?: { id?: string } }
          if (result.status !== 'refunded' || Number(result.amount) !== take || !result.data?.id) throw new Error('Stripe did not confirm the refund.')
          reference = result.data.id
          stripeRefundId = reference
        } catch (error) {
          console.error('[barber] visit refund failed at Stripe', error instanceof Error ? error.message : error)
          throw new CommandError(`Stripe could not refund ${money(take, profile.currencyCode)} to the card, so nothing was refunded. ${error instanceof Error ? error.message.replace(/^Error executing [^:]+: /, '') : ''}`.trim())
        }
      }
      await tx.payment.create({ data: {
        profileId: profile.id, appointmentId: a.id, method: source.method, kind: 'refund', status: 'paid', amountCents: services, productsCents: products, tipCents: tip,
        providerReference: reference, reason, idempotencyKey: `${key}:${source.kind}`, refundOfId: source.id,
      } })
      left -= take
    }
    const after = remaining - amount
    await tx.appointment.update({ where: { id: a.id }, data: { paymentStatus: after === 0 ? 'refunded' : 'partially_refunded' } })
    let restocked = false
    if (after === 0 && input.restock) {
      const sold = await tx.productSale.findMany({ where: { appointmentId: a.id, profileId: profile.id } })
      for (const line of sold) if (line.productId) await tx.product.updateMany({ where: { id: line.productId, profileId: profile.id }, data: { stock: { increment: line.quantity } } })
      restocked = sold.length > 0
    }
    return { refundedCents: amount, remainingCents: after, fullyRefunded: after === 0, stripeRefundId, restocked, alreadyDone: false }
  }, { timeout: 30_000, maxWait: 10_000 })
}
