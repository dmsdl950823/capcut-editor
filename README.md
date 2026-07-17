# CapCut Shortform Agent

여러 소스 영상을 분석해 숏폼 스크립트와 컷 플랜을 만들고, 사용자의 녹음 파일을 기준으로 음소거된 9:16 MP4와 SRT 자막을 생성하는 로컬 MVP입니다.

## 실행

```bash
cp .env.example .env
npm install
npm run dev
```

브라우저에서 `http://localhost:4310`을 엽니다. FFmpeg/FFprobe가 PATH에 있어야 합니다.

## Notion 연결

1. Notion integration을 만들고 `숏폼분석 DB`를 해당 integration에 공유합니다.
2. DB의 data source ID와 integration secret을 `.env`의 `NOTION_DATA_SOURCE_ID`, `NOTION_TOKEN`에 넣습니다. 기존 이름인 `NOTION_API_KEY`, `NOTION_SHORTS_DATABASE_ID` 또는 `DATABASE_ID`도 지원합니다.
3. 실제 속성명이 다르면 `NOTION_STATUS_PROPERTY`, `NOTION_CATEGORY_PROPERTY`를 수정합니다.

현재 런타임은 `status = DONE` 및 선택 카테고리와 일치하는 행을 최대 30개 조회합니다. DB 스키마 공유 후 속성 타입(status/select 등)에 맞춰 필터를 확정해야 합니다.

## 산출물

- `capcut-ready.mp4`: 1080×1920, 원본 오디오 제거, 녹음 음성 합성
- `captions.srt`: 음성 인식 타임코드 자막

SRT 구간 타임코드를 위해 `OPENAI_TIMESTAMP_MODEL=whisper-1`을 사용합니다. 일반 JSON 전사용 `gpt-4o-transcribe`와 분리되어 있습니다.

두 파일을 CapCut에 가져와 폰트·애니메이션·스티커 등 브랜드 스타일을 마무리하면 됩니다. CapCut의 내부 draft 포맷은 버전별로 바뀌므로 MVP에서는 직접 수정하지 않습니다.
