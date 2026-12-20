#!/usr/bin/env python3
"""Prepare, recognize and package sheetMusic library photographs for admin review."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import quote, urlsplit, unquote
import xml.etree.ElementTree as ET
import zipfile

from verify import verify

CACHE = Path(".cache/score-import")
SCORES = Path("manager/scores")
KEY = re.compile(r"(?:work|sheet)-[1-9][0-9]*")
LOCAL_ENGINE = CACHE / "Audiveris.app/Contents/MacOS/Audiveris"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, value):
    data = json.dumps(value, ensure_ascii=False, indent=2)
    # Keep a rectangle or a series of row boundaries on one line for visual review.
    data = re.sub(r"\[[\s\d.,]+\]", lambda m: " ".join(m[0].split()).replace("[ ", "[").replace(" ]", "]"), data)
    path.write_text(data + "\n", encoding="utf-8")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def host():
    value = os.getenv("TV_API_HOST", "")
    for path in [Path(".env"), Path("tv/.env")]:
        if value or not path.is_file():
            continue
        for line in path.read_text().splitlines():
            name, _, raw = line.partition("=")
            if name.strip() == "TV_API_HOST":
                value = raw.strip().strip("\"'")
                break
    target = urlsplit(value)
    if target.scheme not in ("http", "https") or not target.hostname or target.username:
        raise ValueError("请在项目根目录配置 TV_API_HOST")
    return value.rstrip("/")


def fetch(route):
    return subprocess.check_output(["curl", "--fail", "--silent", "--show-error", "--max-time",
                                    "90", "--retry", "2", host() + quote(route, safe="/%-_.")])


def prepare(work, offline):
    from clean import clean
    key = work["id"]
    folder = CACHE / key
    folder.mkdir(parents=True, exist_ok=True)
    settings_file = CACHE / "cleaning.json"
    custom = read(settings_file) if settings_file.exists() else {}
    previous = SCORES / key / "manifest.json"
    recipes = {page["sha256"]: page["cleaning"] for page in read(previous)["pages"]} if previous.exists() else {}
    pages = []
    if not work["pages"]:
        raise ValueError(f"{key} 没有源页")
    for sheet in work["pages"]:
        sid = int(sheet["id"])
        url = sheet["thumbUrl"]
        if sid <= 0 or not url.startswith("/public/uploads/") or ".." in unquote(url).split("/"):
            raise ValueError(f"无效的源页路径 {sid}")
        source = CACHE / f"{sid}.jpg"
        if not offline:
            source.write_bytes(fetch(url))
            source.with_suffix(".url").write_text(url)
        elif source.with_suffix(".url").read_text() != url:
            raise ValueError(f"第 {sid} 页照片路径已变化，请重新联网下载")
        checksum = digest(source)
        settings = custom.get(str(sid), recipes.get(checksum, {}))
        image = folder / f"{sid}.png"
        result = clean(source, image, settings)
        pages.append({"id": sid, "source": url, "sha256": checksum, "cleaning": settings,
                      "imageHash": digest(image), "cuts": result["cuts"]})
        print(f"{image}: {len(result['staves'])} 行")
    meta = folder / "manifest.json"
    reviewed = folder / "score.musicxml"
    if meta.exists() and reviewed.exists():
        old_pages = read(meta)["pages"]
        if [(p["id"], p["sha256"]) for p in old_pages] != [(p["id"], p["sha256"]) for p in pages]:
            backup = folder / ("previous-" + digest(reviewed)[:12] + ".musicxml")
            reviewed.replace(backup)
            print(f"原图或页序发生变化，请重新校订。旧稿保存在 {backup}")
    write(meta, {"id": key, "title": work["title"], "pages": pages})


def unpack(path):
    with zipfile.ZipFile(path) as bundle:
        container = ET.fromstring(bundle.read("META-INF/container.xml"))
        rootfile = container.find(".//{*}rootfile")
        if rootfile is None:
            raise ValueError(f"{path} 缺少 MusicXML 主文件")
        return ET.fromstring(bundle.read(rootfile.attrib["full-path"]))


def recognize(folder, manifest, audiveris):
    if not shutil.which(audiveris):
        raise ValueError("请用 --audiveris 指定 Audiveris 可执行文件，或直接按清图逐行转写")
    sources = [folder / f"{p['id']}.png" for p in manifest["pages"]]
    output = folder / "omr"
    output.mkdir(exist_ok=True)
    # A fresh output directory prevents a failed export from picking up yesterday's draft.
    with tempfile.TemporaryDirectory(dir=output) as temp:
        subprocess.run([audiveris, "-batch", "-transcribe", "-export", "-output", str(Path(temp).resolve()),
                        "--", *[str(p.resolve()) for p in sources]], check=True)
        roots = []
        for source in sources:
            paths = list(Path(temp).rglob(source.stem + ".mxl"))
            if len(paths) != 1:
                raise ValueError(f"{source} 未得到唯一的 OMR 结果，请按清图逐行转写")
            root = unpack(paths[0])
            for tag in ["identification", "defaults", "credit"]:
                for el in root.findall(tag):
                    root.remove(el)
            ET.ElementTree(root).write(output / f"{source.stem}.musicxml", encoding="utf-8", xml_declaration=True)
            roots.append(root)
        if any(len(r.findall("part")) != 1 for r in roots):
            raise ValueError("识别出多声部，请逐页检查 omr 文件后合并为小提琴单谱表")
        part = roots[0].find("part")
        for other in roots[1:]:
            bars = other.findall("part/measure")
            page_break = bars[0].find("print")
            if page_break is None:
                page_break = ET.Element("print")
                bars[0].insert(0, page_break)
            page_break.set("new-page", "yes")
            part.extend(bars)
        for i, measure in enumerate(part.findall("measure"), 1):
            measure.set("number", str(i))
        ET.ElementTree(roots[0]).write(folder / "draft.musicxml", encoding="utf-8", xml_declaration=True)
        print(f"{folder}/draft.musicxml 已生成，请对照清图校订为 score.musicxml")


def validate_images(folder, manifest):
    from PIL import Image
    if not manifest["pages"] or manifest["id"] != folder.name:
        raise ValueError("曲目或页序无效")
    for page in manifest["pages"]:
        image = folder / f"{int(page['id'])}.png"
        if digest(image) != page["imageHash"]:
            raise ValueError(f"{image} 和清图记录不一致，请重新 prepare")
        cuts = page["cuts"]
        with Image.open(image) as picture:
            if len(cuts) < 2 or cuts[0] < 0 or cuts[-1] > picture.height or any(
                a >= b for a, b in zip(cuts, cuts[1:])
            ):
                raise ValueError(f"{image} 的谱表裁剪范围无效")


def publish(folder, manifest):
    xml = folder / "score.musicxml"
    manifest["xmlHash"] = digest(xml)
    target = SCORES / folder.name
    SCORES.mkdir(exist_ok=True, parents=True)
    # All edits stay in staging until checks pass. Keep the previous copy for rollback.
    with tempfile.TemporaryDirectory(dir=SCORES) as tmp:
        temp = Path(tmp)
        ready = temp / "ready"
        ready.mkdir()
        for name in [xml.name, *[f"{p['id']}.png" for p in manifest["pages"]]]:
            shutil.copyfile(folder / name, ready / name)
        write(ready / "manifest.json", manifest)
        backup = temp / "previous"
        if target.exists():
            target.rename(backup)
        try:
            ready.rename(target)
        except OSError:
            if backup.exists():
                backup.rename(target)
            raise
    print(f"{target} 已就绪，待后台人工试听")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", choices=["list", "prepare", "recognize", "verify", "publish"])
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--id")
    selection.add_argument("--all", action="store_true")
    parser.add_argument("--offline", action="store_true", help="使用上一次下载的曲库快照与照片")
    parser.add_argument("--audiveris", default=os.environ.get(
        "AUDIVERIS", str(LOCAL_ENGINE) if LOCAL_ENGINE.is_file() else "audiveris"))
    args = parser.parse_args()
    if args.step != "list" and not (args.id or args.all):
        parser.error("请指定 --id sheet-N、--id work-N 或 --all")
    if args.id and not KEY.fullmatch(args.id):
        parser.error("无效的曲目标识")
    if not Path("manager/web/sheets.html").is_file():
        parser.error("请在 sheetMusic 项目根目录运行")
    CACHE.mkdir(parents=True, exist_ok=True)
    index = CACHE / "works.json"
    if args.step in ("list", "prepare"):
        data = read(index) if args.offline else json.loads(fetch("/api/works/external"))
        if data.get("code") != 200 or not isinstance(data.get("data"), list):
            raise ValueError("曲库响应无效")
        write(index, data)
        entries = {w["id"]: w for w in data["data"]}
    elif args.step == "verify":
        entries = {p.parent.name: None for p in SCORES.glob("*/manifest.json") if KEY.fullmatch(p.parent.name)}
    else:
        entries = {w["id"]: w for w in read(index)["data"]}
    keys = [args.id] if args.id else list(entries)
    if not keys:
        parser.error("没有可处理的曲目")
    for key in keys:
        if key not in entries or not KEY.fullmatch(key):
            parser.error(f"当前步骤找不到 {key}")
        if args.step == "list":
            print(key, entries[key]["title"], [p["id"] for p in entries[key]["pages"]])
        elif args.step == "prepare":
            prepare(entries[key], args.offline)
        else:
            folder = (SCORES if args.step == "verify" else CACHE) / key
            manifest = read(folder / "manifest.json")
            validate_images(folder, manifest)
            if args.step != "verify":
                expected = [(p["id"], p["thumbUrl"]) for p in entries[key]["pages"]]
                current = [(p["id"], p["source"]) for p in manifest["pages"]]
                if current != expected:
                    raise ValueError(f"{key} 原图或页序已变更，请重新 prepare")
            if args.step == "recognize":
                recognize(folder, manifest, args.audiveris)
                continue
            xml = folder / "score.musicxml"
            print(key, verify(xml, manifest["pages"]))
            if args.step == "publish":
                publish(folder, manifest)
            elif digest(xml) != manifest["xmlHash"]:
                raise ValueError(f"{xml} 和发布版本不一致")


if __name__ == "__main__":
    main()
