import "dotenv/config";
import express from "express";
import multer from "multer";
import path from "node:path";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { nanoid } from "nanoid";
import { generateScript, transcribeVoice } from "./lib/agent.js";
import { ensureProjectDir, loadLatestProject, loadProject, saveProject, dataRoot } from "./lib/fs.js";
import { captionsToSrt, probeVideo, renderShort } from "./lib/media.js";
import { fetchNotionOptions, fetchReferenceCatalog, fetchSuccessfulReferences, searchReferenceCatalog } from "./lib/notion.js";
import type { Project } from "./types.js";

await mkdir(dataRoot, { recursive: true });
await mkdir(path.resolve("data/tmp"), { recursive: true });
const app = express();
const serverBootId = nanoid(12);
const upload = multer({ dest: path.resolve("data/tmp"), limits: { fileSize: 1024 * 1024 * 1024, files: 30 } });
app.use(express.json());
app.use(express.static("public"));
app.use("/files", express.static(dataRoot));

app.get("/api/health", (_req, res) => res.json({
  ok:true,
  bootId:serverBootId,
  openaiConfigured:!!process.env.OPENAI_API_KEY,
  notionConfigured:!!((process.env.NOTION_TOKEN || process.env.NOTION_API_KEY) && (process.env.NOTION_DATA_SOURCE_ID || process.env.DATABASE_ID || process.env.NOTION_SHORTS_DATABASE_ID))
}));
app.get("/api/projects/:id", async (req,res,next) => { try { res.json(await loadProject(String(req.params.id))); } catch(e) { next(e); } });
app.get("/api/projects-latest", async (_req,res,next) => { try { res.json(await loadLatestProject()); } catch(e) { next(e); } });
app.get("/api/notion/options", async (_req,res,next) => { try { res.json(await fetchNotionOptions()); } catch(e) { next(e); } });
app.get("/api/notion/references", async (req,res,next) => { try { const category=String(req.query.category||""); const subs=String(req.query.subcategories||"").split(",").filter(Boolean); res.json(await fetchReferenceCatalog(category,subs)); } catch(e) { next(e); } });
app.get("/api/notion/reference-search", async (req,res,next) => { try { res.json(await searchReferenceCatalog(String(req.query.q||""))); } catch(e) { next(e); } });

app.post("/api/projects", upload.array("videos", 30), async (req,res,next) => {
  try {
    const category = String(req.body.category || "").trim();
    const subcategories = JSON.parse(String(req.body.subcategories || "[]")) as string[];
    const selectedReferenceIds = JSON.parse(String(req.body.selectedReferenceIds || "[]")) as string[];
    const spotlightReferenceId = String(req.body.spotlightReferenceId || "").trim() || undefined;
    const files = req.files as Express.Multer.File[];
    if (!category || !files?.length) return res.status(400).json({ error:"카테고리와 영상 1개 이상이 필요합니다." });
    const id = nanoid(10), dir = await ensureProjectDir(id), media = [];
    for (let i=0; i<files.length; i++) {
      const ext = path.extname(files[i].originalname) || ".mp4", target = path.join(dir, `source-${i}${ext}`);
      await rename(files[i].path, target);
      media.push(await probeVideo(target, path.join(dir, `frame-${i}.jpg`)));
    }
    const references = await fetchSuccessfulReferences(category, subcategories, selectedReferenceIds, spotlightReferenceId);
    const script = await generateScript(media, category, references);
    const project: Project = { id, createdAt:new Date().toISOString(), status:"voice_required", category, subcategories, spotlightReferenceId, media, references, script };
    await saveProject(project);
    res.status(201).json(project);
  } catch(e) { next(e); }
});

app.post("/api/projects/:id/regenerate", async (req,res,next) => {
  try {
    const project = await loadProject(String(req.params.id));
    const feedback = typeof req.body.feedback === "string" ? req.body.feedback.trim() : "";
    project.script = await generateScript(project.media, project.category, project.references, feedback, project.script);
    project.status = "voice_required";
    project.voicePath = undefined; project.captions = undefined; project.outputVideo = undefined; project.subtitleFile = undefined; project.draftName = undefined; project.draftPath = undefined;
    await saveProject(project);
    res.json(project);
  } catch(e) { next(e); }
});

app.put("/api/projects/:id/script", async (req,res,next) => {
  try {
    const project = await loadProject(String(req.params.id));
    const script = req.body.script;
    if (!script || typeof script.title !== "string" || typeof script.script !== "string" || !Array.isArray(script.editPlan)) {
      return res.status(400).json({ error:"유효한 스크립트 버전이 필요합니다." });
    }
    project.script = script;
    project.status = "voice_required";
    project.voicePath = undefined; project.captions = undefined; project.outputVideo = undefined; project.subtitleFile = undefined; project.draftName = undefined; project.draftPath = undefined;
    await saveProject(project);
    res.json(project);
  } catch(e) { next(e); }
});

app.post("/api/projects/:id/voice", upload.single("voice"), async (req,res,next) => {
  try {
    if (!req.file) return res.status(400).json({ error:"녹음 파일이 필요합니다." });
    const project = await loadProject(String(req.params.id)), dir = await ensureProjectDir(project.id);
    const voice = path.join(dir, `voice${path.extname(req.file.originalname) || ".m4a"}`);
    await rename(req.file.path, voice);
    project.status = "rendering"; project.voicePath = voice; await saveProject(project);
    const captions = await transcribeVoice(voice, project.script.script);
    const srt = path.join(dir, "captions.srt");
    await writeFile(srt, captionsToSrt(captions));
    project.captions = captions; project.subtitleFile = srt; await saveProject(project);
    const { stdout } = await promisify(execFile)(path.resolve(".venv/bin/python"), [path.resolve("scripts/build_project_draft.py"), path.join(dir, "project.json")], { maxBuffer: 1024 * 1024 });
    const draft = JSON.parse(stdout.trim().split("\n").at(-1) || "{}");
    project.draftName = draft.draftName; project.draftPath = draft.draftPath; project.outputVideo = undefined; project.status = "complete";
    await saveProject(project); res.json(project);
  } catch(e) { next(e); }
});

app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => { console.error(error); res.status(500).json({ error:error.message }); });
app.listen(Number(process.env.PORT || 4310), () => console.log(`CapCut Shortform Agent: http://localhost:${process.env.PORT || 4310}`));
