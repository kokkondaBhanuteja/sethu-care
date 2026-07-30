# apps/provider/src/features/job

Scope: The technician's one screen. See `apps/provider/CLAUDE.md` for the app-level rules — the URL
token, why this is a separate app, and the SPA-fallback deployment risk.

## Business logic

- **Every button comes from the server's `allowed_actions`.** No client-side state machine.
- **ESCALATE is always visible while the job is live**, never in an overflow menu. When a technician
  cannot proceed — nobody home, wrong part, an unsafe situation — it is the only thing standing between
  them and abandoning the job silently. It is rendered apart from the flow actions because it is not a
  step in the sequence; it is the way out when the sequence cannot continue.
- **Photos are downscaled to 1600px before upload.** A 12MP phone JPEG is 3–6 MB and the person uploading
  it is standing in a stairwell on 3G. A resize failure returns the **original** rather than blocking: a
  slow upload beats no record of the work.
- **The photo is recorded only AFTER the bytes are stored.** Recording first would leave the booking
  pointing at a photo that does not exist — worse than no photo, because the manual-completion evidence
  gate counts it.
- **`capture="environment"`** asks for the rear camera rather than a gallery picker: the technician is
  photographing what is in front of them.
- **The file input resets after each pick**, so selecting the same file twice still fires a change event —
  otherwise a retry after a failed upload silently does nothing.
- **The customer's phone is a real `tel:` link.** Someone locked outside a building should not have to
  copy a number into their dialler.
- **A job with no actions still renders.** A technician scrolling ten SMS threads for today's job must not
  meet an error screen.
- **One message for every auth failure**, matching the backend: unknown, revoked, expired and reassigned
  all look identical, because telling an unauthenticated caller which check failed lets them probe for
  live tokens.
