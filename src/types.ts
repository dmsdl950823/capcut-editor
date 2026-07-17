export type MediaInfo = {
  filename: string;
  path: string;
  duration: number;
  width: number;
  height: number;
  framePath: string;
};

export type EditSegment = {
  videoIndex: number;
  start: number;
  end: number;
  purpose: string;
};

export type ScriptResult = {
  title: string;
  hook: string;
  script: string;
  estimatedSeconds: number;
  successFactors: string[];
  editPlan: EditSegment[];
};

export type Caption = { start: number; end: number; text: string };

export type Project = {
  id: string;
  createdAt: string;
  status: "script_ready" | "voice_required" | "rendering" | "complete" | "error";
  category: string;
  subcategories?: string[];
  spotlightReferenceId?: string;
  media: MediaInfo[];
  references: Array<Record<string, unknown>>;
  script: ScriptResult;
  voicePath?: string;
  captions?: Caption[];
  outputVideo?: string;
  subtitleFile?: string;
  draftName?: string;
  draftPath?: string;
  error?: string;
};
