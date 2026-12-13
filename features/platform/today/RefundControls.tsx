'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Btn, Field, Notice, inputClass, money } from '../lib/ui'
import { refundVisit } from './actions'

/** Refund (all or part) of a completed, paid visit. One idempotency key per attempt, so a double press refunds once. */
export function RefundControls({ id, remainingCents, hasProducts }: { id: string; remainingCents: number; hasProducts: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const key = useRef<string | null>(null)
  if (remainingCents <= 0) return null
  return (
    <div className="grid gap-2">
      <div><Btn aria-expanded={open} onClick={() => setOpen((v) => !v)}>Refund</Btn></div>
      {open ? (
        <form
          className="grid gap-3 rounded-md border p-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            key.current ||= crypto.randomUUID()
            setError(null)
            start(async () => {
              const result = await refundVisit({ id, amountCents: Math.round(Number(form.get('amount')) * 100), reason: String(form.get('reason') || ''), restock: form.get('restock') === 'on', idempotencyKey: key.current! })
              if (!result.success) { setError(result.error || 'The refund could not be completed.'); if (!/^(Enter|Say why|You can refund)/.test(result.error || '')) return; key.current = null; return }
              key.current = null; setOpen(false); setDone(`Refunded ${money(Number(result.data?.refundedCents ?? 0))}.`); router.refresh()
            })
          }}
        >
          <Field label="Refund amount ($)" hint={`Up to ${money(remainingCents)} more on this visit.`}><input name="amount" type="number" inputMode="decimal" min="0.01" max={(remainingCents / 100).toFixed(2)} step="0.01" defaultValue={(remainingCents / 100).toFixed(2)} required className={inputClass} /></Field>
          <Field label="Reason"><input name="reason" required maxLength={300} placeholder="Unhappy with the cut" className={inputClass} /></Field>
          {hasProducts ? <label className="flex items-center gap-2 text-sm sm:col-span-2"><input name="restock" type="checkbox" /> Return products sold on this visit to stock (only when the whole visit is refunded)</label> : null}
          <p className="text-xs text-muted-foreground sm:col-span-2">An online card deposit goes back to the card through Stripe. Money taken in person is recorded as handed back. Services have no stock to return.</p>
          <div className="sm:col-span-2"><Btn type="submit" variant="danger" disabled={pending}>{pending ? 'Refunding…' : 'Refund'}</Btn></div>
        </form>
      ) : null}
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {done ? <Notice>{done}</Notice> : null}
    </div>
  )
}
