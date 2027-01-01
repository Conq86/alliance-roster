import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest


@pytest.fixture(autouse=True)
def _no_web_reads(monkeypatch):
    """Tests never reach the alliance's Apps Script: the watchlist read answers "not read" unless a
    test sets its own answer (monkeypatch pow_collector.watch.fetch_list)."""
    from pow_collector import watch
    monkeypatch.setattr(watch, "fetch_list", lambda cfg, opener=None: None)
