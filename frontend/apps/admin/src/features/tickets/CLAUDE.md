# apps/admin/src/features/tickets

Scope: Support Tickets (`/tickets`, spec §6.25) and Ticket Detail (`/tickets/:id`, §6.26), reached
from the mobile More menu and the desktop rail's Manage group.

Purpose: Work the support queue and resolve the problem in the conversation. The queue answers
"what needs me next?"; the detail answers "what happened and how do I close it?".

## The rules this folder protects

- **Safety sorts to the top, always** (§6.25) — regardless of age — and wears a danger edge + a
  danger category pill, so it reads as distinct before anything else. Sort order is safety → SLA
  urgency → priority → oldest; the server sorts and `tickets.mock.ts` reproduces it. The list states
  the ordering under its controls, because a queue that looks chronological and is not gets misread
  once and distrusted forever.
- **An internal note can never leak to the customer** (§6.26). It is the same reply with
  `internal: true`, but the composer turns amber and relabels its button, the bubble is drawn amber
  with an explicit "Internal note" tag, and — critically — it never becomes the customer-facing
  `lastMessagePreview`. Treatment, not just intent, prevents the well-known failure.
- **Resolving requires a reason code** (§6.26): the code is what the audit trail and the resolution
  metric read, so it is mandatory, not free text. A resolved ticket collapses the composer to a
  single Reopen.
- **Server content renders as-is** — subjects, message text and customer names are data (they may
  arrive in Devanagari/Telugu), not UI chrome; only chrome is localised.

## Contents

- `TicketList.{desktop,mobile}.tsx` + `TicketListBody.tsx` + `TicketRow.tsx` — the §6.25 queue over
  `useTicketList`: the Open / Pending / Resolved segment switch (live counts), the category filter,
  the sorted rows. `TicketPills.tsx` carries the category / priority tags and the SLA dot.
- `TicketDetail.{desktop,mobile}.tsx` + `TicketDetailContent.tsx` — the §6.26 conversation over
  `useTicketDetail`: `TicketHeader`, `TicketLinksCard` (customer + booking links), `MessageThread`
  (customer left, admin right, system centred, internal notes distinct), and `ReplyComposer`
  (canned templates that insert and are edited, the reply/note toggle, Resolve → `ResolveTicketDialog`).
- `useTicketList.ts`, `useTicketDetail.ts` (thread read + reply/resolve/reopen; every write
  invalidates the detail so the refetch renders the new message and status).
- `tickets.{types,constants,fixtures,mock,api}.ts` — the data boundary. The mock holds a mutable
  in-memory store so a reply / resolve / reopen survives the invalidation refetch.

## Scope note

Reply, internal note, Resolve (reason), Reopen and the canned templates are built. The secondary
metadata actions the spec lists — change priority, reassign category, escalate to a booking, and
issue-refund/grant-credit FROM the ticket — are follow-ups; refund already exists as its own flow
(`booking-actions`, §6.27) and credit lives on the customer profile. Photo attachment and the
send-failed/offline queue are the remaining Capacitor/real-time pieces.

## Backend

`/ops/tickets`, `/ops/tickets/{id}`, `/ops/tickets/{id}/reply` are on the backend's list
(`docs/admin-api-contract.md`, "MISSING — v1.1"). Until they land `tickets.api.ts` reads/writes the
mock in every mode; wiring each real endpoint (plus the `ticket:{id}` socket for live messages) is
that one file. `tickets.types.ts` is the normative shape. Reach states in dev with
`VITE_MOCK_MODE=error|empty|slow`.

## Dependencies

`@sethu/ui-web` (Card anatomy, StatusPill via `components/ui/Pill`), `components/ui/*` (Modal, form
controls incl. Switch, Segmented, Button), `components/states/QueryBoundary`, `lib/{format,toast}`,
`layouts/*`, `routes/routes.constants`, `@sethu/{core,i18n}` (namespace `adminTickets`), lucide-react.

## Boundaries

No sibling-feature imports; the detail links out to the customer and booking through `ROUTES` only.
Dates go through `lib/format`. No BEM class from `styles/components.css`, no arbitrary Tailwind
values. Components never import a `*.mock.ts` — only `tickets.api.ts` does.

## Impacted modules

`pages/{TicketsPage,TicketDetailPage}.tsx`; the Support-tickets item in
`layouts/navigation.constants.ts` and the More-menu row in `features/settings/settings.constants.ts`.

Both entry points and both pages are gated on `lib/env`'s `V11_SECTIONS_BACKED`. `opsListTickets` /
`opsGetTicket` / `opsReplyToTicket` are declared in the contract and generated client but answer 501
(`backend/internal/httpapi/admin_v11.go`), so `tickets.api.ts` reads the mock on every branch — and
an invented queue is worse than none, because an operator who works it believes real customers have
been answered. The row's `openTickets` count is declared and suppressed while gated, so it lights up
the moment the endpoints land and the flag flips.
