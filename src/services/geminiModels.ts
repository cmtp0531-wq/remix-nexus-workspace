// ============================================================
// Gemini 모델 목록
// - 기본 대표 모델 목록을 항상 제공하고,
//   사용자가 API 키를 넣으면 그 키에서 실제로 쓸 수 있는 모델만 조회해 보여줍니다.
//   (Google Generative Language API: GET /v1beta/models?key=...)
// - 2026-12 기준 최신 세대(4.x · 3.x)를 맨 위에 두고, 2.x 이전 세대는 호환용으로 남깁니다.
// - 목록에 없는 새 모델도 쓸 수 있도록 "직접 입력" 값을 지원합니다.
// ============================================================

export interface GeminiModelOption {
  id: string;
  label: string;
  desc: string;
  /** Google API 가 알려준 표시 이름 (있으면 우선 사용) */
  displayName?: string;
  source: 'default' | 'key';
  /** 세대 구분 (UI 묶음 표시용) */
  group?: string;
  /** 단종·이전 모델 (경고 표시용) */
  legacy?: boolean;
}

/** 모델을 "직접 입력" 할 때 select 값으로 쓰는 표식 */
export const CUSTOM_MODEL_VALUE = '__custom_model__';

/** 대표 모델 (키가 없거나 조회에 실패해도 항상 선택할 수 있는 목록) */
export const DEFAULT_GEMINI_MODELS: GeminiModelOption[] = [
  // ── Gemini 4 (2026) ───────────────────────────────────────
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    desc: '가장 빠른 4세대 · 일상 대화·코딩·에이전트 작업 (기본)',
    source: 'default',
    group: 'Gemini 4',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    desc: '최전선 지능 · 복잡한 작업을 빠르게 끝냄',
    source: 'default',
    group: 'Gemini 4',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    desc: '가장 강한 추론 · 어려운 문제·과학·보안',
    source: 'default',
    group: 'Gemini 4',
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Argon (구형)',
    desc: '2026-12-15 종료 예정 · 요청은 Carbon 으로 자동 연결',
    source: 'default',
    group: 'Gemini 4',
    legacy: true,
  },
  // ── Gemini 3 ──────────────────────────────────────────────
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    desc: '3.8 세대 플래시 · 소프트웨어 엔지니어링·에이전트',
    source: 'default',
    group: 'Gemini 3',
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    desc: '3.6 세대 플래시 · 속도와 멀티모달 균형',
    source: 'default',
    group: 'Gemini 3',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    desc: '가장 빠르고 저렴 · 대량·반복 작업',
    source: 'default',
    group: 'Gemini 3',
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro (Preview)',
    desc: '고성능 추론 · 미리보기',
    source: 'default',
    group: 'Gemini 3',
  },
  {
    id: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash (Preview)',
    desc: '3 세대 플래시 · 미리보기',
    source: 'default',
    group: 'Gemini 3',
  },
  // ── Gemini 2.x (호환용) ───────────────────────────────────
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    desc: '2.5 계열 경량 · 기존 키 호환용',
    source: 'default',
    group: 'Gemini 2.x',
    legacy: true,
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    desc: '단종 · 요청은 3.5 Flash-Lite 로 자동 연결',
    source: 'default',
    group: 'Gemini 2.x',
    legacy: true,
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    desc: '단종 · 요청은 3.8 Flash 로 자동 연결',
    source: 'default',
    group: 'Gemini 2.x',
    legacy: true,
  },
  {
    id: 'gemini-2.0-flash',
    label: 'Gemini 2.0 Flash',
    desc: '구형 · 호환용',
    source: 'default',
    group: 'Gemini 2.x',
    legacy: true,
  },
  {
    id: 'gemini-2.0-flash-lite',
    label: 'Gemini 2.0 Flash-Lite',
    desc: '구형 경량 · 호환용',
    source: 'default',
    group: 'Gemini 2.x',
    legacy: true,
  },
];

/** 앱 기본 모델 (최신 세대의 빠른 모델) */
export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

/** 예전 저장값 → 지금 쓰는 모델로 옮겨 주는 표 (하위 호환) */
const LEGACY_MODEL_ALIASES: Record<string, string> = {
  'gemini-2.5-flash': 'gemini-3.5-flash-lite',
  'gemini-2.5-pro': 'gemini-3.8-flash',
  'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite',
  'gemini-4.0-flash': 'gemini-4-hydrogen',
  'gemini-4.0-pro': 'gemini-4-neon',
  'gemini-4-0-flash': 'gemini-4-hydrogen',
  'gemini-3.0-flash': 'gemini-3-flash-preview',
  'gemini-3-flash': 'gemini-3-flash-preview',
  'gemini-3-pro': 'gemini-3.1-pro-preview',
  'gemini-3.5-flash': 'gemini-3.5-flash-lite',
};

const LABEL_HINTS: { match: RegExp; desc: string }[] = [
  { match: /carbon/i, desc: '최강 추론 · 복잡한 문제' },
  { match: /neon/i, desc: '최전선 지능 · 빠른 작업 완수' },
  { match: /hydrogen/i, desc: '빠른 4세대 · 일상 작업' },
  { match: /pro/i, desc: '고성능 · 복잡한 추론' },
  { match: /flash-lite/i, desc: '경량 · 빠른 응답' },
  { match: /flash/i, desc: '빠르고 균형 잡힌 모델' },
  { match: /embedding/i, desc: '임베딩 전용' },
  { match: /image/i, desc: '이미지 생성' },
  { match: /tts/i, desc: '음성 합성' },
];

const describeModel = (id: string): string => {
  const hint = LABEL_HINTS.find((item) => item.match.test(id));
  return hint?.desc || '사용 가능한 모델';
};

/** 세대 묶음 이름: gemini-4-* → Gemini 4 */
const modelGroup = (id: string): string => {
  const match = id.match(/^gemini-(\d+(?:\.\d+)?)/i);
  if (!match) return '기타';
  const major = match[1].split('.')[0];
  return `Gemini ${major}`;
};

const prettyLabel = (id: string): string =>
  id
    .replace(/^gemini-/i, 'Gemini ')
    .split('-')
    .map((part) => (/^[0-9.]+$/.test(part) ? part : part === 'pro' || part === 'flash' || part === 'lite' ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ');

/** 모델 id 정규화: "models/gemini-2.5-flash" → "gemini-2.5-flash" */
export const normalizeModelId = (value: string): string => (value || '').replace(/^models\//, '').trim();

/** 예전 이름이면 지금 이름으로 바꿔 줍니다 (저장된 설정 하위 호환). */
export const resolveModelId = (value: string): string => {
  const id = normalizeModelId(value);
  if (!id) return '';
  return LEGACY_MODEL_ALIASES[id] || id;
};

/** 목록에 없는(직접 입력한) 모델인지 */
export const isCustomModelId = (value: string): boolean => {
  const id = resolveModelId(value);
  if (!id) return false;
  return !DEFAULT_GEMINI_MODELS.some((option) => option.id === id);
};

interface ApiModel {
  name?: string;
  displayName?: string;
  description?: string;
  supportedGenerationMethods?: string[];
}

/** 채팅(텍스트 생성)에 쓸 수 없는 모델인지 */
const isNonChatModel = (id: string): boolean =>
  /embedding|aqa|image|tts|audio|vision-latest|live|transcribe|omni|genie|nano-banana/i.test(id);

/**
 * API 키로 실제 사용 가능한 모델을 조회합니다.
 * 실패(네트워크·키 오류·권한)하면 null 을 돌려주고 호출부가 기본 목록으로 폴백합니다.
 */
export const fetchAvailableGeminiModels = async (apiKey: string): Promise<GeminiModelOption[] | null> => {
  const key = (apiKey || '').trim();
  if (!key) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=1000`;
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    const data = (await response.json()) as { models?: ApiModel[] };
    const models = (data.models || [])
      .filter((model) => {
        const id = normalizeModelId(model.name || '');
        if (!id) return false;
        if (!/^gemini/i.test(id)) return false; // Gemini 텍스트 모델만
        if (isNonChatModel(id)) return false;
        const methods = model.supportedGenerationMethods || ['generateContent'];
        return methods.includes('generateContent');
      })
      .map((model) => {
        const id = normalizeModelId(model.name || '');
        const known = DEFAULT_GEMINI_MODELS.find((option) => option.id === id);
        return {
          id,
          label: model.displayName || known?.label || prettyLabel(id),
          desc: known?.desc || model.description || describeModel(id),
          displayName: model.displayName,
          source: 'key' as const,
          group: modelGroup(id),
          legacy: known?.legacy,
        };
      });

    if (models.length === 0) return null;
    // 최신·대표 모델이 위에 오도록 정렬
    const rank = (id: string) => {
      if (id === DEFAULT_GEMINI_MODEL) return 0;
      const version = Number((id.match(/^gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
      if (version >= 4) return 1;
      if (version >= 3.8) return 2;
      if (version >= 3) return 3;
      if (version >= 2.5) return 4;
      if (version >= 2) return 5;
      return 6;
    };
    return models.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  } catch (error) {
    console.warn('[Gemini] 모델 목록을 불러오지 못했습니다:', error);
    return null;
  }
};

/** 선택한 모델 + 기본 후보를 합친 호출 순서 (실패 시 다음 후보로 자동 재시도) */
export const getModelCandidates = (selected?: string): string[] => {
  const ids = [
    resolveModelId(selected || ''),
    DEFAULT_GEMINI_MODEL,
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-4-neon',
    'gemini-2.5-flash-lite',
  ].filter(Boolean);
  return Array.from(new Set(ids));
};
