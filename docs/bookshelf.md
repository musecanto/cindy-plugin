# Bookshelf in MuseCanto for Cindy 0.10.0

Open the third tab in the MuseCanto desk. The shelf uses the selected account and workspace. Import and manage EPUB, MOBI and AZW3 originals in MuseCanto on the web. A book has one permanent reading copy. The plugin reads this copy as EPUB, including when the original is a Kindle file. No local conversion, filesystem permission or migration from reference materials is involved.

## Runtime contract

| Desk action | MuseCanto MCP operation |
| --- | --- |
| shelf_list and shelf_item | list_ebooks and get_ebook |
| shelf_notes | search_ebook_notes |
| read_epub | read_ebook_chunk |
| reading_state and save_reading | get_ebook_reading and update_ebook_reading |
| reader_preferences and save_reader_preferences | get_ebook_reader_preferences and update_ebook_reader_preferences |
| propose_material for an ebook | Local review only |
| excerpt_target | Read the chosen article with get_document and replace the preview ID |
| confirm_save for a reviewed excerpt | create_ebook_excerpt with the proposal ID as the idempotency key |

All calls use the existing OAuth identity. The desk limits its bridge to the operations in main.js. Reading and note browsing are independent of chat article bindings. Selecting an article in the excerpt review attaches a snapshot without editing its body. The original quote and personal comment occupy separate fields. Table of contents visibility and title display are saved to the MuseCanto account. Saving these preferences and syncing personal annotations require writing access. Local-only annotation changes require consent before upload.

## Data lifetime and release

A knowledge base has a bookId, a shelf entry has an ebookId, and its fixed file has a renditionId. The most recent download stays in memory for up to five minutes. Account, workspace, book or file changes invalidate reuse. Local reading state, draft notes and navigation use account-scoped keys. Deleted books cannot be opened. Saved excerpts remain readable after the source disappears.

Deploy the matching MuseCanto API and MCP tools before installing this build. The previous whole-book reference operations have been removed. Run python scripts/build.py, npm test and npm run test:ui. Use two accounts to verify isolation and reopen the same note from the web and Cindy before release.
