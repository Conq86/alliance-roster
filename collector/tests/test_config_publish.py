import json
import subprocess

import pytest

from pow_collector.config import ConfigError, DEFAULT_CONFIG, load_config
from pow_collector.publish import PublishError, publish


def test_local_config_overlays(tmp_path):
    local = tmp_path / "local.json"
    local.write_text(json.dumps({"game": {"launch": "C:/Games/LastZ/Survival.exe"}, "pacing": {"gap_max_s": 30}}))
    c = load_config(DEFAULT_CONFIG, local)
    assert c["game"]["launch"] == "C:/Games/LastZ/Survival.exe"
    assert c["game"]["process"] == "Survival.exe" and c["pacing"] == {"gap_min_s": 4, "gap_max_s": 30}


def test_bad_alliance_id_rejected(tmp_path):
    local = tmp_path / "local.json"
    local.write_text(json.dumps({"alliance": {"id": "P0W"}}))
    with pytest.raises(ConfigError):
        load_config(DEFAULT_CONFIG, local)


def test_duplicate_ranking_keys_rejected(tmp_path):
    local = tmp_path / "local.json"
    local.write_text(json.dumps({"rankings": [{"key": "a", "cmd": "x"}, {"key": "a", "cmd": "y"}]}))
    with pytest.raises(ConfigError):
        load_config(DEFAULT_CONFIG, local)


def run(*args, cwd):
    subprocess.run(args, cwd=cwd, check=True, capture_output=True)


@pytest.fixture
def repos(tmp_path):
    remote = tmp_path / "remote.git"
    run("git", "init", "--bare", "-b", "main", str(remote), cwd=tmp_path)
    work = tmp_path / "work"
    run("git", "clone", str(remote), str(work), cwd=tmp_path)
    for k, v in (("user.name", "Test"), ("user.email", "test@example.com")):
        run("git", "config", k, v, cwd=work)
    run("git", "checkout", "-b", "main", cwd=work)
    (work / "other.txt").write_text("keep out\n")
    (work / "data").mkdir()
    (work / "data" / "a.json").write_text("{}\n")
    run("git", "add", "data/a.json", cwd=work)
    run("git", "commit", "-m", "start", cwd=work)
    run("git", "push", "origin", "main", cwd=work)
    return remote, work


def test_publish_commits_only_given_files(repos):
    remote, work = repos
    (work / "data" / "a.json").write_text('{"n": 1}\n')
    assert publish(work, [work / "data" / "a.json"], "Roster: test", "origin", "main") is True
    files = subprocess.run(["git", "-C", str(remote), "show", "--name-only", "--format=", "main"],
                           capture_output=True, text=True).stdout.split()
    assert files == ["data/a.json"]
    assert publish(work, [work / "data" / "a.json"], "Roster: again", "origin", "main") is False


def test_publish_refuses_other_branch(repos):
    _, work = repos
    run("git", "checkout", "-b", "feature", cwd=work)
    with pytest.raises(PublishError, match="publish from 'main' only"):
        publish(work, [work / "data" / "a.json"], "x", "origin", "main")
