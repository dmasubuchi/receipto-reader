export type FinalRecord = {
  id: string;
  date: string | null;
  merchant_name: string | null;
  税抜き: number | null;
  税込: number | null;
  税率: number | null; // 0..1
  合計: number | null;
  currency: string; // default JPY
  confidence_overall: number; // 0..1
  needs_review: boolean;
  review_reasons: string[];
  source_path: string; // in-browser: original file name
};

export type FinalMeta = {
  confidence_fields?: { [k: string]: number };
  provenance?: { engine: string; model?: string; prompt_ids?: string[]; stages?: string[]; image_sha256?: string };
  attempts?: { extract?: number; refine?: number };
  source_name?: string;
};

export type RunMeta = {
  runId: string;
  createdAt: number;
  engine: string;
  configDigest?: string;
  stats?: { totalFiles: number; ok: number; needs_review: number; failed: number; avgLatencySec?: number };
};

export type Intermediate = {
  id: string; // `${runId}|${imageId}|${stage}|${kind}|${attempt}`
  runId: string;
  imageId: string;
  stage: string; // gate|detect|extract|validate|refine|merged|image|thumb|log
  kind: string; // req|resp|report|blob
  attempt?: number;
  latencySec?: number;
  model?: string;
  promptId?: string;
  error?: string;
  payload?: any; // for JSON kinds
  blob?: Blob; // for image/thumb
};

