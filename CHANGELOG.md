# Changelog

## 0.7.0

- Sync EPUB progress, bookmarks, highlights and saved notes with the web reader. Merge previous local records per book and retry interrupted saves.
- Copy annotated passages with their source. Let Cindy’s background show through the desk and system reading theme.
- Requires a MuseCanto server and MCP worker supporting reading history. Unsaved notes stay on the device.

## 0.6.0

- Open EPUB materials directly from References and return to the same list. Show the last chapter, progress and annotation count on the card.
- Added persistent passage highlights, searchable notes and draft recovery, scoped to the account, workspace and material on this device.
- Removed the local bookshelf and file import. Existing local copies are left untouched. Opening a book requires access to the original material.

## 0.5.0

- Added an offline EPUB shelf with covers, chapter navigation, local text search, reader settings, bookmarks and reading progress. Import files locally or download private EPUB references from compatible MuseCanto servers.
- Added a feather to the composer label and refreshed account and workspace settings.

## 0.4.1

- Show library emoji from MuseCanto with a book fallback for older servers and libraries without icons.
- Keep reading controls and progress visible in long articles. Restore the picker position when returning from an article.
- Shortened the composer popover, simplified loading placeholders and softened keyboard focus styles.

## 0.4.0

- Added a full-page MuseCanto library in Cindy’s left navigation with a reading view, local stars, draft autosave, reviewed creation and searchable references.
- Rebuilt task, composer, review and account interfaces with React and shadcn/ui. The composer opens a compact picker and tasks can attach existing references after review.
- Targeted Cindy Desktop 0.1.174 while preserving plugin identity, existing connections, task data and OAuth scopes.

## 0.3.2

- Added a read-only Cindy reader to selected and task-bound articles, including before the first task message.
- Includes the account settings and article picker redesign from 0.3.1, with keyboard navigation and support for narrow panels and both host themes.

## 0.3.1

- Redesigned account settings, workspace and library selection, article browsing, references, and edit previews for narrow panels and both host themes.
- Added keyboard navigation and type-ahead to workspace and library lists.

## 0.3.0

- Moved plugin development, tests, and downloads into the MuseCanto organization’s public plugin repository.
- Added English and Simplified Chinese localization, with English as the fallback.
- Added a standalone package builder and automated checks for contributions and releases.

## 0.2.0

- Browse the article picker before starting a task and confirm the binding in the task header.
- Resolve the account name and permissions through MuseCanto, remember a preferred workspace, and keep pending previews across upgrades.

## 0.1.0

- Added OAuth connections, article search, task bindings, revision previews, and reference collection.
