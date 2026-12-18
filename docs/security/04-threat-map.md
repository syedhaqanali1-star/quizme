# 4. Threat map

Every way in to Quiz Me, what could go wrong, and what stops it today.

```
                 Sign-in page ─────┐
                 Email code flow ──┤
                 Join-by-PIN page ─┤
   Internet ───► Live game socket ─┼──►  Quiz Me  ──► Firebase (accounts, saved data)
                 Publish / Discover┤       │       ──► AI provider (answers)
                 AI chat & tools ──┤       │       ──► Resend (emails)
                 Code Lab preview ─┘       └───────► Cloudflare (hosting, game rooms)
```

| Way in | What could go wrong | Likelihood | What stops it | Left to do |
|---|---|---|---|---|
| Sign-in / email codes | Guessing passwords or 6-digit codes, spamming emails | Medium | 5 tries per code, 1 code per minute, 5 per hour, Firebase throttling | Turn on Firebase email-enumeration protection |
| Join by PIN | Guessing PINs to sit in someone's lobby | Medium | 8 wrong codes disconnects the connection | None |
| Live game seat | Copying another player's ID to take their seat and score | **Was high, now fixed** | Private per-player secret needed to take a seat | None |
| Live game socket | Flooding messages or creating many games to slow everyone | Medium | 40 msg/s, size caps, 3 games per connection, 400 games total | Per-IP limit through Cloudflare rules |
| Nicknames and set text | Rude or harmful text shown to children | High | Length caps only | Word filter and a report button |
| Published sets | Spam or copyright content in Discover | Medium | 40 sets per account, owner-only unpublish | Report and admin remove |
| AI chat | Cost abuse, prompt tricks, inappropriate answers | Medium | Sign-in required, per-user and per-provider daily caps, age-aware tutor prompt | Alert when a provider cap is near |
| Saved data (Firestore) | One user reading another's sets or chats | High if rules are open | `firestore.rules` locks data to the owner | **Publish the rules and test them** |
| Stolen API keys | Big bills, data leak | Low | Keys are Worker secrets, not in the repo | Rotate every 6 months, set provider spend limits |
| Cross-site scripting | A script running inside the page | Low | React escaping, no raw HTML, sandboxed Code Lab frame | Add a content security policy |
| Shared school computers | Next student still signed in | Medium | 2-hour idle sign-out | Optional "sign out when I close the tab" |
| Admin page | Someone changing AI settings | Low | Admin email check plus sign-in | Turn on 2-step sign-in for the admin Google account |
| Server errors | Leaking internal details | Low | Generic messages, `/health` shows only "ok" | None |
