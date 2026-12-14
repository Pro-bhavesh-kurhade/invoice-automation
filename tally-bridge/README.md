# Optional Live TallyPrime Bridge

Only needed if you want **live two-way sync** between InvoiceDesk Online and TallyPrime running on your Windows PC. Without this bridge, InvoiceDesk Online still works 100% in the browser using **Import Ledgers (XML/CSV)** and **Export Tally XML**.

## Why is this needed?
Browsers block HTTPS websites (like GitHub Pages) from reading plain HTTP `http://localhost:9000` (TallyPrime) due to CORS and Mixed Content rules. This tiny 0-dependency Python script runs locally on `http://127.0.0.1:9001`, adds CORS headers, and forwards:
- `GET /ledgers` -> fetches live ledger masters from TallyPrime
- `POST /push` -> pushes approved Tally XML vouchers straight into TallyPrime

## How to run
1. Open **TallyPrime** with your company loaded (make sure Tally's ODBC/HTTP server is enabled on port `9000` under `F1: Help > Settings > Connectivity > Client/Server configuration`).
2. Double-click `start_bridge.bat` (or run `python tally_bridge.py`). Requires Python 3, zero `pip install`.
3. In **InvoiceDesk Online**, click **Connect Live Bridge**.

Keep the terminal window open while syncing. Always test pushing vouchers on a **test company** first.
