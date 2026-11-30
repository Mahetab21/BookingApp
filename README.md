# BookingApp

BookingApp is a REST API for managing reservations across multiple hotels. Guests can find an available room type, get a nightly price breakdown in Egyptian pounds, and book a stay. Hotel staff use the same API to manage inventory, handle arrivals and departures, record payments, and review occupancy and revenue.

**Built with** TypeScript, Node.js, Express 5, PostgreSQL, Zod, and JWT. Card payments use Stripe Checkout in test mode.

[Watch the demo (MP4)](docs/BookingApp_Demo.mp4) · [Open the Postman collection](docs/BookingApp.postman_collection.json)

## Run locally

Clone the repository and enter the project directory.

```sh
git clone https://github.com/Mahetab21/BookingApp.git
cd BookingApp
```

1. Install **Node.js 22.9 or later** and PostgreSQL. Create an empty database named `bookingapp`. The database user needs permission to create tables and enable the `btree_gist` extension.
2. From the project root, install dependencies and copy the environment template. In PowerShell, run the following commands.

   ```powershell
   npm ci
   Copy-Item config/.env.example config/.env
   ```

   On macOS or Linux, use `cp config/.env.example config/.env` for the second command.

3. Edit `config/.env`. Set `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSWORD` for your database. Choose `GROUP_ADMIN_EMAIL` and `GROUP_ADMIN_PASSWORD` for the first administrator. Use an 8–128 character password. Generate a signing secret with the command below and paste its output into `ACCESS_TOKEN_SECRET`.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. Create the schema, seed the administrator, and start the API.

   ```sh
   npm run db:setup
   npm run db:seed-admin
   npm run dev
   ```

5. Open `http://localhost:3000/api/v1/health/ready`. A running API with a working database returns `{"ready":true}`.

## Try a booking in Postman

Import the [Postman collection](docs/BookingApp.postman_collection.json). Its `baseUrl` defaults to `http://localhost:3000/api/v1`. Set `groupAdminEmail` and `groupAdminPassword` in your local Postman environment to the values you used when seeding the administrator.

Open **Hotel setup, rooms, pricing and bookings** and run the requests in order. The setup requests create a hotel and a test employee. The next folders add inventory, set nightly prices, and walk through a guest reservation. To follow just the booking logic, look for these requests once the hotel and its rooms are available.

| Step | Endpoint | What to send or expect |
| --- | --- | --- |
| Find a room type | `GET /availability` | Send `checkIn`, `checkOut` (`YYYY-MM-DD`), and `guestCount`. Choose a property and room type from the results. |
| Get a price | `POST /quotes` | Send both IDs, the dates, and the guest count. The response includes nightly prices, `totalMinor`, and a `quoteToken` valid for 10 minutes. |
| Book the stay | `POST /bookings` | Send the token, `guestName`, `guestEmail`, and `adultConfirmed: true`. Include a guest bearer token and an `Idempotency-Key` header. |
| Review the reservation | `GET /me/bookings/:bookingId` | Use the booking ID from the creation response and the same guest's bearer token. |

All paths above are relative to `/api/v1`. Amounts use integer minor units of EGP, so `125000` means EGP 1,250.00. A quote records the price for the stay. The room is allocated when the booking succeeds.

## What the API handles

| Area | Capabilities |
| --- | --- |
| Accounts and access | Guest registration, login, token refresh, logout, and profile updates. Group administrators create hotels and assign staff. Manager, receptionist, and housekeeper permissions apply per property. |
| Inventory and reservations | Published hotels, room types, rooms, date-specific rates, availability, signed quotes, guest bookings, phone and walk-in bookings, rescheduling, and cancellations. |
| Hotel operations | Arrivals, departures, no-shows, a room calendar, housekeeping tasks, and maintenance blocks. |
| Payments | Front-desk cash collection, Stripe test checkout, signed webhooks, receipts, and refund tracking. |
| Reporting | Occupancy by room-night, room revenue, collected payments, refunds, and a property audit trail. |

### How booking conflicts are handled

PostgreSQL enforces a date-range exclusion constraint on active allocations for each room. It covers both reservations and maintenance. The checkout date is excluded, so one guest can leave on the day another arrives.

Booking creation and rescheduling accept an `Idempotency-Key`. Retrying the same request with the same key replays its saved result for 24 hours. Reusing that key with a different payload returns `409 Conflict`.

## Optional integrations

- **Stripe Checkout** — Set `STRIPE_SECRET_KEY` to a test key and set `STRIPE_WEBHOOK_SECRET`. Forward `checkout.session.completed` and `checkout.session.expired` to `POST /api/v1/webhooks/stripe`. The cash payment flow works with both Stripe settings empty.
- **Booking email** — Set `RESEND_API_KEY` and `MAIL_FROM` to send confirmations, reminders, cancellations, and receipts. The API stores these messages in a PostgreSQL outbox. They stay queued until email delivery is configured.

## Build and test

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the TypeScript API in watch mode. |
| `npm run build` | Compile TypeScript and copy the SQL schema into `dist/`. |
| `npm start` | Build and run the compiled server. |
| `npm run test:reports` | Build and run the PostgreSQL integration test for occupancy and revenue. Run `db:setup` first. The test rolls back its fixtures. |

Routes, validation, and business logic live under [src/modules](src/modules). Database queries and constraints live in [src/DB/repositories](src/DB/repositories) and [src/DB/model](src/DB/model).
