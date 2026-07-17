import json
import hashlib
import shutil
import time
import uuid
from pathlib import Path

from pycapcut import DraftFolder, TrackType, VideoMaterial, VideoSegment, trange
from .silence import Interval

def probe_size(path: Path) -> tuple[int, int]:
    import subprocess
    out = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", str(path)], text=True)
    stream = json.loads(out)["streams"][0]
    return int(stream["width"]), int(stream["height"])

def build_pycapcut_draft(root: Path, name: str, video: Path, kept: list[Interval]) -> Path:
    width, height = probe_size(video)
    root.mkdir(parents=True, exist_ok=True)
    script = DraftFolder(str(root)).create_draft(name, width, height, 30, allow_replace=True)
    script.add_track(TrackType.video, mute=True)
    material = VideoMaterial(str(video.resolve()))
    material_duration = material.duration / 1_000_000
    timeline = 0.0
    for interval in kept:
        duration = min(interval.duration, max(0, material_duration - interval.start))
        if duration <= 0:
            continue
        script.add_segment(VideoSegment(material, trange(f"{timeline}s", f"{duration}s"), source_timerange=trange(f"{interval.start}s", f"{duration}s"), volume=0.0))
        timeline += duration
    script.save()
    return root / name

def convert_for_mac(draft_dir: Path, capcut_root: Path, name: str, template_name: str = "0713") -> None:
    generated = draft_dir / "draft_content.json"
    info = json.loads(generated.read_text())
    template_dir = capcut_root / template_name
    template_info = json.loads((template_dir / "draft_info.json").read_text())
    for key in ("version", "new_version", "platform", "last_modified_platform", "source"):
        if key in template_info:
            info[key] = template_info[key]
    info["name"] = name
    (draft_dir / "draft_info.json").write_text(json.dumps(info, ensure_ascii=False, indent=4))
    generated.unlink()

    meta = json.loads((template_dir / "draft_meta_info.json").read_text())
    draft_id = str(uuid.uuid4()).upper()
    now = int(time.time() * 1_000_000)
    duration = int(info["duration"])
    meta.update({"draft_id": draft_id, "draft_name": name, "draft_fold_path": str(draft_dir), "draft_root_path": str(capcut_root), "draft_json_file": str(draft_dir / "draft_info.json"), "draft_cover": "", "tm_draft_create": now, "tm_draft_modified": now, "tm_duration": duration, "draft_timeline_materials_size": 0, "draft_new_version": info.get("new_version", "")})
    (draft_dir / "draft_meta_info.json").write_text(json.dumps(meta, ensure_ascii=False, indent=4))

def localize_media(draft_dir: Path, json_name: str = "draft_content.json") -> dict[str, str]:
    """Copy external media into the draft sandbox and rewrite every JSON path."""
    json_path = draft_dir / json_name
    info = json.loads(json_path.read_text())
    resources = draft_dir / "Resources" / "capcut-agent"
    resources.mkdir(parents=True, exist_ok=True)
    replacements: dict[str, str] = {}
    media_materials = list(info.get("materials", {}).get("videos", [])) + list(info.get("materials", {}).get("audios", []))
    for material in media_materials:
        source_text = material.get("path", "")
        source = Path(source_text)
        if not source_text or not source.exists() or source_text in replacements:
            continue
        suffix = hashlib.sha1(source_text.encode()).hexdigest()[:8]
        target = resources / f"{source.stem}-{suffix}{source.suffix}"
        shutil.copy2(source, target)
        replacements[source_text] = str(target)
    def rewrite(value):
        if isinstance(value, dict): return {k: rewrite(v) for k, v in value.items()}
        if isinstance(value, list): return [rewrite(v) for v in value]
        if isinstance(value, str): return replacements.get(value, value)
        return value
    json_path.write_text(json.dumps(rewrite(info), ensure_ascii=False, indent=4))
    return replacements

def install_draft(staged_dir: Path, capcut_root: Path) -> Path:
    target = capcut_root / staged_dir.name
    if target.exists():
        raise FileExistsError(f"Draft already exists: {target}")
    shutil.copytree(staged_dir, target)
    localize_media(target)
    convert_for_mac(target, capcut_root, staged_dir.name)
    root_meta_path = capcut_root / "root_meta_info.json"
    backup = capcut_root / f"root_meta_info.json.capcut-agent-{int(time.time())}.bak"
    shutil.copy2(root_meta_path, backup)
    root_meta = json.loads(root_meta_path.read_text())
    entry = json.loads((target / "draft_meta_info.json").read_text())
    allowed = set(root_meta["all_draft_store"][0])
    root_meta["all_draft_store"].append({k: v for k, v in entry.items() if k in allowed})
    root_meta["draft_ids"] = len(root_meta["all_draft_store"])
    root_meta_path.write_text(json.dumps(root_meta, ensure_ascii=False, separators=(",", ":")))
    return target

def repair_installed_media(draft_dir: Path) -> dict[str, str]:
    if (draft_dir / ".locked").exists():
        raise RuntimeError("CapCut draft is currently locked. Close CapCut before repair.")
    replacements = localize_media(draft_dir, "draft_info.json")
    current = (draft_dir / "draft_info.json").read_text()
    for mirror in ("draft_info.json.bak", "template-2.tmp"):
        if (draft_dir / mirror).exists():
            (draft_dir / mirror).write_text(current)
    return replacements
