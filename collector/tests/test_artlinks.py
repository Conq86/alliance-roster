"""Artwork links: exact unique names only, saved links never change."""

import json

import pytest

from pow_collector import artlinks
from pow_collector.artlinks import add_alias, add_manual, normalize_name, read_roster_rows, update_links

NOW = "2026-12-11T09:41:23Z"


def snap(*members):
    return {"members": [{"uid": uid, "name": name} for uid, name in members]}


def assets(*slugs):
    return {s: [f"characters/{s}.png"] for s in slugs}


def test_normalize_matches_site_rule():
    assert normalize_name("MED    ㅤ") == "med"
    assert normalize_name(" Queen  Bee ") == "queen bee"
    assert normalize_name("KICKERS7") == normalize_name("Kickers7")
    assert normalize_name("MØSA") != normalize_name("MOSA")
    assert normalize_name("Jessylvs") != normalize_name("JessyIvs")
    assert normalize_name(None) == ""


def test_new_links_from_unique_exact_names_only():
    rows = [("Alpha", "characters/alpha.png"), ("Queen Bee", "characters/queen-bee.png"), ("Ghost", "characters/ghost.png")]
    doc, added, problems = update_links(None, snap(("1", "ALPHA"), ("2", "Queen Bee"), ("3", "Queen  Bee")),
                                        rows, assets("alpha", "queen-bee", "ghost"), NOW)
    assert problems == []
    assert [(a["slug"], a["uid"], a["method"]) for a in added] == [("alpha", "1", "exact-name")]
    assert added[0]["artName"] == "Alpha" and added[0]["nameAtLink"] == "ALPHA"
    assert doc["schema"] == 1 and len(doc["links"]) == 1


def test_saved_links_survive_rename_leave_and_are_never_rewritten():
    rows = [("Alpha", "characters/alpha.png"), ("Bravo", "characters/bravo.png")]
    doc, _, _ = update_links(None, snap(("1", "Alpha")), rows, assets("alpha", "bravo"), NOW)
    # Player 1 renamed to Bravo; player 9 is now called Alpha. Nothing saved may move.
    doc2, added, _ = update_links(doc, snap(("1", "Bravo"), ("9", "Alpha")), rows, assets("alpha", "bravo"), NOW)
    assert added == []  # bravo's name matches player 1, but player 1 is already linked
    assert doc2["links"] == doc["links"]
    # Player 1 leaves: the saved link stays as it is.
    doc3, added, _ = update_links(doc2, snap(("9", "Alpha")), rows, assets("alpha", "bravo"), NOW)
    assert added == [] and doc3["links"] == doc["links"]


def test_ambiguous_art_names_and_missing_files_are_skipped():
    rows = [("Echo", "characters/echo.png"), ("ECHO", "badges/echo-two.png"),  # one name on two slugs
            ("Fox", "characters/fox.png"), ("Foxtrot", "badges/fox.png"),       # one slug, two names
            ("Golf", "characters/golf.png")]                                     # row without a file
    _, added, _ = update_links(None, snap(("1", "Echo"), ("2", "Fox"), ("3", "Foxtrot"), ("4", "Golf")),
                               rows, {"echo": ["characters/echo.png"], "echo-two": ["badges/echo-two.png"],
                                      "fox": ["characters/fox.png"]}, NOW)
    assert added == []


def test_not_members_and_broken_files():
    rows = [("POW 713", "badges/alliance-pow-713.png")]
    doc = {"schema": 1, "notMembers": ["alliance-pow-713"], "links": []}
    _, added, _ = update_links(doc, snap(("1", "POW 713")), rows, {"alliance-pow-713": ["badges/alliance-pow-713.png"]}, NOW)
    assert added == []
    with pytest.raises(ValueError):
        update_links({"schema": 9, "links": []}, snap(), [], {}, NOW)


def test_duplicate_rows_are_reported_and_kept_for_a_person_to_fix():
    doc = {"schema": 1, "links": [{"slug": "a", "uid": "1"}, {"slug": "b", "uid": "1"}]}
    out, added, problems = update_links(doc, snap(("1", "A")), [("A", "characters/a.png")], assets("a", "b"), NOW)
    assert added == [] and problems and len(out["links"]) == 2


def test_manual_link_checks_everything():
    known = {"5": "Jessylvs"}
    rows = [("JessyIvs", "badges/jessyivs.png")]
    files = {"jessyivs": ["badges/jessyivs.png"]}
    doc = add_manual(None, "jessyivs", "5", files, known, rows, NOW)
    assert doc["links"] == [{"slug": "jessyivs", "uid": "5", "artName": "JessyIvs", "nameAtLink": "Jessylvs",
                             "method": "manual", "linkedAt": NOW}]
    for slug, uid in [("jessyivs", "6"), ("nofile", "5"), ("Bad Slug", "5"), ("jessyivs", "x5")]:
        with pytest.raises(ValueError):
            add_manual(None, slug, uid, files, known, rows, NOW)  # unknown player, no file, bad slug, bad ID
    with pytest.raises(ValueError, match="already linked"):
        add_manual(doc, "jessyivs", "5", files, known, rows, NOW)


def test_roster_rows_and_assets_from_disk(tmp_path):
    (tmp_path / "ROSTER.md").write_text("| Member | File |\n|---|---|\n| Ace ¥ | characters/ace-yen.png |\n"
                                        "| Bad | characters/../x.png |\n| Up | badges/UP.png |\n", encoding="utf-8")
    assert read_roster_rows(tmp_path / "ROSTER.md") == [("Ace ¥", "characters/ace-yen.png")]
    (tmp_path / "characters").mkdir()
    (tmp_path / "badges").mkdir()
    for name in ("characters/ace-yen.png", "badges/ace-yen.gif", "badges/.gitkeep", "badges/x.svg", "badges/Up.png"):
        (tmp_path / name).write_bytes(b"x")
    assert artlinks.asset_slugs(tmp_path) == {"ace-yen": ["characters/ace-yen.png", "badges/ace-yen.gif"]}


def test_known_players_reads_latest_and_history(tmp_path):
    (tmp_path / "history").mkdir()
    (tmp_path / "history" / "2026-12-01.json").write_text(json.dumps(snap(("1", "Old"))), encoding="utf-8")
    (tmp_path / "latest.json").write_text(json.dumps(snap(("2", "New"))), encoding="utf-8")
    assert artlinks.known_players(tmp_path) == {"1": "Old", "2": "New"}


def test_asset_alias_groups_two_slugs_and_blocks_their_separate_use():
    files = {"xhoneybeex": ["characters/xhoneybeex.png"], "honeybee": ["badges/honeybee.png"],
             "other": ["badges/other.png"]}
    rows = [("xHoneybeex", "characters/xhoneybeex.png"), ("Honeybee", "badges/honeybee.png")]
    doc = add_manual(None, "xhoneybeex", "7", files, {"7": "xHoneybeex", "8": "Honeybee"}, rows, NOW)
    doc = add_alias(doc, "honeybee", "xhoneybeex", files, NOW, method="owner-confirmed")
    assert doc["assetAliases"] == [{"slug": "honeybee", "sameAs": "xhoneybeex", "method": "owner-confirmed", "linkedAt": NOW}]
    # The alias name is never auto-linked to a different player, and cannot be linked by hand.
    _, added, _ = update_links(doc, snap(("8", "Honeybee")), rows, files, NOW)
    assert added == []
    with pytest.raises(ValueError, match="grouped"):
        add_manual(doc, "honeybee", "8", files, {"8": "Honeybee"}, rows, NOW)
    with pytest.raises(ValueError, match="both have a file"):
        add_alias(None, "other", "honeybee", files, NOW)
    with pytest.raises(ValueError, match="already part of a group"):
        add_alias(doc, "honeybee", "other", {**files, "other": ["characters/other.png"]}, NOW)
