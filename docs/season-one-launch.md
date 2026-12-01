# Season 01 / acquisition foundation

Status: draft, no contest entries or payments. The season, rules and mobile showcase use server-rendered, noindex pages; dates are tentative. Direct links:
- /championships/season-01 (English /en)
- /championships/season-01/rules (English /en)
- /showcase (English /en)
- /?demo=gearbox#examples and /?demo=buggy#examples (explicit click to open)

The public user-build showcase requires both BRICKLAB_COMMUNITY_ENABLED and BRICKLAB_SEO_PUBLIC_BUILDS, and rechecks author visibility. Do not enable SEO public builds without the existing publication/consent review. The examples work regardless. Sharing does not add a referral identifier or third-party tracking.

The first season cannot be enabled by the countdown or browser input. Before activation:
1. Approve complete, versioned contest rules, organizer details, funding, eligibility, prize taxes, personal data and publication rights. Confirm the proposed calendar and Plus awards. Do not change commerce legal approval.
2. Implement persisted server-side entries with one verified eligible owner per season, immutable revision/snapshot, explicit rules acceptance, ownership/originality declarations, withdrawals, rate limits and authorization. Evaluate in a sandbox without running arbitrary submitted code.
3. Implement admin review/audit, deterministic bounded scoring, challenges, finalization and payment-status evidence. Freeze results and archive only after review. Prize is fixed; no purchase affects eligibility.
4. Implement award grants and notifications using existing idempotent commerce/achievement facilities; never turn a prize into a checkout. Add authorized admin controls to Control Center.
5. Test exact date boundaries, concurrent submissions/finalization, revoked publications, abuse, accessibility, mobile and rollback on isolated VPS before release.

Traffic: the owner-only Control Center snapshot now contains aggregate seven-calendar-day Nginx counts (Moscow time). Known bot-like UAs are filtered approximately; requests are not people, previews may remain, SPA hash routes are invisible. Only fixed source/route buckets are returned, never raw IPs, UA, referrers or UTM text. The reader caps files, decompressed bytes and duration; incomplete reports are labeled. Shared /var/log/nginx/access.log is explicitly preliminary. For the main HTTPS virtual host configure a dedicated combined-format access_log /var/log/nginx/bricklab-access.log; preserve normal log rotation and access permissions; run nginx -t before reload. Do not make this file accessible from the web. Keep existing security logging/retention. Host-side Control Center installation must be refreshed by the existing approved installer after merge; web container deploy alone does not necessarily update it.

Next acquisition phase: separate approved opt-in first-party event measurement (editor ready, first placed part, first mechanism, registration, save, contest entry); no session tracking until notice/consent/retention reviewed. Add campaign links (allowlisted utm_source), referral benefits only after abuse/eligibility design, shareable QR/card export and contest awards. Existing guest mode, comments, follows, weekly showcase, search and remix permission should be reused rather than duplicated.

## Private rehearsal
The site admin panel now includes a Season 01 rehearsal tab (`/#account/admin/season`), with a link from the private Telegram control interface. It accepts only the current authenticated administrator's own saved cloud project revisions, up to 30 unique snapshots per administrator, and persists the copied documents and scoring audit in separate tables. Other administrators cannot inspect those snapshots. Repeating the same revision returns its existing rehearsal entry; rejected/withdrawn entries remain closed. The draft acknowledgement is not real contest consent. Scores, ranking, snapshots and audit have no public read or reward path. The migration administrator is the only database role with direct access. This is intentionally not a live registration system. No approval or activation route is present. The isolated release runner now exercises SQL privilege/snapshot assertions in addition to HTTP tests. Do not copy rehearsal rows into the real competition or issue prizes from them.

## Welcome announcement
The native dialog opens only after initial startup on the explicit home route, if visible and no other dialog is open. The browser remembers phases locally; closing the draft does not hide a future approved phase, unless the visitor checks the season-wide opt-out. Storage denial falls back to in-document memory. The unapproved draft shows preparation text and no cash amount in the dialog. It cannot activate by clock, and the announcement expires at the planned close; no winner/result announcement is shown until an actual published results flow is implemented. No analytics, cookies or external artwork requests are added. Validate the final approved live copy and phase transition against the server-side contest state before launch.
