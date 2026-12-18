# 1. Security rules

What every input to Quiz Me may contain, and where it is enforced. Anything that is not listed here is rejected or ignored.

## Where input comes in

| Entry point | What it accepts | Enforced in |
|---|---|---|
| Sign up / sign in (email) | Email up to 254 characters in a valid format, 6-digit code, password 8 to 128 characters | `worker/index.js` (`/api/auth/email/*`) |
| Publish a study set | Title 120, description 500, 1 to 100 cards, term 500, definition 2000, example 1000 characters, at most 40 published sets per account | `normalizePublishedSet`, `PublishedSets` |
| AI requests (tutor, cards, practice) | Signed-in users only, daily limit per user, message and history length capped, uploads 8 MB or smaller | `worker/ai-gateway.js` |
| Live game: host | Question text 500, choices 300 each, exactly 4 choices, at most 200 questions, 3 games per connection, 400 games at once | `LiveRoom.onMessage` |
| Live game: join | PIN is 6 digits, nickname 2 to 20 characters, photo URL must be `https` and 2048 characters or less, player secret up to 80 characters | `LiveRoom.onMessage` |
| Live game: any message | 40 messages per second per connection, 6 KB per message (400 KB for hosting) | `LiveRoom.onMessage` |
| Code Lab preview | Runs only inside a sandboxed frame (`allow-scripts`, no same-origin access) | `client/src/lib/CodeLab.tsx` |

## Rules

1. **Nothing the user types is ever inserted as HTML.** React escapes all text. The only Markdown renderer (`client/src/lib/Markdown.tsx`) builds React elements and does not use `dangerouslySetInnerHTML`. Do not add it.
2. **Every server route that changes data or costs money needs a signed-in user.** Publishing, unpublishing, all AI routes and the admin config route call `verifyFirebaseUser`. Only `/api/discover`, `/health` and the email sign-up steps are public, and the sign-up steps are rate limited.
3. **Limits are checked on the server, never only in the browser.** Every field above is cut to length in the Worker even if the form already limits it.
4. **Secrets live in Cloudflare Worker secrets, never in the repo.** `NVIDIA_API_KEY`, `GEMINI_API_KEY` and `RESEND_API_KEY` are secrets. The Firebase web key in the code is public by design, see the launch checklist for how to lock it down.
5. **Cross-origin access is limited** to `quizme.webryxo.com`, the workers.dev address and localhost, for both the API and the live-game socket.
6. **Browser security headers** (`client/public/_headers`): no sniffing, no framing, strict referrer, HTTPS only, microphone only for Quiz Me itself.
7. **Never log or return** passwords, verification codes, tokens or API keys. Error messages stay generic (no stack traces, no provider names).

## Known gaps (not fixed, on purpose)

- Nicknames and published set text are not filtered for bad words. A report button for Discover is the next step.
- No content security policy yet. Adding one needs a full test of Google sign-in, fonts and the live socket first.
