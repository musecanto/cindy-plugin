# MuseCanto for Cindy

[简体中文](README.zh-CN.md) · [Download the latest plugin](https://github.com/musecanto/cindy-plugin/releases/latest/download/musecanto.cindy)

Find a MuseCanto article, collect references, and review edits in Cindy Desktop. You can choose an article before sending your first message. Each task keeps its own article and pending preview.

## Install

1. Download the `musecanto.cindy` asset from the [latest release](https://github.com/musecanto/cindy-plugin/releases/latest).
2. In Cindy Desktop **0.1.148 or later**, open the plugin manager, choose **Add plugin**, and import the local package. To update an existing installation, select the same local instance.
3. Open **Account and workspace**, choose read-only or writing access, and authorize MuseCanto in your browser. Select a default workspace if you belong to several.

## Use the plugin

- **Find and read an article.** Open **Article picker** from the composer. Browse by library or search the entire workspace. After **Keep for a task**, choose **Read in Cindy** to see the read-only text in the same tab. The same button is available on a bound article.
- **Use an article in a task.** In a task with at least one message, open **Current article** in the task header and choose **Use in this task**. You can also select an article directly from there.
- **Edit a draft.** Ask Cindy to shorten a paragraph or revise a section. Inspect the diff and choose **Apply changes**. If the original changed in MuseCanto, read the latest revision before submitting again. For formatting that Markdown cannot preserve, save a new draft.
- **Save a reference.** Give Cindy an excerpt or link, check the destination in the preview, and confirm. After an interrupted save, retry from the same preview to recover its result.

Cindy holds the OAuth credentials. The plugin sends authorized requests to the MuseCanto MCP service. Account preferences, article selections, and pending previews are stored on the device. Disconnect an account in plugin settings or revoke the grant in MuseCanto’s AI connection settings.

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
