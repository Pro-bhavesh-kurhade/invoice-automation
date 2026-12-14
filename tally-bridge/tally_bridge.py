"""
Optional Local TallyPrime CORS Bridge for InvoiceDesk Online.
Zero external dependencies (Python 3 stdlib only).

Runs on http://127.0.0.1:9001 and forwards:
  GET  /health   -> check if bridge is running
  GET  /ledgers  -> fetch live ledger masters from TallyPrime (http://127.0.0.1:9000)
  POST /push     -> send approved Tally XML vouchers directly to TallyPrime
"""

import json
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, HTTPServer

TALLY_URL = "http://127.0.0.1:9000"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 9001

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
            return self._send_json(200, {"ok": True, "tally_url": TALLY_URL})
        if self.path == "/ledgers":
            try:
                xml_resp = send_to_tally(LIST_LEDGERS_XML.encode("utf-8"))
                ledgers = parse_ledgers(xml_resp)
                return self._send_json(200, {"ok": True, "count": len(ledgers), "ledgers": ledgers})
            except Exception as exc:
                return self._send_json(502, {"ok": False, "error": f"Could not reach TallyPrime at {TALLY_URL}: {exc}"})
        return self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        if self.path == "/push":
            length = int(self.headers.get("Content-Length", "0"))
            xml_bytes = self.rfile.read(length)
            try:
                tally_resp = send_to_tally(xml_bytes)
                return self._send_json(200, {"ok": True, "tally_response": tally_resp[:2000]})
            except Exception as exc:
                return self._send_json(502, {"ok": False, "error": f"Push failed: {exc}"})
        return self._send_json(404, {"ok": False, "error": "Not found"})

    def log_message(self, fmt, *args):
        print(f"[Bridge] {fmt % args}")


if __name__ == "__main__":
    print(f"InvoiceDesk Tally Bridge running on http://{BRIDGE_HOST}:{BRIDGE_PORT}")
    print(f"Forwarding to TallyPrime at {TALLY_URL} (keep this window open)")
    server = HTTPServer((BRIDGE_HOST, BRIDGE_PORT), BridgeHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nBridge stopped.")
