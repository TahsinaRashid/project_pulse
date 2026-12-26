This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Accounts

The seed script creates or updates the Admin and two Employee accounts using `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_EMPLOYEE1_EMAIL`, `SEED_EMPLOYEE2_EMAIL`, and `SEED_EMPLOYEE_PASSWORD` from `.env.local`. Run it with `node --env-file=.env.local scripts/seed.js`. Clients sign up themselves and always receive the Client role.

To invalidate the demo clients' existing passwords without displaying replacements, run `node --env-file=.env.local scripts/seed.js --reset-demo-clients`.

Deployment checklist:
- Use strong, unique seed passwords.
- Set a new, long, random `JWT_SECRET` for each deployment environment.
- Never commit `.env.local`.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.js`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Project requests and price quotes

Clients submit a request with its title, project type, description, expected deadline, and requirement items. There is no budget field or payment step in the intake form. New requests are saved in MongoDB and immediately appear in the Admin dashboard.

Admins can mark a request under review, ask the client for clarification, reject it with a reason, or send a quote. A quote stores an estimated minimum and maximum, a final price within that range, the configured currency, an estimated number of delivery days or expected end date, a client-facing message, and a validity date that defaults to seven days. Set `PAYMENT_CURRENCY` in `.env.local` to a three-letter currency code; it defaults to `BDT`. Quote amounts, date values, and messages are validated on the server.

The request statuses are `Submitted`, `Under Review`, `Needs Clarification`, `Quote Sent`, `Quote Declined`, `Quote Expired`, `Paid and Ready to Start`, `Accepted`, `Rejected`, and `Refunded`. Only a successful server-side SSLCommerz validation can set the paid state.

Clients can decline a quote with an optional reason or ask for a price change. A quote becomes expired lazily when a client or Admin loads the request after its validity date; no scheduled job is required. The client can pay the quoted amount in full using the real SSLCommerz hosted checkout, or open a bKash, Nagad, Rocket, or Upay provider website in a new tab as a demo only. The demo links do not contact Project Pulse or create payment records.

After a validated payment marks a request `Paid and Ready to Start`, the Admin can use the existing project setup flow to choose dates and employees and create the project. The Admin may cancel and request a full refund before work starts. Refunds that SSLCommerz has not confirmed remain `Refund Pending` until the Admin completes or confirms them in the merchant panel and marks them refunded. Quote and payment history is Admin-only and is not moved into client or employee project activity. Employee project routes and project records do not expose quote or payment data. `models/Payment.js` stores multiple attempts per request, enforces unique transaction references, and enforces at most one paid attempt per request.

Request APIs are `GET/POST /api/client/project-requests`, `PUT/PATCH/DELETE /api/client/project-requests/[requestId]`, `GET /api/admin/project-requests`, and `PATCH /api/admin/project-requests/[requestId]`. Client responses are restricted to the owning client, and Admin routes require the Admin role.

### SSLCommerz payment setup

Create free sandbox credentials at [SSLCommerz Sandbox Registration](https://developer.sslcommerz.com/registration/) and set these variables in the ignored `.env.local` file:

| Variable | Purpose |
| --- | --- |
| `SSLCZ_STORE_ID` | SSLCommerz sandbox store ID. |
| `SSLCZ_STORE_PASSWORD` | SSLCommerz sandbox store password; server-side only. |
| `SSLCZ_IS_LIVE` | Set to `false` for sandbox (default); set to `true` only for production credentials. |
| `SSLCZ_SESSION_API_URL` | Optional session API override; leave empty to use the sandbox URL, or the live URL when `SSLCZ_IS_LIVE=true`. |
| `SSLCZ_VALIDATION_API_URL` | Optional validation API override; leave empty to use the matching sandbox or live URL. |
| `PAYMENT_CURRENCY` | Three-letter quote/payment currency; defaults to `BDT`. |
| `NEXT_PUBLIC_APP_URL` | Public app origin used to build success, failure, cancellation, and IPN callback URLs (for example `http://localhost:3000` locally or the deployed HTTPS origin on Vercel). |

`.env.example` contains placeholders only, and `.gitignore` ignores `.env*` except `.env.example`. Never commit or expose real store credentials. The app creates an SSLCommerz session server-side from the saved quote amount and redirects the client to the returned `GatewayPageURL`. Clients choose a payment method on the hosted SSLCommerz page.

The success callback does not trust a browser redirect as proof of payment: it sends `val_id`, the configured store ID/password, and `format=json` to SSLCommerz's Order Validation API. Project Pulse sets a payment to `Paid` and the request to `Paid and Ready to Start` only when that server response has status `VALID` or `VALIDATED` and its transaction ID, amount, and currency match the pending payment record. The callback and IPN routes are public POST endpoints and do not depend on a user's cookie. The HTTP-only session cookie uses `SameSite=Lax`, so the client remains logged in when the top-level payment redirect returns.

The IPN route performs the same server-side validation and idempotent update. After deployment, SSLCommerz must be able to reach the HTTPS IPN URL; the session request includes that URL. For localhost testing, the browser can return to the local success route and that route validates the transaction. SSLCommerz cannot reach a private localhost IPN, so use a public HTTPS tunnel if you also want to test IPN delivery locally.

#### Payment test steps

1. Copy `.env.example` to `.env.local`, fill in sandbox store credentials, keep `SSLCZ_IS_LIVE=false`, and set `NEXT_PUBLIC_APP_URL=http://localhost:3000`.
2. Start the app with `npm run dev`, sign in as a client, and submit a project request. Sign in as an Admin, review it, and send a quote.
3. Return as the client and choose **Accept and pay 100% in advance** → **SSLCommerz**. Confirm that the gateway page is under the SSLCommerz sandbox host, then complete or cancel a sandbox transaction.
4. Confirm that cancel/fail leaves the quote payable and that a successful payment updates the request only after the validation API confirms it. Verify the receipt and Admin Payments row; then create the project from the paid request.
5. Test each demo button separately: it must open its official provider site in a new tab and must not create a payment or change the quote/request.
6. On Vercel, add the same variables in project environment settings, use the deployed HTTPS origin for `NEXT_PUBLIC_APP_URL`, redeploy, and verify that the generated callback URLs use that domain and the IPN route is reachable.

The SSLCommerz refund API uses the validated bank transaction ID, a unique refund transaction ID, and the payment amount. A refund request is not shown as complete merely because it was submitted; Project Pulse checks the provider's refund status and otherwise leaves it pending for Admin confirmation from the merchant panel.

Payment APIs are `POST /api/payments/start` (client-owned request ID only), `POST /api/payments/sslcommerz/success`, `POST /api/payments/sslcommerz/fail`, `POST /api/payments/sslcommerz/cancel`, `POST /api/payments/sslcommerz/ipn`, `GET /api/admin/payments`, and `PATCH /api/admin/payments/[paymentId]` (mark a pending refund complete). The auth proxy matcher only covers site and dashboard pages, so the four provider callbacks are not intercepted by cookie authentication.

## Employee dashboard

The employee workspace is available at `/dashboard/employee`. Employee dashboard APIs require an authenticated `EMPLOYEE` account and scope project data and mutations to projects assigned to that employee. Project details include weekly check-ins, risks, and a database-backed activity timeline.

Weekly check-ins use the ISO week boundary (Monday at 00:00 UTC). The server calculates the week start rather than trusting a client-supplied date, and creates a unique MongoDB index across project, employee, and week start. That index prevents duplicate submissions even when concurrent requests race.

Project health is still calculated internally on a 0–100 scale from client satisfaction and employee confidence submitted in the last 90 days, estimated progress against the project timeline, flagged client issues, and open risk severity. The existing thresholds remain unchanged: On Track (80–100), At Risk (60–79), and Critical (below 60); Completed projects retain their Completed status. The interface shows only the status label and the overall SDLC progress percent with its progress bar, not the health score or rating values.

## Client dashboard

The client workspace is available at `/dashboard/client`. Client dashboard and project APIs require an authenticated `CLIENT` account and scope all project reads and feedback submissions to projects assigned to that client. The project detail view shows a client-safe activity timeline, this week's feedback form, and feedback history for that client.

Client feedback is limited to one submission per assigned project per ISO week (Monday at 00:00 UTC). The server calculates the week start; a unique MongoDB index across project, client, and week start prevents duplicate submissions, including concurrent requests. Feedback fields are validated server-side, flagged issues require a description, and every new submission triggers a project health recalculation.

## SDLC progress

Projects have seven persisted SDLC phases: Requirement Analysis (10%), Planning (10%), Design (15%), Development (35%), Testing (15%), Deployment (10%), and Maintenance (5%). New projects initialize these phases when created, including projects converted from client requests. Dashboard and project-detail reads lazily create any missing phases for legacy projects, using an idempotent MongoDB upsert and a unique project/order index.

Employees update phase percentages and public phase notes as part of their weekly check-in. The API validates all seven phase names, clamps inputs to integer percentages from 0 to 100, and derives phase status (`Not Started`, `In Progress`, or `Completed`) from the percentage. Overall completion is calculated on the server as the rounded weighted average: `sum(phase weight × phase percent) / 100`. The client's submitted overall percentage is not used. That computed value is stored on the project and check-in, shown in dashboards, and used by the existing health-score timeline-performance factor. The existing health-score weights remain unchanged; final-review ratings are also included in the client-satisfaction signal.

Clients and administrators see each phase's status and public notes; read-only views show only the overall SDLC progress percentage and its progress bar, not per-phase percentages. Employees can update phases only for a project to which they are assigned, and the one-check-in-per-project-per-ISO-week rule still applies.

## Delivery and final review

Delivery statuses are `In Progress`, `Submitted to Admin`, `Changes Requested`, `Handed Over`, `Client Accepted`, and `Revision Requested by Client`. An assigned employee can submit from `In Progress` or `Changes Requested` only when all seven SDLC phases are at 100% or all project tasks are Done. Each submission is stored separately so earlier packages remain available in history.

The Admin's **Pending review** row lists both new employee submissions and client revision requests. The Admin can request changes with a required team message, or approve a submitted package and hand it over with a required client-facing message. A client revision is forwarded to employees as `Changes Requested`; the next employee submission returns the project to `Submitted to Admin`.

After `Handed Over`, the assigned client can open the live website and source repository, view or copy the delivered site's admin sign-in details, and submit one final review for that delivery round. The client can accept the project (`Client Accepted`) or request a revision (`Revision Requested by Client`) with a reason. Forwarding a revision starts the next delivery round, which permits one new final review after the next handover. Accepting marks the project `COMPLETED`. Older projects saved with the former `Approved and Handed Over` status continue to load and are shown as `Handed Over`.

Employees can see the username they submitted, but their password stays masked and must be re-entered for a resubmission. Only an Admin or the owning client after handover can retrieve decrypted credentials. The client sees the handover message and sign-in guidance, not the employee's internal delivery note or activity timeline. Admin and employee activity history records submission, changes requested, handover, acceptance, and revision decisions without storing credentials or numeric review ratings.

### Delivery credential encryption

Set `DELIVERY_ENCRYPTION_KEY` in `.env.local` before submitting or viewing delivery credentials. The key must be exactly 64 hexadecimal characters (32 bytes). You can create a fresh key locally with:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

`.env.example` contains only a placeholder; replace it in your local `.env.local` and never commit a real key. Admin usernames and passwords are encrypted separately at rest with AES-256-GCM, using a fresh random IV and a stored authentication tag for each value. The server decrypts them only for an Admin reviewing the package or the assigned client after handover. Employees can see the username they submitted, but their view only shows that credentials were submitted. Losing or changing the key makes existing encrypted credentials unreadable.

After handover, the assigned client can submit one final review per delivery cycle with overall, quality, and communication ratings, written feedback, and an acceptance or revision decision. MongoDB enforces one review per project/cycle; reopening after a revision increments the cycle and permits one new review after the next handover. Client acceptance marks the project `COMPLETED`. Final-review ratings contribute to the existing client-satisfaction health factor, and phase, delivery, handover, review, and completion events are recorded in project activity history with role-appropriate descriptions.
