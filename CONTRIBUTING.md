# Contributing

Report reproducible plugin problems with your Cindy and plugin versions, operating system, installation source, steps, and expected behavior. Remove access tokens and private article content from reports. [GitHub Issues](https://github.com/musecanto/cindy-plugin/issues)

Use English for commit messages, pull requests, and the primary documentation. Link the relevant issue, explain any changes to permissions, and describe the checks you ran. Follow Conventional Commits, for example `fix(picker): retain the selected workspace`.

## Verify a change

The React entry points are in `plugin/ui/`. The desk and settings talk to the runtime via same-origin channels. The composer, task and chat results share an MCP Apps resource. The build bundles the shadcn/ui New York primitives, React and Tailwind locally and leaves the MCP Apps SDK to Cindy. Keep the desk operation allowlist separate from task-scoped tools and cover both paths when changing the runtime.

Install development dependencies with `npm ci`, build with `python scripts/build.py`, then run `npm test`. For interface changes, install Chromium with `npx playwright install chromium` and run `npm run test:ui` to exercise the built views against a simulated host. Import the result into Cindy to check both an empty composer and an existing task. For interface changes, check English and Simplified Chinese, light and dark appearance, and a narrow window.

Keep protocol keys, OAuth client identifiers, tool names, and persisted task IDs stable. When editing wording, update the English source, the corresponding Simplified Chinese messages, and the two READMEs as appropriate. Runtime language follows the host. Use named placeholders in translated messages, and keep user content outside translation keys.

### Interface language

Write complete English messages in `t("…")` and add the corresponding translations to `i18n/zh-CN.json`. For a count, pass the number and both English forms to `plural(count, "{count} note", "{count} notes")`. Translate both forms, even when they share the same Chinese wording. Keep messages literal so the package tests can detect unused translations.

| English | 简体中文 | Usage |
| --- | --- | --- |
| Workspace | 工作区 | Account workspace |
| Library | 知识库 | A named collection in a workspace |
| Articles | 稿件库 | Desk tab |
| Article | 稿件 | A single document |
| Draft | 草稿 | Local work in progress |
| References | 素材库 | Desk tab |
| Reference | 素材 | A saved source |
| Bookshelf | 书架 | Desk tab |
| Reading notes | 阅读笔记 | Notes for a book |
| Excerpt | 摘录 | Quoted text |
| Highlight | 划线摘录 | Action on selected text |

## Release a version

Update `plugin/ghost.json` and the client version strings, document the changes in `CHANGELOG.md`, then run the local checks and validate `dist/plugin/` with Cindy Forge.

- **GitHub Releases.** Push a matching `vMAJOR.MINOR.PATCH` tag from the reviewed commit. CI checks the tag against the manifest, runs the tests, and publishes a GitHub Release with the versioned package, a stable `musecanto.cindy` download, and SHA-256 checksums.
- **Cindy Community marketplace.** Install and test the candidate as a local development instance. In Cindy’s plugin publishing view, submit it as an update to the existing MuseCanto listing. Use the package release notes and add localized market notes as needed. The new version appears in the Community marketplace after review and approval.
