// Runs against a real Postgres (DATABASE_URL, migrations applied). Skipped without one. Cash visits only: the
// Stripe leg is proven on the live deployment with a real test-key payment.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PrismaClient } from '@prisma/client'

import { checkoutAppointment, earnings, refundVisit } from './staffCommands'

const role = { id: 'r', name: 'Barber', canSeeOtherPeople: false, canEditOtherPeople: false, canManagePeople: false, canManageRoles: false, canAccessDashboard: true, canManageBusiness: true, canManageClients: true, canManageAppointments: true, canManagePayments: true, canViewEarnings: true }
const session = (itemId: string, over: Partial<typeof role> = {}) => ({ itemId, listKey: 'User', data: { name: 'T', role: { ...role, ...over } } })

test('refund of a completed visit', { skip: !process.env.DATABASE_URL }, async () => {
  const prisma = new PrismaClient()
  const tag = Math.random().toString(36).slice(2, 8)
  try {
    const mk = async (n: string) => {
      const u = await prisma.user.create({ data: { name: n, email: `${n}-${tag}@example.com`, password: 'x'.repeat(12) } as never })
      const p = await prisma.barberProfile.create({ data: { ownerId: u.id, businessName: n, slug: `${n}-${tag}`, timezone: 'America/Chicago' } as never })
      return { u, p }
    }
    const a = await mk('alpha'); const b = await mk('bravo')
    const product = await prisma.product.create({ data: { profileId: a.p.id, name: 'Clay', priceCents: 2000, stock: 5 } })
    const appt = await prisma.appointment.create({ data: { profileId: a.p.id, startsAt: new Date(), serviceNameSnapshot: 'Cut', priceCents: 4000, status: 'confirmed' } })
    const s = session(a.u.id)
    await checkoutAppointment(prisma, s as never, { appointmentId: appt.id, method: 'cash', tipCents: 500, products: [{ productId: product.id, quantity: 1 }] })
    const range = [new Date(Date.now() - 3_600_000), new Date(Date.now() + 3_600_000)] as const
    assert.equal((await earnings(prisma, s as never, ...range)).servicesCents, 4000)
    // paid: 4000 service + 2000 product + 500 tip = 6500
    const refund = (amountCents: number, key: string, who = s, restock = false) => refundVisit(prisma, who as never, { appointmentId: appt.id, amountCents, reason: 'Unhappy', idempotencyKey: key, restock })

    await assert.rejects(refund(100, 'k-denied-1', session(a.u.id, { canManagePayments: false })), /role does not allow/)
    await assert.rejects(refund(100, 'k-other-1', session(b.u.id)), /not found/)
    await assert.rejects(refund(0, 'k-zero-1'), /above zero/)
    await assert.rejects(refund(650_1, 'k-over-001'), /at most \$65\.00/)

    const first = await refund(1500, 'k-first-001')
    assert.equal(first.refundedCents, 1500); assert.equal(first.remainingCents, 5000)
    const again = await refund(1500, 'k-first-001') // double press
    assert.equal(again.alreadyDone, true)
    assert.equal(await prisma.payment.count({ where: { appointmentId: appt.id, kind: 'refund' } }), 1)
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).paymentStatus, 'partially_refunded')
    assert.equal((await earnings(prisma, s as never, ...range)).servicesCents, 2500)

    await assert.rejects(refund(5001, 'k-over-002'), /at most \$50\.00/)
    const rest = await refund(5000, 'k-rest-0001', s, true)
    assert.equal(rest.fullyRefunded, true)
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).paymentStatus, 'refunded')
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock, 5)
    await assert.rejects(refund(100, 'k-after-001'), /already fully refunded/)
    const e = await earnings(prisma, s as never, ...range)
    assert.deepEqual([e.servicesCents, e.productsCents, e.tipsCents], [0, 0, 0])
    assert.equal(e.refundedCents, 6500)
    // an open visit cannot be refunded here
    const open = await prisma.appointment.create({ data: { profileId: a.p.id, startsAt: new Date(), priceCents: 1000, status: 'confirmed' } })
    await assert.rejects(refundVisit(prisma, s as never, { appointmentId: open.id, amountCents: 100, reason: 'x', idempotencyKey: 'k-open-0001' }), /completed visit/)
  } finally { await prisma.$disconnect() }
})
