"""Link artwork (characters/ and badges/) to players' stable game IDs.

data/artwork/links.json keeps one row per artwork slug (the file name without extension, shared
by characters/<slug>.png and badges/<slug>.png) and the player ID it belongs to. Once saved, a link
is never changed or removed by this program, so a player keeps their art after a rename, after
leaving and after returning.

New links are only made automatically when a ROSTER.md name and a live member's name are the same
after normalize_name() and that name is unique on both sides. Anything else stays unmatched until
someone adds a link by hand (see `python -m pow_collector link-art --help`). The site applies the
same matching rule at view time (directory.js) so it agrees with this file.

"assetAliases" groups a second slug under the same person when one player's files were saved under
two names (e.g. badges/honeybee.png belongs with characters/xhoneybeex.png). Rows look like
{"slug": "honeybee", "sameAs": "xhoneybeex", ...}: the files keep their original paths, the slug
is shown and counted as part of sameAs, and it is never matched or linked on its own.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

SCHEMA = 1
SLUG = re.compile(r"^[a-z0-9_-]+$")
ASSET_PATH = re.compile(r"^(characters|badges)/([a-z0-9_-]+)\.(png|gif|webp)$")
ROSTER_ROW = re.compile(r"^\|\s*(.+?)\s*\|\s*((?:characters|badges)/[^\s|]+)\s*\|\s*$")
UID = re.compile(r"^\d+$")
# Characters that are invisible in a name: format characters (zero-width, BOM, joiners) and the
# Hangul filler letters that game clients allow as "blank" characters.
_INVISIBLE = {"ᅟ", "ᅠ", "ㅤ", "ﾠ"}


def normalize_name(name: Any) -> str:
    """Compare names the way people read them: Unicode NFKC, invisible characters removed,
    runs of spaces made single, trimmed, lower case. Different letters (Ø and O, 0 and O, I and l)
    stay different, so distinct players are never merged."""
    if not isinstance(name, str):
        return ""
    text = unicodedata.normalize("NFKC", name)
    text = "".join(ch for ch in text if ch not in _INVISIBLE and unicodedata.category(ch) != "Cf")
    return " ".join(text.split()).lower()


def empty_doc() -> Dict[str, Any]:
    return {
        "schema": SCHEMA,
        "about": "Artwork slug -> player ID. Saved links are permanent; see collector/README.md (Artwork links).",
        "notMembers": [],
        "assetAliases": [],
        "links": [],
    }


def read_roster_rows(path: Path) -> List[Tuple[str, str]]:
    """(member name, asset path) rows from ROSTER.md's Member | File tables."""
    rows = []
    try:
        text = Path(path).read_text(encoding="utf-8")
    except FileNotFoundError:
        return rows
    for line in text.splitlines():
        match = ROSTER_ROW.match(line.strip())
        if match and ASSET_PATH.match(match.group(2)):
            rows.append((match.group(1), match.group(2)))
    return rows


def asset_slugs(repo: Path) -> Dict[str, List[str]]:
    """slug -> asset paths that exist on disk (characters/ and badges/, png/gif/webp only)."""
    found: Dict[str, List[str]] = {}
    for folder in ("characters", "badges"):
        directory = Path(repo) / folder
        if not directory.is_dir():
            continue
        for file in sorted(directory.iterdir()):
            rel = f"{folder}/{file.name}"
            match = ASSET_PATH.match(rel)
            if match and file.is_file():
                found.setdefault(match.group(2), []).append(rel)
    return found


def clean_doc(doc: Any) -> Tuple[Dict[str, Any], List[str]]:
    """Return a usable links document and a list of problems. Rows with a bad slug or ID, a slug
    listed twice, or an ID used for two slugs are left out (and reported), never guessed."""
    problems: List[str] = []
    if doc is None:
        doc = empty_doc()
    if not isinstance(doc, dict) or doc.get("schema") != SCHEMA or not isinstance(doc.get("links"), list):
        # Never overwrite a file we cannot read; a person has to look at it.
        raise ValueError("data/artwork/links.json is not a schema 1 links file")
    out = dict(doc)
    out["notMembers"] = [s for s in doc.get("notMembers") or [] if isinstance(s, str) and SLUG.match(s)]
    rows = [r for r in doc["links"] if isinstance(r, dict)]
    slug_count: Dict[str, int] = {}
    uid_count: Dict[str, int] = {}
    for row in rows:
        slug_count[str(row.get("slug"))] = slug_count.get(str(row.get("slug")), 0) + 1
        uid_count[str(row.get("uid"))] = uid_count.get(str(row.get("uid")), 0) + 1
    kept = []
    for row in rows:
        slug, uid = row.get("slug"), row.get("uid")
        if not (isinstance(slug, str) and SLUG.match(slug) and isinstance(uid, str) and UID.match(uid)):
            problems.append(f"bad link row {row!r}")
        elif slug_count[slug] > 1:
            problems.append(f"slug {slug} is linked more than once; ignored until fixed")
        elif uid_count[uid] > 1:
            problems.append(f"player {uid} is linked to more than one slug; ignored until fixed")
        else:
            kept.append(row)
    out["links"] = kept
    out["assetAliases"] = [a for a in doc.get("assetAliases") or [] if isinstance(a, dict)]
    out["_raw_links"] = rows  # kept so saving never drops rows a person has to fix by hand
    return out, problems


def alias_slugs(doc: Dict[str, Any]) -> set:
    return {str(a.get("slug")) for a in doc.get("assetAliases") or [] if isinstance(a, dict)}


def _art_names(rows: Iterable[Tuple[str, str]]) -> Dict[str, set]:
    names: Dict[str, set] = {}
    for name, path in rows:
        slug = ASSET_PATH.match(path).group(2)
        names.setdefault(slug, set()).add(normalize_name(name))
    return names


def _display_name(rows: Iterable[Tuple[str, str]], slug: str) -> Optional[str]:
    for name, path in rows:
        if ASSET_PATH.match(path).group(2) == slug:
            return name
    return None


def exact_matches(roster_rows: List[Tuple[str, str]], assets: Dict[str, List[str]],
                  members: List[Dict[str, Any]], linked_slugs: set, linked_uids: set,
                  not_members: Iterable[str] = (), aliases: Iterable[str] = ()) -> List[Dict[str, Any]]:
    """Unique exact-name pairs between unlinked artwork and unlinked live members.
    Alias slugs (grouped under another slug) are never matched and their names are ignored."""
    aliases = set(aliases)
    skip = set(not_members) | set(linked_slugs) | aliases
    by_key_slugs: Dict[str, List[str]] = {}
    for slug, keys in _art_names(roster_rows).items():
        if slug in skip or slug not in assets or len(keys) != 1:
            continue  # no file yet, already linked, or ROSTER.md gives this slug two different names
        key = next(iter(keys))
        if key:
            by_key_slugs.setdefault(key, []).append(slug)
    # A name that appears on two different slugs anywhere (even linked ones) is ambiguous.
    all_keys: Dict[str, int] = {}
    for slug, keys in _art_names(roster_rows).items():
        if slug in aliases:
            continue
        for key in keys:
            all_keys[key] = all_keys.get(key, 0) + 1
    by_key_members: Dict[str, List[Dict[str, Any]]] = {}
    for m in members:
        uid = m.get("uid")
        if isinstance(uid, str) and UID.match(uid):
            by_key_members.setdefault(normalize_name(m.get("name")), []).append(m)
    out = []
    for key, slugs in by_key_slugs.items():
        found = by_key_members.get(key) or []
        if len(slugs) != 1 or all_keys.get(key, 0) != 1 or len(found) != 1 or found[0]["uid"] in linked_uids:
            continue
        out.append({"slug": slugs[0], "uid": found[0]["uid"], "liveName": found[0].get("name")})
    return sorted(out, key=lambda r: r["slug"])


def update_links(doc: Any, snapshot: Dict[str, Any], roster_rows: List[Tuple[str, str]],
                 assets: Dict[str, List[str]], now: str) -> Tuple[Dict[str, Any], List[Dict[str, Any]], List[str]]:
    """Add new exact-name links. Existing rows are kept exactly as they are.
    Returns (document to save, added rows, problems)."""
    clean, problems = clean_doc(doc)
    raw_rows = clean.pop("_raw_links")
    linked_slugs = {str(r.get("slug")) for r in raw_rows}
    linked_uids = {str(r.get("uid")) for r in raw_rows}
    added = []
    for match in exact_matches(roster_rows, assets, snapshot.get("members") or [],
                               linked_slugs, linked_uids, clean["notMembers"], alias_slugs(clean)):
        added.append({
            "slug": match["slug"],
            "uid": match["uid"],
            "artName": _display_name(roster_rows, match["slug"]),
            "nameAtLink": match["liveName"],
            "method": "exact-name",
            "linkedAt": now,
        })
    clean["links"] = sorted(raw_rows + added, key=lambda r: str(r.get("slug")))
    return clean, added, problems


def add_manual(doc: Any, slug: str, uid: str, assets: Dict[str, List[str]], known_names: Dict[str, str],
               roster_rows: List[Tuple[str, str]], now: str, method: str = "manual") -> Dict[str, Any]:
    """Add one hand-checked link. Raises ValueError instead of overwriting anything."""
    if not SLUG.match(slug or ""):
        raise ValueError(f"{slug!r} is not an artwork slug (lowercase letters, digits, - or _)")
    if slug not in assets:
        raise ValueError(f"no characters/{slug}.* or badges/{slug}.* file exists")
    if not UID.match(uid or ""):
        raise ValueError(f"{uid!r} is not a player ID (digits only)")
    if uid not in known_names:
        raise ValueError(f"player {uid} is not in the latest roster or its history; check the ID")
    clean, problems = clean_doc(doc)
    raw_rows = clean.pop("_raw_links")
    if problems:
        raise ValueError("fix the links file first: " + "; ".join(problems))
    if slug in alias_slugs(clean):
        raise ValueError(f"{slug} is grouped under another slug (assetAliases); link that slug instead")
    for row in raw_rows:
        if row.get("slug") == slug:
            raise ValueError(f"{slug} is already linked to player {row.get('uid')}; edit the file to change it")
        if row.get("uid") == uid:
            raise ValueError(f"player {uid} is already linked to {row.get('slug')}; edit the file to change it")
    raw_rows.append({"slug": slug, "uid": uid, "artName": _display_name(roster_rows, slug),
                     "nameAtLink": known_names[uid], "method": method, "linkedAt": now})
    clean["links"] = sorted(raw_rows, key=lambda r: str(r.get("slug")))
    return clean


def add_alias(doc: Any, slug: str, same_as: str, assets: Dict[str, List[str]], now: str,
              method: str = "manual") -> Dict[str, Any]:
    """Group slug's files under same_as (one person, two file names). Both slugs must have files,
    slug must not be linked or grouped already, and the two must not both have a file in the same
    folder (a person has one character and one badge). Raises ValueError instead of overwriting."""
    for value in (slug, same_as):
        if not SLUG.match(value or "") or value not in assets:
            raise ValueError(f"no characters/{value}.* or badges/{value}.* file exists")
    if slug == same_as:
        raise ValueError("a slug cannot be grouped under itself")
    clean, problems = clean_doc(doc)
    raw_rows = clean.pop("_raw_links")
    if problems:
        raise ValueError("fix the links file first: " + "; ".join(problems))
    grouped = alias_slugs(clean)
    targets = {str(a.get("sameAs")) for a in clean["assetAliases"]}
    if slug in grouped or same_as in grouped or slug in targets:
        raise ValueError(f"{slug} or {same_as} is already part of a group; edit the file to change it")
    if any(r.get("slug") == slug for r in raw_rows):
        raise ValueError(f"{slug} is linked to a player itself; edit the file to change it")
    folders = lambda s: {p.split("/")[0] for p in assets[s]}
    if folders(slug) & folders(same_as):
        raise ValueError(f"{slug} and {same_as} both have a file in {sorted(folders(slug) & folders(same_as))}")
    clean["assetAliases"] = sorted(clean["assetAliases"] + [
        {"slug": slug, "sameAs": same_as, "method": method, "linkedAt": now}], key=lambda a: str(a.get("slug")))
    clean["links"] = raw_rows
    return clean


def known_players(roster_dir: Path) -> Dict[str, str]:
    """player ID -> most recent name, from latest.json and every history file."""
    names: Dict[str, str] = {}
    files = sorted((Path(roster_dir) / "history").glob("*.json")) + [Path(roster_dir) / "latest.json"]
    for file in files:
        try:
            data = json.loads(file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for m in (data or {}).get("members") or []:
            if isinstance(m, dict) and isinstance(m.get("uid"), str) and UID.match(m["uid"]):
                names[m["uid"]] = m.get("name") or ""
    return names
