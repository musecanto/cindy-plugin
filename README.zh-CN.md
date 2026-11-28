# MuseCanto for Cindy

[English](README.md) · [下载最新版插件](https://github.com/musecanto/cindy-plugin/releases/latest/download/musecanto.cindy)

在 Cindy 里查找 MuseCanto 文章、收藏素材，并在预览后把修改写回原稿。支持 Cindy 桌面版 0.1.148 及以上版本。

## 安装与连接

1. 下载上方的 `musecanto.cindy`，在 Cindy 的插件管理页点击「添加插件」，选择本地安装并导入文件。升级时选择已有的本地插件实例。
2. 在插件设置里连接 MuseCanto。只读连接用于查稿，创作连接还可创建文章、保存修改和素材。浏览器完成 OAuth 授权，Cindy 保管凭证。
3. 账号区显示 MuseCanto 返回的姓名和权限。可为每个账号设置默认工作区。自动模式优先选用服务端标识的个人工作区；只有一个可读工作区时直接选用，其他情况由你选择。

## 选稿与改稿

- 在输入框点「Article picker」（选稿），按知识库浏览或搜索整个工作区。点「暂选此稿」后，可点「在 Cindy 阅读」，在同一个页签查看只读正文。当前任务已绑定的稿件也有同一个阅读按钮。
- 要让 AI 使用这篇稿件，请进入已有消息的任务，点标题栏的「Current article」（当前稿件）并确认「在此任务选用」。也可以直接在这里选稿。绑定按 MuseCanto 用户和 Cindy 任务分别保存。
- 在对话里描述要改的段落或要收藏的素材，查看目标工作区和差异后点击保存。遇到版本冲突时，重新读稿并合并修改。保存中断时可从同一个预览重试。

## 从源码构建

使用 Node.js 22.13 或以上版本和 Python 3.10 或以上版本，在仓库根目录运行：

```sh
npm ci
python scripts/build.py
npm test
```

将 `dist/` 中的版本化安装包导入 Cindy 即可体验。构建也会生成 `dist/plugin/`，可用于 Cindy Forge 校验。测试使用本地模拟账号和稿件。

插件源码在 `plugin/`，宿主文案翻译在 `plugin/locales/`，运行时翻译在 `i18n/`。贡献与发布流程见[贡献指南](CONTRIBUTING.md)。本项目采用 [Apache-2.0](LICENSE) 许可证。
