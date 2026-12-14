(function () {
  var PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  var PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var TESS_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

  var loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }

  async function ensurePdfJs() {
    await loadScript(PDFJS_CDN);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    return window.pdfjsLib;
  }

  async function ensureTesseract() {
    await loadScript(TESS_CDN);
    return window.Tesseract;
  }

  var ocrWorkerPromise = null;

  async function getOcrWorker(onStatus) {
    if (ocrWorkerPromise) return ocrWorkerPromise;
    ocrWorkerPromise = (async function () {
      onStatus && onStatus(18, 'Initializing OCR engine (first time only)...');
      var Tesseract = await ensureTesseract();
      if (Tesseract.createWorker) {
        return await Tesseract.createWorker('eng');
      }
      return null;
    })();
    return ocrWorkerPromise;
  }

  // Reconstruct clean visual rows from PDF.js text items using (x, y) coordinates
  function reconstructPdfRows(items) {
    if (!Array.isArray(items) || items.length === 0) return '';
    var bucketMap = {};
    var rows = [];

    items.forEach(function (it) {
      var str = (it.str || '').trim();
      if (!str || !Array.isArray(it.transform) || it.transform.length < 6) return;
      var x = it.transform[4];
      var y = it.transform[5];
      // Bucket items within ~3.5px vertically into the same line
      var yKey = Math.round(y / 3.5) * 3.5;
      if (!bucketMap[yKey]) {
        bucketMap[yKey] = [];
        rows.push(yKey);
      }
      bucketMap[yKey].push({ x: x, str: str });
    });

    // Sort top-to-bottom (higher PDF y = higher on page)
    rows.sort(function (a, b) { return b - a; });
    return rows.map(function (yk) {
      var cells = bucketMap[yk].sort(function (a, b) { return a.x - b.x; });
      return cells.map(function (c) { return c.str; }).join(' ');
    }).join('\n');
  }

  // Parse Indian English amount in words ("One Lakh Sixteen Thousand Four Hundred Three Rupees Only")
  function parseIndianWordsAmount(text) {
    if (!text) return null;
    var m = text.match(/(?:amount\s*(?:chargeable\s*)?(?:\(in\s*words\))?|in\s*words|rupees)\s*[:\-]?\s*([A-Za-z\s\-]+?)(?:\bonly\b|\n|$)/i);
    if (!m || !m[1]) return null;
    var words = m[1].toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
    var small = {
      zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
      ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
      seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
      sixty: 60, seventy: 70, eighty: 80, ninety: 90
    };
    var scales = { hundred: 100, thousand: 1000, lakh: 100000, lac: 100000, lakhs: 100000, lacs: 100000, crore: 10000000, crores: 10000000 };
    var total = 0;
    var current = 0;
    var matched = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (w === 'and' || w === 'rupees' || w === 'rupee' || w === 'inr' || w === 'rs' || w === 'paise' || w === 'paisa') {
        if (w === 'paise' || w === 'paisa') break;
        continue;
      }
      if (small[w] !== undefined) {
        current += small[w];
        matched++;
      } else if (w === 'hundred') {
        current = (current || 1) * 100;
        matched++;
      } else if (scales[w] !== undefined) {
        total += (current || 1) * scales[w];
        current = 0;
        matched++;
      }
    }
    var result = total + current;
    return matched >= 2 && result > 0 ? result : null;
  }

  // Extract text + lightweight JPEG preview dataURL from a PDF file using PDF.js (x,y row order)
  async function extractFromPdf(file, onProgress) {
    onProgress && onProgress(10, 'Loading PDF reader...');
    var pdfjs = await ensurePdfJs();
    var buf = await file.arrayBuffer();
    var pdf = await pdfjs.getDocument({ data: buf }).promise;

    var fullText = '';
    var previewDataUrl = '';
    var usedOcr = false;

    for (var i = 1; i <= Math.min(pdf.numPages, 3); i++) {
      onProgress && onProgress(20 + i * 12, 'Reading PDF page ' + i + ' of ' + pdf.numPages + '...');
      var page = await pdf.getPage(i);
      var tc = await page.getTextContent();
      fullText += reconstructPdfRows(tc.items) + '\n';

      if (i === 1) {
        var viewport = page.getViewport({ scale: 1.4 });
        var canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise;
        previewDataUrl = canvas.toDataURL('image/jpeg', 0.82);
      }
    }

    // If scanned PDF has very little selectable text, fall back to OCR on page 1
    if (fullText.trim().length < 40 && previewDataUrl) {
      usedOcr = true;
      onProgress && onProgress(55, 'Scanned PDF detected, running OCR...');
      fullText = await runOcrOnSource(previewDataUrl, onProgress);
    }

    return {
      text: fullText,
      previewDataUrl: previewDataUrl,
      source: usedOcr ? 'Scanned PDF (OCR)' : (fullText.trim().length >= 40 ? 'Digital PDF (x,y layout)' : 'Manual')
    };
  }

  async function runOcrOnSource(src, onProgress) {
    var worker = await getOcrWorker(onProgress);
    if (worker) {
      onProgress && onProgress(65, 'Reading text from image...');
      var wRes = await worker.recognize(src);
      return (wRes && wRes.data && wRes.data.text) || '';
    }
    var Tesseract = await ensureTesseract();
    var result = await Tesseract.recognize(src, 'eng', {
      logger: function (m) {
        if (m.status === 'recognizing text' && onProgress) {
          onProgress(35 + Math.round((m.progress || 0) * 55), 'Reading text (' + Math.round((m.progress || 0) * 100) + '%)...');
        }
      }
    });
    return (result && result.data && result.data.text) || '';
  }

  async function extractFromImage(file, onProgress) {
    var dataUrl = await new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    onProgress && onProgress(15, 'Preparing image OCR...');
    var text = '';
    try {
      text = await runOcrOnSource(dataUrl, onProgress);
    } catch (e) {
      text = '';
    }
    return { text: text, previewDataUrl: dataUrl, source: text ? 'Image OCR' : 'Manual' };
  }

  function cleanNumber(raw) {
    if (!raw) return '';
    var cleaned = String(raw).replace(/[,₹\s]/g, '').replace(/Rs\.?/gi, '').trim();
    var n = parseFloat(cleaned);
    return isNaN(n) ? '' : n.toFixed(2);
  }

  // Indian GSTIN format: 2 digits + 5 uppercase + 4 digits + 1 uppercase + 1 alphanumeric + Z + 1 alphanumeric
  var GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;

  var GST_STATES = {
    '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
    '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
    '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
    '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
    '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
    '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
    '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
    '35': 'Andaman & Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh'
  };

  var GSTIN_ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  function isValidGstinFormat(val) {
    if (!val) return false;
    return /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(val.trim().toUpperCase());
  }

  // Official Indian GSTIN Mod-36 checksum validation (catches OCR typos like O/0 or S/5)
  function verifyGstinChecksum(val) {
    var g = String(val || '').trim().toUpperCase();
    if (!isValidGstinFormat(g)) return false;
    var sum = 0;
    for (var i = 0; i < 14; i++) {
      var digit = GSTIN_ALPHA.indexOf(g[i]);
      if (digit < 0) return false;
      var factor = (i % 2 === 0) ? 1 : 2;
      var prod = digit * factor;
      sum += Math.floor(prod / 36) + (prod % 36);
    }
    var expected = GSTIN_ALPHA[(36 - (sum % 36)) % 36];
    return g[14] === expected;
  }

  function parseInvoiceText(text) {
    var t = (text || '').replace(/\r/g, '');
    var upper = t.toUpperCase();
    var lines = t.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);

    // Find ALL valid Indian GSTINs and prefer the Seller GSTIN (before "Bill To" / "Buyer")
    var gstins = upper.match(GSTIN_RE) || [];
    var uniqueGstins = [];
    gstins.forEach(function (g) {
      if (uniqueGstins.indexOf(g) === -1) uniqueGstins.push(g);
    });
    var gstin = uniqueGstins[0] || '';
    if (uniqueGstins.length > 1) {
      var billToIdx = upper.search(/\b(BILL\s*TO|BILLED\s*TO|SHIP\s*TO|BUYER|CUSTOMER)\b/);
      if (billToIdx > 0) {
        var headerGstins = upper.slice(0, billToIdx).match(GSTIN_RE) || [];
        if (headerGstins.length > 0) gstin = headerGstins[0];
      }
    }

    // Invoice Number
    var invNo = '';
    var invPatterns = [
      /(?:invoice|inv|bill)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-]{2,22})/i,
      /(?:tax\s+invoice)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-]{2,22})/i
    ];
    for (var i = 0; i < invPatterns.length; i++) {
      var m = t.match(invPatterns[i]);
      if (m && m[1] && !/^(date|tax|no|number)$/i.test(m[1])) {
        invNo = m[1].trim();
        break;
      }
    }

    // Invoice Date
    var invDate = '';
    var datePatterns = [
      /(?:date|dated)\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})/i,
      /(?:date|dated)\s*[:\-]?\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i,
      /\b(\d{4}-\d{2}-\d{2})\b/,
      /\b(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{4})\b/
    ];
    for (var d = 0; d < datePatterns.length; d++) {
      var dm = t.match(datePatterns[d]);
      if (dm && dm[1]) {
        invDate = normalizeDate(dm[1]);
        break;
      }
    }

    // Totals
    function findAmount(regexList) {
      for (var k = 0; k < regexList.length; k++) {
        var am = t.match(regexList[k]);
        if (am && am[1]) {
          var v = cleanNumber(am[1]);
          if (v && parseFloat(v) > 0) return v;
        }
      }
      return '';
    }

    var taxableValue = findAmount([
      /(?:taxable\s*(?:value|amount|amt)|sub\s*total|subtotal)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+\.\d{2})/i,
      /(?:taxable\s*(?:value|amount|amt)|sub\s*total|subtotal)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+)/i
    ]);

    // Extract decimal tax amount after CGST/SGST/IGST, skipping "@ 9%" rate percentages
    function findTaxComponent(label) {
      // Match: CGST [@] [9%] [: - Rs] 8,878.23  (strictly requires .dd decimals so "9%" is never matched)
      var reDec = new RegExp(label + '\\s*(?:@?\\s*\\d{1,2}(?:\\.\\d+)?\\s*%)?[^\\d%\\n]{0,20}(?:rs\\.?|inr|₹)?\\s*([\\d,]+\\.\\d{2})(?!\\s*%)', 'i');
      var mDec = t.match(reDec);
      if (mDec && mDec[1]) {
        var v = cleanNumber(mDec[1]);
        if (v && parseFloat(v) > 0) return parseFloat(v);
      }
      // Fallback: integer amount NOT followed by "%"
      var reInt = new RegExp(label + '\\s*(?:@?\\s*\\d{1,2}(?:\\.\\d+)?\\s*%)\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]{2,})(?!\\s*%)', 'i');
      var mInt = t.match(reInt);
      if (mInt && mInt[1]) {
        var vi = cleanNumber(mInt[1]);
        if (vi && parseFloat(vi) > 0) return parseFloat(vi);
      }
      return 0;
    }

    var cgst = findTaxComponent('cgst');
    var sgst = findTaxComponent('sgst');
    var igst = findTaxComponent('igst');

    var taxAmount = '';
    if (igst > 0) {
      taxAmount = igst.toFixed(2);
    } else if (cgst > 0 || sgst > 0) {
      taxAmount = (cgst + sgst).toFixed(2);
    } else {
      taxAmount = findAmount([
        /(?:total\s*(?:gst|tax)|gst\s*amount)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+\.\d{2})/i
      ]);
    }

    var invoiceTotal = findAmount([
      /(?:grand\s*total|invoice\s*total|total\s*amount|amount\s*payable|net\s*payable)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+\.\d{2})/i,
      /(?:grand\s*total|invoice\s*total|total\s*amount)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+)/i
    ]);

    // If total + taxable known but tax missing, compute
    if (!taxAmount && taxableValue && invoiceTotal) {
      var diff = parseFloat(invoiceTotal) - parseFloat(taxableValue);
      if (diff >= 0) taxAmount = diff.toFixed(2);
    }

    // Party name heuristic: first clean non-generic header line
    var partyName = '';
    var skipRe = /^(tax\s+invoice|invoice|original|duplicate|gstin|date|bill|page|cash\s+memo|amount|sr\.?\s*no)/i;
    for (var l = 0; l < Math.min(lines.length, 6); l++) {
      var line = lines[l];
      if (line.length >= 4 && line.length <= 60 && !skipRe.test(line) && !GSTIN_RE.test(line.toUpperCase())) {
        partyName = line;
        break;
      }
    }

    var docType = /\bsales?\b/i.test(t) && !/\bpurchase\b/i.test(t) ? 'Purchase' : 'Purchase';
    var ledgerName = igst > 0 ? 'Purchase @ Inter-state' : 'Purchase Accounts';

    var wordsAmount = parseIndianWordsAmount(t);

    return {
      doc_type: docType,
      party_name: partyName,
      gstin: gstin,
      all_gstins: uniqueGstins,
      invoice_number: invNo,
      invoice_date: invDate,
      taxable_value: taxableValue,
      tax_amount: taxAmount,
      invoice_total: invoiceTotal,
      words_amount: wordsAmount,
      tax_mode: igst > 0 ? 'IGST' : 'CGST+SGST',
      ledger_name: ledgerName
    };
  }

  function normalizeDate(raw) {
    var s = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var parts = s.split(/[\/\-\.]/);
    if (parts.length === 3) {
      var day = parts[0].padStart(2, '0');
      var mon = parts[1].padStart(2, '0');
      var yr = parts[2].length === 2 ? '20' + parts[2] : parts[2];
      if (parseInt(mon, 10) >= 1 && parseInt(mon, 10) <= 12) {
        return yr + '-' + mon + '-' + day;
      }
    }
    var parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
    return '';
  }

  // O(n) duplicate key map so rendering large queues stays instant
  function buildDuplicateMap(allInvoices) {
    var map = {};
    if (!Array.isArray(allInvoices)) return map;
    allInvoices.forEach(function (inv) {
      if (!inv.gstin || !inv.invoice_number) return;
      var k = inv.gstin.toUpperCase() + '|' + inv.invoice_number.toUpperCase();
      if (!map[k]) map[k] = [];
      map[k].push(inv.id);
    });
    return map;
  }

  function validateInvoice(inv, allInvoices, precomputedDupMap) {
    var issues = [];
    var isOcr = /ocr/i.test(inv.source || '');

    if (!inv.party_name) issues.push({ field: 'party_name', level: 'warn', msg: 'Party name is missing.' });
    else if (isOcr) issues.push({ field: 'party_name', level: 'warn', msg: 'Read via OCR - double-check spelling.' });

    if (!inv.invoice_number) issues.push({ field: 'invoice_number', level: 'warn', msg: 'Invoice number is missing.' });
    else if (isOcr) issues.push({ field: 'invoice_number', level: 'warn', msg: 'Read via OCR - verify digits.' });

    if (!inv.invoice_date) issues.push({ field: 'invoice_date', level: 'warn', msg: 'Invoice date is missing.' });

    if (inv.gstin && !isValidGstinFormat(inv.gstin)) {
      issues.push({ field: 'gstin', level: 'error', msg: 'GSTIN format looks invalid (expected 15-character Indian GSTIN).' });
    } else if (inv.gstin && !verifyGstinChecksum(inv.gstin)) {
      issues.push({ field: 'gstin', level: 'warn', msg: 'GSTIN checksum mismatch (possible OCR typo like O/0 or S/5). Verify against the PDF.' });
    } else if (!inv.gstin) {
      issues.push({ field: 'gstin', level: 'warn', msg: 'GSTIN is blank (required for B2B GST credit).' });
    } else if (isOcr) {
      issues.push({ field: 'gstin', level: 'warn', msg: 'Read via OCR - verify 15-char GSTIN.' });
    }

    // Seller vs Buyer state-code cross-check against GST Split Mode (CGST+SGST vs IGST)
    if (inv.gstin && Array.isArray(inv.all_gstins) && inv.all_gstins.length > 1) {
      var sellerG = inv.gstin.trim().toUpperCase();
      var buyerG = inv.all_gstins.find(function (g) { return g.toUpperCase() !== sellerG; });
      if (buyerG && isValidGstinFormat(sellerG) && isValidGstinFormat(buyerG)) {
        var sCode = sellerG.slice(0, 2);
        var bCode = buyerG.slice(0, 2);
        var sName = GST_STATES[sCode] || ('State ' + sCode);
        var bName = GST_STATES[bCode] || ('State ' + bCode);
        var mode = inv.tax_mode || 'CGST+SGST';
        if (sCode !== bCode && mode === 'CGST+SGST') {
          issues.push({
            field: 'tax_mode',
            level: 'error',
            msg: 'Inter-state (' + sName + ' ' + sCode + ' -> ' + bName + ' ' + bCode + '): usually IGST, not CGST + SGST.'
          });
        } else if (sCode === bCode && mode === 'IGST') {
          issues.push({
            field: 'tax_mode',
            level: 'warn',
            msg: 'Intra-state (' + sName + ' ' + sCode + '): usually CGST + SGST, not IGST.'
          });
        }
      }
    }

    var taxable = parseFloat(inv.taxable_value || 0);
    var tax = parseFloat(inv.tax_amount || 0);
    var total = parseFloat(inv.invoice_total || 0);

    if (!inv.taxable_value || taxable <= 0) {
      issues.push({ field: 'taxable_value', level: 'warn', msg: 'Taxable value is missing.' });
    }
    if (!inv.tax_amount && tax === 0) {
      issues.push({ field: 'tax_amount', level: 'warn', msg: 'GST / tax amount is blank (verify if exempt).' });
    }

    if (total > 0 && (taxable > 0 || tax > 0)) {
      var expected = taxable + tax;
      if (Math.abs(expected - total) > 1.0) {
        var mathMsg = 'Math mismatch: Taxable (' + taxable.toFixed(2) + ') + Tax (' + tax.toFixed(2) + ') = ' + expected.toFixed(2) + ', Total is ' + total.toFixed(2) + '.';
        issues.push({ field: 'invoice_total', level: 'error', msg: mathMsg });
        issues.push({ field: 'tax_amount', level: 'error', msg: 'Check GST amount (does not add up to Total).' });
      }
    } else if (!total) {
      issues.push({ field: 'invoice_total', level: 'warn', msg: 'Invoice total is missing.' });
    }

    if (inv.words_amount && total > 0 && Math.abs(inv.words_amount - total) > 1.0) {
      issues.push({
        field: 'invoice_total',
        level: 'error',
        msg: 'Amount-in-words (' + inv.words_amount.toFixed(2) + ') does not match Total (' + total.toFixed(2) + ').'
      });
    }

    if (inv.gstin && inv.invoice_number) {
      var dMap = precomputedDupMap || buildDuplicateMap(allInvoices);
      var key = inv.gstin.toUpperCase() + '|' + inv.invoice_number.toUpperCase();
      var ids = dMap[key] || [];
      var otherId = ids.find(function (id) { return id !== inv.id; });
      if (otherId != null) {
        issues.push({ field: 'invoice_number', level: 'error', msg: 'Possible duplicate of invoice #' + otherId + '.' });
      }
    }

    if (inv.party_match_method === 'not_found') {
      issues.push({ field: 'party_ledger', level: 'warn', msg: 'New party ledger (not found in loaded Tally master).' });
    } else if (inv.party_match_method === 'fuzzy_name') {
      issues.push({ field: 'party_ledger', level: 'warn', msg: 'Matched by similar name - verify before approving.' });
    }

    return issues;
  }

  // Generate a crisp synthetic Indian GST invoice image on canvas for instant 1-click demo
  function generateSampleInvoice() {
    var canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1120;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#0F5C5C';
    ctx.lineWidth = 4;
    ctx.strokeRect(32, 32, 836, 1056);

    ctx.fillStyle = '#0F5C5C';
    ctx.fillRect(32, 32, 836, 128);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px Inter, Arial, sans-serif';
    ctx.fillText('TAX INVOICE', 68, 92);
    ctx.font = '18px Inter, Arial, sans-serif';
    ctx.fillText('Synthetic demo invoice for testing InvoiceDesk Online', 68, 126);

    ctx.fillStyle = '#18181B';
    ctx.font = 'bold 26px Inter, Arial, sans-serif';
    ctx.fillText('Apex Office Supplies Pvt. Ltd.', 68, 224);
    ctx.font = '17px Inter, Arial, sans-serif';
    ctx.fillStyle = '#4A4A52';
    ctx.fillText('Unit 402, Wagle Industrial Estate,', 68, 254);
    ctx.fillText('Thane (W), Maharashtra 400604', 68, 278);
    ctx.fillText('GSTIN: 27AAECA1234F1Z6', 68, 304);

    ctx.fillStyle = '#18181B';
    ctx.font = 'bold 17px Inter, Arial, sans-serif';
    ctx.fillText('Invoice No:', 565, 224);
    ctx.fillText('Invoice Date:', 565, 254);
    ctx.fillText('Place of Supply:', 565, 284);
    ctx.font = '17px Inter, Arial, sans-serif';
    ctx.fillText('AOS/2026-27/0148', 705, 224);
    ctx.fillText('2026-12-10', 705, 254);
    ctx.fillText('Maharashtra (27)', 705, 284);

    ctx.strokeStyle = '#E2E0D8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(68, 330);
    ctx.lineTo(832, 330);
    ctx.stroke();

    // Table header
    ctx.fillStyle = '#F7F6F2';
    ctx.fillRect(68, 360, 764, 48);
    ctx.fillStyle = '#18181B';
    ctx.font = 'bold 17px Inter, Arial, sans-serif';
    ctx.fillText('Description', 88, 390);
    ctx.fillText('HSN', 460, 390);
    ctx.fillText('Qty', 575, 390);
    ctx.fillText('Rate (Rs.)', 635, 390);
    ctx.fillText('Amount', 745, 390);

    var rows = [
      ['A4 Copier Paper (75 GSM, Carton)', '4802', '10', '2,400.00', '24,000.00'],
      ['Laser Printer Toner Cartridge', '8443', '2', '3,500.00', '7,000.00'],
      ['Thermal Filing Folders (Pack of 50)', '4820', '4', '1,000.00', '4,000.00']
    ];
    ctx.font = '17px Inter, Arial, sans-serif';
    rows.forEach(function (r, idx) {
      var y = 450 + idx * 54;
      ctx.fillStyle = '#18181B';
      ctx.fillText(r[0], 88, y);
      ctx.fillStyle = '#4A4A52';
      ctx.fillText(r[1], 460, y);
      ctx.fillText(r[2], 582, y);
      ctx.fillText(r[3], 635, y);
      ctx.fillStyle = '#18181B';
      ctx.fillText(r[4], 735, y);
    });

    ctx.strokeStyle = '#E2E0D8';
    ctx.beginPath();
    ctx.moveTo(68, 630);
    ctx.lineTo(832, 630);
    ctx.stroke();

    // Totals
    var totals = [
      ['Taxable Value', 'Rs. 35,000.00'],
      ['CGST (9%)', 'Rs. 3,150.00'],
      ['SGST (9%)', 'Rs. 3,150.00'],
      ['Total GST (18%)', 'Rs. 6,300.00']
    ];
    ctx.font = '18px Inter, Arial, sans-serif';
    totals.forEach(function (row, idx) {
      var y = 690 + idx * 42;
      ctx.fillStyle = '#4A4A52';
      ctx.fillText(row[0], 520, y);
      ctx.fillStyle = '#18181B';
      ctx.fillText(row[1], 700, y);
    });

    ctx.fillStyle = '#0F5C5C';
    ctx.fillRect(500, 860, 332, 62);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 22px Inter, Arial, sans-serif';
    ctx.fillText('Grand Total', 522, 899);
    ctx.fillText('Rs. 41,300.00', 672, 899);

    ctx.fillStyle = '#5F5F68';
    ctx.font = '15px Inter, Arial, sans-serif';
    ctx.fillText('Suggested Ledger: Printing & Stationery Expenses | This is a sample document for testing only.', 68, 1020);

    return {
      previewDataUrl: canvas.toDataURL('image/png'),
      original_name: 'Sample_GST_Invoice_Apex_0148.png',
      mime_type: 'image/png',
      source: 'Sample invoice',
      fields: {
        doc_type: 'Purchase',
        party_name: 'Apex Office Supplies Pvt. Ltd.',
        gstin: '27AAECA1234F1Z6',
        all_gstins: ['27AAECA1234F1Z6'],
        invoice_number: 'AOS/2026-27/0148',
        invoice_date: '2026-12-10',
        taxable_value: '35000.00',
        tax_amount: '6300.00',
        invoice_total: '41300.00',
        tax_mode: 'CGST+SGST',
        ledger_name: 'Printing & Stationery Expenses'
      }
    };
  }

  window.InvoiceExtractor = {
    extractFromPdf: extractFromPdf,
    extractFromImage: extractFromImage,
    reconstructPdfRows: reconstructPdfRows,
    parseIndianWordsAmount: parseIndianWordsAmount,
    parseInvoiceText: parseInvoiceText,
    buildDuplicateMap: buildDuplicateMap,
    isValidGstinFormat: isValidGstinFormat,
    verifyGstinChecksum: verifyGstinChecksum,
    validateInvoice: validateInvoice,
    generateSampleInvoice: generateSampleInvoice
  };
})();
