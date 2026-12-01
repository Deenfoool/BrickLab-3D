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
