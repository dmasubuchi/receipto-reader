# TEST PLAN (Web MVP)

## Scope
- Local web app: image input → multi-stage pipeline → list view → CSV/NDJSON export.
- Engines: tesseract | qwen2-vl | hybrid（dev only UI）。
- Persistence: IndexedDB (runs, intermediates, final)。

## Functional Areas
- Ingestion
  - File input and Drag & Drop create a Run and enqueue jobs.
  - Progress panel updates (convert/process counters).
- Engine routing
  - tesseract: OCR path only, with 20s timeout → Null-First forward.
  - qwen2-vl: no tesseract dependency; run VLM stages (gate/detect/extract/refine) with per-stage timeouts.
  - hybrid: try tesseract, fallback to VLM if empty.
- Persistence/History
  - Run creation, selection, deletion; final list reload by run.
  - Intermediates modal shows req/resp/report with latency.
- Export
  - CSV (fixed headers) / NDJSON (record+meta) / Review (needs_review only).
  - Empty datasets show a visible banner (no silent no-op)。
- Debug/Health
  - Debug panel with logs (run:file:worker:job events)。
  - Check VLM (2s timeout), Check Assets (404 red banner)。

## Test Cases
1. UI smoke (engine=tesseract; with __E2E_OVERRIDE for speed)
   - Load, verify controls, upload 1 image → runId set。
   - Export buttons produce downloads with expected filenames。
   - View modal opens, shows intermediates, closes。
   - Delete run clears select and table。
2. Drag & Drop route
   - Use DataTransfer to drop an image。
   - Wait for runId; export CSV/NDJSON; check CSV header and line count ≥ 2 lines total; NDJSON keys present。
3. Engine=qwen2-vl (manual/conditional)
   - Set VITE_QWEN_API to a reachable endpoint。
   - Upload image; Debug logs show vlm:gate/detect/extract/refine with status/latency。
   - Final list populated without tesseract assets。
4. Engine=hybrid fallback
   - Break tesseract assets (Check Assets shows errors)。
   - Upload image; expect job:timeout then VLM fallback or Null-First forward。
5. Exports guardrails
   - Trigger export with 0 rows → banner shows “No records”。
6. Health checks
   - Check VLM with unreachable endpoint → red banner and log。
   - Check Assets missing → red banner and log。

## Non-Functional
- UI must not stall; timeouts ensure forward progress (Null-First rows)。
- Local-only processing; no server persistence。

## E2E Automation
- tests/e2e/basic.spec.ts: UI smoke (input path), modal, delete, exports。
- tests/e2e/dragndrop.spec.ts: D&D route; CSV header/line count; NDJSON required keys。
- Future: conditional VLM test (skipped in CI; local enable only)。

