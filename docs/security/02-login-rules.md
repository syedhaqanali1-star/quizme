# 2. Login rules

How people get in, how long they stay in, and what each kind of person can open.

## Ways in

- **Google sign-in** and **email + password**, both through Firebase Authentication.
- **Email sign-up needs a 6-digit code first.** Codes are made and checked on the server only, expire after 10 minutes, allow 5 wrong tries, 1 request per minute and 5 per hour per email. The code is stored as a hash, never in plain text.
- **Passwords:** 8 to 128 characters. Firebase stores them; Quiz Me never sees or stores them after sign-up.
- **Live games need no account.** Players join with a 6-digit PIN and a nickname.

## Sessions

- The server checks the sign-in token with Google on every protected request. An expired or forged token gets a 401.
- **Signed out after 2 hours without activity** (clicks, taps, keys) on the same device, so a shared school computer does not stay signed in. It never signs someone out in the middle of a live game.
- Signing out clears the saved token and closes any open game connection.

## Who can open what

| Person | Can open |
|---|---|
| Not signed in | Sign-in page, the join-a-game page, public Discover list |
| Signed-in student or teacher | Their own study sets, Learn projects and progress. Published sets of others (read only) |
| Game host | Only the game they started, on the connection that started it |
| Game player | Only their own seat in the game they joined |
| Admin (`AI_ADMIN_EMAILS`) | AI settings, in addition to the above |

## Live game seats

Player IDs are visible to everyone in a room, so they are **not** proof of who you are. Each player also gets a private secret that never leaves their browser. A seat can only be taken over (after a refresh or dropped connection) with that secret. Someone who copies another player's ID gets "That player is already in this game."

## Guessing and flooding

- A connection that tries 8 wrong game codes is disconnected.
- 40 messages per second per connection, then extra messages are dropped.
- AI use is capped per user per day, with a global safety cap per provider.
