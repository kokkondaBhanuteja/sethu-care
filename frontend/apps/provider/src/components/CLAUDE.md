# apps/provider/src/components

Scope: App-shared UI used by 2+ features. Empty at the top level on purpose — only `states/` exists
so far; a folder here holds files only once a second feature actually needs them (Part 3.2).

Contents: `states/` — see its own `CLAUDE.md`.

Boundaries: nothing feature-specific lives here. A component used by exactly one feature stays in
that feature's folder until a second consumer appears.
