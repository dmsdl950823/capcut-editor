import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

@dataclass(frozen=True)
class Interval:
    start: float
    end: float

    @property
    def duration(self) -> float:
        return self.end - self.start

def media_duration(path: Path) -> float:
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)], text=True)
    return float(out.strip())

def detect_silence(path: Path, noise_db: float = -38, min_silence: float = 0.45) -> list[Interval]:
    proc = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", f"silencedetect=noise={noise_db}dB:d={min_silence}", "-f", "null", "-"], text=True, capture_output=True)
    starts = [float(x) for x in re.findall(r"silence_start: ([0-9.]+)", proc.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: ([0-9.]+)", proc.stderr)]
    if len(ends) < len(starts):
        ends.append(media_duration(path))
    return [Interval(a, b) for a, b in zip(starts, ends) if b > a]

def kept_intervals(path: Path, noise_db: float = -38, min_silence: float = 0.45, padding: float = 0.12, min_keep: float = 0.20) -> list[Interval]:
    duration = media_duration(path)
    silences = detect_silence(path, noise_db, min_silence)
    cuts = [Interval(max(0, s.start + padding), min(duration, s.end - padding)) for s in silences if s.end - s.start > padding * 2]
    kept: list[Interval] = []
    cursor = 0.0
    for cut in cuts:
        if cut.start - cursor >= min_keep:
            kept.append(Interval(cursor, cut.start))
        cursor = max(cursor, cut.end)
    if duration - cursor >= min_keep:
        kept.append(Interval(cursor, duration))
    return kept or [Interval(0, duration)]

