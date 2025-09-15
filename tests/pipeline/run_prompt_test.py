from __future__ import annotations

import argparse
import base64
import io
import json
import os
import sys
import time
import hashlib
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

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


def sha12(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:12]


def ensure_dir(p: Path) -> None:
    p.mkdir(parents=True, exist_ok=True)


def image_to_b64(path: Path, max_side: int = 1800, jpeg_quality: int = 90) -> Tuple[str, Dict[str, Any]]:
    meta: Dict[str, Any] = {}
    data = path.read_bytes()
    if not _HAS_PIL:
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
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=jpeg_quality)
        return base64.b64encode(buf.getvalue()).decode("ascii"), meta


def get_json(url: str, timeout: int = 120) -> Dict[str, Any]:
    req = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def post_json(url: str, payload: Dict[str, Any], timeout: int = 120) -> Dict[str, Any]:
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


def call_qwen(image_b64: str, kind: str, api_url: str, model: str, prompt_text: str, timeout: int = 180) -> str:
    if kind == "ollama":
        payload = {"model": model, "prompt": prompt_text, "images": [image_b64], "stream": False}
        resp = post_json(api_url, payload, timeout=timeout)
        if isinstance(resp.get("response"), str):
            return resp["response"]
        if "_raw" in resp:
            return str(resp["_raw"])  # streamed raw
        return json.dumps(resp)
    # openai-compatible
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": "Output JSON only. No extra text."},
            {"role": "user", "content": [
                {"type": "text", "text": prompt_text},
                {"type": "image_url", "image_url": {"url": f"data:application/octet-stream;base64,{image_b64}"}}
            ]},
        ],
    }
    resp = post_json(api_url, payload, timeout=timeout)
    if isinstance(resp.get("choices"), list) and resp["choices"]:
        msg = resp["choices"][0].get("message", {})
        if isinstance(msg.get("content"), str):
            return msg["content"]
    if "_raw" in resp:
        return str(resp["_raw"])  # streamed raw
    return json.dumps(resp)


def extract_first_json(text: str) -> Any:
    # Strip code fences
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


def diff_objects(a: Any, b: Any) -> Dict[str, Any]:
    if isinstance(a, dict) and isinstance(b, dict):
        keys = sorted(set(a.keys()) | set(b.keys()))
        out: Dict[str, Any] = {}
        for k in keys:
            if a.get(k) != b.get(k):
                out[k] = {"a": a.get(k), "b": b.get(k)}
        return out
    return {"a": a, "b": b}


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Single-stage prompt A/B tester")
    parser.add_argument("--stage", required=True, choices=["gate","detect","extract","refine"])
    parser.add_argument("--image", required=True)
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--prompt-b")
    parser.add_argument("--kind", default=os.environ.get("QWEN_KIND", "ollama"))
    parser.add_argument("--api", default=os.environ.get("QWEN_API", "http://localhost:11434/api/generate"))
    parser.add_argument("--model", default=os.environ.get("QWEN_MODEL", "qwen2.5-vl:7b"))
    args = parser.parse_args(argv)

    img_path = Path(args.image).resolve()
    out_dir = Path(args.out).resolve()
    ensure_dir(out_dir)

    image_b64, meta = image_to_b64(img_path)
    model = resolve_ollama_model(args.api, args.model) if args.kind == "ollama" else args.model
    ptext_a = Path(args.prompt).read_text(encoding="utf-8")
    req_a = {"stage": args.stage, "model": model, "kind": args.kind, "prompt": ptext_a, "image_meta": meta}
    t0 = time.time()
    raw_a = call_qwen(image_b64, args.kind, args.api, model, ptext_a)
    dt_a = time.time() - t0
    out_dir.joinpath("response.json").write_text(json.dumps({"raw": raw_a}, ensure_ascii=False, indent=2), encoding="utf-8")
    # Try parse
    parsed_a = None
    try:
        parsed_a = extract_first_json(raw_a)
    except Exception as e:
        parsed_a = {"_parse_error": str(e)}
    out_dir.joinpath("request.json").write_text(json.dumps(req_a, ensure_ascii=False, indent=2), encoding="utf-8")
    out_dir.joinpath("parsed.json").write_text(json.dumps(parsed_a, ensure_ascii=False, indent=2), encoding="utf-8")
    out_dir.joinpath("latency.json").write_text(json.dumps({"latency_sec": dt_a}, ensure_ascii=False, indent=2), encoding="utf-8")

    if args.prompt_b:
        ptext_b = Path(args.prompt_b).read_text(encoding="utf-8")
        req_b = {"stage": args.stage, "model": model, "kind": args.kind, "prompt": ptext_b, "image_meta": meta}
        t1 = time.time()
        raw_b = call_qwen(image_b64, args.kind, args.api, model, ptext_b)
        dt_b = time.time() - t1
        out_dir.joinpath("response_b.json").write_text(json.dumps({"raw": raw_b}, ensure_ascii=False, indent=2), encoding="utf-8")
        out_dir.joinpath("request_b.json").write_text(json.dumps(req_b, ensure_ascii=False, indent=2), encoding="utf-8")
        parsed_b = None
        try:
            parsed_b = extract_first_json(raw_b)
        except Exception as e:
            parsed_b = {"_parse_error": str(e)}
        out_dir.joinpath("parsed_b.json").write_text(json.dumps(parsed_b, ensure_ascii=False, indent=2), encoding="utf-8")
        out_dir.joinpath("latency_b.json").write_text(json.dumps({"latency_sec": dt_b}, ensure_ascii=False, indent=2), encoding="utf-8")
        out_dir.joinpath("diff.json").write_text(json.dumps(diff_objects(parsed_a, parsed_b), ensure_ascii=False, indent=2), encoding="utf-8")

    return 0


if __name__ == "__main__":
    sys.exit(main())

