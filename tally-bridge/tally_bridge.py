"""
Optional Local TallyPrime + Local VLM OCR Bridge for InvoiceDesk.
Zero external dependencies (Python 3 stdlib only).

Runs on http://127.0.0.1:9001 and provides:
  GET  /health   -> status of TallyPrime (9000), llama-server (8080), and Ollama (11434)
  GET  /ledgers  -> fetch live ledger masters from TallyPrime
  POST /push     -> push approved Tally XML vouchers directly to TallyPrime
  POST /ocr      -> extract Indian GST invoice JSON via local llama-server (PaddleOCR-VL / GLM-OCR / Qwen2.5-VL-3B) or Ollama
"""

import json
import re
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, HTTPServer

TALLY_URL = "http://127.0.0.1:9000"
LLAMA_URL = "http://127.0.0.1:8080"
OLLAMA_URL = "http://127.0.0.1:11434"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 9001

EXTRACT_PROMPT = (
    "Extract Indian GST invoice fields from this image and return ONLY valid JSON with keys: "
    "party_name (seller), gstin (seller 15-char GSTIN), invoice_number, invoice_date (YYYY-MM-DD), "
    "taxable_value (number), tax_amount (total GST sum of CGST+SGST or IGST), invoice_total (number), "
    'tax_mode ("CGST+SGST" or "IGST"). Use "" if unknown.'
)

LIST_LEDGERS_XML = """<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>ListOfLedgers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="ListOfLedgers">
            <TYPE>Ledger</TYPE>
            <FETCH>NAME, PARENT, PARTYGSTIN, LEDSTATENAME</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>
"""


def probe_url(url: str, timeout: float = 1.0) -> bool:
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=timeout):
            return True
    except Exception:
        return False


def send_to_tally(xml_bytes: bytes) -> str:
    req = urllib.request.Request(
        TALLY_URL,
        data=xml_bytes,
        headers={"Content-Type": "text/xml;charset=utf-8"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def parse_ledgers(xml_text: str):
    root = ET.fromstring(xml_text)
    ledgers = []
    seen = set()
    for el in root.iter("LEDGER"):
        name = (el.attrib.get("NAME") or "").strip()
        if not name:
            name_el = el.find("NAME")
            name = (name_el.text or "").strip() if name_el is not None else ""
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        parent_el = el.find("PARENT")
        gstin_el = el.find("PARTYGSTIN")
        state_el = el.find("LEDSTATENAME")
        ledgers.append({
            "name": name,
            "parent": (parent_el.text or "").strip() if parent_el is not None else "",
            "gstin": (gstin_el.text or "").strip().upper() if gstin_el is not None else "",
            "state": (state_el.text or "").strip() if state_el is not None else "",
        })
    return ledgers


def strip_data_url(b64: str):
    if "," in b64 and b64.startswith("data:"):
        header, data = b64.split(",", 1)
        return header, data
    return "data:image/jpeg;base64", b64


def extract_json_obj(text: str):
    m = re.search(r"\{[\s\S]*\}", text or "")
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None


def ocr_via_llama(image_data_url: str, model: str = "default"):
    payload = {
        "model": model,
        "temperature": 0,
        "max_tokens": 500,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": EXTRACT_PROMPT},
                    {"type": "image_url", "image_url": {"url": image_data_url}},
                ],
            }
        ],
    }
    req = urllib.request.Request(
        f"{LLAMA_URL}/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        body = json.loads(resp.read().decode("utf-8", errors="ignore"))
    content = body["choices"][0]["message"]["content"]
    return {"engine": "llama-server", "raw": content, "fields": extract_json_obj(content)}


def ocr_via_ollama(image_b64_raw: str, model: str = "glm-ocr"):
    payload = {
        "model": model,
        "prompt": EXTRACT_PROMPT,
        "images": [image_b64_raw],
        "stream": False,
        "options": {"temperature": 0},
    }
    req = urllib.request.Request(
        f"{OLLAMA_URL}/api/generate",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        body = json.loads(resp.read().decode("utf-8", errors="ignore"))
    content = body.get("response", "")
    return {"engine": f"ollama ({model})", "raw": content, "fields": extract_json_obj(content)}


class BridgeHandler(BaseHTTPRequestHandler):
    def _cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self._cors_headers()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    def do_GET(self):
        if self.path == "/health":
            return self._send_json(200, {
                "ok": True,
                "tally": probe_url(TALLY_URL),
                "llama_server": probe_url(f"{LLAMA_URL}/health"),
                "ollama": probe_url(f"{OLLAMA_URL}/api/tags"),
                "tally_url": TALLY_URL,
                "llama_url": LLAMA_URL,
                "ollama_url": OLLAMA_URL,
            })
        if self.path == "/ledgers":
            try:
                xml_resp = send_to_tally(LIST_LEDGERS_XML.encode("utf-8"))
                ledgers = parse_ledgers(xml_resp)
                return self._send_json(200, {"ok": True, "count": len(ledgers), "ledgers": ledgers})
            except Exception as exc:
                return self._send_json(502, {"ok": False, "error": f"Could not reach TallyPrime at {TALLY_URL}: {exc}"})
        return self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        body_bytes = self.rfile.read(length)

        if self.path == "/push":
            try:
                tally_resp = send_to_tally(body_bytes)
                return self._send_json(200, {"ok": True, "tally_response": tally_resp[:2000]})
            except Exception as exc:
                return self._send_json(502, {"ok": False, "error": f"Push failed: {exc}"})

        if self.path == "/ocr":
            try:
                req = json.loads(body_bytes.decode("utf-8"))
                img = req.get("image_base64", "")
                engine = (req.get("engine") or "auto").lower()
                model = req.get("model") or "glm-ocr"
                if not img:
                    return self._send_json(400, {"ok": False, "error": "Missing image_base64"})

                _, raw_b64 = strip_data_url(img)
                data_url = img if img.startswith("data:") else f"data:image/jpeg;base64,{raw_b64}"

                if engine == "llama" or (engine == "auto" and probe_url(f"{LLAMA_URL}/health")):
                    res = ocr_via_llama(data_url)
                    return self._send_json(200, {"ok": True, **res})
                if engine == "ollama" or (engine == "auto" and probe_url(f"{OLLAMA_URL}/api/tags")):
                    res = ocr_via_ollama(raw_b64, model=model)
                    return self._send_json(200, {"ok": True, **res})

                return self._send_json(503, {
                    "ok": False,
                    "error": "No local VLM detected. Start llama-server (port 8080) with PaddleOCR-VL/GLM-OCR GGUF, or run: ollama run glm-ocr"
                })
            except Exception as exc:
                return self._send_json(502, {"ok": False, "error": f"Local OCR failed: {exc}"})

        return self._send_json(404, {"ok": False, "error": "Not found"})

    def log_message(self, fmt, *args):
        print(f"[Bridge] {fmt % args}")


if __name__ == "__main__":
    print(f"InvoiceDesk Bridge running on http://{BRIDGE_HOST}:{BRIDGE_PORT}")
    print(f"  TallyPrime   : {TALLY_URL}")
    print(f"  llama-server : {LLAMA_URL} (PaddleOCR-VL / GLM-OCR / Qwen2.5-VL GGUF)")
    print(f"  Ollama       : {OLLAMA_URL} (e.g. ollama run glm-ocr)")
    server = HTTPServer((BRIDGE_HOST, BRIDGE_PORT), BridgeHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nBridge stopped.")
