---
status: accepted
areas: [auth, users, web]
---
# Users choose their own reset password

The existing Maintainer action sets another User's password directly. We will replace that operation with a confirmation that sends the User an email link. Forgot Password on the sign-in page starts the same flow and gives the same public response for known and unknown addresses, extending [ADR 0056](0056-sign-in-answers-the-same-whether-or-not-the-email-exists.md).

Requesting a link keeps the current password and sessions valid so a request alone cannot lock a User out. Completing the reset ends all of that User's dashboard sessions. API Keys keep working so dashboard recovery does not interrupt inference traffic.
