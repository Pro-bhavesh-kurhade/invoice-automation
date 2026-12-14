# InvoiceDesk Online

**Live Web App:** **https://pro-bhavesh-kurhade.github.io/invoice-automation/**

A zero-setup, browser-only invoice review and Tally export web app. Open the link and start immediately: no Python, no backend server, no API keys, and uploaded invoices never leave your browser.

## Features
- **Instant in-browser extraction:**
  - **PDF.js** reads selectable text from digital PDFs and renders previews.
  - **Tesseract.js** runs OCR in the browser on scanned PDFs and JPG/PNG/WEBP images.
- **Smart GST field parsing:** Auto-fills Party Name, GSTIN, Invoice Number, Invoice Date, Taxable Value, GST/Tax amount (CGST+SGST or IGST), Invoice Total, and suggested Tally ledger.
- **Built-in validation:** Checks 15-character Indian GSTIN format, flags math mismatches (`Taxable + Tax != Total`), and detects duplicate `GSTIN + Invoice Number` pairs.
- **1-click Sample Invoice:** Test the full review, validation, and export flow immediately without uploading a file.
- **Side-by-side review & audit log:** Edit extracted fields next to the invoice preview, set status (`Needs review`, `Approved`, `Rejected`), and keep a local audit trail in `localStorage` / `IndexedDB`.
- **Tally Ledger Master + auto-matching:**
  - **Zero-install browser mode:** Import your Tally Chart of Accounts export (XML or CSV) or load sample ledgers. InvoiceDesk auto-matches **Party Ledgers** (exact GSTIN first, then fuzzy name match), remembers your **Expense / Purchase Ledger** choice per vendor, provides searchable dropdowns of every ledger, and flags unmatched parties as **New ledger** (with optional auto-create `<LEDGER>` master in the exported Tally XML).
  - **Optional Live TallyPrime Bridge:** Run [`tally-bridge/start_bridge.bat`](./tally-bridge/README.md) locally on Windows if you want live `GET /ledgers` sync and direct `POST /push` into TallyPrime (`localhost:9000`).
- **Dual export:**
  - **Tally-ready XML** (`Tally_Vouchers_Import.xml`) with Purchase/Sales vouchers and CGST/SGST/IGST entries.
  - **Excel-ready CSV** (`InvoiceDesk_Export.csv`) with UTF-8 BOM.

## Privacy & Accounting Safety
- All files and extracted records stay strictly in your own browser (`IndexedDB` and `localStorage`). Nothing is sent to any external server.
- Always test exported Tally XML files on a **separate test company** before posting to live books.

## License
Released under the [MIT License](./LICENSE).
