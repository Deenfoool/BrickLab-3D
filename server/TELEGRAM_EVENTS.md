# BrickLab Events (VPS)
The separate host worker reads a transactional PostgreSQL outbox. It uses the existing root-only /etc/bricklab-backup/telegram.json (token, chat_id), not the web app or GitHub. No secrets in the repository. Existing health and backup monitoring are unchanged.

## Install after migration 019
From /opt/bricklab-cloud after the normal release script succeeds:
  sudo bash scripts/install-bricklab-events.sh
  sudo systemctl start bricklab-events.service
  sudo /usr/local/sbin/bricklab-events --status
  sudo journalctl -u bricklab-events.service -n 30 --no-pager

Installation first tests the existing Telegram destination and checks the schema. The systemd timer runs every 60 seconds after the previous run. It can deliver at most 20 events per batch. The host process is serialized by flock, retries transient failures with backoff and honors Telegram 429 retry_after. No network request to Telegram is made by database triggers or during registration/publication. Delivery is at-least-once: after a crash between Telegram acceptance and recording success, a duplicate is possible. Pending messages are retained; successful/disabled outbox records expire after 30 days. Brief bug report records expire after 90 days while the service runs. The service never sends full reports, console output, screenshots, email addresses, credentials or private model documents. Public title/author names are included for public publications only. Registration links require an administrator session. Build cover is a link to the actual public image, not an uploaded photo.

## Event types
registration, profile, build, build_update (new revision only), build_report, comment_report, test_paid, test_mismatch (verified callbacks only), moderation, bug, daily, milestone.
The first digest may be partial because the outbox starts at migration; it is scheduled after 09:00 Moscow time and summarizes the previous calendar day, plus current aggregate counts. Likes, unique registered-user views/downloads and follows are totals rather than daily changes (the current tables do not store timestamps). No historical per-user notification backfill. Milestones: 10,25,50,100,250,500,1000,2500,5000,10000 accounts; already reached targets are seeded at installation.

Optional /etc/bricklab-backup/events.json (root-owned, 0600):
{"disabled":["build_update","moderation"]}
Disabled events are acknowledged without sending; not replayed on re-enable. Default: all enabled, daily/update/moderation silent. To stop all event dispatch without affecting the original monitor: sudo systemctl disable --now bricklab-events.timer; sudo systemctl stop bricklab-events.service.
Re-run the installer after worker changes to update the installed copy.

## Bug reports
Signed-in users may explicitly send a short summary from the existing report dialog. Only selected section and up to 1500 characters of description are stored in the private admin panel; limit 3/day, no console or images are uploaded. Full ZIP and manual email/Telegram remain available for everyone. Review privacy disclosures before accepting reports; Telegram receives only the report ID link. The system does not detect whether a user actually sent a manual email or Telegram message.
## Payments
There is no real-payment mode in this release. Test payment success and verified mismatches are clearly labeled; invalid signatures are not forwarded. Real revenue, refunds, failed checkout and fiscal receipts require implementing their own live event sources first.

## Public forum integration (Season 01)

Public and administrative notifications use separate queues, processes, locks and destination configuration. The public timer is inert until the root-only /etc/bricklab-backup/community-telegram.json is configured. The existing private chat and token are not changed. The public worker rechecks author visibility, consent and entry status before sending. Telegram may retain copies after a publication is withdrawn. A timeout or crash after a send is marked uncertain for manual review; it is not retried blindly. Explicit rate limits are retried. Definite photo rejection uses a text/cover-link fallback. Never replay an uncertain item without checking the actual topic.

After the exact release passes isolated tests and is deployed, reinstall the Events service and refresh the Control Center with the existing approved installer, preserving its action settings. Send /topicid (or /topicid@BOT_USERNAME) as the configured owner in each of the three named topics: builds, season and DEV VLOG. The bot returns IDs in the owner's private chat only; commands for administration remain private. If the owner posts anonymously, disable anonymous posting for this command.

Stop the public timer and service while setting routing. As root, run:

```sh
systemctl stop bricklab-community-telegram.timer bricklab-community-telegram.service
/usr/local/sbin/bricklab-events --configure-public CHAT_ID BUILDS_TOPIC SEASON_TOPIC DEVLOG_TOPIC
/usr/local/sbin/bricklab-events --test-public
systemctl enable --now bricklab-community-telegram.timer
/usr/local/sbin/bricklab-events --public-status
journalctl -u bricklab-community-telegram.service -n 50 --no-pager
````

Replace the four placeholders with numeric IDs. Configuration verifies the public @br1icklab forum; the test sends a quiet test message to each configured topic. Check the actual destinations before enabling the timer. Do not copy the existing administrative chat ID into this file. No bot token is required in chat or on the command line. The release script queues DEV VLOG only after production smoke checks; the first deployment of this integration needs the updated runner. Historic builds are not bulk-posted. Authors can opt in when publishing or editing a build; contest Telegram consent is separate from required public website consent.

## Kurilka caretaker

The existing Control Center polling loop also hosts the rule-based Zavhoz, with no second getUpdates consumer, LLM or API key. The only permitted chat is BRICKLAB 3D (-1005795239924). After deploying and reinstalling the Control Center with existing action settings, the configured private owner sends /kurilka_on (or /kurilka_on@BOT_USERNAME) inside the actual Kurilka topic. The bot stores that topic in its existing private StateDirectory, rejects General and the three known publication topics, and sends confirmation privately. Use /kurilka_status and /kurilka_off in the owner's private bot chat. Other users cannot configure it. No administrative commands or callbacks are enabled in groups.

Members can use /zavhoz, /tea, /joke, /idea, /dice, /rules, /season, /site, /bug, /help, reply to the bot or address it as Завхоз when Telegram delivers the message. Privacy Mode limits which ordinary messages the bot sees; to receive regular chat messages the bot needs group admin status or disabled privacy mode (re-add required). Prefer least privilege; no deletion, mute, kick, promotion or ban is performed by this module. It gives advisory reminders for obvious invite links or burst flooding, at most one per ten minutes. It stores counters/timestamps only, not text or chat history. Automatic prompts are quiet, 09:00-21:00 Moscow time, at least six hours apart, no more than twice per day and only after at least 90 minutes of observed inactivity. No catch-up flood on restarts; attempts are recorded before sending. Disable the caretaker independently without affecting publication timers or private operator functions.

The caretaker ignores forum messages older than five minutes after downtime. Owners are not subject to advisory flood reminders. Rate limiting and observed activity are scoped to this one lounge; public reply failures do not stop the operator polling loop.

## Telegram invitation conversion analytics
The web release includes confirmed per-account impressions, distinct button/QR redirect counters, and aggregate admin statistics. Previous invitation decisions are preserved. QR capabilities are random, expire for attribution after 30 days, and cannot authenticate a user. Public links still redirect if analytics fails. Telegram starts require the updated Control Center and its existing signed Hub credential. To activate after the application release, install only the changed bot script and credential drop-in (see release instructions); do not change administrator actions or enable campaign delivery.
Optional group attribution: give the existing bot only the Telegram administrator permission to invite users in @br1icklab, then run as root from /opt/bricklab-cloud:
    python3 scripts/configure-telegram-invite-links.py
    systemctl restart bricklab-control.service
The script verifies the exact group, creates or reuses two invite links, and writes the private config without printing secrets. The site falls back to the public group link if config is absent. The bot counts actual new membership events only for its configured invite links, deduplicated by HMAC of Telegram identity. These counts are independent of site account impressions and can include forwarded invite links; historic joins are not reconstructed.
