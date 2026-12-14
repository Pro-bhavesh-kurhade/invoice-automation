# InvoiceDesk Online

**Live Web App:** **https://pro-bhavesh-kurhade.github.io/invoice-automation/**

InvoiceDesk Online is a free, browser-only web app that turns PDF and image invoices into reviewed, **Tally-ready XML vouchers** and **Excel CSV summaries**.

Open the link and start immediately. No installation, no Python setup, no backend server, no API key, and your client invoices never leave your computer.

---

## Try It in 10 Seconds
1. Open **[InvoiceDesk Online](https://pro-bhavesh-kurhade.github.io/invoice-automation/)**.
2. Click **Try Sample Invoice** (loads a realistic synthetic Indian GST invoice).
3. Click **Load Sample Ledgers** (loads sample Tally ledgers and auto-matches the party by GSTIN).
4. Click **Approve & Save**, then click **Export Tally XML** or **Export Excel CSV**.

---

## What It Does
- **Reads PDFs & Photos in the Browser:**
  - **Digital PDFs:** Extracts selectable text and renders a sharp preview using **PDF.js**.
  - **Scanned PDFs & Images (JPG, PNG, WEBP):** Runs on-device OCR using **Tesseract.js** with a live progress bar.
- **Optional Local AI Assist (100% Offline):**
  - Inside the review panel, choose **Fast (`SmolLM2-360M`, ~220 MB)** or **Accurate (`Qwen2.5-0.5B`, ~350 MB)** and click **Run Local AI**.
  - Powered by **Transformers.js v3**: downloads once into your browser cache, requires no API key, and sends zero data to any server.
- **Auto-Fills Key GST Fields:** Party Name, 15-character GSTIN, Invoice Number, Invoice Date, Taxable Value, GST split (`CGST+SGST` or `IGST`), Invoice Total, and suggested Tally ledger.
- **Smart Validation:**
  - Checks Indian GSTIN format (15 characters).
  - Flags math mismatches (`Taxable Value + GST != Invoice Total`).
  - Warns about possible duplicate invoices (`GSTIN + Invoice Number`).
- **Side-by-Side Review & Audit Log:** Verify and edit extracted fields next to the invoice preview, set status (`Needs review`, `Approved`, `Rejected`), and keep a local timestamped audit log.
- **Dual Exports:**
  - **Tally-ready XML (`Tally_Vouchers_Import.xml`):** Generates Purchase/Sales vouchers with CGST/SGST/IGST entries (and optional `<LEDGER ACTION="Create">` masters for new parties).
  - **Excel-ready CSV (`InvoiceDesk_Export.csv`):** UTF-8 CSV ready to open directly in Microsoft Excel or Google Sheets.

---

## Two Ways to Connect Tally Ledgers

### Mode 1: Zero-Install Browser Mode (Recommended)
1. In **TallyPrime**, export your ledgers once (**Chart of Accounts > Ledgers > Export** as XML or CSV).
2. In **InvoiceDesk Online**, click **Import Ledgers (XML/CSV)**.
3. Upload up to 10+ invoices:
   - **Party Ledger** auto-matches by **exact GSTIN first**, then by **fuzzy party name**.
   - **Expense / Purchase Ledger** remembers your choice per vendor automatically for future uploads.
   - If no match is found, it shows a **New ledger** badge so you can either pick an existing ledger from the **searchable dropdown** or check **Create this party ledger in Tally XML if missing**.
4. Approve your invoices and click **Export Tally XML** to import all vouchers into Tally in one step.

### Mode 2: Optional Live TallyPrime Bridge (Windows Only)
If you want live two-way sync directly with TallyPrime on `http://localhost:9000`:
1. Open **TallyPrime** with your company loaded and ensure its HTTP server is enabled on port `9000` (`F1: Help > Settings > Connectivity > Client/Server configuration`).
2. Double-click [`tally-bridge/start_bridge.bat`](./tally-bridge/start_bridge.bat) (uses built-in Python 3, zero `pip install`).
3. Click **Connect Live Bridge** in InvoiceDesk Online to pull live ledgers and enable the **Push to Live Tally** button.

*(Why is the bridge needed? Browsers block HTTPS websites like GitHub Pages from calling plain HTTP `localhost:9000` directly due to CORS and Mixed Content rules.)*

---

## Project Structure

```text
invoice-automation/
├── index.html                    # Main web app UI
├── assets/
│   ├── styles.css                # Light/dark theme & responsive layout
│   ├── extractor.js              # PDF.js, Tesseract.js OCR, GST parser & sample generator
│   ├── tally.js                  # Tally XML/CSV ledger parser, auto-matcher & bridge client
│   ├── exporters.js              # Tally XML & Excel CSV generators
│   └── app.js                    # Queue state, IndexedDB/localStorage & review workflow
├── tally-bridge/                 # Optional zero-dependency local TallyPrime bridge
│   ├── tally_bridge.py
│   ├── start_bridge.bat
│   └── README.md
├── LICENSE                       # MIT License
└── README.md
```

---

## Privacy & Accounting Safety
- **100% client-side:** Invoice files are stored locally in your browser's `IndexedDB`, and extracted records/ledger memory stay in `localStorage`. Nothing is sent to any external server.
- **Always verify before posting:** OCR can misread blurry scans or handwritten invoices. Review every field and **always test imported Tally XML files on a separate test company** before importing into live books.

---

## License
Released under the [MIT License](./LICENSE).
