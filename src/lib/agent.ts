import { readFile } from "node:fs/promises";
import OpenAI from "openai";
import type { Caption, MediaInfo, ScriptResult } from "../types.js";

const fallback = (media: MediaInfo[], category: string): ScriptResult => {
  const count = Math.max(1, media.length);
  return {
    title: `${category}, 이 장면을 그냥 넘기면 안 되는 이유`,
    hook: "잠깐, 이 장면에서 대부분이 놓치는 게 있습니다.",
    script: `잠깐, 이 장면에서 대부분이 놓치는 게 있습니다. ${category}에서 결과를 바꾸는 건 거창한 기술이 아니라 바로 이 디테일입니다. 화면을 자세히 보면 흐름이 바뀌는 순간이 보이죠. 다음번에는 이 포인트를 먼저 확인해 보세요. 저장해 두면 분명 써먹게 됩니다.`,
    estimatedSeconds: 25,
    successFactors: ["첫 문장의 정보 격차", "짧은 호흡", "저장 유도 CTA"],
    editPlan: Array.from({ length: Math.min(6, count * 2) }, (_, i) => {
      const videoIndex = i % count, duration = media[videoIndex]?.duration || 4;
      const start = Math.min((i % 2) * 1.5, Math.max(0, duration - 1.5));
      return { videoIndex, start, end: Math.min(duration, start + 2.5), purpose: i === 0 ? "3초 훅" : "내레이션 보조 화면" };
    })
  };
};

export async function generateScript(media: MediaInfo[], category: string, references: Array<Record<string, unknown>>, feedback?: string, previousScript?: ScriptResult) {
  if (!process.env.OPENAI_API_KEY) return fallback(media, category);
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const frames = await Promise.all(media.slice(0, 12).map(async (m, i) => ({
    type: "input_image" as const,
    image_url: `data:image/jpeg;base64,${(await readFile(m.framePath)).toString("base64")}`,
    detail: "low" as const
  })));
  const revision = previousScript ? `\n이전 결과: ${JSON.stringify(previousScript)}\n사용자 개선 요청: ${feedback?.trim() || "이전 결과와 확실히 다른 훅과 전개로 새 버전을 작성할 것"}\n이전 문장을 조금만 고치지 말고 새로운 버전을 작성하라.` : "";
  const prompt = `당신은 한국 숏폼 전문 작가 겸 편집자다. 카테고리: ${category}.\n업로드 영상: ${JSON.stringify(media.map((m,i)=>({index:i,name:m.filename,duration:m.duration,size:[m.width,m.height]})))}\n사용자가 직접 고른 Notion DONE 성공 사례 ${references.length}개(페이지 Transcript와 Hook 분석 포함): ${JSON.stringify(references).slice(0,100000)}\nspotlight=true인 사례가 있다면 사용자가 콕 집어 선택한 핵심 레퍼런스다. 그 사례의 구조·템포·감정 곡선을 가장 높은 우선순위로 참고하되 문구와 소재는 복제하지 말라. 대표 프레임을 보고 실제 영상에서 보이는 소재만 활용하라. 선택 사례 전체에서 반복되는 제목 훅, 첫 3초, 반전, 구체적 수치, 전개 리듬, CTA 패턴을 비교해 가장 강한 조합을 사용하라. 평범한 설명문보다 호기심·긴장·보상을 만드는 20~45초 한국어 내레이션과 1.5~4초 단위 컷 플랜을 만든다. editPlan의 videoIndex는 제공된 인덱스, start/end는 영상 길이 안이어야 한다.${revision}`;
  const response = await client.responses.create({
    model: process.env.OPENAI_SCRIPT_MODEL || process.env.OPENAI_MODEL || "gpt-5.6-sol",
    reasoning: { effort: "none" },
    input: [{ role: "user", content: [{ type: "input_text", text: prompt }, ...frames] }],
    text: { format: { type: "json_schema", name: "shortform", strict: true, schema: {
      type: "object", additionalProperties: false, required: ["title","hook","script","estimatedSeconds","successFactors","editPlan"],
      properties: { title:{type:"string"}, hook:{type:"string"}, script:{type:"string"}, estimatedSeconds:{type:"number"}, successFactors:{type:"array",items:{type:"string"}}, editPlan:{type:"array",items:{type:"object",additionalProperties:false,required:["videoIndex","start","end","purpose"],properties:{videoIndex:{type:"integer"},start:{type:"number"},end:{type:"number"},purpose:{type:"string"}}}} }
    } } }
  });
  return JSON.parse(response.output_text) as ScriptResult;
}

export async function transcribeVoice(filePath: string, scriptHint?: string): Promise<Caption[]> {
  if (!process.env.OPENAI_API_KEY) throw new Error("음성 전사에는 OPENAI_API_KEY가 필요합니다.");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const { createReadStream } = await import("node:fs");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { unlink } = await import("node:fs/promises");
  const wavPath = `${filePath}.transcription.wav`;
  await promisify(execFile)("ffmpeg", ["-y", "-i", filePath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wavPath]);
  // Segment timestamps are required for SRT. Current gpt-4o-transcribe variants only
  // accept json/text, so use Whisper for the timestamped transcription pass.
  const configured = process.env.OPENAI_TIMESTAMP_MODEL || "whisper-1";
  const captionPrompt = `한국어 숏폼 자막용 전사입니다. 전체 대본의 문장을 정확히 인식하되, 자막은 한 화면에 최대 4어절의 짧은 의미 단위로 사용할 수 있게 자연스러운 문장부호를 유지하세요. 참고 대본: ${scriptHint || ""}`;
  const result = await client.audio.transcriptions.create({ file: createReadStream(wavPath), model: configured, response_format: "verbose_json", timestamp_granularities: ["segment"], prompt:captionPrompt.slice(0,2200) });
  await unlink(wavPath).catch(() => {});
  const segments = (result as unknown as { segments?: Array<{start:number;end:number;text:string}> }).segments || [];
  return segments.flatMap(splitCaptionSegment);
}

export function splitCaptionSegment(segment: { start:number; end:number; text:string }): Caption[] {
  const phrases = segment.text.trim().split(/(?<=[.!?。！？]|[요죠다][.!?])\s+/u).filter(Boolean);
  const chunks = phrases.flatMap(phrase => {
    const words = phrase.trim().split(/\s+/).filter(Boolean);
    const result: string[] = [];
    let current: string[] = [];
    for (const word of words) {
      const nextLength = [...current, word].join("").length;
      if (current.length && (current.length >= 4 || nextLength > 11)) {
        result.push(current.join(" "));
        current = [];
      }
      current.push(word);
    }
    if (current.length) result.push(current.join(" "));
    if (result.length > 1 && result.at(-1)?.split(/\s+/).length === 1) {
      const last = result.pop()!;
      result[result.length - 1] = `${result[result.length - 1]} ${last}`;
    }
    return result;
  });
  if (chunks.length <= 1) return chunks.length ? [{ start:segment.start, end:segment.end, text:chunks[0] }] : [];
  const weights = chunks.map(text => Math.max(1, text.replace(/\s/g, "").length));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const duration = Math.max(0, segment.end - segment.start);
  let cursor = segment.start;
  return chunks.map((text, index) => {
    const start = cursor;
    const end = index === chunks.length - 1 ? segment.end : Math.min(segment.end, cursor + duration * weights[index] / totalWeight);
    cursor = end;
    return { start, end, text };
  });
}
