"""Build the importable Cindy package from a clean checkout using Python 3.10+."""
import hashlib
import json
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "plugin"
DIST = ROOT / "dist"
STAGE = DIST / "plugin"


def build():
    manifest = json.loads((SOURCE / "ghost.json").read_text(encoding="utf-8"))
    catalog = (ROOT / "i18n/zh-CN.json").read_text(encoding="utf-8")
    runtime = (ROOT / "i18n/runtime.js").read_text(encoding="utf-8")
    if runtime.count("/* @translations */ {}") != 1:
        raise ValueError("Missing runtime translation catalog insertion point")
    runtime = runtime.replace("/* @translations */ {}", json.dumps(json.loads(catalog), ensure_ascii=False))
    if STAGE.exists():
        shutil.rmtree(STAGE)
    STAGE.mkdir(parents=True)
    for name in ["ghost.json", "main.js", "settings.js", "settings.html", "settings.css",
                 "icon.png", "ui/page.html", "ui/controls.css", "ui/chooser.js", *manifest["locales"].values()]:
        source, target = SOURCE / name, STAGE / name
        target.parent.mkdir(parents=True, exist_ok=True)
        if name in {"main.js", "settings.js", "ui/page.html"}:
            text = source.read_text(encoding="utf-8")
            if text.count("/* @include-i18n */") != 1:
                raise ValueError(f"Missing translation insertion point in {name}")
            if name == "ui/page.html":
                for asset in ["controls.css", "article.css", "chooser.js"]:
                    marker = f"/* @include-{asset} */"
                    if text.count(marker) != 1:
                        raise ValueError(f"Missing {asset} insertion point in {name}")
                    text = text.replace(marker, (SOURCE / "ui" / asset).read_text(encoding="utf-8"))
            target.write_text(text.replace("/* @include-i18n */", runtime), encoding="utf-8", newline="\n")
        elif name == manifest["icon"]:
            shutil.copyfile(source, target)
        else:
            target.write_text(source.read_text(encoding="utf-8"), encoding="utf-8", newline="\n")
    for name in ["README.md", "README.zh-CN.md", "LICENSE"]:
        (STAGE / name).write_text((ROOT / name).read_text(encoding="utf-8"), encoding="utf-8", newline="\n")
    artifact = DIST / (manifest["id"] + "-" + manifest["version"] + ".cindy")
    with ZipFile(artifact, "w") as package:
        for path in sorted(p for p in STAGE.rglob("*") if p.is_file()):
            entry = ZipInfo(path.relative_to(STAGE).as_posix(), (1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            package.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
    print(f"{artifact.name}  SHA-256 {hashlib.sha256(artifact.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    build()
