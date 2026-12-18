# 3. Client data rules

What Quiz Me keeps about students and teachers, where it lives, and who can see it.

| Data | Kept? | Where | Who can see it |
|---|---|---|---|
| Name, email, profile photo URL | Kept | Firebase Authentication | The person. Name and photo also show to other players in games they join |
| Password | Kept by Firebase only (hashed) | Firebase Authentication | Nobody, including Quiz Me |
| Study sets, cards, notes | Kept | Firestore `users/{uid}/studySets` | Only the owner. A set is public only if the owner publishes it |
| Learn projects and chat messages | Kept | Firestore `users/{uid}/learningSpaces` | Only the owner |
| Study streak and progress | Kept | Firestore `users/{uid}/progress` | Only the owner |
| Published sets | Kept until unpublished | Cloudflare Durable Object | Everyone (title, cards, owner display name) |
| Live games: PIN, nicknames, scores | **Temporary**, in memory only | Cloudflare Durable Object | The host and players in that room. Gone after 45 minutes idle |
| Game history on a device | Kept on that device only | Browser storage | Whoever uses that browser |
| AI requests | Sent to the AI provider to get an answer; only usage counts are stored | Cloudflare Durable Object | Admin sees counts, not content |
| Card numbers, ID documents, phone numbers, home addresses | **Never collected** | n/a | n/a |

## Rules

1. **Only collect what the app needs.** If a feature needs a new kind of personal data, add it to this table first.
2. **Each person's Firestore data is locked to that person.** The rules in `firestore.rules` allow reading and writing `users/{uid}/...` only when the signed-in user is `uid`, and deny everything else. These rules must be published in the Firebase console (see the launch checklist).
3. **Children:** nicknames in live games are free text. Teachers should tell students not to use their full names. No location, no contact details and no photos are asked for in games.
4. **AI chats are private to the owner** and are sent to the AI provider only to produce a reply. Do not put names of other people, passwords or addresses in a tutor chat.
5. **Delete means delete.** Deleting a study set or Learn project removes it (and its messages) from Firestore. Unpublishing removes it from Discover immediately.
6. **Deleting an account** is not self-service yet. On request, remove the Firebase user and the `users/{uid}` data by hand within 30 days. Adding a "Delete my account" button in Settings is on the to-do list.
7. **Never store** card numbers, passwords or API keys in Firestore, local storage or the Durable Objects.
8. Quiz Me follows the principle of data minimisation in GDPR Art. 5 and the security-of-processing duty in Art. 32: keep little, protect it, and say what you keep (see `/privacy`).
