---
status: accepted
areas: [backend, web]
---
# Maintainers can view several Workspaces together

[ADR 0125](0125-user-scoped-multi-tenancy-with-maintainer-and-tenant-roles.md) lets a Maintainer open one Workspace at a time. Comparing traffic across Users requires a combined view, so the main dashboard lets Maintainers read across Workspaces while every write still targets exactly one Workspace. Tenants remain confined to their own Workspace, and pages under `/users/:id/...` remain confined to the named User.

## Choosing Users

Usage opens on All Users so the Maintainer can see gateway-wide totals. Waiting Requests, Affinities, Error Captures, Models and Groups open on Self. Only these six pages gain the User Filter. Reset and ordinary sidebar navigation restore each page's default. The URL preserves the selection for refresh and sharing.

The User Filter offers Self, All Users and a selection of one or more Users searchable by Brand Name or email. Show Brand Name and email, falling back to email alone. Show the User column for any selection beyond Self. Limit dependent filters to the selected Workspaces, show the owner of each Workspace-specific option in combined views and clear choices that cease to apply.

Usage totals, charts and rows cover the same selection. All Users includes retained records from Deleted Users so deleting a User cannot change historical totals. Usage and Error Captures also offer Deleted Users as a separate choice and label those records as Deleted User.

A retained User ID with no matching User identifies a Deleted User. A record without an owner ID is labelled Unknown User. Include both categories in All Users wherever the record otherwise qualifies, and offer Unknown User separately on Usage and Error Captures.

## Following links

Opening another User's record takes the Maintainer to the detail page in that User's Workspace. For a Deleted User, the Maintainer can still read Usage Log and Error Capture details without opening a Workspace. Returning to the list restores the filters, search and page number.

If a shared URL names Users who are no longer available, warn the Maintainer and keep the valid selections. If none remain, show an empty result until the Maintainer changes or resets the filter. Falling back to the page default could silently expand a narrow request to All Users.

## Writing to one Workspace

A Maintainer can act directly on a row in a combined view. The row's owner determines the target Workspace and appears in confirmation dialogs. Creating a Model or Model Group targets the sole selected User, including Self. For All Users or several selected Users the creation dialog requires an explicit choice of one owner.
