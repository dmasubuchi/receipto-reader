"""
Local Qwen2-VL OCR test script.

Purpose:
  - Run Qwen2-VL locally (via Ollama or an OpenAI-compatible endpoint) to extract receipt fields.
  - Write CSV and/or NDJSON outputs, plus a failed.jsonl log.

CLI example:
  python tests/local_qwen/run_qwen_tests.py \
    --input tests/local_data/input-imagefile \
    --out tests/local_data/output-csv-ndjson \
    --formats csv ndjson

Environment variables (optional):
  - QWEN_API: endpoint URL (default: http://localhost:11434/api/generate for ollama)
  - QWEN_KIND: 'ollama' or 'openai-compatible' (default: 'ollama')
  - QWEN_MODEL: model name (default: 'qwen2.5-vl:7b')
"""
from __future__ import annotations

import argparse
import base64
import csv
import io
import json
import os
import re
import sys
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

try:
    from PIL import Image  # type: ignore
    _HAS_PIL = True
except Exception:
    Image = None  # type: ignore
    _HAS_PIL = False

try:
    # Use stdlib to avoid external deps
    import urllib.request
    import urllib.error
    import urllib.parse
except Exception as e:
    raise RuntimeError(f"Failed to import urllib: {e}")


SUPPORTED_EXTS = {".jpg", ".jpeg", ".png"}


@dataclass
class Config:
    input_dir: Path
    out_dir: Path
    formats: List[str]  # 'csv', 'ndjson'
    max_pages: int = 1
    qwen_api: str = os.environ.get("QWEN_API", "http://localhost:11434/api/generate")
    qwen_kind: str = os.environ.get("QWEN_KIND", "ollama")  # 'ollama' | 'openai-compatible'
    qwen_model: str = os.environ.get("QWEN_MODEL", "qwen2.5-vl:7b")
    resize_max_side: int = 1800
    request_timeout: int = 120


def parse_args(argv: Optional[List[str]] = None) -> Config:
    parser = argparse.ArgumentParser(description="Local Qwen2-VL OCR test runner")
    parser.add_argument("--input", dest="input", default="tests/local_data/input-imagefile", help="Input images directory")
    parser.add_argument("--out", dest="out", default="tests/local_data/output-csv-ndjson", help="Output directory")
    parser.add_argument("--formats", nargs="+", choices=["csv", "ndjson"], default=["csv", "ndjson"], help="Output formats to write")
    parser.add_argument("--max-pages", dest="max_pages", type=int, default=1, help="Max PDF pages (future use)")
    args = parser.parse_args(argv)
    return Config(
        input_dir=Path(args.input).resolve(),
        out_dir=Path(args.out).resolve(),
        formats=list(args.formats),
        max_pages=int(args.max_pages),
    )


def ensure_out_dir(p: Path) -> None:
    p.mkdir(parents=True, exist_ok=True)


def iter_input_images(root: Path) -> Iterable[Path]:
    if not root.exists():
        return []
    for p in sorted(root.iterdir()):
        if p.is_file():
            ext = p.suffix.lower()
            if ext in SUPPORTED_EXTS:
                yield p
            else:
                # Skip unsupported; PDF is future work
                continue


def load_and_maybe_resize_to_b64(path: Path, max_side: int) -> Tuple[str, Optional[str]]:
    """Return (base64_str, warning_msg). If PIL is not available, no resize is performed."""
    data = path.read_bytes()
    if not _HAS_PIL:
        # No resizing; still return b64
        return base64.b64encode(data).decode("ascii"), None

    try:
        with Image.open(io.BytesIO(data)) as im:
            im = im.convert("RGB")  # normalize
            w, h = im.size
            long_side = max(w, h)
            if long_side <= max_side:
                buf = io.BytesIO()
                im.save(buf, format="JPEG", quality=90)
                return base64.b64encode(buf.getvalue()).decode("ascii"), None
            scale = max_side / float(long_side)
            new_w = max(1, int(round(w * scale)))
            new_h = max(1, int(round(h * scale)))
            im = im.resize((new_w, new_h), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, format="JPEG", quality=90)
            return base64.b64encode(buf.getvalue()).decode("ascii"), None
    except Exception as e:
        # Fallback: return original bytes if resize fails
        return base64.b64encode(data).decode("ascii"), f"resize_failed: {e}"


def build_prompt_for_ollama() -> str:
    return (
        "You are a strict JSON extractor for receipts. "
        "Extract only the following JSON object with no additional text, no code fences, no comments.\n"
        "Schema: {\n"
        "  \"date\": \"YYYY-MM-DD or null\",\n"
        "  \"merchant_name\": \"string or null\",\n"
        "  \"total_amount\": \"number or null\",\n"
        "  \"tax_amount\": \"number or null\",\n"
        "  \"currency\": \"JPY\",\n"
        "  \"confidence\": \"0..1 number\"\n"
        "}.\n"
        "Return only one top-level JSON object."
    )


def build_messages_for_openai() -> List[Dict[str, Any]]:
    system = {
        "role": "system",
        "content": (
            "You are a strict JSON extractor for receipts. "
            "Extract only the following JSON object with no additional text, no code fences, no comments.\n"
            "Schema: {\n"
            "  \"date\": \"YYYY-MM-DD or null\",\n"
            "  \"merchant_name\": \"string or null\",\n"
            "  \"total_amount\": \"number or null\",\n"
            "  \"tax_amount\": \"number or null\",\n"
            "  \"currency\": \"JPY\",\n"
            "  \"confidence\": \"0..1 number\"\n"
            "}.\n"
            "Return only one top-level JSON object."
        ),
    }
    # The image will be added in the user content by the caller
    return [system]


def post_json(url: str, payload: Dict[str, Any], timeout: int) -> Dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            try:
                return json.loads(body)
            except json.JSONDecodeError:
                # Some servers may stream; try to find last JSON-like object
                return {"_raw": body}
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code}: {err_body}")
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error: {e}")


def get_json(url: str, timeout: int) -> Dict[str, Any]:
    req = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            return json.loads(body)
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code}: {err_body}")
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error: {e}")


def list_ollama_models(config: Config) -> List[str]:
    # Ollama tags endpoint: GET /api/tags
    try:
        u = urllib.parse.urlparse(config.qwen_api)
        base = f"{u.scheme}://{u.netloc}"
        tags_url = f"{base}/api/tags"
        data = get_json(tags_url, timeout=config.request_timeout)
        models = [m.get("name", "") for m in data.get("models", []) if isinstance(m, dict)]
        return [m for m in models if m]
    except Exception:
        return []


def resolve_ollama_model(config: Config) -> str:
    # Try explicit model first
    explicit = (config.qwen_model or "").strip()
    fallbacks_env = os.environ.get("QWEN_MODEL_FALLBACKS", "qwen2.5-vl:latest,qwen2-vl:latest,qwen2.5-vl,qwen2-vl")
    fallbacks = [m.strip() for m in fallbacks_env.split(",") if m.strip()]

    installed = list_ollama_models(config)
    def is_installed(name: str) -> bool:
        return any(name == m or m.startswith(name + ":") for m in installed)

    # If explicit seems installed, use it
    if explicit and (not installed or is_installed(explicit)):
        return explicit

    # Prefer any installed model that contains both 'qwen' and 'vl'
    for m in installed:
        if "qwen" in m.lower() and "vl" in m.lower():
            return m

    # Try configured fallbacks even if not listed (Ollama may lazy-pull; user might allow)
    for m in fallbacks:
        return m

    # As last resort, return explicit (even if unknown) to surface a clear error
    return explicit or "qwen2.5-vl:7b"


def call_qwen(config: Config, b64_image: str) -> str:
    if config.qwen_kind == "ollama" or not config.qwen_kind:
        model = resolve_ollama_model(config)
        payload = {
            "model": model,
            "prompt": build_prompt_for_ollama(),
            "images": [b64_image],
            "stream": False,
        }
        try:
            resp = post_json(config.qwen_api, payload, timeout=config.request_timeout)
        except RuntimeError as e:
            # If model not found, try to auto-pick a qwen-vl model from tags once
            if "not found" in str(e).lower():
                models = list_ollama_models(config)
                alt = next((m for m in models if "qwen" in m.lower() and "vl" in m.lower()), None)
                if alt and alt != model:
                    payload["model"] = alt
                    resp = post_json(config.qwen_api, payload, timeout=config.request_timeout)
                else:
                    raise
            else:
                raise
        if "response" in resp and isinstance(resp["response"], str):
            return resp["response"]
        if "_raw" in resp:
            return str(resp["_raw"])  # fallback
        return json.dumps(resp, ensure_ascii=False)

    # OpenAI-compatible
    messages = build_messages_for_openai()
    user_content = [
        {"type": "image_url", "image_url": {"url": f"data:application/octet-stream;base64,{b64_image}"}}
    ]
    payload = {
        "model": config.qwen_model,
        "messages": messages + [{"role": "user", "content": user_content}],
    }
    resp = post_json(config.qwen_api, payload, timeout=config.request_timeout)
    # Try common fields
    if isinstance(resp.get("choices"), list) and resp["choices"]:
        msg = resp["choices"][0].get("message", {})
        content = msg.get("content")
        if isinstance(content, str):
            return content
    if "_raw" in resp:
        return str(resp["_raw"])  # fallback
    return json.dumps(resp, ensure_ascii=False)


def extract_first_json_object(text: str) -> Dict[str, Any]:
    # Remove code fences if present
    text = re.sub(r"^\s*```[a-zA-Z0-9]*\s*|\s*```\s*$", "", text, flags=re.MULTILINE)
    # Find first '{' and parse until matching '}' using brace counting
    start = None
    depth = 0
    for i, ch in enumerate(text):
        if ch == '{':
            if depth == 0 and start is None:
                start = i
            depth += 1
        elif ch == '}':
            if depth > 0:
                depth -= 1
                if depth == 0 and start is not None:
                    candidate = text[start : i + 1]
                    try:
                        return json.loads(candidate)
                    except json.JSONDecodeError:
                        # continue scanning for next top-level JSON
                        start = None
                        continue
    raise ValueError("No valid top-level JSON object found in response")


def _parse_date_yyyy_mm_dd(s: str) -> Optional[str]:
    s = s.strip()
    # Accept variants like 2024/9/1, 2024-09-01, 2024.9.1
    m = re.match(r"^(\d{4})[\-/_.年](\d{1,2})[\-/_.月](\d{1,2})", s)
    if not m:
        return None
    y, mo, d = m.groups()
    try:
        yy = int(y)
        mm = int(mo)
        dd = int(d)
        if not (1 <= mm <= 12 and 1 <= dd <= 31):
            return None
        return f"{yy:04d}-{mm:02d}-{dd:02d}"
    except Exception:
        return None


def _to_number(v: Any) -> Optional[float]:
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        s = v.strip()
        s = re.sub(r"[,_\s]", "", s)
        s = re.sub(r"[A-Za-z¥$€£円]", "", s)
        try:
            return float(s)
        except Exception:
            return None
    return None


def normalize_record(obj: Dict[str, Any], source_path: Path) -> Tuple[Dict[str, Any], str]:
    notes_parts: List[str] = []
    date_val = obj.get("date")
    if isinstance(date_val, str):
        parsed = _parse_date_yyyy_mm_dd(date_val)
        if parsed is None:
            notes_parts.append("date_unparsed")
        date_out = parsed
    elif date_val is None:
        date_out = None
    else:
        date_out = None
        notes_parts.append("date_invalid_type")

    merchant = obj.get("merchant_name")
    if isinstance(merchant, str):
        merchant_out = merchant.strip() or None
    elif merchant is None:
        merchant_out = None
    else:
        merchant_out = None
        notes_parts.append("merchant_invalid_type")

    total = _to_number(obj.get("total_amount"))
    tax = _to_number(obj.get("tax_amount"))
    if obj.get("total_amount") is not None and total is None:
        notes_parts.append("total_unparsed")
    if obj.get("tax_amount") is not None and tax is None:
        notes_parts.append("tax_unparsed")

    currency = obj.get("currency")
    currency_out = "JPY" if not isinstance(currency, str) else currency.strip() or "JPY"

    conf = obj.get("confidence")
    if isinstance(conf, (int, float)):
        confidence_out = max(0.0, min(1.0, float(conf)))
    else:
        confidence_out = 0.5
        if conf is not None:
            notes_parts.append("confidence_invalid_type")

    rec = {
        "id": uuid.uuid4().hex,
        "date": date_out,
        "merchant_name": merchant_out,
        "total_amount": total,
        "tax_amount": tax,
        "currency": currency_out,
        "confidence": confidence_out,
        "source_path": str(source_path),
        "notes": ",".join(notes_parts),
    }
    return rec, rec["notes"]


def write_csv(out_csv: Path, rows: List[Dict[str, Any]]) -> None:
    fieldnames = [
        "id",
        "date",
        "merchant_name",
        "total_amount",
        "tax_amount",
        "currency",
        "confidence",
        "source_path",
        "notes",
    ]
    with out_csv.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k) for k in fieldnames})


def write_ndjson(out_ndjson: Path, rows: List[Dict[str, Any]]) -> None:
    with out_ndjson.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def append_failed(out_failed: Path, item: Dict[str, Any]) -> None:
    with out_failed.open("a", encoding="utf-8") as f:
        f.write(json.dumps(item, ensure_ascii=False) + "\n")


def process_one(config: Config, path: Path) -> Tuple[Optional[Dict[str, Any]], Optional[str], float]:
    t0 = time.time()
    try:
        b64, warn = load_and_maybe_resize_to_b64(path, config.resize_max_side)
        raw = call_qwen(config, b64)
        obj = extract_first_json_object(raw)
        rec, notes = normalize_record(obj, path)
        if warn:
            rec["notes"] = (rec.get("notes", "") + ("," if rec.get("notes") else "") + warn)
        dt = time.time() - t0
        return rec, None, dt
    except Exception as e:
        dt = time.time() - t0
        return None, str(e), dt


def main(argv: Optional[List[str]] = None) -> int:
    config = parse_args(argv)
    ensure_out_dir(config.out_dir)

    out_csv = config.out_dir / "receipts.csv"
    out_ndjson = config.out_dir / "receipts.ndjson"
    out_failed = config.out_dir / "failed.jsonl"

    success_rows: List[Dict[str, Any]] = []
    failures: List[Tuple[Path, str]] = []
    times: List[float] = []

    files = list(iter_input_images(config.input_dir))
    if not files:
        print(f"No input files found in {config.input_dir}")

    for p in files:
        rec, err, dt = process_one(config, p)
        times.append(dt)
        if rec is not None:
            success_rows.append(rec)
        else:
            failures.append((p, err or "unknown_error"))
            append_failed(out_failed, {"source_path": str(p), "reason": err or "unknown_error"})

    if "csv" in config.formats:
        write_csv(out_csv, success_rows)
    if "ndjson" in config.formats:
        write_ndjson(out_ndjson, success_rows)

    ok = len(success_rows)
    ng = len(failures)
    avg = (sum(times) / len(times)) if times else 0.0
    print(f"Done. success={ok}, failed={ng}, avg_time_sec={avg:.3f}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
