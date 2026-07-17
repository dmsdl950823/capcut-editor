#!/usr/bin/env python3
import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pycapcut import AudioMaterial, AudioSegment, ClipSettings, DraftFolder, TextBorder, TextSegment, TextStyle, TrackType, VideoMaterial, VideoSegment, trange
from capcut_agent.draft import install_draft, probe_size

def build(project_path: Path) -> dict:
    project = json.loads(project_path.read_text())
    media = project["media"]
    voice = Path(project["voicePath"])
    captions = project.get("captions", [])
    plan = project["script"]["editPlan"]
    voice_material = AudioMaterial(str(voice))
    voice_seconds = voice_material.duration / 1_000_000
    name = f"CapCut Agent - {project['category']} - {datetime.now():%m%d-%H%M%S}"
    staged_root = Path("data/staged-drafts").resolve()
    width, height = 1080, 1920
    script = DraftFolder(str(staged_root)).create_draft(name, width, height, 30, allow_replace=True)
    script.add_track(TrackType.video, mute=True)
    script.add_track(TrackType.audio)
    script.add_track(TrackType.text)

    materials = [VideoMaterial(item["path"]) for item in media]
    timeline = 0.0
    index = 0
    while timeline < voice_seconds - 0.01:
        cut = plan[index % len(plan)]
        material = materials[cut["videoIndex"]]
        source_start = min(float(cut["start"]), material.duration / 1_000_000 - 0.05)
        requested = max(0.05, float(cut["end"]) - float(cut["start"]))
        duration = min(requested, material.duration / 1_000_000 - source_start, voice_seconds - timeline)
        if duration > 0.01:
            script.add_segment(VideoSegment(material, trange(f"{timeline}s", f"{duration}s"), source_timerange=trange(f"{source_start}s", f"{duration}s"), volume=0.0), "video")
            timeline += duration
        index += 1
        if index > len(plan) * 100:
            raise RuntimeError("Could not fill video timeline")

    script.add_segment(AudioSegment(voice_material, trange("0s", f"{voice_seconds}s"), volume=1.0), "audio")
    style = TextStyle(size=9.0, bold=True, align=1, auto_wrapping=True, max_line_width=0.82)
    caption_position = ClipSettings(transform_y=-0.72)
    for i, caption in enumerate(captions):
        end = float(caption["end"])
        if i + 1 < len(captions):
            end = min(end, float(captions[i + 1]["start"]) - 0.002)
        duration = max(0.08, end - float(caption["start"]))
        script.add_segment(TextSegment(caption["text"].strip(), trange(f"{caption['start']}s", f"{duration}s"), style=style, border=TextBorder(width=45), clip_settings=caption_position), "text")
    script.save()
    staged = staged_root / name
    capcut_root = Path.home() / "Movies/CapCut/User Data/Projects/com.lveditor.draft"
    installed = install_draft(staged, capcut_root)
    return {"draftName":name,"draftPath":str(installed),"duration":voice_seconds,"videoSegments":index,"captionSegments":len(captions)}

if __name__ == "__main__":
    parser=argparse.ArgumentParser(); parser.add_argument("project",type=Path); args=parser.parse_args()
    print(json.dumps(build(args.project.resolve()),ensure_ascii=False))
