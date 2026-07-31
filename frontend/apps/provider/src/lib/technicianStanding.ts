/**
 * A technician's own admin standing — mirrors `GET /me/profile`'s `standing` field exactly:
 * `ACTIVE` / `SUSPENDED` / `BLOCKED`, deliberately no reason code and no ops note (the backend
 * keeps those operator-side only — see `backend/internal/providerops/standing.go`'s
 * `standingSnapshot`). The UI has enough to decide whether to allow going online, not enough —
 * and not meant to have enough — to explain why.
 *
 * Lives here rather than in `features/availability/` or `features/account/` because BOTH features
 * need it and neither may import the other's types directly — features must not import sibling
 * features (ENGINEERING-STANDARDS Part 1.3/3.2). This is the same "shared by 2 features, promote
 * to the app layer" case `signOut.ts` documents. It was duplicated once instead — `ProviderStanding`
 * in `features/availability/availability.api.ts`, `AccountStanding` in
 * `features/account/account.types.ts` — specifically to dodge that sibling-feature import.
 * Duplication is the wrong way to dodge it (ENGINEERING-STANDARDS Part 0 rule 1: duplicate never),
 * so this file replaces both rather than adding a third copy.
 *
 * NOT promoted to `@sethu/domain`: that package holds vocabularies shared ACROSS APPS, and neither
 * `apps/customer` nor `apps/admin` has a technician-standing concept to share it with. Promoting a
 * value exactly two features of ONE app need that far would be over-promotion.
 */
export type TechnicianStanding = "ACTIVE" | "SUSPENDED" | "BLOCKED";
