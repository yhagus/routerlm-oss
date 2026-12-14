---
status: accepted
areas: [users, auth, db, web]
---
# A Company is one User's business profile

Every Maintainer and Tenant has one Company. A Company describes the User's brand while the User retains ownership of the Workspace under [ADR 0125](0125-user-scoped-multi-tenancy-with-maintainer-and-tenant-roles.md). This keeps access independent of branding and avoids introducing membership or Workspace switching.

Store Company profiles in a separate `companies` table. A unique, required foreign key from `companies.user_id` to `users.id` limits each User to one Company. Create both records in one transaction and backfill existing Users during migration. Keep the `users` schema unchanged. This lets the business profile evolve independently of sign-in and Workspace ownership.

Brand Names may coincide or change. RouterLM assigns a globally unique Brand Slug once so that renaming a Company preserves its identity. The User and a Maintainer can edit the Brand Name and optional Brand Logo.

Existing Users receive a slug only when they confirm their Brand Name. This prevents a provisional name derived from an email address from becoming a permanent identifier. Deleting the User leaves the slug reserved so it can never refer to a different Company.

Add User creates an active User and Company immediately with the role, email, password and brand details supplied by a Maintainer. Invite User starts with just an email address. A Maintainer can resend or revoke a Pending Invitation from Users. Only when the recipient sets a password and supplies their brand details does the invitation create a Tenant with a Company and Workspace. This avoids creating ownerless Workspaces for unclaimed invitations.
