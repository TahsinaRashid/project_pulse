This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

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

The request statuses are `Submitted`, `Under Review`, `Needs Clarification`, `Quote Sent`, `Quote Declined`, `Quote Expired`, `Paid and Ready to Start`, `Accepted`, `Rejected`, and `Refunded`. Payment integration will set the paid state in a later step.

Clients can decline a quote with an optional reason or ask for a price change. A quote becomes expired lazily when a client or Admin loads the request after its validity date; no scheduled job is required. The “Accept and pay 100% in advance” control is disabled until payment is implemented. No payment gateway or payment API routes are included in this stage.

After a future payment step marks a request `Paid and Ready to Start`, the Admin can cancel and mark it refunded before work starts, or use the existing project setup flow to choose dates and employees and create the project. Quote history events are Admin-only and are not moved into client or employee project activity. Employee project routes and project records do not receive quote or payment data. `models/Payment.js` prepares the MongoDB payment collection and enforces a unique transaction ID; payment processing is not implemented yet.

Request APIs are `GET/POST /api/client/project-requests`, `PUT/PATCH/DELETE /api/client/project-requests/[requestId]`, `GET /api/admin/project-requests`, and `PATCH /api/admin/project-requests/[requestId]`. Client responses are restricted to the owning client, and Admin routes require the Admin role.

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

The delivery lifecycle is `In Progress` → `Submitted to Admin` → either `Changes Requested` or `Approved and Handed Over` → client `Client Accepted` or `Revision Requested by Client`. Assigned employees can submit a delivery package only when weighted SDLC progress is 100% or all project tasks are done. A package includes HTTPS GitHub and live-site links, optional sign-in guidance, an admin username and password, and a delivery note. Employees can resubmit after requested changes; each submission is stored separately so prior packages are retained.

The Admin reviews the package and can request changes with a message or approve it with a handover message. After approval, the assigned client can open the live site and repository, and view or copy the admin sign-in details. The employee can see their submitted package, but the password is never returned to employee pages. Activity history for employees and Admins records delivery submission, changes requested, and handover without including credentials. Clients do not receive the project activity history.

### Delivery credential encryption

Set `DELIVERY_ENCRYPTION_KEY` in `.env.local` before submitting or viewing delivery credentials. The key must be exactly 64 hexadecimal characters (32 bytes). You can create a fresh key locally with:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

`.env.example` contains only a placeholder; replace it in your local `.env.local` and never commit a real key. Admin usernames and passwords are encrypted separately at rest with AES-256-GCM, using a fresh random IV and a stored authentication tag for each value. The server decrypts them only for an Admin reviewing the package or the assigned client after handover. Employees can see the username they submitted, but their view only shows that credentials were submitted. Losing or changing the key makes existing encrypted credentials unreadable.

After handover, the assigned client can submit one final review per delivery cycle with overall, quality, and communication ratings, written feedback, and an acceptance or revision decision. MongoDB enforces one review per project/cycle; reopening after a revision increments the cycle and permits one new review after the next handover. Client acceptance marks the project `COMPLETED`. Final-review ratings contribute to the existing client-satisfaction health factor, and phase, delivery, handover, review, and completion events are recorded in project activity history with role-appropriate descriptions.
