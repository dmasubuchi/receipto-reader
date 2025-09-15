from __future__ import annotations

import argparse
import base64
import csv
import datetime as dt
import hashlib
import io
import json
import os
import re
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

try:
    from PIL import Image  # type: ignore
    _HAS_PIL = True
except Exception:
    Image = None  # type: ignore
    _HAS_PIL = False

try:
    import urllib.request
    import urllib.error
    import urllib.parse
except Exception as e:
    raise RuntimeError(f"Failed to import urllib: {e}")


SUPPORTED_EXTS = {".jpg", ".jpeg", ".png"}


def sha12(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:12]


def ensure_dir(p: Path) -> None:
    p.mkdir(parents=True, exist_ok=True)


def list_images(root: Path) -> List[Path]:
    if not root.exists():
        return []
    out: List[Path] = []
    for p in sorted(root.iterdir()):
        if p.is_file() and p.suffix.lower() in SUPPORTED_EXTS:
            out.append(p.resolve())
    return out


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def image_to_b64_and_save(path: Path, out_img: Path, out_thumb: Path, max_side: int = 1800, thumb_side: int = 512, jpeg_quality: int = 85) -> Tuple[str, Dict[str, Any]]:
    meta: Dict[str, Any] = {}
    data = path.read_bytes()
    if not _HAS_PIL:
        ensure_dir(out_img.parent)
        out_img.write_bytes(data)
        # thumb not available without PIL
        return base64.b64encode(data).decode("ascii"), meta
    with Image.open(io.BytesIO(data)) as im:
        im = im.convert("RGB")
        w, h = im.size
        meta.update({"orig_w": w, "orig_h": h})
        long_side = max(w, h)
        if long_side > max_side:
            scale = max_side / float(long_side)
            new_w = max(1, int(round(w * scale)))
            new_h = max(1, int(round(h * scale)))
            im = im.resize((new_w, new_h), Image.LANCZOS)
            meta.update({"resized_w": new_w, "resized_h": new_h})
        ensure_dir(out_img.parent)
        im.save(out_img, format="JPEG", quality=jpeg_quality)
        # thumb
        tw, th = im.size
        tlong = max(tw, th)
        if tlong > thumb_side:
            tscale = thumb_side / float(tlong)
            tnew_w = max(1, int(round(tw * tscale)))
            tnew_h = max(1, int(round(th * tscale)))
            im_thumb = im.resize((tnew_w, tnew_h), Image.LANCZOS)
        else:
            im_thumb = im
        ensure_dir(out_thumb.parent)
        im_thumb.save(out_thumb, format="JPEG", quality=80)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=jpeg_quality)
        return base64.b64encode(buf.getvalue()).decode("ascii"), meta


def get_json(url: str, timeout: int = 180) -> Dict[str, Any]:
    req = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def post_json(url: str, payload: Dict[str, Any], timeout: int = 180) -> Dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        body = resp.read().decode("utf-8", errors="replace")
        try:
            return json.loads(body)
        except json.JSONDecodeError:
            return {"_raw": body}


def list_ollama_models(api_url: str) -> List[str]:
    u = urllib.parse.urlparse(api_url)
    base = f"{u.scheme}://{u.netloc}"
    tags = get_json(f"{base}/api/tags")
    return [m.get("name", "") for m in tags.get("models", []) if isinstance(m, dict) and m.get("name")]


def resolve_ollama_model(api_url: str, prefer: Optional[str]) -> str:
    installed = []
    try:
        installed = list_ollama_models(api_url)
    except Exception:
        pass
    if prefer and (not installed or any(prefer == m or m.startswith(prefer + ":") for m in installed)):
        return prefer
    for m in installed:
        if "qwen" in m.lower() and "vl" in m.lower():
            return m
    return prefer or "qwen2.5-vl:7b"


def extract_first_json(text: str) -> Dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`\n ")
    depth = 0
    start = None
    for i, ch in enumerate(text):
        if ch == '{':
            if depth == 0 and start is None:
                start = i
            depth += 1
        elif ch == '}':
            if depth > 0:
                depth -= 1
                if depth == 0 and start is not None:
                    s = text[start:i+1]
                    try:
                        return json.loads(s)
                    except json.JSONDecodeError:
                        start = None
                        continue
    raise ValueError("No top-level JSON found")


def _parse_date_yyyy_mm_dd(s: str) -> Optional[str]:
    s = s.strip()
    m = re.match(r"^(\d{4})[\-/_.年](\d{1,2})[\-/_.月](\d{1,2})", s)
    if not m:
        return None
    y, mo, d = m.groups()
    try:
        yy = int(y); mm = int(mo); dd = int(d)
        if not (1 <= mm <= 12 and 1 <= dd <= 31):
            return None
        return f"{yy:04d}-{mm:02d}-{dd:02d}"
    except Exception:
        return None


def to_num(v: Any) -> Optional[float]:
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        s = re.sub(r"[,_\s]", "", v.strip())
        s = re.sub(r"[A-Za-z¥$€£円]", "", s)
        try:
            return float(s)
        except Exception:
            return None
    return None


def validate_record(obj: Dict[str, Any], rules: Dict[str, Any]) -> Tuple[bool, List[str]]:
    reasons: List[str] = []
    # date
    date = obj.get("date")
    if isinstance(date, str):
        try:
            y, m, d = map(int, date.split("-"))
            _ = dt.date(y, m, d)
            max_future = int(rules.get("max_future_days", 7))
            if dt.date(y, m, d) > dt.date.today() + dt.timedelta(days=max_future):
                reasons.append("invalid:future_date")
        except Exception:
            reasons.append("invalid:date_format")
    elif date is None:
        reasons.append("missing:date")
    # amounts
    tot = to_num(obj.get("total_amount"))
    tax = to_num(obj.get("tax_amount"))
    if tot is None:
        reasons.append("missing:total_amount")
    elif tot < 0:
        reasons.append("invalid:total_negative")
    if tax is not None and tot is not None and tax > tot:
        reasons.append("invalid:tax_gt_total")
    # merchant
    merchant = obj.get("merchant_name")
    if merchant is None or (isinstance(merchant, str) and merchant.strip() == ""):
        reasons.append("missing:merchant_name")
    # currency
    cur = obj.get("currency") or rules.get("currency_default", "JPY")
    if not isinstance(cur, str) or len(cur) not in (3,):
        reasons.append("invalid:currency")
    return (len(reasons) == 0), reasons


def compute_confidence(obj: Dict[str, Any], field_thresh: float, overall_weights: Tuple[float,float,float]) -> Tuple[float, Dict[str, float]]:
    # Basic heuristic: present -> 0.8, missing -> 0.0, bounded 0..1
    cf_date = 0.8 if obj.get("date") else 0.0
    cf_merch = 0.8 if obj.get("merchant_name") else 0.0
    cf_total = 0.8 if obj.get("total_amount") is not None else 0.0
    fields = {"date": cf_date, "merchant_name": cf_merch, "total_amount": cf_total, "tax_amount": 0.7 if obj.get("tax_amount") is not None else 0.0}
    w_total, w_date, w_merch = overall_weights
    overall = min(1.0, max(0.0, w_total*fields["total_amount"] + w_date*fields["date"] + w_merch*fields["merchant_name"]))
    return overall, fields


def write_json(path: Path, data: Any) -> None:
    ensure_dir(path.parent)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def run_stage(api_kind: str, api_url: str, model_pref: Optional[str], image_b64: str, prompt_text: str) -> Tuple[str, float]:
    model = resolve_ollama_model(api_url, model_pref) if api_kind == "ollama" else (model_pref or "qwen2.5-vl:7b")
    payload = None
    t0 = time.time()
    if api_kind == "ollama":
        payload = {"model": model, "prompt": prompt_text, "images": [image_b64], "stream": False}
        resp = post_json(api_url, payload)
        raw = resp.get("response") if isinstance(resp, dict) else None
        if not isinstance(raw, str):
            raw = json.dumps(resp)
        return raw, time.time() - t0
    # openai-compatible
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": "Output JSON only. No extra text."},
            {"role": "user", "content": [
                {"type": "text", "text": prompt_text},
                {"type": "image_url", "image_url": {"url": f"data:application/octet-stream;base64,{image_b64}"}}
            ]}
        ],
    }
    resp = post_json(api_url, payload)
    raw = None
    if isinstance(resp.get("choices"), list) and resp["choices"]:
        raw = resp["choices"][0].get("message", {}).get("content")
    if not isinstance(raw, str):
        raw = json.dumps(resp)
    return raw, time.time() - t0


def read_yaml_like(path: Path) -> Dict[str, Any]:
    # Minimal YAML reader for our simple config (maps + lists of scalars)
    try:
        import yaml  # type: ignore
        return yaml.safe_load(path.read_text(encoding="utf-8"))  # type: ignore
    except Exception:
        pass
    text = path.read_text(encoding="utf-8")
    try:
        # try JSON compatibility first
        return json.loads(text)
    except Exception:
        pass
    data: Dict[str, Any] = {}
    stack: List[Tuple[int, Any, Optional[str]]] = [(0, data, None)]
    for raw in text.splitlines():
        line = raw.split('#', 1)[0].rstrip()
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip(' '))
        while stack and indent < stack[-1][0]:
            stack.pop()
        cur_map = stack[-1][1]
        if line.lstrip().startswith('-'):
            key = stack[-1][2]
            if key is None:
                continue
            if not isinstance(cur_map[key], list):
                cur_map[key] = []
            val = line.lstrip()[1:].strip()
            if val.startswith('[') or val.startswith('{'):
                try:
                    cur_map[key].append(json.loads(val))
                except Exception:
                    cur_map[key].append(val)
            else:
                cur_map[key].append(val.strip('"'))
            continue
        if ':' in line:
            k, v = line.split(':', 1)
            k = k.strip(); v = v.strip()
            if not v:
                # nested map starts
                if isinstance(cur_map, dict):
                    cur_map[k] = {}
                    stack.append((indent+2, cur_map, k))
                continue
            # simple scalar or inline JSON-ish
            if v.startswith('[') or v.startswith('{'):
                try:
                    val = json.loads(v)
                except Exception:
                    val = v.strip('"')
            else:
                # parse number/bool if possible
                if re.fullmatch(r"-?\d+(\.\d+)?", v):
                    val = float(v) if '.' in v else int(v)
                elif v.lower() in ("true","false"):
                    val = v.lower() == "true"
                else:
                    val = v.strip('"')
            if isinstance(cur_map, dict):
                cur_map[k] = val
                stack[-1] = (stack[-1][0], cur_map, k)
    return data


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Multi-stage receipt extraction pipeline")
    parser.add_argument("--input", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--config", required=True)
    parser.add_argument("--kind", default=os.environ.get("QWEN_KIND", "ollama"))
    parser.add_argument("--api", default=os.environ.get("QWEN_API", "http://localhost:11434/api/generate"))
    parser.add_argument("--model", default=os.environ.get("QWEN_MODEL", "qwen2.5-vl:7b"))
    args = parser.parse_args(argv)

    cfg = read_yaml_like(Path(args.config))
    out_root = Path(args.out).resolve()
    img_root = Path(args.input).resolve()

    # Paths
    out_eval = out_root
    inter = out_root.parent / "intermediates"
    p_gate = Path(__file__).resolve().parent / "prompts" / "gate" / "Instruct.md"
    p_detect = Path(__file__).resolve().parent / "prompts" / "detect" / "Instruct.md"
    p_extract = Path(__file__).resolve().parent / "prompts" / "extract" / "Instruct.md"
    p_refine = Path(__file__).resolve().parent / "prompts" / "refine" / "Instruct.md"

    ensure_dir(out_eval)
    ensure_dir(inter / "gate"); ensure_dir(inter / "detect"); ensure_dir(inter / "extract")
    ensure_dir(inter / "validate"); ensure_dir(inter / "refine"); ensure_dir(inter / "merged")
    ensure_dir(inter / "images"); ensure_dir(inter / "thumbs"); ensure_dir(inter / "logs")

    files = list_images(img_root)
    run_id = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    log_path = inter / "logs" / f"run-{run_id}.jsonl"

    receipts_rows: List[Dict[str, Any]] = []
    ndjson_rows: List[Dict[str, Any]] = []
    review_rows: List[Dict[str, Any]] = []
    latencies: List[float] = []
    failures: List[str] = []

    # Config
    stages = cfg.get("stages", {}) if isinstance(cfg.get("stages"), dict) else {}
    validation = cfg.get("validation", {}) if isinstance(cfg.get("validation"), dict) else {}
    output_cfg = cfg.get("output", {}) if isinstance(cfg.get("output"), dict) else {}
    w_write_inter = bool(output_cfg.get("write_intermediates", True))
    review_thresh_overall = float(validation.get("review_threshold_overall", 0.70))
    review_thresh_fields = float(validation.get("review_threshold_fields", 0.60))

    for src in files:
        image_id = sha12(str(src))
        # Stage 0 preprocess
        img_path = inter / "images" / f"{image_id}.jpg"
        thumb_path = inter / "thumbs" / f"{image_id}_thumb.jpg"
        image_b64, meta = image_to_b64_and_save(src, img_path, thumb_path, max_side=int(stages.get("preprocess", {}).get("max_width", 1800)))

        # Stage 1 gate
        gate_prompt = read_text(p_gate)
        raw, d_gate = run_stage(args.kind, args.api, stages.get("gate", {}).get("model", args.model), image_b64, gate_prompt)
        latencies.append(d_gate)
        if w_write_inter:
            write_json(inter / "gate" / f"{image_id}.req.json", {"prompt": gate_prompt, "model": stages.get("gate", {}).get("model", args.model)})
            write_json(inter / "gate" / f"{image_id}.resp.json", {"raw": raw, "latency_sec": d_gate})
        try:
            gate_obj = extract_first_json(raw)
        except Exception as e:
            failures.append(f"gate_parse:{image_id}:{e}")
            gate_obj = {"class": "other", "reason": str(e), "confidence": 0.0}
        is_receipt = gate_obj.get("class") == "receipt" and float(gate_obj.get("confidence", 0)) >= float(stages.get("gate", {}).get("threshold", 0.6))

        # Stage 2 detect (run even if not receipt to capture hints)
        detect_prompt = read_text(p_detect)
        raw, d_detect = run_stage(args.kind, args.api, stages.get("detect", {}).get("model", args.model), image_b64, detect_prompt)
        latencies.append(d_detect)
        if w_write_inter:
            write_json(inter / "detect" / f"{image_id}.req.json", {"prompt": detect_prompt, "model": stages.get("detect", {}).get("model", args.model)})
            write_json(inter / "detect" / f"{image_id}.resp.json", {"raw": raw, "latency_sec": d_detect})
        try:
            detect_obj = extract_first_json(raw)
        except Exception as e:
            detect_obj = {"language": [], "region_hint": "", "tax_mode": "unknown", "layout_hint": "", "confidence": 0.0, "_err": str(e)}

        # Stage 3 extract (only if receipt; else empty fields)
        extracted = {"date": None, "merchant_name": None, "total_amount": None, "tax_amount": None, "税抜き": None, "税込": None, "税率": None, "合計": None, "currency": "JPY", "confidence": 0.0}
        d_extract_total = 0.0
        extract_attempts = 0
        if is_receipt:
            extract_prompt = read_text(p_extract)
            best_obj = None
            best_score = (-1, -1.0)  # (filled_fields, confidence)
            max_retry = int(stages.get("extract", {}).get("retry", 0))
            threshold = float(stages.get("extract", {}).get("threshold", 0.5))
            for attempt in range(1 + max_retry):
                raw, d_extract = run_stage(args.kind, args.api, stages.get("extract", {}).get("model", args.model), image_b64, extract_prompt)
                d_extract_total += d_extract
                extract_attempts += 1
                if w_write_inter:
                    write_json(inter / "extract" / f"{image_id}.req.json", {"prompt": extract_prompt, "model": stages.get("extract", {}).get("model", args.model), "attempt": attempt+1})
                    write_json(inter / "extract" / f"{image_id}.resp.json", {"raw": raw, "latency_sec": d_extract, "attempt": attempt+1})
                try:
                    obj = extract_first_json(raw)
                except Exception as e:
                    failures.append(f"extract_parse:{image_id}:{e}")
                    obj = {}
                # score present fields
                present = sum(1 for k in ("date","merchant_name","合計") if obj.get(k) is not None)
                conf = 0.0
                try:
                    conf = float(obj.get("confidence", 0.0) or 0.0)
                except Exception:
                    conf = 0.0
                if (present, conf) > best_score:
                    best_score = (present, conf)
                    best_obj = obj
                # early stop if model-reported confidence meets threshold and has key fields
                if conf >= threshold and present >= 2:
                    break
            if isinstance(best_obj, dict):
                extracted.update(best_obj)
        latencies.append(d_extract_total)

        # Stage 4 derive & validate
        # 補完: 合計/税込/税抜き/税率
        if extracted.get("合計") is None and extracted.get("total_amount") is not None:
            extracted["合計"] = extracted.get("total_amount")
        if extracted.get("税込") is None and extracted.get("合計") is not None:
            extracted["税込"] = extracted.get("合計")
        if extracted.get("税抜き") is None and extracted.get("税込") is not None and extracted.get("tax_amount") is not None:
            try:
                extracted["税抜き"] = float(extracted.get("税込")) - float(extracted.get("tax_amount"))
            except Exception:
                pass
        if extracted.get("tax_amount") is None and extracted.get("税込") is not None and extracted.get("税抜き") is not None:
            try:
                extracted["tax_amount"] = float(extracted.get("税込")) - float(extracted.get("税抜き"))
            except Exception:
                pass
        if extracted.get("税率") is None:
            try:
                if extracted.get("税抜き") not in (None, 0) and extracted.get("tax_amount") is not None:
                    extracted["税率"] = max(0.0, min(1.0, float(extracted.get("tax_amount")) / float(extracted.get("税抜き"))))
            except Exception:
                pass

        ok, reasons = validate_record({"date": extracted.get("date"), "merchant_name": extracted.get("merchant_name"), "total_amount": extracted.get("合計"), "tax_amount": extracted.get("tax_amount"), "currency": extracted.get("currency")}, validation.get("rules", {}))
        overall, cfields = compute_confidence({"date": extracted.get("date"), "merchant_name": extracted.get("merchant_name"), "total_amount": extracted.get("合計"), "tax_amount": extracted.get("tax_amount")}, review_thresh_fields, (0.4, 0.3, 0.3))
        needs_review = (overall < review_thresh_overall) or any((k in ("date","merchant_name","total_amount") and v < review_thresh_fields) for k, v in cfields.items()) or (not ok)
        review_reasons = list(reasons)
        for k, v in cfields.items():
            if k in ("date","merchant_name","total_amount") and v < review_thresh_fields:
                review_reasons.append(f"low_confidence:{k}")
        write_json(inter / "validate" / f"{image_id}.report.json", {"ok": ok, "reasons": review_reasons, "confidence_fields": cfields, "confidence_overall": overall})

        # Stage 5 refine (if enabled and needed)
        refined: Dict[str, Any] = {}
        refine_attempts = 0
        if bool(stages.get("refine", {}).get("enabled", True)) and needs_review:
            targets = [f for f in stages.get("refine", {}).get("target_fields", []) if (extracted.get(f) is None or cfields.get("total_amount" if f=="合計" else f, 0.0) < review_thresh_fields)]
            if targets:
                refine_prompt = read_text(p_refine)
                max_attempts = int(stages.get("refine", {}).get("max_attempts", 1))
                for i in range(max_attempts):
                    prompt_refine = refine_prompt + "\n\n" + json.dumps({"targets": targets, "current": extracted, "hints": detect_obj}, ensure_ascii=False)
                    raw, d_refine = run_stage(args.kind, args.api, stages.get("refine", {}).get("model", args.model), image_b64, prompt_refine)
                    refine_attempts += 1
                    if w_write_inter:
                        write_json(inter / "refine" / f"{image_id}.req.json", {"prompt": refine_prompt, "targets": targets, "attempt": i+1})
                        write_json(inter / "refine" / f"{image_id}.resp.json", {"raw": raw, "latency_sec": d_refine, "attempt": i+1})
                    try:
                        upd = extract_first_json(raw)
                    except Exception:
                        upd = {}
                    if isinstance(upd, dict):
                        # merge incremental improvements
                        refined.update({k: v for k, v in upd.items() if k in targets and v is not None})
                    # stop if targets satisfied
                    if all((extracted.get(t) is not None) or (t in refined and refined.get(t) is not None) for t in targets):
                        break

        # Stage 6 merge & write
        final_obj = dict(extracted)
        final_obj.update({k: v for k, v in refined.items() if k in ("date","merchant_name","税抜き","税込","税率","合計","total_amount","tax_amount","currency") and v is not None})
        # recompute confidence and apply retry penalties（合計ベース）
        overall, cfields = compute_confidence({"date": final_obj.get("date"), "merchant_name": final_obj.get("merchant_name"), "total_amount": final_obj.get("合計"), "tax_amount": final_obj.get("tax_amount")}, review_thresh_fields, (0.4, 0.3, 0.3))
        # Slight penalty for retries: extract (0.03 each beyond first), refine (0.02 each)
        penalty = max(0.0, 0.03 * max(0, extract_attempts - 1) + 0.02 * max(0, refine_attempts - 0))
        overall = max(0.0, min(1.0, overall - penalty))
        ok, reasons = validate_record({"date": final_obj.get("date"), "merchant_name": final_obj.get("merchant_name"), "total_amount": final_obj.get("合計"), "tax_amount": final_obj.get("tax_amount"), "currency": final_obj.get("currency")}, validation.get("rules", {}))
        needs_review = (overall < review_thresh_overall) or any((k in ("date","merchant_name","total_amount") and v < review_thresh_fields) for k, v in cfields.items()) or (not ok)
        review_reasons = [] if ok else reasons
        for k, v in cfields.items():
            if k in ("date","merchant_name","total_amount") and v < review_thresh_fields:
                review_reasons.append(f"low_confidence:{k}")

        write_json(inter / "merged" / f"{image_id}.final.json", final_obj)

        nd_row = {
            "id": image_id,
            "date": final_obj.get("date"),
            "merchant_name": final_obj.get("merchant_name"),
            "税抜き": final_obj.get("税抜き"),
            "税込": final_obj.get("税込"),
            "税率": final_obj.get("税率"),
            "合計": final_obj.get("合計"),
            "tax_amount": final_obj.get("tax_amount"),
            "currency": final_obj.get("currency") or "JPY",
            "confidence_fields": {k: float(v) for k, v in cfields.items()},
            "confidence_overall": float(overall),
            "needs_review": bool(needs_review),
            "review_reasons": review_reasons,
            "provenance": {"engine": "qwen2-vl", "model": stages.get("extract", {}).get("model", args.model), "prompt_ids": ["gate/Instruct.md","detect/Instruct.md","extract/Instruct.md","refine/Instruct.md"], "stages": ["gate","detect","extract","validate","refine"], "image_sha256": image_id},
            "attempts": {"extract": extract_attempts or 1, "refine": refine_attempts},
            "source_path": str(src),
        }
        ndjson_rows.append(nd_row)
        if needs_review:
            review_rows.append(nd_row)
        # CSV row
        receipts_rows.append({
            "id": image_id,
            "date": final_obj.get("date"),
            "merchant_name": final_obj.get("merchant_name"),
            "税抜き": final_obj.get("税抜き"),
            "税込": final_obj.get("税込"),
            "税率": final_obj.get("税率"),
            "合計": final_obj.get("合計"),
            "tax_amount": final_obj.get("tax_amount"),
            "currency": final_obj.get("currency") or "JPY",
            "confidence_overall": float(overall),
            "needs_review": bool(needs_review),
            "review_reasons": ",".join(review_reasons),
            "source_path": str(src),
        })

        with open(log_path, "a", encoding="utf-8") as lf:
            lf.write(json.dumps({"image_id": image_id, "latency_gate_sec": d_gate, "latency_extract_sec": d_extract}, ensure_ascii=False) + "\n")

    # Write outputs
    csv_cols = output_cfg.get("csv_columns") or ["id","date","merchant_name","税抜き","税込","税率","合計","currency","confidence_overall","needs_review","review_reasons","source_path"]
    with open(out_eval / "receipts.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=csv_cols)
        w.writeheader()
        for r in receipts_rows:
            w.writerow({k: r.get(k) for k in csv_cols})
    with open(out_eval / "receipts.ndjson", "w", encoding="utf-8") as f:
        for r in ndjson_rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    with open(out_eval / "review_queue.ndjson", "w", encoding="utf-8") as f:
        for r in review_rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    # Summary
    summary = {
        "total_files": len(files),
        "ok": len([r for r in ndjson_rows if not r.get("needs_review")]),
        "needs_review": len(review_rows),
        "failed": len(failures),
        "avg_latency_sec": (sum(latencies)/len(latencies)) if latencies else 0.0,
        "median_conf_overall": statistics.median([r.get("confidence_overall", 0.0) for r in ndjson_rows]) if ndjson_rows else 0.0,
        "top_review_reasons": review_rows[:5],
    }
    (out_eval / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Pipeline done. files={len(files)} ok={summary['ok']} review={summary['needs_review']} failed={summary['failed']} avg_latency={summary['avg_latency_sec']:.3f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
