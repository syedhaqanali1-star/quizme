# 5. Launch checklist

Tick each line only when you have the proof. "Proof" is what you can show someone.

| # | Check | Proof | Status |
|---|---|---|---|
| 1 | Security rules: limits enforced on the server | Code review of `worker/index.js`, `worker/ai-gateway.js` (see doc 1) | Done in code |
| 2 | Login rules: code limits, idle sign-out, protected routes | Test: wrong code 6 times is blocked, idle 2 hours signs out, API without token returns 401 | Done in code, retest on live |
| 3 | Client data rules: owner-only Firestore | Firebase console > Firestore > Rules shows the contents of `firestore.rules`, and the Rules Playground denies reading another user's path | **You must publish** |
| 4 | Threat map reviewed | Doc 4, every "Left to do" row has an owner and a date | Open items listed |
| 5 | Seat takeover blocked | Test: join with another player's ID is refused | Tested locally |
| 6 | Secrets out of the repo | `git grep` finds no keys except the public Firebase web key | Passed |
| 7 | Firebase web key restricted | Google Cloud console > Credentials: HTTP referrers set to quizme.webryxo.com and the workers.dev address, only Identity Toolkit and Firestore APIs allowed | **You must set** |
| 8 | Provider spend limits | NVIDIA / Gemini / Resend dashboards show a monthly cap and an alert | **You must set** |
| 9 | Security headers live | `curl -I https://quizme.webryxo.com` shows nosniff, frame deny, HSTS | Check after deploy |
| 10 | Privacy and terms pages match reality | `/privacy` and `/terms` mention what is in doc 3 | Review |
| 11 | Backups | Export of Firestore on a schedule, or a monthly manual export | Open |
| 12 | Penetration test | Independent test report, or a self-test with OWASP ZAP and the findings fixed | Open |
| 13 | Signed off | Name and date below | |

Signed off by: ____________   Date: ____________
