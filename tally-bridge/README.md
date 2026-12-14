# Optional Local TallyPrime + VLM Bridge

Run this **only** if you want either:
1. **Live TallyPrime sync** (`GET /ledgers` + `POST /push` to `http://127.0.0.1:9000`), OR
2. **High-accuracy local Vision OCR** (`POST /ocr`) powered by **PaddleOCR-VL (0.9B) GGUF**, **GLM-OCR (0.9B) GGUF**, or **Qwen2.5-VL-3B GGUF** on your own Windows laptop (Intel Core i3-1315U friendly!).

## Quick Start (Zero `pip install`)
1. Double-click **`start_bridge.bat`** (runs on `http://127.0.0.1:9001` using built-in Python 3).
2. **Optional — attach a local Vision OCR model** (auto-detected by `/health` & `/ocr`):
   - **Fastest setup (Ollama):**
     ```powershell
     ollama run glm-ocr
     ```
     *(~1.0-2.2 GB RAM, ~10-25 s/page on i3-1315U)*
   - **Best table accuracy (`llama-server.exe`):**
     Start portable `llama-server.exe` on port **`8080`** with **PaddleOCR-VL (0.9B) GGUF** or **GLM-OCR (0.9B) GGUF** (and its `mmproj` file).
3. In **InvoiceDesk**, click **Tally Ledgers > Connect Live Bridge**, or open **Local AI Assist** in any invoice and click **Run Bridge VLM**.

## Endpoints
| Route | Purpose |
|---|---|
| `GET /health` | Reports whether TallyPrime (`9000`), `llama-server` (`8080`), and Ollama (`11434`) are running |
| `GET /ledgers` | Pulls live ledger masters from TallyPrime |
| `POST /push` | Pushes approved Tally XML vouchers directly into TallyPrime |
| `POST /ocr` | Sends `{ image_base64, engine: "auto" | "llama" | "ollama", model }` to the local VLM and returns structured GST JSON |
