# Receipto Reader — Design

## 1. Purpose & Scope
- Goal: Extract structured data from receipt images/PDFs via a local CLI.
- MVP Output: JSON with merchant, datetime, currency, line_items (name, qty, unit_price, total), subtotal, tax, total.
- Non‑Goals (initial): Hosted services, full UI, non‑receipt documents.

## 2. User Stories
- As a developer, I run `receipto read receipt.jpg` and get valid JSON to pipe into my system.
- As a QA engineer, I run tests against a corpus of sample receipts and compare golden JSON outputs.

## 3. Architecture Overview
- CLI: Argument parsing, I/O, logging.
- Orchestrator: Runs pipeline, error handling, metrics.
- OCR Adapter(s): Pluggable (start with Tesseract); returns text + per‑token confidence and positions if available.
- Preprocessing: Resize/deskew, grayscale, binarization; optional language hints.
- Parsing: Heuristics/regex for totals, dates, currency, merchant; line‑item inference from token rows.
- Normalization & Validation: Locale‑aware amounts, date parsing, cross‑field checks (subtotal + tax ≈ total).
- Exporters: JSON (default), CSV (line items), stdout/file.

## 4. Modules & Layout
```
src/
  receipto/
    __init__.py
    cli.py            # entrypoint (argparse/typer)
    orchestrator.py   # pipeline coordination
    ocr/
      __init__.py
      tesseract.py    # local tesseract wrapper
    parse/
      totals.py
      line_items.py
      merchant.py
      dates.py
    preprocess.py
    models.py         # pydantic models / dataclasses
    export/
      json.py
      csv.py
assets/samples/       # example receipts (small)
tests/                # mirrors src/receipto/*
```

## 5. Data Model (JSON)
```json
{
  "merchant": "Example Store",
  "datetime": "2025-09-15T13:45:00Z",
  "currency": "USD",
  "line_items": [
    {"name": "Bananas", "qty": 2, "unit_price": 0.59, "total": 1.18}
  ],
  "subtotal": 10.00,
  "tax": 0.80,
  "total": 10.80,
  "raw_text": "...optional full OCR text..."
}
```

## 6. Key Algorithms
- Preprocessing: adaptive threshold, dilation to join text; deskew via Hough.
- Totals: regex for amount lines; pick max with "total|balance|amount due" and confidence.
- Dates: locale patterns (YYYY-MM-DD, MM/DD/YYYY, DD.MM.YYYY) with context tokens.
- Line items: detect rows with at least name + number(s); infer qty/unit/total by column alignment.

## 7. Configuration
- File: `receipto.toml` with `locale`, `currency`, `ocr.engine` ("tesseract"), and thresholds.
- Env: `.env` for paths (e.g., `TESSDATA_PREFIX`).

## 8. CLI Examples
- `receipto read path/to/receipt.jpg --out out.json`
- `receipto read *.jpg --csv items.csv --locale en_US`
- `receipto read receipt.pdf --engine tesseract --psm 6`

## 9. Testing Strategy
- Framework: `pytest` with golden snapshots under `tests/data/golden/*.json`.
- Property tests for parsers; deterministic seeds.
- Fixtures: sample images under `assets/samples/` (small, anonymized).

## 10. Roadmap
- v0.1: CLI + Tesseract adapter, totals/date/merchant parsing, JSON export.
- v0.2: Line‑item inference + CSV export; locale config.
- v0.3: Layout positions, better currency/dates; confidence scoring.
- Later: Additional OCR engines, language packs, plugin parser hooks.
