# MuseCanto for Cindy

[简体中文](README.zh-CN.md) · [Download the latest plugin](https://github.com/musecanto/cindy-plugin/releases/latest/download/musecanto.cindy)

MuseCanto follows Cindy’s interface language. It uses Simplified Chinese when selected and English by default for all other languages. You can switch languages while writing or reading. Your articles, books and notes stay in their original language.

Find a MuseCanto article, collect references, and review edits in Cindy Desktop. You can choose an article before sending your first message. Each task keeps its own article and pending preview.

## Install

1. Download the `musecanto.cindy` asset from the [latest release](https://github.com/musecanto/cindy-plugin/releases/latest).
2. In Cindy Desktop **0.1.174 or later**, open the plugin manager, choose **Add plugin**, and import the local package. To update an existing installation, select the same local instance.
3. Open **Account and workspace**, choose read-only or writing access, and authorize MuseCanto in your browser. Select a default workspace if you belong to several.

## Use the plugin

- **Browse from the left navigation.** Open **MuseCanto** to switch workspaces and libraries, view articles in a grid or list, and browse references. Press Ctrl/Cmd + K to search the workspace. Open a title to check access and read formatted Markdown or inspect the source.
- **Pick up where you left off.** When you switch Cindy pages, the desk remembers your workspace, library, tab, submitted searches and reading position on this device per account. It reopens the article, book, draft or pending review when available. The navigation record contains no article or book contents. Changing the default workspace resets the starting location.
- **Return quickly.** The resident plugin keeps the latest desk list, article and reference results in memory for up to five minutes. Returning checks the connected Cindy account first. For the first 30 seconds the desk can reuse those results directly. Older results appear while the desk checks for changes in the background. Choose **Refresh** to check immediately at your current location. Restarting the plugin clears this cache.
- **Start a draft.** The writing desk autosaves one local draft per account and workspace. Choose a library, review the preview and confirm creation with writing access. The new article stays independent of your tasks.
- **Reopen the picker.** The last list, workspace, library and submitted search are kept in memory for each task, with a separate list for new chats. Reopening within 30 seconds reuses the results. Older pages refresh in place, including additions, renames and deletions. The workspace and library catalog expires after five minutes.
- **Start a chat with an article.** Open **MuseCanto** in the composer toolbar. Click a title to preview it or choose **Insert** for instructions. Type `@mc` at the start of the input or after a space, then choose the article to insert a text reference. For five minutes, this shortcut shows only your last choice among MuseCanto results. New chats have no task draft for the plugin to edit directly.
- **Find articles from the input.** Type `@` to see articles from the last picker page or load recent articles from the first library in your default workspace. Type a title fragment after `@` to filter locally. Only an explicit search such as `@mc:spring` sends the keyword to MuseCanto to search workspace titles and contents. Use a keyword without spaces. On slow connections, choose an article in the toolbar first.
- **Insert in an existing task.** Choose **Insert** in the toolbar picker or preview to append a removable title chip. This requires draft access. The plugin checks for duplicates locally and preserves your input. Add several, type a question and send when ready.
- Keep the `[mc-…]` code in text references to distinguish titles. This plugin instance stores the latest 2,048 suggestion codes and their account, workspace and article IDs locally. Select the article again after switching devices, clearing storage or losing an older code. Both reference types use your current account permissions when fetching an article.
- **Choose an editing target.** Citations leave the task’s editing target unchanged. Choose **Use in this task** on the result card or select an article in the task header. Before starting a task, you can use **Keep for a task** on the desk and confirm it later in the task header. Each account keeps one candidate on this device. Open **View attached references** to preview and attach an existing reference.
- **Edit a draft.** Ask Cindy to shorten a paragraph or revise a section. Inspect the diff and choose **Apply changes**. If the original changed in MuseCanto, read the latest revision before submitting again. For formatting that Markdown cannot preserve, save a new draft.
- **Save a reference.** Give Cindy an excerpt or link, check the destination in the preview, and confirm. After an interrupted save, retry from the same preview to recover its result.

Cindy holds the OAuth credentials. The plugin sends authorized requests to the MuseCanto MCP service. Account preferences, article selections, and pending previews are stored on the device. Disconnect an account in plugin settings or revoke the grant in MuseCanto’s AI connection settings.

## Bookshelf

The resident plugin keeps the most recent complete download in memory for up to five minutes. Reopening the same edition checks your connected account, restores the local chapter and syncs reading data in the background. Changing accounts, retrying a failed open or receiving a different file version requires another download.

Open **Bookshelf** and choose **Import on the web**. The web app accepts DRM-free, reflowable EPUB 2/3, MOBI and AZW3 up to 50 MiB each. Return to the same workspace to open a book. The plugin uses the shared reading copy and ignores scripts and external resources. Version 0.10.0 requires the new bookshelf endpoints.

Select text to highlight a passage, write a note, or review an excerpt for the workspace. Open **Reading notes** to search, edit or remove annotations. Click one to jump to the passage. The card shows your chapter, reading progress and note count. With write access, saved annotations, progress and bookmarks sync per account, workspace and book. Open the same book on the web to continue. The reader refreshes when focused. Click the cloud to retry. Copy a passage with its source and comment for writing. Preferences, unfinished notes and changes in read-only mode stay on this device.

Use the sidebar to search chapters, bookmarks or the full text separately. Open **Reading preferences** to adjust the theme, typeface, font size, column width and line height. The header can show both the book and chapter, just the chapter, or neither. Select a visible header to see the full title and chapter.

Search **Reading notes** across books and return to the highlighted passage. When reviewing an excerpt you can also choose an article from the current list. Confirm to save a snapshot with a link back to the book.

## Development

Use Node.js 22.13+ and Python 3.10+ from a clean checkout.

```sh
npm ci
python scripts/build.py
npm test
```

Import the versioned package from `dist/` into Cindy for a manual test. The same command creates a prepared source folder at `dist/plugin/` for Cindy Forge validation. The test suite uses local fixtures and needs no MuseCanto account.

`plugin/` contains the manifest, runtime and views. English is the fallback language. Manifest translations are in `plugin/locales/` and runtime translations in `i18n/`. See [contributing](CONTRIBUTING.md) for changes and releases.

## License

[Apache License 2.0](LICENSE).
