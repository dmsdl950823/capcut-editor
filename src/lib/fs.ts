import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Project } from "../types.js";

export const dataRoot = path.resolve("data/projects");

export async function ensureProjectDir(id: string) {
  const dir = path.join(dataRoot, id);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function saveProject(project: Project) {
  const dir = await ensureProjectDir(project.id);
  await writeFile(path.join(dir, "project.json"), JSON.stringify(project, null, 2));
}

export async function loadProject(id: string): Promise<Project> {
  return JSON.parse(await readFile(path.join(dataRoot, id, "project.json"), "utf8"));
}

export async function loadLatestProject(): Promise<Project> {
  const ids = await readdir(dataRoot);
  const candidates = await Promise.all(ids.map(async id => { try { return { id, time:(await stat(path.join(dataRoot,id,"project.json"))).mtimeMs }; } catch { return null; } }));
  const latest = candidates.filter(Boolean).sort((a,b) => b!.time-a!.time)[0];
  if (!latest) throw new Error("저장된 프로젝트가 없습니다.");
  return loadProject(latest.id);
}
