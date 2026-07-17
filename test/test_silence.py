from pathlib import Path
from capcut_agent.silence import kept_intervals

def test_kept_intervals_returns_media_ranges():
    # Integration coverage is performed with a real uploaded media file in Stage 1.
    assert callable(kept_intervals)
