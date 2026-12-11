import subprocess
import sys
from pathlib import Path

import pytest

from pow_collector.__main__ import build_parser

COLLECTOR = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("argv", [
    ["-v", "collect", "--no-profiles"],
    ["collect", "-v", "--no-profiles"],
    ["collect", "--no-profiles", "--verbose"],
])
def test_verbose_before_or_after_command(argv):
    args = build_parser().parse_args(argv)
    assert args.command == "collect" and args.verbose is True and args.no_profiles is True


def test_defaults_without_shared_options():
    args = build_parser().parse_args(["check"])
    assert args.verbose is False and args.config is None


@pytest.mark.parametrize("argv", [
    ["--config", "a.json", "check"],
    ["check", "--config", "a.json"],
])
def test_config_before_or_after_command(argv):
    assert build_parser().parse_args(argv).config == Path("a.json")


def test_option_before_command_survives_subcommand_defaults():
    args = build_parser().parse_args(["-v", "--config", "a.json", "validate", "x.json"])
    assert args.verbose is True and args.config == Path("a.json") and args.file == "x.json"


def test_real_cli_accepts_verbose_after_command(tmp_path):
    # The exact form that failed on the PC: "collect"/"validate" followed by -v.
    snap = tmp_path / "missing.json"
    proc = subprocess.run([sys.executable, "-m", "pow_collector", "validate", str(snap), "-v"],
                          cwd=COLLECTOR, capture_output=True, text=True,
                          env={"PYTHONPATH": str(COLLECTOR), "PATH": ""})
    assert "unrecognized arguments" not in proc.stderr
    assert proc.returncode != 2
