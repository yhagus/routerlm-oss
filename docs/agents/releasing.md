# Releasing

A release is a `chore(release): vX.Y.Z` commit on `main` and a pushed `vX.Y.Z` tag. The tag starts `.github/workflows/release.yml`, which publishes the images (backend, web and chat engine) and creates the GitHub Release. The CHANGELOG section of that version, without its heading, becomes the release text, so write the section as the release page should read.

## Steps

1. Pick the version from the Conventional Commits since the last tag (`git describe --tags --abbrev=0`): a `BREAKING CHANGE` footer or `!` means major, any `feat` means minor, otherwise patch. A migration that the previous release's code cannot run against (a dropped or renamed column or table) is a breaking change: Swarm deploys roll one task at a time, so the previous release runs on the new schema for a while (ADR 0108).
2. Set `version` in both `package.json` and `web/package.json`, and in `chat-engine/Cargo.toml` (the Rust chat engine ships at the release's version, ADR 0114). Then run `cargo update --workspace --manifest-path chat-engine/Cargo.toml` so `chat-engine/Cargo.lock` records it too; it changes only the crate's own entry. The release workflow refuses a tag that any of the three files disagrees with.
3. Add the section at the top of `CHANGELOG.md` in the format below.
4. Write the bilingual [Dashboard Release Notes](#dashboard-release-notes) for this version. Run `cd web && bun run check:updates` in a subshell. The web CI job runs this check before the release can publish.
5. Run `bun run check`, commit `chore(release): vX.Y.Z`, and push `main`.
6. Tag and push: `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z`. Watch the run with `gh run watch`. Done when the Release workflow is green and the release page shows the section.

## Section format

Modelled on the NestJS release notes (https://github.com/nestjs/nest/releases): changes grouped by module, every change linked to its commit.

```markdown
# vX.Y.Z (YYYY-MM-DD)

#### Notable changes

**Upgrade**
* What a self-hoster must do or know: new migrations, breaking changes (prefixed **Breaking:**), new personal data kept – [abc1234](https://github.com/yhagus/routerlm-oss/commit/<full hash>)

**<Feature area>**
* One line per user-visible change, ending in the commits that made it – [abc1234](…), [def5678](…)

<output of: bun scripts/release-notes.ts <previous tag> vX.Y.Z>
```

- **Notable changes** is hand-written prose for operators and API clients. Keep **Upgrade** first and present in every release; give it a "Nothing to do" bullet when nothing applies. Group the rest by feature area, using GLOSSARY.md terms.
- The commit lists below it come from `bun scripts/release-notes.ts <previous tag> vX.Y.Z`: commits since the previous tag grouped by type (Features, Bug fixes, Refactors, Docs, …), then by module (the commit scope), each with its linked short id, ending in the **Full Changelog** compare link. Paste its output unedited; fix a wrong scope or type in the commit history's future commits, not in the notes.
- Run the script before the release commit exists, with `HEAD` as the default ref. It skips merges and `chore(release)` commits.

## Dashboard Release Notes

For every release, including patches, create `web/content/updates/X.Y.Z.md`. Use the version without the leading `v` and the date from the changelog. The dashboard ships these files with the installed version. The developer changelog remains the source for GitHub Releases. See [ADR 0135](../adr/0135-dashboard-release-notes-are-written-for-users.md).

Write for the people who use RouterLM. Lead with what they can do or what changed for them. Identify Maintainer-only features. Explain breaking changes and required actions in plain language. Leave out commit links, infrastructure details and internal names. If nothing visible changed, say that this was a maintenance release and whether Users need to act. Never claim an improvement you cannot verify.

Use this structure, replacing the sample text and dates. Keep each metadata value on one line in the order shown. Write a short title, a one-sentence summary and one plain-text Markdown bullet per change in each language.

```markdown
---
version: X.Y.Z
date: YYYY-MM-DD
title: Company profiles
summary: Give your workspace a recognizable name and logo.
titleId: Profil perusahaan
summaryId: Tambahkan nama dan logo agar ruang kerja mudah dikenali.
---

# English

## What's new

- Edit your brand name and logo in Profile.

## Action required

- Confirm your brand name the next time you sign in.

# Bahasa Indonesia

## Fitur baru

- Ubah nama dan logo merek di Profile.

## Tindakan yang diperlukan

- Konfirmasikan nama merek saat masuk kembali.
```

Use only the sections that apply. Match the section order and bullet count across languages.

| English | Bahasa Indonesia |
| --- | --- |
| What's new | Fitur baru |
| Improvements | Peningkatan |
| Fixes | Perbaikan |
| Action required | Tindakan yang diperlukan |
| Coming to an end | Akan dihentikan |

For an optional illustration, place a PNG, JPG, WebP or GIF under `web/public/updates/`. Use letters, numbers, underscores or hyphens in the filename. Add a line such as `![Profile showing the company logo](/updates/company-logo.png)` after the section's bullets and translate the alternative text. Use public-safe examples without customer data. Dashboard assets can be served as static files.

The archive covers published versions from v6.0.0. If a release fails before publication, fold its changes into the next published entry and keep the archive aligned with the changelog. Corrections to existing entries keep their original version and date.
