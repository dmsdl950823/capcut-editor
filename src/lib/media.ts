import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import type { Caption, EditSegment, MediaInfo } from "../types.js";

const exec = promisify(execFile);

export async function probeVideo(filePath: string, framePath: string): Promise<MediaInfo> {
  const { stdout } = await exec("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-show_entries", "stream=width,height", "-select_streams", "v:0", "-of", "json", filePath]);
  const info = JSON.parse(stdout);
  const duration = Number(info.format?.duration || 0);
  await exec("ffmpeg", ["-y", "-ss", String(Math.min(1, duration / 2)), "-i", filePath, "-frames:v", "1", "-vf", "scale=480:-2", framePath]);
  return {
    filename: path.basename(filePath), path: filePath, duration,
    width: Number(info.streams?.[0]?.width || 0), height: Number(info.streams?.[0]?.height || 0), framePath
  };
}

export function secondsToSrt(value: number) {
  const ms = Math.max(0, Math.round(value * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000), rest = ms % 1000;
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")},${String(rest).padStart(3,"0")}`;
}

export function captionsToSrt(captions: Caption[]) {
  return captions.map((c, i) => `${i + 1}\n${secondsToSrt(c.start)} --> ${secondsToSrt(c.end)}\n${c.text.trim()}\n`).join("\n");
}

export async function renderShort(media: MediaInfo[], plan: EditSegment[], voicePath: string, outputPath: string, workDir: string) {
  const { stdout: voiceDurationText } = await exec("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", voicePath]);
  const voiceDuration = Number(voiceDurationText.trim());
  const clips: string[] = [];
  for (let i = 0; i < plan.length; i++) {
    const seg = plan[i], source = media[seg.videoIndex];
    if (!source) continue;
    const clip = path.join(workDir, `clip-${i}.mp4`);
    await exec("ffmpeg", ["-y", "-ss", String(seg.start), "-to", String(Math.min(seg.end, source.duration)), "-i", source.path,
      "-an", "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1", "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", clip]);
    clips.push(clip);
  }
  if (!clips.length) throw new Error("편집 가능한 컷이 없습니다.");
  const list = path.join(workDir, "concat.txt");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(list, clips.map(p => `file '${p.replaceAll("'", "'\\''")}'`).join("\n"));
  const silent = path.join(workDir, "silent.mp4");
  await exec("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", silent]);
  // The user's recording can be longer than the generated visual plan. Loop the
  // muted cut sequence until narration ends instead of truncating the voice.
  await exec("ffmpeg", ["-y", "-stream_loop", "-1", "-i", silent, "-i", voicePath, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", String(voiceDuration), outputPath]);
}
