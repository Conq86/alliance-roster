"""Save a small cover picture for every YouTube video in media.json.

Covers are kept in this repo (thumbs/videos/<id>.jpg) so the Community page shows them without
asking YouTube for anything until a member chooses to watch. thumbs/videos/index.json lists the
saved ones; the page shows a plain card for any video without a cover. Covers of videos no longer
in media.json are removed. Runs in the "Artwork thumbnails" workflow, which has internet access.

    python tools/video_covers.py
"""
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "thumbs" / "videos"
INDEX = OUT / "index.json"
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
URL = "https://i.ytimg.com/vi/{}/mqdefault.jpg"   # 320x180


def wanted_ids():
    doc = json.loads((ROOT / "media.json").read_text(encoding="utf-8"))
    ids = []
    for creator in doc.get("videos", []):
        for item in creator.get("items", []):
            vid = item.get("youtubeId")
            if item.get("type") == "youtube" and isinstance(vid, str) and VIDEO_ID.match(vid) and vid not in ids:
                ids.append(vid)
    return ids


def fetch(vid):
    req = urllib.request.Request(URL.format(vid), headers={"User-Agent": "pow713-site-covers"})
    with urllib.request.urlopen(req, timeout=20) as res:
        data = res.read(512 * 1024)
    if not data.startswith(b"\xff\xd8") or len(data) < 1500:   # a JPEG, not YouTube's grey placeholder
        raise ValueError("not a usable cover")
    return data


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ids = wanted_ids()
    failed = 0
    for vid in ids:
        path = OUT / f"{vid}.jpg"
        if path.exists():
            continue
        try:
            path.write_bytes(fetch(vid))
            print("saved", vid)
        except Exception as exc:  # one missing cover never stops the rest
            failed += 1
            print("no cover for", vid, "-", exc)
        time.sleep(0.2)
    keep = set(ids)
    for path in OUT.glob("*.jpg"):
        if path.stem not in keep:
            path.unlink()
            print("removed", path.name)
    saved = sorted(p.stem for p in OUT.glob("*.jpg"))
    INDEX.write_text(json.dumps(saved, indent=0) + "\n")
    print(f"{len(saved)} covers, {failed} could not be fetched")
    return 0


if __name__ == "__main__":
    sys.exit(main())
