#!/usr/bin/env python3
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from capcut_agent.draft import build_pycapcut_draft, install_draft
from capcut_agent.silence import kept_intervals, media_duration

def main() -> None:
    parser = argparse.ArgumentParser(description="Build a muted jump-cut CapCut draft")
    parser.add_argument("video", type=Path)
    parser.add_argument("--name", default="CapCut Agent Stage1")
    parser.add_argument("--noise-db", type=float, default=-38)
    parser.add_argument("--min-silence", type=float, default=0.45)
    parser.add_argument("--install", action="store_true")
    args = parser.parse_args()
    video = args.video.expanduser().resolve()
    kept = kept_intervals(video, args.noise_db, args.min_silence)
    staged = build_pycapcut_draft(Path("data/staged-drafts").resolve(), args.name, video, kept)
    result = {"source_duration": media_duration(video), "kept_duration": sum(x.duration for x in kept), "segments": len(kept), "staged": str(staged)}
    if args.install:
        capcut_root = Path.home() / "Movies/CapCut/User Data/Projects/com.lveditor.draft"
        result["installed"] = str(install_draft(staged, capcut_root))
    print(json.dumps(result, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
