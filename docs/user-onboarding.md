# Company profiles, invitations and password recovery

Each dashboard User owns one Workspace and one Company. See [Company ownership](adr/0133-a-company-is-one-users-business-profile.md) and [password recovery](adr/0134-users-choose-their-own-reset-password.md) for the design decisions.

## Set up an installation

1. Apply the database migrations before starting the new backend and worker. For a source checkout, run `bun run db:migrate`. Keep the same `ENCRYPTION_KEY` on the API and worker.
2. Start the dashboard, API, Redis and worker. The worker runs with `bun run worker` in a source checkout. Pending email stays in PostgreSQL while the worker is unavailable.
3. Sign in as a Maintainer. If prompted, confirm the Brand Name to reserve its permanent slug. Upload a logo now or later from **Profile**.
4. In **Settings → Email settings**, enter the SMTP connection, sender and public dashboard URL. Use the URL recipients can open in their browser. Enable delivery, save, and select **Send test email**. The test goes to your own address.
5. Refresh **Email logs** to see whether SMTP accepted the message. A Sent status does not guarantee inbox placement. Check the actual inbox before inviting Users.

## Invite a Tenant or restore access

In **Users**, choose **Invite User** and enter the recipient's email. The recipient follows the email link, chooses a password and confirms their Company. For an account with a different role, use **Add User** and share the temporary password privately.

To request a password reset, open the User's row menu, choose **Reset password** and confirm the address. The recipient can also use **Forgot password?** on the sign-in page. To change a known password, use **Profile → Security**.

### Operator recovery without email

From a source checkout configured for the intended installation, pipe one new password of 8–1024 characters to the recovery command. This Bash example keeps the password out of command arguments and shell history.

```bash
read -r -s -p 'New password: ' new_password
printf '\n'
printf '%s' "$new_password" | bun run user:recover user@example.com
unset new_password
```

In a production container, use `bun dist/recover-password.js user@example.com` with the same standard input. The command signs the User out on every device. Existing API Keys continue to work.

## Ownership and storage

Keep the existing `users` schema and User-owned Workspaces. Store each Company in a separate `companies` table with a unique, required `user_id` referencing `users.id`. Its business fields are Brand Name, optional Brand Logo and system-assigned Brand Slug. Create the Company in the same transaction as the User for initial setup, seeding, Add User and invitation acceptance. Backfill one Company per existing User. Pending Invitations have neither record.

Store language preference and the requirement to replace an initial password separately from Company branding. The `user_preferences` table stores these two values by User ID. Password changes continue to update the existing password hash. Keep a permanent reservation for each issued slug independently of the Company's lifetime.

The authenticated dashboard API exposes Company details to the owning User and Maintainers. Both can edit the name and logo. Keep the public API and inference routing unchanged.

## Company profiles

Initial setup and Add User require a Brand Name. Existing Users receive a provisional Brand Name from the part of their email before the @ sign. They must complete their Company profile at next sign-in. Existing API Keys and inference traffic continue uninterrupted.

Generate a permanent Brand Slug from the first confirmed Brand Name. Leave it unassigned while the name is provisional. Allow duplicate Brand Names and append a unique suffix on slug collisions. Show a copyable slug in the Company profile and Users list. Dashboard URLs, inference endpoints and API Keys remain unchanged. Reserve issued slugs permanently after deletion.

Show the active Company's name and logo in the sidebar, Company profile, Users list and the header when a Maintainer visits a Tenant's Workspace. Keep RouterLM branding on sign-in and documentation. Use initials when the logo is absent. Support preview, replacement and removal of PNG, JPEG and WebP uploads up to 2 MB. Store the logo in PostgreSQL so instances share it and database backups include it.

## User profile and first sign-in

Open the profile from the User menu.

| Section | Controls |
| --- | --- |
| Account | Read-only email and role, editable language preference saved per User |
| Company | Editable Brand Name and Brand Logo, read-only Brand Slug |
| Security | Change Password using the current password |

Add User activates the account immediately. The User must replace the Maintainer-issued password at first sign-in before accessing the dashboard. Recipients of invitations and the initial Maintainer choose their own passwords during setup and skip this step.

## Invitations

The Maintainer enters only an email address. Show Pending Invitations in Users with Resend and Revoke actions. Keep expired invitations visible as Expired with a resend option.

Use one filterable Users table with Company, email, role and status. Show Active, Pending Invitation and Expired rows. Replace an accepted invitation with the active Tenant row and hide revoked invitations from the main list. Record the inviter and timestamps for creation, last send, expiry, acceptance and revocation. Deleting the inviting Maintainer leaves the invitation valid and manageable by other Maintainers.

| Existing record | Invite User behavior |
| --- | --- |
| User | Reject the invitation and explain why |
| Pending Invitation | Direct the Maintainer to Resend |
| Expired invitation | Offer to resend |
| Revoked invitation | Allow a new invitation |

When Add User encounters a Pending Invitation, ask for confirmation before cancelling it and creating the User.

The invitation opens one page with the read-only email, required Brand Name, optional Brand Logo, password and password confirmation. Complete Setup signs the new Tenant in and opens their dashboard without the first Maintainer's setup wizard. The invitation language becomes the User's initial language preference.

Track Pending, Accepted, Expired and Revoked separately from email delivery. A failed delivery leaves a Pending Invitation visible with Delivery Failed and a manual retry action that reuses the address.

## Email and recovery

Maintainers configure global Email Settings with SMTP host, port, encryption, username, password, sender name, sender email and Dashboard URL. Provide Send Test Email.

Encrypt the SMTP password using the deployment's existing credential encryption. Allow replacement and never return the saved password to the dashboard.

Without SMTP, keep Add User and authenticated password changes using the current password available. Disable Invite User and Reset Password with an explanation, hide Forgot Password and provide a recovery command for deployment operators.

The Reset Password row action applies to every active User, including the acting Maintainer and other Maintainers. It asks for confirmation before sending the email. The recipient chooses Set New Password. Forgot Password uses the same recovery flow.

| Link | Validity | Resend cooldown |
| --- | --- | --- |
| Invitation | 7 days | 60 seconds |
| Password reset | 30 minutes | 60 seconds |

Each link works once. Invalidate a previous link for the same purpose only after SMTP accepts its replacement. A failed send leaves the previous link valid until expiry, use or revocation. A delayed retry cannot reopen a completed or revoked flow.

Forgot Password gives the same public response whether or not the address belongs to a User. A request leaves the current password and sessions valid. Every successful password change invalidates outstanding reset links, preserves API Keys and triggers a notification if SMTP is configured. Include the time of the change and instructions to contact a Maintainer if the recipient did not initiate it.

| Completed action | Current dashboard session | Other dashboard sessions |
| --- | --- | --- |
| Email reset or CLI recovery | End | End |
| Profile password change or required first change | Keep | End |

### Hourly limits

| Action | Limit |
| --- | --- |
| Forgot Password | 5 per recipient and 20 per IP |
| Maintainer Reset Password | 5 per recipient |
| Invite and Resend Invitation combined | 5 per recipient |
| Send Test Email | 5 per Maintainer |

Use global RouterLM branding and the configured sender name, with an HTML action button, expiry information and a plain-text alternative. Support Indonesian and English for email and onboarding. Invitations use the inviting Maintainer's dashboard language. Password resets use the recipient's preferred language when available. Default to English.

## Delivery and visibility

Persist each delivery request in PostgreSQL before dispatching it through BullMQ. Resume pending deliveries after Redis recovers without requiring another request. Allow three attempts total with increasing delays. After the final failure, a Maintainer can retry manually.

Only Maintainers can view Email Logs in Settings. Retain records for 30 days. Show recipient, type, status (Queued, Sent or Failed), attempt count, time sent and sanitized error details. Exclude message bodies and onboarding or password reset links.
