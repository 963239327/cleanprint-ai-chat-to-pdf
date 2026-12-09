---
title: "按拍摄日期批量重命名照片"
source: "http://127.0.0.1:54356/c/sample"
platform: "ChatGPT"
exported_at: "2026-12-09T20:02:19.892Z"
generator: "CleanPrint Studio v1.1.0"
---

# 按拍摄日期批量重命名照片

## Prompt #1 (You)

手机导出的几百张照片都叫 IMG_xxxx.jpg，想按拍摄时间重命名成 2026-12-09_143015.jpg 这种。帮我写个 Python 脚本，先预览，确认后再真的改。

## Response #2 (ChatGPT)

可以。下面的脚本先读 EXIF 里的拍摄时间，读不到就退回文件修改时间；同一秒拍的多张照片会加 _1、_2 后缀，默认只打印计划，不动文件。

```python
import sys
from datetime import datetime
from pathlib import Path

from PIL import Image

DATE_TAG = 36867  # EXIF DateTimeOriginal


def taken_at(photo: Path) -> datetime | None:
    """读取照片的拍摄时间；没有 EXIF 时返回 None，交给调用方决定怎么处理。"""
    with Image.open(photo) as img:
        raw = img.getexif().get_ifd(0x8769).get(DATE_TAG)
    return datetime.strptime(raw, "%Y:%m:%d %H:%M:%S") if raw else None


def plan_renames(folder: Path) -> list[tuple[Path, Path]]:
    plans, used = [], set()
    for photo in sorted(folder.glob("*.jpg")) + sorted(folder.glob("*.JPG")):
        when = taken_at(photo) or datetime.fromtimestamp(photo.stat().st_mtime)
        stem = when.strftime("%Y-%m-%d_%H%M%S")
        target, n = folder / f"{stem}.jpg", 1
        while target in used or (target.exists() and target != photo):
            target, n = folder / f"{stem}_{n}.jpg", n + 1
        used.add(target)
        plans.append((photo, target))
    return plans


if __name__ == "__main__":
    folder, dry_run = Path(sys.argv[1]), "--apply" not in sys.argv
    for old, new in plan_renames(folder):
        print(f"{old.name}  ->  {new.name}")
        if not dry_run:
            old.rename(new)
    print("预览模式：没有改动任何文件。加 --apply 才会真正改名。" if dry_run else "完成。")
```

用法：

```bash
pip install pillow
python rename_photos.py ~/Pictures/导出    # 只预览
python rename_photos.py ~/Pictures/导出 --apply
```

## Prompt #3 (You)

HEIC 和截图（PNG）也要处理吗？三种文件分别怎么办？

## Response #4 (ChatGPT)

三种文件的拍摄时间来源不一样：

| 文件类型 | 拍摄时间从哪来 | 需要额外安装 | 建议 |
| --- | --- | --- | --- |
| JPG | EXIF DateTimeOriginal | pillow | 直接用上面的脚本 |
| HEIC | EXIF，但 Pillow 默认读不了 | pillow-heif | import 后调用 register_heif_opener() |
| PNG 截图 | 通常没有 EXIF | 无 | 用文件修改时间，或保留原名 |

> 改名前先把文件夹复制一份。脚本只做重命名，不会删除文件，但预览之后再加 --apply 更稳妥。
