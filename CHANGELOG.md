# Changelog

## 0.11.2

- Cindy's wallpaper now shows through the ebook loading screen. The screen still shows the cover and download progress, and uses the MuseCanto background when wallpaper is off.

## 0.11.1

- The bookshelf remembers whether the table of contents is open and which title details are visible. These settings sync through your MuseCanto account. Saving requires an account connection with writing access.
- The desk, picker, and settings use the MuseCanto loading screen with a thin animated progress line. The book-opening screen still shows the book cover and download progress.

## 0.11.0

- Drafts created in chat can use the intended platform’s icon. Review the platform on the confirmation card before saving. General drafts keep their existing behavior.

## 0.10.6

- Display MuseCanto-hosted images in the desk, picker and task view while preserving the original Markdown. Unavailable images and images from other sites retain their text descriptions.

## 0.10.5

- Connect or reconnect from the MuseCanto writing desk, then continue when browser authorization succeeds. The connection screen explains what read-only and writing access allow before you choose.
- Show account connection guidance in the article picker and task view when Cindy requires setup.
- Link to the MuseCanto website from the connection screen and account settings. Explain the account requirement and Cindy Community installation in both plugin guides.

## 0.10.4

- Let the Cindy wallpaper show through article previews and the picker. The text scrolls below the toolbar so both share the book reader’s System background throughout the article.
- Center the text column and show a matching opening Markdown heading once. The source view keeps the full manuscript.

## 0.10.3

- Update the open desk and settings when Cindy switches between English and Simplified Chinese. Keep the current draft, search and reading position. Other languages fall back to English.
- Use singular English labels for one character, one note and one search match.

## 0.10.2

- Remove the Stars tab and article star buttons from the desk. If the desk was last open on Stars, it now opens the article library in the same workspace.
- Let wallpapers show through the book toolbar and progress bar in the System reading theme. Both bars share the reading area's background and stay in place as you scroll.

## 0.10.1

- Open the desk with a centered MuseCanto quill, softly pulsing rings and a localized loading label. The loading banner is gone, and quick cache hits skip the animation.
- Keep the branded loading screen readable in both themes and in narrow windows. If your system requests reduced motion, the rings stay still.

## 0.10.0

- Open EPUB, MOBI and AZW3 books in Bookshelf, search reading notes and resume across devices.
- Review an excerpt, optionally attach it to a draft and return to the original passage from References.
- Search chapters, bookmarks and the full text separately. Jump back to the current chapter from the sidebar.
- Adjust the theme, typeface, font size, column width and line height. Show the book and chapter, just the chapter, or neither. Select the header to see a long title in full.

**Before upgrading**, make sure your MuseCanto server has the new Bookshelf API and MCP tools. This version replaces whole-book references with Bookshelf entries.

## 0.9.5

- Refine the EPUB sidebar with clearer chapter levels, a subtle reading position marker and a scrollbar along the right edge. Keep the controls in place while browsing chapters, bookmarks and full-text matches.

## 0.9.4

Highlights since the last GitHub release (v0.9.0)

- Return to the same workspace, search, article, draft preview or reading position after switching Cindy pages. The desk reuses recent results and refreshes older ones in place.
- Reopen the composer picker without repeating recent requests. Each task remembers its own page and search. Background updates add, rename and remove articles while preserving your input.
- Reopen the last EPUB from memory for up to five minutes and sync reading progress in the background. Changing accounts or losing access clears cached content.
- Show the embedded EPUB cover as soon as it is available while opening a book. If the cover is missing or unreadable, keep the title and progress without a placeholder icon. The reader makes no external image requests.
- Keep the picker height stable while loading, center the desk spinner and fix the missing MuseCanto toolbar icon on Windows.

## 0.9.3

- Keep one completed EPUB in memory for up to five minutes. Reopen at the local reading position and synchronize the journal in the background. Retry downloads the book again.
- Restore the last composer picker page per task, including the submitted query and library. On return, reuse recent results for 30 seconds, then refresh the visible page in place. Discard removed articles and preserve the search input and unchanged rows.
- Drop cached content on account changes or access loss. The cache adds no persistent files or permissions.

## 0.9.2

- Center the desk spinner in the window and skip the loading screen on quick returns. Keep the composer picker at the same height while loading and browsing within Cindy’s available space.
- Reuse the last desk page, article and references in memory for 30 seconds. For up to five minutes, show previous results while refreshing in the background. Check the connected account before reuse and clear the cache on saves or access loss.
- Preserve the current location on manual refresh. Keep late background responses from overwriting newer navigation.

## 0.9.1

- Restore desk navigation, submitted searches, reading positions and draft previews after switching Cindy pages. Check the current account and workspace access before resuming.
- Replace the missing feather emoji in both composer buttons with a Windows-compatible pencil symbol.

## 0.9.0

- Open MuseCanto from the composer toolbar before sending your first message. Choose **Insert** in the picker or preview, then type `@mc` and select the article to insert a text reference. The shortcut remembers your choice for five minutes.
- In an existing task, choose **Insert** to append a removable article chip. The new draft permission lets the plugin check for duplicates locally and preserve your input. Inserting a reference never sends a message or changes the editing target.
- Match recent titles locally and use `@mc:keyword` for workspace searches. Resolve same-title articles by a local code and check access again when reading.
- The plugin now stays loaded to switch toolbar actions as chats become tasks. The picker shows a centered spinner while loading.

## 0.8.2

- Replace **Select** with **Copy reference** in the new-chat picker and article preview. The button copies the formatted reference immediately and shows the paste shortcut. A keyboard fallback is available when the host cannot complete the copy command.

## 0.8.1

- Restore the toolbar popover in a new chat, where no task ID exists. Copy a reference into the first message. Existing tasks retain one-click insertion.
- Keep the plugin resident to select the right toolbar action for each open composer without polling, reading drafts or contacting MuseCanto during the switch.

## 0.8.0

- Cite one or more articles from the picker or preview in an existing local task. Cindy draft access allows the plugin to check for duplicate references and append title chips without sending a message.
- Read referenced articles with the connected account. Choose the editing target separately on the result card or in the task header. The desk still supports keeping a candidate before a task exists.
- Center a single loading spinner in the picker and keep the citation action readable on narrow screens.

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
