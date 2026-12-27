'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Btn, Field, Notice, inputClass } from '../lib/ui'
import { cancelAppointment, checkOut, noShow } from './actions'

type Product = { id: string; name: string; priceCents: number; stock: number }

export function TodayControls({ id, priceCents, depositPaid, products }: { id: string; priceCents: number; depositPaid: boolean; products: Product[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  // A finished visit leaves the list, taking the control just used and keyboard focus with it.
  const acted = useRef<{ control: HTMLElement; order: string[]; page: string; preventScroll: boolean } | null>(null)
  const keepPlace = () => {
    const control = document.activeElement as HTMLElement | null
    const card = control?.closest<HTMLElement>('li')
    // A mouse click need not focus the button; then there is no place to keep.
    if (!control || card?.id !== `visit-${id}`) { acted.current = null; return }
    const cards = [...(card.parentElement?.children ?? [])].map((item) => item.id)
    const at = cards.indexOf(card.id)
    acted.current = { control, order: [...cards.slice(at + 1), ...cards.slice(0, at).reverse()], page: window.location.href, preventScroll: !control.matches(':focus-visible') }
  }
  // Runs once the refreshed list has really dropped this visit. The next card takes focus, not a button, so pressing Enter again does nothing.
  // Not if they have moved on themselves, to another control or another page.
  useEffect(() => () => {
    const place = acted.current
    if (!place || document.activeElement !== document.body || window.location.href !== place.page) return
    const next = place.order.map((card) => document.getElementById(card)).find(Boolean) ?? document.getElementById('open')
    next?.focus({ preventScroll: place.preventScroll })
  }, [])
  // A refusal keeps the visit, but the button was disabled meanwhile, which also drops focus.
  useEffect(() => {
    if (pending || !error || !acted.current) return
    if (document.activeElement === document.body) acted.current.control.focus({ preventScroll: true })
    acted.current = null
  }, [pending, error])
  const run = (work: () => Promise<{ success: boolean; error: string | null }>) => {
    setError(null)
    keepPlace()
    start(async () => {
      const result = await work()
      if (!result.success) setError(result.error || 'This could not be completed.')
      else { setOpen(false); router.refresh() }
    })
  }
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>Check out</Btn>
        <Btn disabled={pending} onClick={() => run(() => noShow(id))}>No-show</Btn>
        <Btn variant="danger" disabled={pending} onClick={() => { if (window.confirm('Cancel this appointment? An online deposit is refunded.')) run(() => cancelAppointment(id, '')) }}>Cancel</Btn>
      </div>
      {open ? (
        <form
          className="grid gap-3 rounded-md border p-3 sm:grid-cols-2"
          onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); run(() => checkOut(form)) }}
        >
          <input type="hidden" name="id" value={id} />
          <Field label="Price ($)" hint={depositPaid ? 'The online deposit is taken off what is owed.' : undefined}><input name="price" type="number" inputMode="decimal" min="0" step="0.01" defaultValue={(priceCents / 100).toFixed(2)} className={inputClass} /></Field>
          <Field label="Tip ($)"><input name="tip" type="number" inputMode="decimal" min="0" step="0.01" defaultValue="0" className={inputClass} /></Field>
          <Field label="Paid with">
            <select name="method" className={inputClass} defaultValue="cash">
              <option value="cash">Cash</option><option value="card">Card</option><option value="transfer">Zelle / Venmo / Cash App</option>
            </select>
          </Field>
          {products.length ? (
            <Field label="Product sold">
              <select name="productId" className={inputClass} defaultValue="">
                <option value="">None</option>
                {products.filter((p) => p.stock > 0).map((p) => <option key={p.id} value={p.id}>{p.name} · ${(p.priceCents / 100).toFixed(2)}</option>)}
              </select>
            </Field>
          ) : null}
          <input type="hidden" name="quantity" value="1" />
          <div className="sm:col-span-2"><Btn type="submit" variant="primary" disabled={pending}>{pending ? 'Saving…' : 'Record payment'}</Btn></div>
        </form>
      ) : null}
      {error ? <Notice tone="alert">{error}</Notice> : null}
    </div>
  )
}
