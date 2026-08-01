# apps/customer/src/features/live

Scope: The live-booking screen — where a customer watches their job from confirmation to completion, and
attests the two moments that need their consent.

Purpose: The spine of the product. Everything else in the app exists to get here.

## Contents

| File                            | Responsibility                                                      |
| ------------------------------- | ------------------------------------------------------------------- |
| `live.types.ts`                 | Post-mapper shapes                                                  |
| `usePollInterval.ts`            | **Pure** poll policy + staleness rule                               |
| `live.api.map.ts`               | Pure mapper off `BookingResponse`                                   |
| `useAppResume.ts`               | Refetch when the app returns to the foreground                      |
| `useLiveBooking.ts`             | The read, the polling, the clock, the transitions                   |
| `LiveBookingBody.tsx`           | The screen body — props only, including `now`. Also takes an optional `notificationsBanner` slot (a `ReactNode`) for `features/push/PushOptInPrompt`, suppressed once the booking has nothing left to do — see that feature's own CLAUDE.md. |
| `CancelCountdown.tsx` · `TechnicianCard.tsx` | The two pieces with rules of their own          |
| `LiveBookingScreen.tsx`         | Data-owning screen                                                  |
| `live.fixtures.ts` · `*.stories.tsx` | 14 states, deterministic `now`                                 |

## The rules that make this screen correct

**Every button comes from the server's `allowed_actions`.** The backend owns transition legality. A
client-side state machine would be a second copy of those rules that drifts and starts offering actions
the server refuses — so this asks "is CANCEL in the list?", never "is this state cancellable?". The
mapper passes the array through verbatim for the same reason; filtering it there is how a client machine
grows by accident.

**The countdown renders from the server's `cancellable_until`.** A client timer started at booking drifts,
pauses with the device, and ends up disagreeing with the server that actually accepts or refuses the
cancel — showing "12s left" on a request the backend has already closed.

**Past the deadline the countdown does not render at all**, while the button may well still be there:
D2a keeps cancelling available as long as no technician is committed. A lingering "0s" beside a working
Cancel button would contradict it.

**`aria-live` announces at 60, 30, 10 and 0 seconds only.** A live region updating every second reads the
number aloud sixty times and makes the screen unusable with a reader on.

**Two poll intervals the spec's table omitted**, and they are the two states a customer stares at
hardest. `CONFIRMED`: unpolled, the screen sits on "confirmed" while the server has already moved to
`SEARCHING`. `ESCALATED`: a human is placing the job by hand and that resolution arrives with no push, so
the customer is left on a dead screen until they think to reload.

**`SEARCHING` backs off after a minute.** A booking can sit there for the full ten-minute dispatch
timeout; three-second polling for ten minutes is 200 requests on mobile data to learn nothing 199 times.

**`ARRIVED` and `AWAITING_COMPLETION` poll slowly on purpose** — they wait on a PERSON, and polling faster
does not make a human act sooner.

**Staleness is three missed intervals, not one.** A single slow response is normal on mobile and warning
about it would cry wolf. Three means something is wrong, and saying so is what stops a customer trusting a
stale screen — the failure being avoided is someone waiting for a technician whose booking was cancelled
twenty minutes ago.

**The one-second clock is separate from the poll.** The countdown must move every second; the booking does
not change every second. Conflating them would mean sixty requests a minute to animate a number the client
can already compute.

**Transitions pin `version`.** If dispatch assigned someone between the render and the tap, the server
refuses with a conflict rather than applying the action to a booking that is no longer the one the customer
was looking at. A failed transition refetches, because the likeliest failure IS that conflict.

**`ratingCount` of 0 renders "New".** `technicians.rating` defaults to 5.00, so an unrated technician looks
flawless; five stars nobody gave is a lie the screen would tell on their behalf.

## Two deliberate deviations, both recorded

**`useAppResume` uses `visibilitychange`, not Capacitor's `appStateChange`.** The plan specified the
latter, which needs `@capacitor/app` — a plugin neither app installs, and adding one means a `cap sync`
plus native project changes that cannot be verified without a device. `visibilitychange` is a web standard
that fires in the WebView on both platforms and in a browser, so one listener covers every surface. If a
WebView case turns up that it misses, the plugin is the escalation and this hook is the only file that
changes.

**There is no "contact support" affordance yet, only the sentence saying cancelling is unavailable.** The
product review rightly argued a customer must never hit a dead end — but slice 1 has no support channel:
no in-app chat, no configured number. A button reading "Contact support" wired to anything else would
promise a person and deliver something else, which is worse than saying nothing. **The affordance lands
with the channel.**

## Boundaries

- `LiveBookingBody` takes `now` as a prop. Reading the clock inside it would make every story and every
  future test non-deterministic.
- `usePollInterval` stays pure — that is what makes each interval boundary checkable at any instant.
- No sibling-feature imports. The `notificationsBanner` slot is how `App.tsx` composes
  `features/push/PushOptInPrompt` in without this feature importing that one directly — see
  `LiveBookingScreen.tsx`'s own doc comment on the prop.

## Impacted modules

`App.tsx`'s `/bookings/:bookingId` route (also supplies `notificationsBanner={<PushOptInPrompt />}`
now), the `live` i18n namespace (**English placeholders in hi/te** under the recorded Part 15
exception — `i18n:check` cannot catch that, it compares key sets not languages — now including the
new `pushOptIn.*` keys), and the backend's `GetFor` ownership check, which is what stops a guessed id
returning another customer's address and technician.
