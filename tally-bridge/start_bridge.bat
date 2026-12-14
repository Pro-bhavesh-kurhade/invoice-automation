@echo off
title InvoiceDesk Tally Bridge
cd /d "%~dp0"
echo Starting InvoiceDesk Tally Bridge on http://127.0.0.1:9001 ...
echo Make sure TallyPrime is open with HTTP server enabled on port 9000.
echo.
python tally_bridge.py
pause
