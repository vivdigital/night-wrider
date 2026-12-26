# Night Wrider — Spec

Lightweight living spec for Night Wrider, part of the Wrider family.

## Collaboration workflow

| Role | Responsibility |
|---|---|
| **Meta Muse** | Writes specs and UX: goals, exact behavior, acceptance criteria, and out of scope. |
| **Forge** | Sole code owner. Implements approved specs and opens or updates pull requests. |
| **Gemini** | Reviews pull requests for correctness, spec alignment, and style-guide compliance. |
| **Fred** | Final approval. Merges pull requests and publishes releases and Chrome Web Store updates. |

How work moves:

1. Meta Muse (or Fred) writes a spec using the 4-part Handoff Block in [the Spec Handoff issue template](../.github/ISSUE_TEMPLATE/spec-handoff.md): **Goal**, **Exact changes / UX behavior**, **Acceptance criteria**, **Out of scope**.
2. Fred applies the `ready-for-forge` label when the spec is ready to implement. The label is never applied automatically.
3. Forge implements the change and opens or updates a pull request using [the pull request template](../.github/PULL_REQUEST_TEMPLATE.md).
4. Gemini reviews the pull request. Review feedback is addressed on the same pull request.
5. Fred gives final approval, merges, and decides on releases and Chrome Web Store publishing. Forge never auto-merges or publishes to the Chrome Web Store without Fred's OK.

## Wrider Family Style Guide

Every change must follow the Wrider Family Style Guide:

- **Surfaces:** Neutral Obsidian `#121212`, `#1a1a1a`, `#1f1f1f`, `#242424`.
- **Wordmark:** upright bold `#f5f5f5` product name, a single space, then italic bold `#ff3131` *Wrider*.
- **Wrider Scanner:** shared 9-LED `.wrider-scanner` badge. Housing `#0a0a0c`, border `#2b1013`; LEDs lit `#e62932` (glow `rgba(230, 41, 50, .75)`), trail `#87161c`, idle `#2e0a0d`.
- **Machined Soft-Square controls:** `8px` radius on buttons, inputs, closed selects, and open dark dropdown menus (`6px` on inner menu items and segmented tabs); pill `999px` toggles with muted crimson `#9e1b22` active track; pill range sliders with a dark `#2a2a2a` track and crimson fill; `4px` rounded-square checkboxes with crimson checked fill; `1px #2e2e2e` borders; `14px` top padding.
- **Muted crimson CTAs:** resting `#9e1b22`, hover `#c2353b`, active `#b8252d`, border `#87161c`, label `#f5f5f5`.
- **Zero `text-shadow`** on button text or fonts.
- **Zero third-party car-brand references** anywhere in code, comments, or copy. Use **Wrider Red** and **Wrider Scanner**.

## Current Spec

_No current spec recorded. Add the active spec here, or link the Spec Handoff issue._

## UX Notes

_No UX notes recorded._

## Open Items

_No open items recorded._
