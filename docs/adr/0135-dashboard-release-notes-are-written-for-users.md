---
status: accepted
areas: [web, tooling]
---
# Write Dashboard Release Notes for every RouterLM release

The changelog includes upgrade instructions for self-hosters, API changes and commit lists. Filtering it by heading would still leave Users to work out which changes affect them.

Each new release, including a patch, requires separately authored Dashboard Release Notes. Maintainers and Tenants read the same entry in the latest update dialog and the archive, so the author should identify who can use a feature when access differs. A maintenance release with no visible changes can say so in one sentence.

## Publication and history

Bundle the notes with the dashboard so self-hosted installations can show updates offline and never advertise a version newer than the installed dashboard. Keep the existing GitHub Release text sourced from `CHANGELOG.md`.

Start the archive at v6.0.0. Rewrite the 45 published entries through v9.3.0 for Users in English and Bahasa Indonesia. The v7.3.2 tag exists, but its release failed. Its changes shipped in [v7.3.3](../../CHANGELOG.md#v733-2026-12-12). Exclude earlier versions and unpublished tags.

## Authoring and validation

Keep one Markdown file per version in `web/content/updates/` with version, date, title and summary metadata. Localize the title, summary and body. Use the User's preferred language and fall back to English. Both languages are required for each new release.

Include only applicable sections from **What's new**, **Improvements**, **Fixes**, **Action required** and **Coming to an end**. The last section covers deprecations and removals.

The release workflow must reject missing or malformed notes, missing translations and any mismatch between the notes and the version being released.

Authors may include repository-hosted screenshots and illustrations with descriptive alternative text.

Include a bilingual Markdown template in the release guide. Ask authors to explain the benefit, label Maintainer-only features and describe breaking changes and required actions in plain language. Leave out commit hashes and implementation details. For internal maintenance, state whether Users need to act without claiming an unverified improvement.

When a later release corrects wording, facts or translations in an older entry, keep the original version and date. The correction itself does not trigger another notification.

## Reading updates

Show **What's New** and the installed version immediately to the left of the timezone control. On mobile keep the icon and unread dot with an accessible label. The control remains available after the User catches up. Open the dialog only when requested.

Show the complete latest entry in a scrollable dialog with **Got it** and **View all updates** actions. The latter opens the authenticated `/updates` page. Keep the archive out of the sidebar.

List releases newest first with version, date, title and summary. Expand the latest entry by default and let Users expand older entries in place. A link such as `/updates#v9.3.0` expands the requested entry and scrolls to it. Support full-text search over titles and content and filtering by major version.

When a link points to an unavailable release, explain that the entry is unavailable on this installation and show the local archive. Never fetch missing entries from another service.

Offer an English and Bahasa Indonesia switcher in the dialog and archive. A temporary selection leaves the User's saved language preference unchanged.

## Last Seen Version

Store one Last Seen Version in the database for each signed-in User. This keeps the unread dot consistent across devices. A Maintainer visiting a Tenant's Workspace retains the Maintainer's own read status.

Existing Users start with an unread dot when the feature launches. New Users start caught up with the version installed at registration. Opening the latest notes clears the dot for that version and every earlier release, even after a multi-version upgrade.

Only viewing the latest entry in the dialog or archive advances the Last Seen Version. Opening a historical link leaves newer notes unread. Compare versions using semantic version order and only advance the stored value. Rolling back and reinstalling a version the User already saw must not announce it again.

## Initial delivery

Ship the header control, dialog, searchable archive, persistent read status, release validation and authoring guide together with all 45 historical entries in both languages.
