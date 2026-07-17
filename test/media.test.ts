import test from "node:test";
import assert from "node:assert/strict";
import { captionsToSrt, secondsToSrt } from "../src/lib/media.js";
import { splitCaptionSegment } from "../src/lib/agent.js";

test("SRT timestamp formatting", () => {
  assert.equal(secondsToSrt(61.234), "00:01:01,234");
});

test("caption list becomes valid SRT", () => {
  assert.equal(captionsToSrt([{ start: 0, end: 1.5, text: " 안녕하세요 " }]), "1\n00:00:00,000 --> 00:00:01,500\n안녕하세요\n");
});

test("한국어 자막을 문장 경계와 최대 4어절 단위로 분할한다", () => {
  const captions = splitCaptionSegment({
    start: 0,
    end: 10,
    text: "전에 광화문 미진 본점에서 메밀 한 그릇 먹으려고 반나절을 기다렸는데요. 이번에는 웨이팅 부담이 덜한 지점으로 가봤습니다."
  });
  assert.deepEqual(captions.map(c => c.text), [
    "전에 광화문 미진 본점에서",
    "메밀 한 그릇 먹으려고",
    "반나절을 기다렸는데요.",
    "이번에는 웨이팅 부담이",
    "덜한 지점으로 가봤습니다."
  ]);
  assert.equal(captions[0].start, 0);
  assert.equal(captions.at(-1)?.end, 10);
});
