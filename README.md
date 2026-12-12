![openfront-barber](.github/logo.svg)

> **Why this is separate from [Openfront Barbershop](https://github.com/openshiporg/openfront-barbershop):** Barber serves an independent business with its own clients, prices, bookings and earnings, including a barber who rents a chair inside someone else's shop. Barbershop serves the shop operator: shared chairs, employee schedules, walk-in queues, commissions and payroll. This product should exist because an independent barber's business and data must not depend on the shop's employee model; it is not a second shop-management application.

Openfront Barber is a self-hostable booking, payments and earnings application for the independent barber. Clients book from your own page and can pay a deposit by card. You keep your services, hours, time off, clients, products and tips in one dashboard, and see what you actually keep, including chair rent if you rent a chair.

## Demo

| | |
|---|---|
| **Product** | [Openfront Barber](https://openship.org/products/openfront-barber) |
| **Storefront** | [barber.openship.org](https://barber.openship.org) |
| **Dashboard** | [barber.openship.org/dashboard](https://barber.openship.org/dashboard) |
| **User** | `barber@openship.org` |
| **Password** | `MNrYj95SYYKaxqxIu-09cuq7wpHJ4kEB6Pg` |

## What you get

- **Your booking page** at `/book/your-address`: services, open times from your own hours and time off, and no double booking.
- **Deposits** through Stripe Checkout. The deposit is confirmed by reading the payment back from Stripe. A client who cancels from their booking link before your cancellation window (24 hours by default) gets the deposit refunded to their card automatically; so does any booking you cancel. A booking whose deposit is not paid in time stops holding its slot: set **Hold unpaid bookings for** in **Settings** (6 hours by default, 1 to 72). After that the booking is cancelled and the time opens for other clients, and the card page closes with it.
- **Today**: open appointments with client notes and preferences; check out with price, tip, product sold and how the client paid (cash, card, Zelle/Venmo/Cash App); mark no-shows.
- **Earnings**: services, tips and products for the last week, month or year, less chair rent.
- **Clients, services, hours, time off, products and chair rental** under Models. A barber only ever sees their own records.

## Setup

```bash
npm install
cp .env.example .env   # DATABASE_URL, SESSION_SECRET, optional STRIPE_SECRET_KEY
npm run dev
```

Open `/dashboard`, create your account, then **Settings** to choose your booking address and timezone. Leave **Start with a typical menu** ticked to begin with five services (with photos and deposits) and three retail products you can edit; your home page then shows your services, hours and a Book button. Set `STRIPE_SECRET_KEY` to take deposits online; without it clients are told to pay in person.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fopenshiporg%2Fopenfront-barber&env=DATABASE_URL%2CSESSION_SECRET)

## Development and deployment

- Node.js 22, PostgreSQL, and a random `SESSION_SECRET` of at least 32 characters are required. No built-in session secret is accepted.
- `npm run migrate:gen -- --name <name>` generates migrations; `npm run migrate` applies committed migrations. Never use `prisma db push`. For development checks use the shared Railway scratch database described in the migration skill, not a customer's database.
- `npm run build` builds Keystone and Next.js; `npm start` starts production. Set `APP_ORIGIN` to the canonical public HTTPS origin.
- `node --test tests/*.test.cjs` runs the security and dashboard regression suite; `npx tsc --noEmit` checks types.
- **Durable uploads:** upload business and service photos under Models. Uploads accept raster images, at most 5 MiB per request. Uploaded photos take precedence over `photoPath`; clearing the upload restores the URL fallback. With no bucket configured, files live in `UPLOADS_DIR` (default `./uploads`) and are served through `/api/images/<generated-name>`. **Mount that directory on persistent disk and back it up with PostgreSQL before deployment.** Do not store it in an ephemeral container filesystem. Multiple replicas require shared storage or S3.
- To use an existing S3-compatible bucket, configure `S3_BUCKET_NAME`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and optionally `S3_ENDPOINT`. No bucket is provisioned automatically. Signed image URLs are generated when public booking data is read.
- A cash/card-reader/transfer checkout records the barber's explicit attestation of payment already received; it does not charge a card reader or send a bank transfer. Only the Stripe adapter processes online card deposits. Never represent a cash-ledger QA record as a processed online card payment.

### Where to extend

`app/` contains thin route wrappers; public booking lives in `features/storefront`, operator screens in `features/platform`, data/access rules in `features/keystone/models` and `utils/ownership.ts`. Public and signed-in GraphQL commands are registered in `features/keystone/mutations/index.ts`; booking/Stripe deposit logic lives in `utils/commands.ts`, checkout/setup/earnings in `utils/staffCommands.ts`. Payments use `features/integrations/payment`; image storage is configured in `features/keystone/lib/image-storage.ts`. Add features in these slices, retain profile ownership and transaction boundaries, and add backend tests before new UI.

### Verification status (2026-12-10)

Not publicly launched. A local production build against shared scratch PostgreSQL exercised guest booking → signed-in cash checkout, tip, retail stock decrement, invalid-link refusal, duplicate-checkout refusal, and a real multipart photo upload that survived a server restart. This is not live-launch approval: online Stripe charge/refund, the full working-day review, and deployment on a live box remain gates. No hosting resources were created.

## The Openfront Ecosystem

Every Openfront is open source and self-hostable.

| Product | For | Repository | Demo | Docs |
|---|---|---|---|---|
| Openfront E-commerce | Online store: catalog, checkout, orders, fulfillment | [openfront](https://github.com/openshiporg/openfront) | [e-commerce.openship.org](https://e-commerce.openship.org) | [Docs](https://docs.openship.org/docs/openfront/ecommerce) |
| Openfront Restaurant | Online ordering, POS and kitchen display | [openfront-restaurant](https://github.com/openshiporg/openfront-restaurant) | [restaurant.openship.org](https://restaurant.openship.org) | [Docs](https://docs.openship.org/docs/openfront/restaurant) |
| Openfront Grocery | Grocery ordering, lots, expiry and pickup | [openfront-grocery](https://github.com/openshiporg/openfront-grocery) | [grocery.openship.org](https://grocery.openship.org) | [Docs](https://docs.openship.org/docs/openfront/grocery) |
| Openfront Gym | Memberships, classes, check-in and billing | [openfront-gym](https://github.com/openshiporg/openfront-gym) | [gym.openship.org](https://gym.openship.org) | [Docs](https://docs.openship.org/docs/openfront/gym) |
| Openfront Hotel | Reservations, front desk, housekeeping, folios | [openfront-hotel](https://github.com/openshiporg/openfront-hotel) | [hotel.openship.org](https://hotel.openship.org) | [Docs](https://docs.openship.org/docs/openfront/hotel) |
| Openfront Rental | Short-term rental bookings and calendars | [openfront-rental](https://github.com/openshiporg/openfront-rental) | [rental.openship.org](https://rental.openship.org) | [Docs](https://docs.openship.org/docs/openfront/rental) |
| Openfront Salon | Appointments, stylists and services | [openfront-salon](https://github.com/openshiporg/openfront-salon) | [salon.openship.org](https://salon.openship.org) | [Docs](https://docs.openship.org/docs/openfront/salon) |
| Openfront Barbershop | Bookings, walk-ins and barbers | [openfront-barbershop](https://github.com/openshiporg/openfront-barbershop) | [barbershop.openship.org](https://barbershop.openship.org) | [Docs](https://docs.openship.org/docs/openfront/barbershop) |
| **Openfront Barber** (this repository) | The barber who runs their own business | [openfront-barber](https://github.com/openshiporg/openfront-barber) | Not public yet | Not published yet |
| Openfront Coffee Shop | Café ordering and counter POS | [openfront-coffeeshop](https://github.com/openshiporg/openfront-coffeeshop) | [coffee-shop.openship.org](https://coffee-shop.openship.org) | [Docs](https://docs.openship.org/docs/openfront/coffee-shop) |
| Openfront Real Estate | Listings, showings and transactions | [openfront-realestate](https://github.com/openshiporg/openfront-realestate) | [real-estate.openship.org](https://real-estate.openship.org) | [Docs](https://docs.openship.org/docs/openfront/real-estate) |
| Openfront Dealership | Inventory, test drives, deals and service | [openfront-dealership](https://github.com/openshiporg/openfront-dealership) | [dealership.openship.org](https://dealership.openship.org) | [Docs](https://docs.openship.org/docs/openfront/dealership) |
| Openfront Vape | Age-gated retail with compliance controls | [openfront-vape](https://github.com/openshiporg/openfront-vape) | [vape.openship.org](https://vape.openship.org) | [Docs](https://docs.openship.org/docs/openfront/vape) |
| Openfront Convenience | Convenience store POS and inventory | [openfront-convenience](https://github.com/openshiporg/openfront-convenience) | [convenience.openship.org](https://convenience.openship.org) | [Docs](https://docs.openship.org/docs/openfront/convenience) |
| Openfront Collectibles | Graded items, consignment and provenance | [openfront-collectibles](https://github.com/openshiporg/openfront-collectibles) | [collectibles.openship.org](https://collectibles.openship.org) | [Docs](https://docs.openship.org/docs/openfront/collectibles) |
| Openfront Cannabis | Dispensary menu, packages and recalls | [openfront-cannabis](https://github.com/openshiporg/openfront-cannabis) | [cannabis.openship.org](https://cannabis.openship.org) | [Docs](https://docs.openship.org/docs/openfront/cannabis) |
| Openfront Pharmacy | Prescriptions, inventory lots and pickup | [openfront-pharmacy](https://github.com/openshiporg/openfront-pharmacy) | [pharmacy.openship.org](https://pharmacy.openship.org) | [Docs](https://docs.openship.org/docs/openfront/pharmacy) |
| Openfront Med Spa | Treatments, consents and memberships | [openfront-medspa](https://github.com/openshiporg/openfront-medspa) | [medspa.openship.org](https://medspa.openship.org) | [Docs](https://docs.openship.org/docs/openfront/medspa) |
| Openfront Construction | Projects, bids, change orders and crews | [openfront-construction](https://github.com/openshiporg/openfront-construction) | [construction.openship.org](https://construction.openship.org) | [Docs](https://docs.openship.org/docs/openfront/construction) |
| Openfront Law Firm | Matters, intake, time and billing | [openfront-law-firm](https://github.com/openshiporg/openfront-law-firm) | [law-firm.openship.org](https://law-firm.openship.org) | [Docs](https://docs.openship.org/docs/openfront/law-firm) |
| Openfront Scheduling | Booking pages for appointment businesses | [openfront-scheduling](https://github.com/openshiporg/openfront-scheduling) | [scheduling.openship.org](https://scheduling.openship.org) | [Docs](https://docs.openship.org/docs/openfront/scheduling) |
| Openfront Social | Creator community and posts | [openfront-social](https://github.com/openshiporg/openfront-social) | [social.openship.org](https://social.openship.org) | [Docs](https://docs.openship.org/docs/openfront/social) |
| Openfront Rideshare | Rides, drivers and dispatch | [openfront-rideshare](https://github.com/openshiporg/openfront-rideshare) | [rideshare.openship.org](https://rideshare.openship.org) | [Docs](https://docs.openship.org/docs/openfront/rideshare) |
| Openfront Airline | Flights, booking and passenger operations | [openfront-airline](https://github.com/openshiporg/openfront-airline) | [airline.openship.org](https://airline.openship.org) | [Docs](https://docs.openship.org/docs/openfront/airline) |
| Openfront Hospital | Appointments, patients and care teams | [openfront-hospital](https://github.com/openshiporg/openfront-hospital) | [hospital.openship.org](https://hospital.openship.org) | [Docs](https://docs.openship.org/docs/openfront/hospital) |
| Openfront Sportsbook | Markets, bets and results | [openfront-sportsbook](https://github.com/openshiporg/openfront-sportsbook) | [sportsbook.openship.org](https://sportsbook.openship.org) | [Docs](https://docs.openship.org/docs/openfront/sportsbook) |
| Openfront Financial | Accounts, portfolios and advisory | [openfront-financial](https://github.com/openshiporg/openfront-financial) | [financial.openship.org](https://financial.openship.org) | [Docs](https://docs.openship.org/docs/openfront/financial) |
| Openfront Analytics | Privacy-friendly website analytics | [analytics](https://github.com/openshiporg/analytics) | [analytics.openship.org](https://analytics.openship.org) | [Docs](https://docs.openship.org/docs/openfront/analytics) |
| Openship | Order routing from sales channels to fulfillment | [openship](https://github.com/openshiporg/openship) | [os.openship.org](https://os.openship.org) | [Docs](https://docs.openship.org/docs/openship/ecommerce) |
| Marketplace | Shop across Openfront stores | [marketplace](https://github.com/openshiporg/marketplace) | [marketplace.openship.org](https://marketplace.openship.org) | [Docs](https://docs.openship.org/docs/openfront/marketplace) |


