# Tixit API Reference

Base URL: `http://localhost:4000/api/v1`

## Conventions

Every response shares one envelope.

```jsonc
// success
{ "success": true, "data": { ... } }

// paginated
{ "success": true, "data": [ ... ], "meta": { "page": 1, "limit": 12, "total": 48, "totalPages": 4, "hasNext": true } }

// error
{ "success": false, "error": { "code": "INSUFFICIENT_INVENTORY", "message": "Only 2 ticket(s) left", "details": { "available": 2 }, "requestId": "…" } }
```

Branch on `error.code`, never on `error.message`.

**Money** — every `*Paise` field is an integer number of paise (₹1 = 100 paise).
**Auth** — send `Authorization: Bearer <accessToken>`. Access tokens last 15 minutes; refresh
tokens rotate on every use and are also set as an httpOnly cookie.

Common error codes: `VALIDATION_ERROR` (422), `UNAUTHORIZED`/`TOKEN_EXPIRED` (401),
`FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT`/`INSUFFICIENT_INVENTORY` (409),
`RATE_LIMITED` (429), `SIGNATURE_MISMATCH` (402).

---

## Auth — `/auth`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/register` | — | Start a signup. Holds the details and emails a code — **no account is created here**. |
| POST | `/login` | — | Email + password. Returns user, access and refresh tokens. |
| POST | `/google` | — | Exchange a Google ID token for a session, creating the account on first use. |
| POST | `/otp/request` | — | Email a one-time code. Rejects an address with no account. |
| POST | `/otp/verify` | — | Verify a code; creates the account (`signup`), signs in, verifies email, or resets a password. |
| POST | `/refresh` | — | Rotate the refresh token, mint a new access token. |
| POST | `/logout` | — | Revoke the supplied refresh token. |
| GET | `/me` | ✔ | Current user with organizer profile if any. |
| PATCH | `/me` | ✔ | Update name, phone, avatar, home city. |
| POST | `/change-password` | ✔ | Change password; revokes every session. |

### Signup is two steps

Email verification is mandatory. `POST /auth/register` does **not** create a user: it parks the
submitted details in `pending_registrations` and emails a 6-digit code. The `users` row is created
by `POST /auth/otp/verify` with `purpose: "signup"`, which returns a session like `/auth/login`.

An address that is never verified therefore has no account at all — it cannot sign in, does not
appear in admin, and does not hold the email/phone unique indexes. Pending rows expire after 24
hours and are deleted by the `purge-pending-registrations` job.

```http
POST /auth/register
{ "fullName": "Aarav Sharma", "email": "aarav@example.com", "password": "hunter2secure",
  "phone": "9876543210", "role": "organizer", "organizerName": "Nova Live" }

→ 201 { "email": "aarav@example.com", "otpSent": true }
```

```http
POST /auth/otp/verify
{ "email": "aarav@example.com", "code": "482913", "purpose": "signup" }

→ 200 { "user": { … }, "accessToken": "…", "refreshToken": "…" }
```

`POST /auth/otp/request` with `purpose: "signup"` resends the code and extends the pending row's
lifetime. Signing in against an unverified signup returns `403 EMAIL_NOT_VERIFIED` so the client
can route back to the code screen.

### Unregistered addresses are reported, not hidden

`/login` and `/otp/request` answer `401 EMAIL_NOT_REGISTERED` when no account exists, instead of
the older silent success. That is a deliberate trade: it makes these routes an account-enumeration
oracle, and the rate limits below are what stop the disclosure being harvested in bulk. It was
chosen because the silent version stranded real users, who could not tell a mistyped address from
an undelivered code.

Related codes: `USE_GOOGLE_SIGN_IN` (the account has no password), `EMAIL_NOT_VERIFIED` (a signup
is pending), `EMAIL_TAKEN` (resending a signup code to an address that is already an account).

### Continue with Google

The browser gets an ID token from Google Identity Services and posts it here. The server verifies
the signature and that `aud` is our own `GOOGLE_CLIENT_ID`, then matches on Google's `sub` claim,
falling back to the verified email so a password account and a Google sign-in converge on one
users row. An unknown address creates an account, already verified — no code is emailed.

```http
POST /auth/google
{ "credential": "<Google ID token>" }

→ 200 { "user": { … }, "accessToken": "…", "refreshToken": "…", "created": false }
→ 201 same shape with "created": true when the account was just created
```

Requires `GOOGLE_CLIENT_ID` on the API and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in the web bundle. With
neither set the endpoint answers `503 GOOGLE_NOT_CONFIGURED` and the web button is not rendered.

Rate limits: 20 attempts / 15 min per email on credential routes; 5 / 10 min on OTP requests.

---

## Catalog — `/catalog`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/cities` | — | Every city in India with live-event counts. `?popular=true` (the nine curated cities), `?hasEvents=true` (only cities with published events), `?search=` (name/state), `?counts=false` (skip the per-city count), `?limit=`. |
| GET | `/categories` | — | Active categories with counts, icon and colour. |
| GET | `/venues` | organizer | Shared venues plus the caller's own. |
| POST | `/venues` | organizer | Create a venue. |

---

## Events — `/events` (public)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | Search and filter published events. |
| GET | `/home` | Home feed: trending, upcoming, featured, free, cities, categories. |
| GET | `/:slug` | Full event detail with ticket tiers. |
| GET | `/:id/availability` | Live tier availability (polled during checkout). |

**Query parameters for `GET /events`**

| Param | Values | Notes |
| --- | --- | --- |
| `q` | text | Full-text over title, tagline, tags, description; also matches venue name |
| `city` | slug or uuid | |
| `category` | slug or uuid | |
| `when` | `today` `tomorrow` `weekend` `this_week` `this_month` | Evaluated in IST |
| `date` | `YYYY-MM-DD` | Single day |
| `from` / `to` | ISO datetime | Explicit range; beats `date` and `when` |
| `price` | `free` `paid` | |
| `minPrice` / `maxPrice` | rupees | |
| `featured` | `true` | |
| `organizer` | slug or uuid | |
| `tag` | text | |
| `sort` | `date` `relevance` `popular` `price_low` `price_high` `newest` | Default `date` |
| `page` / `limit` | ints | `limit` max 50 |

```http
GET /events?q=jazz&city=mumbai&when=weekend&price=paid&sort=price_low&page=1
```

---

## Organizer events — `/organizer/events` (organizer)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | The caller's events, filterable by status. |
| POST | `/` | Create an event (verified organizers only). Accepts inline venue and tiers. |
| GET | `/:id` | Full detail including unpublished. |
| PATCH | `/:id` | Update the listing, in any status. An approved event stays live while edited (no second review); the edit is audited with its status and the fields sent. |
| DELETE | `/:id` | Delete — refused once confirmed bookings exist. |
| POST | `/:id/submit` | Submit for admin review. |
| POST | `/:id/pause` · `/:id/resume` | Stop / restart bookings on a live event. |
| GET | `/:id/ticket-types` | List tiers. |
| POST | `/:id/ticket-types` | Add a tier. |
| PATCH | `/:id/ticket-types/:ticketTypeId` | Update a tier, in any event status (including after approval; organizers on their own events, admins on any). Capacity cannot drop below sold + held; seats per ticket is fixed once any are sold or held; price changes apply to new bookings only. Audited as `ticket_type.updated`. |
| DELETE | `/:id/ticket-types/:ticketTypeId` | Delete — refused once any are sold. |

Lifecycle: `draft → pending_review → published ⇄ paused → completed`, with `rejected` and
`cancelled` as terminal branches.

```http
POST /organizer/events
{ "title": "Sunburn Arena", "categoryId": "…", "startsAt": "2026-09-01T14:00:00Z",
  "endsAt": "2026-09-01T19:00:00Z",
  "venue": { "name": "Jio World Garden", "addressLine1": "BKC", "cityId": "…" },
  "ticketTypes": [ { "name": "Early Bird", "kind": "early_bird", "price": 1499,
                     "quantityTotal": 300, "maxPerOrder": 4 } ] }
```

Ticket `kind`: `regular` · `vip` · `early_bird` · `couple_pass` · `group_pass`.
`price` is in **rupees** on input; everything else is paise.

---

## Bookings — `/bookings` (authenticated)

| Method | Path | Description |
| --- | --- | --- |
| POST | `/quote` | Price a cart, including coupon preview. Reserves nothing. |
| POST | `/` | Create a booking and **hold inventory**. |
| GET | `/` | Booking history. `?scope=upcoming\|past\|all`. |
| GET | `/:id` | Full booking with items, tickets and payments. |
| GET | `/:id/tickets` | QR tickets (payload + PNG data URL). |
| POST | `/:id/cancel` | Cancel; opens a refund request if money was captured. |
| POST | `/:id/refund-request` | Request a refund on a confirmed booking. |

```http
POST /bookings
{ "eventId": "…", "items": [ { "ticketTypeId": "…", "quantity": 2 } ],
  "couponCode": "WELCOME10", "customerName": "Aarav Sharma",
  "customerEmail": "aarav@example.com", "customerPhone": "9876543210" }
```

```jsonc
{ "success": true,
  "data": { "id": "…", "bookingCode": "EVT-8FK2M4", "status": "pending",
            "totalPaise": 64584, "holdExpiresAt": "2026-08-09T12:15:00Z",
            "requiresPayment": true,
            "breakdown": { "subtotalPaise": 59800, "discountPaise": 5980, "taxPaise": 9688,
                           "convenienceFeePaise": 1076, "totalPaise": 64584,
                           "commissionPaise": 5382, "organizerPayoutPaise": 48438 } } }
```

Free events skip payment and return `status: "confirmed"` immediately.

Booking rules enforced server-side: sale window, `minPerOrder`/`maxPerOrder`, per-customer
cumulative limit, live availability, event status and start time.

---

## Payments — `/payments`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/checkout` | ✔ | Create (or reuse) the gateway order for a pending booking. |
| POST | `/verify` | ✔ | Verify the checkout signature and confirm the booking. |
| POST | `/failed` | ✔ | Record a client-side failure. |
| POST | `/webhook` | HMAC | Razorpay webhook. Idempotent; verified over the raw body. |

`POST /checkout` returns `mockMode: true` plus `mockPaymentId` and `mockSignature` when Razorpay
is not configured, so the same client code completes the flow locally.

```http
POST /payments/verify
{ "bookingId": "…", "razorpayOrderId": "order_…", "razorpayPaymentId": "pay_…",
  "razorpaySignature": "…" }
```

An invalid signature returns `402 SIGNATURE_MISMATCH` and marks the payment failed.

---

## Tickets — `/tickets` (authenticated)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/booking/:bookingId/download` | PDF of every ticket, one page each with its QR. |

---

## Organizer console — `/organizer` (organizer)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/profile` · PATCH `/profile` | Public profile. PAN, GSTIN and address are owned by KYC and not writable here. |
| GET | `/kyc` | The KYC submission and the verification decision on it. |
| POST | `/kyc` | Submit — or resubmit after rejection — identity, business and bank details. |
| GET | `/dashboard` | Summary, 30-day sales series, event performance. |
| GET | `/reports?days=30` | Same, over a chosen window. |
| GET | `/bookings` | Attendees, filterable by event, status and free text. |
| GET | `/bookings/export` | **CSV** of attendees (`?eventId=` to scope). |
| POST | `/checkin` | Scan a QR payload — or a manually typed ticket code — and admit the holder. |
| POST | `/checkin/lookup` | Look a ticket up without admitting it. Accepts either form. |
| POST | `/checkin/:ticketId/undo` | Reverse an accidental scan. |
| GET | `/events/:id/checkin-stats` | Live attendance counters. |

```http
POST /organizer/checkin
{ "payload": "TKT-9QP4X7R2.4f3c…", "eventId": "…" }

// Manual entry sends the bare code printed on the ticket. The `TKT-` prefix,
// letter case and stray spaces are all optional — "9qp4 x7r2" works too.
{ "payload": "TKT-9QP4X7R2", "eventId": "…" }
```

A scanned QR carries an HMAC signature bound to the event, which is verified
before admission. A typed code has no signature to verify — it is authenticated
by the code itself plus the organizer session, which must own the event.

```jsonc
{ "success": true,
  "data": { "status": "admitted", "message": "Welcome, Aarav Sharma",
            "ticket": { "ticketCode": "TKT-9QP4X7R2", "attendeeName": "Aarav Sharma",
                        "ticketTypeName": "VIP Lounge", "bookingCode": "EVT-8FK2M4" } } }
```

`status` is one of `admitted` · `already_used` · `invalid` · `wrong_event` · `cancelled`.

```http
POST /organizer/kyc
{ "legalName": "Rahul Sharma", "pan": "AAAAA0000A",
  "businessName": "Sharma Events Pvt Ltd", "gstin": "22AAAAA0000A1Z5",
  "businessAddress": "Unit 4, Nehru Place, New Delhi 110019",
  "accountHolderName": "Sharma Events Pvt Ltd", "accountNumber": "123456789012",
  "ifsc": "HDFC0001234", "bankName": "HDFC Bank" }
```

`gstin` and `bankName` are optional; everything else is required. PAN, GSTIN, IFSC and account
number formats are enforced in the API *and* by database constraints.

**This is the only organizer verification.** There is no separate account review: an admin
approving this submission is what sets `organizers.status` to `verified`, which is in turn what
lets the organizer publish events and be paid. Submitting puts the organizer into the review
queue (and returns a rejected one to it, clearing the stale reason); a verified organizer's
details are locked and can only be reopened by an admin.

`GET /organizer/kyc` answers with:

```jsonc
{ "status": "pending",          // not_submitted · pending · approved · rejected — derived
  "payoutsEnabled": false,      // verified AND a submission on file
  "organizerStatus": "pending", // the organizer's own status, the only stored one
  "verifiedAt": null, "rejectionReason": null, "reviewedBy": null,
  "kyc": { "legalName": "…", "pan": "…", "accountNumber": "…", "submittedAt": "…" } }
```

`status` is computed, not stored: no submission is `not_submitted`, and otherwise it follows the
organizer's status, so the two can never disagree.

---

## Admin console — `/admin` (admin)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/dashboard` · `/reports?days=` | Platform revenue, commission, users, top events, categories. |
| GET | `/reports/export` | **CSV** of every booking with full financial breakdown. |
| GET | `/events` | Moderation queue; `?status=pending_review`. |
| POST | `/events/:id/approve` | Publish and notify the organizer. |
| POST | `/events/:id/reject` | Reject with a reason (emailed to the organizer). |
| POST | `/events/:id/feature` | Toggle featured placement. |
| POST | `/events/:id/cancel` | Cancel a live event. |
| GET | `/organizers` | Directory with revenue, verification state and KYC state. |
| POST | `/organizers/:id/verify` | Approve the KYC, which verifies the organizer, and notify. |
| POST | `/organizers/:id/status` | The same decision: pending / verified / rejected / suspended. |
| POST | `/organizers/:id/commission` | Per-organizer override; `null` restores the default. |
| GET | `/payouts` | Payout ledger index: earnings, paid and outstanding per organizer. |
| GET | `/organizers/:id/payments` | One organizer's KYC, balance, payout ledger and per-event earnings. |
| POST | `/organizers/:id/payouts` | Record a manual transfer. Requires approved KYC. |
| PATCH · DELETE | `/payouts/:payoutId` | Correct or remove a recorded payout. |
| GET | `/organizers/:id/payouts/export` | **CSV** of the payout ledger. |
| GET | `/users` | Directory filterable by role and status. |
| POST | `/users/:id/status` | Activate / suspend. Suspension revokes sessions immediately. |
| GET · POST · PATCH · DELETE | `/coupons` | Full coupon management. |
| GET | `/refunds` | Refund queue; `?status=requested`. |
| POST | `/refunds/:id/approve` | Approve **and** execute against the gateway. |
| POST | `/refunds/:id/reject` | Decline with a note. |
| GET · PATCH | `/settings` | Commission, GST, fees, hold window, refund window, auto-approve. |
| GET | `/audit-logs` | Append-only trail of privileged actions. |

```http
POST /admin/coupons
{ "code": "SUMMER25", "type": "percent", "value": 25, "maxDiscount": 500,
  "minOrder": 1000, "usageLimitTotal": 1000, "usageLimitPerUser": 1,
  "validUntil": "2026-12-31T23:59:59Z" }
```

For coupons, `value` is a percentage when `type` is `percent`, and **rupees** when `type` is
`flat`; `maxDiscount` and `minOrder` are always rupees.

### Organizer verification

```http
POST /admin/organizers/:id/status
{ "status": "rejected", "reason": "Account holder does not match the PAN submitted" }
```

Verification and KYC approval are one decision, so `/verify` and `/status` are the same action
and both route through it. Consequences worth knowing:

- `verified` is refused with `KYC_NOT_SUBMITTED` when the organizer has never submitted KYC —
  there is nothing to verify them on. Accounts verified before KYC existed are grandfathered so
  they can still be suspended and reinstated.
- `rejected` requires a `reason` of at least 5 characters, emailed to the organizer.
- `pending` reopens a verified account so the organizer can correct locked details.
- Approving emails `organizer_verified`; declining emails `organizer_rejected`.

### Payouts

```http
POST /admin/organizers/:id/payouts
{ "amount": 18500, "tds": 1850, "fee": 5, "method": "bank_transfer",
  "status": "paid", "utr": "N123456789012345",
  "periodStart": "2026-08-01", "periodEnd": "2026-08-31",
  "notes": "August settlement" }
```

`amount`, `tds` and `fee` are **rupees**; every amount in a response is paise. The organizer
receives `amount − tds − fee`. `method` is `bank_transfer` · `upi` · `cheque` · `cash` · `other`
and `status` is `pending` · `processing` · `paid` · `failed` · `cancelled`.

An organizer's balance is a running total, not a per-booking settlement:

```
earned  = Σ organizer_payout_paise − Σ refunded_paise   (confirmed bookings)
settled = Σ payouts that are pending, processing or paid
pending = earned − settled
```

`pending` may be negative — an advance, or a refund issued after a settlement, genuinely leaves
the organizer owing the platform. Recording a payout requires a **verified** organizer with KYC
on file, and the destination account is snapshotted onto the payout so a later change of bank
details never rewrites where past money went.

---

## Uploads — `/uploads` (organizer)

| Method | Path | Description |
| --- | --- | --- |
| POST | `/image` | `multipart/form-data` with `file` and optional `folder`. |

JPEG, PNG, WebP or AVIF, up to 8 MB, validated by file signature rather than the declared
content type. Returns a Cloudinary URL, or a local `/uploads/...` URL when Cloudinary is unset.

---

## Health

`GET /health` — liveness plus which integration mode each service is in.

```jsonc
{ "success": true,
  "data": { "status": "ok", "database": "up",
            "integrations": { "razorpay": "mock", "email": "console", "storage": "local" } } }
```
