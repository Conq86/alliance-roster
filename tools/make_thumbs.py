"""Make small WebP copies of member artwork for lists and grids.

Originals in characters/, badges/ and fanart/ stay untouched; the site shows them full size.
Each copy goes to thumbs/<same path>.webp. thumbs/manifest.json records the SHA-256 of the
original each copy was made from, so a replaced original gets a new copy and a deleted
original loses its copy. Animated GIFs are skipped: the site shows those as they are.

    python tools/make_thumbs.py          # make or refresh what changed
    python tools/make_thumbs.py --check  # exit 1 if anything is missing or stale
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "thumbs"
MANIFEST = OUT / "manifest.json"
FOLDERS = {"characters": 640, "badges": 400, "fanart": 640}   # longest side, in pixels
EXTS = {".png", ".jpg", ".jpeg", ".webp"}
QUALITY = 82


def sources():
    for folder in FOLDERS:
        base = ROOT / folder
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*")):
            if path.is_file() and path.suffix.lower() in EXTS:
                yield folder, path


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def target_for(path):
    rel = path.relative_to(ROOT)
    return OUT / rel.with_suffix(".webp")


def make(src, dst, size):
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((size, size), Image.LANCZOS)
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA")
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "WEBP", quality=QUALITY, method=6)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    old = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}
    new, todo = {}, []
    for folder, src in sources():
        rel = src.relative_to(ROOT).as_posix()
        h = digest(src)
        new[rel] = h
        if old.get(rel) != h or not target_for(src).exists():
            todo.append((src, FOLDERS[folder]))
    gone = [rel for rel in old if rel not in new]
    if args.check:
        for src, _ in todo:
            print("needs a copy:", src.relative_to(ROOT).as_posix())
        for rel in gone:
            print("copy of a removed file:", rel)
        return 1 if todo or gone else 0
    for src, size in todo:
        make(src, target_for(src), size)
        print("made", target_for(src).relative_to(ROOT).as_posix())
    for rel in gone:
        t = target_for(ROOT / rel)
        if t.exists():
            t.unlink()
            print("removed", t.relative_to(ROOT).as_posix())
    OUT.mkdir(exist_ok=True)
    MANIFEST.write_text(json.dumps(dict(sorted(new.items())), indent=1) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
