(function () {
  var MODELS = {
    fast: {
      id: 'HuggingFaceTB/SmolLM2-360M-Instruct',
      label: 'Fast (SmolLM2-360M, ~220 MB)',
      dtype: 'q4'
    },
    accurate: {
      id: 'onnx-community/Qwen2.5-0.5B-Instruct',
      label: 'Accurate (Qwen2.5-0.5B, ~350 MB)',
      dtype: 'q4'
    }
  };

  var transformersMod = null;
  var pipelines = {};

  async function loadTransformers() {
    if (transformersMod) return transformersMod;
    transformersMod = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
    if (transformersMod.env) {
      transformersMod.env.allowLocalModels = false;
      transformersMod.env.useBrowserCache = true;
    }
    return transformersMod;
  }

  async function getGenerator(modelKey, onProgress) {
    var cfg = MODELS[modelKey] || MODELS.accurate;
    if (pipelines[cfg.id]) return pipelines[cfg.id];

    onProgress && onProgress(5, 'Loading Transformers.js runtime...');
    var mod = await loadTransformers();

    var gen = await mod.pipeline('text-generation', cfg.id, {
      dtype: cfg.dtype,
      progress_callback: function (p) {
        if (!p) return;
        if (p.status === 'progress' && typeof p.progress === 'number') {
          var pct = Math.max(8, Math.min(92, Math.round(p.progress)));
          var fileLabel = p.file ? ' (' + p.file.split('/').pop() + ')' : '';
          onProgress && onProgress(pct, 'Downloading ' + cfg.label + ': ' + Math.round(p.progress) + '%' + fileLabel);
        } else if (p.status === 'ready') {
          onProgress && onProgress(95, 'Model ready in browser cache.');
        }
      }
    });

    pipelines[cfg.id] = gen;
    return gen;
  }

  function extractJsonBlock(rawText) {
    if (!rawText) return null;
    var match = rawText.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch (e) {
      return null;
    }
  }

  async function extractFieldsWithLocalAi(rawInvoiceText, modelKey, onProgress) {
    var cleanText = String(rawInvoiceText || '').trim().slice(0, 3500);
    if (!cleanText) {
      throw new Error('No extracted text available for this invoice yet.');
    }

    var generator = await getGenerator(modelKey, onProgress);
    onProgress && onProgress(96, 'Reading invoice fields with Local AI...');

    var messages = [
      {
        role: 'system',
        content: 'Extract Indian GST invoice fields from text and return ONLY valid JSON with keys: party_name (seller), gstin (seller 15-char GSTIN), invoice_number, invoice_date (YYYY-MM-DD), taxable_value (number), tax_amount (total GST number, sum of CGST+SGST or IGST), invoice_total (number), tax_mode ("CGST+SGST" or "IGST"). Use empty string "" if unknown.'
      },
      {
        role: 'user',
        content: 'Invoice text:\n' + cleanText + '\n\nReturn ONLY the JSON object.'
      }
    ];

    var out = await generator(messages, {
      max_new_tokens: 220,
      do_sample: false,
      return_full_text: false
    });

    var generated = '';
    if (Array.isArray(out) && out[0]) {
      var gt = out[0].generated_text;
      if (Array.isArray(gt)) {
        var last = gt[gt.length - 1];
        generated = last && last.content ? last.content : '';
      } else {
        generated = String(gt || '');
      }
    }

    var parsed = extractJsonBlock(generated);
    if (!parsed) {
      throw new Error('Local AI returned non-JSON output. Try the Accurate model or edit manually.');
    }

    var clean = {};
    ['party_name', 'gstin', 'invoice_number', 'invoice_date', 'taxable_value', 'tax_amount', 'invoice_total', 'tax_mode'].forEach(function (k) {
      var v = parsed[k];
      if (v === null || v === undefined) return;
      var s = String(v).trim();
      if (!s) return;
      if (k === 'gstin') {
        s = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
        // Position 14 (index 13) of every Indian GSTIN is always 'Z'; fix common OCR/AI misread '2' -> 'Z'
        if (s.length === 15 && s[13] === '2') {
          s = s.slice(0, 13) + 'Z' + s[14];
        }
        // Reject invalid GSTIN so AI never overwrites a valid extracted GSTIN
        if (window.InvoiceExtractor && !window.InvoiceExtractor.isValidGstinFormat(s)) return;
      }
      if (k === 'invoice_date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
          var p = s.split(/[\/\-\.]/);
          if (p.length === 3) {
            var day = p[0].padStart(2, '0');
            var mon = p[1].padStart(2, '0');
            var yr = p[2].length === 2 ? '20' + p[2] : p[2];
            if (yr.length === 4 && parseInt(mon, 10) >= 1 && parseInt(mon, 10) <= 12) {
              s = yr + '-' + mon + '-' + day;
            } else {
              return;
            }
          } else {
            return;
          }
        }
      }
      if (k === 'taxable_value' || k === 'tax_amount' || k === 'invoice_total') {
        var num = parseFloat(s.replace(/[,₹\s]/g, '').replace(/Rs\.?/gi, ''));
        if (isNaN(num) || num < 0) return;
        s = num.toFixed(2);
      }
      if (k === 'tax_mode' && s !== 'IGST' && s !== 'CGST+SGST') return;
      clean[k] = s;
    });

    return clean;
  }

  function sanitizeFields(parsed) {
    var clean = {};
    if (!parsed || typeof parsed !== 'object') return clean;
    ['party_name', 'gstin', 'invoice_number', 'invoice_date', 'taxable_value', 'tax_amount', 'invoice_total', 'tax_mode'].forEach(function (k) {
      var v = parsed[k];
      if (v === null || v === undefined) return;
      var s = String(v).trim();
      if (!s) return;
      if (k === 'gstin') {
        s = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (s.length === 15 && s[13] === '2') s = s.slice(0, 13) + 'Z' + s[14];
        if (window.InvoiceExtractor && !window.InvoiceExtractor.isValidGstinFormat(s)) return;
      }
      if (k === 'invoice_date' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        var p = s.split(/[\/\-\.]/);
        if (p.length === 3) {
          var day = p[0].padStart(2, '0');
          var mon = p[1].padStart(2, '0');
          var yr = p[2].length === 2 ? '20' + p[2] : p[2];
          if (yr.length === 4 && parseInt(mon, 10) >= 1 && parseInt(mon, 10) <= 12) s = yr + '-' + mon + '-' + day;
          else return;
        } else return;
      }
      if (k === 'taxable_value' || k === 'tax_amount' || k === 'invoice_total') {
        var num = parseFloat(s.replace(/[,₹\s]/g, '').replace(/Rs\.?/gi, ''));
        if (isNaN(num) || num < 0) return;
        s = num.toFixed(2);
      }
      if (k === 'tax_mode' && s !== 'IGST' && s !== 'CGST+SGST') return;
      clean[k] = s;
    });
    return clean;
  }

  async function extractFieldsViaBridgeVlm(imageDataUrl, onProgress) {
    if (!imageDataUrl) throw new Error('No preview image available for Bridge VLM.');
    onProgress && onProgress(25, 'Sending invoice image to local Bridge VLM (127.0.0.1:9001)...');
    var res = await fetch('http://127.0.0.1:9001/ocr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: imageDataUrl, engine: 'auto' })
    });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok || !body.ok) {
      throw new Error(body.error || 'Bridge not running on 127.0.0.1:9001. Run tally-bridge/start_bridge.bat first.');
    }
    onProgress && onProgress(95, 'Done via ' + (body.engine || 'Local VLM'));
    return { engine: body.engine || 'Local VLM', fields: sanitizeFields(body.fields) };
  }

  window.LocalAiExtractor = {
    MODELS: MODELS,
    sanitizeFields: sanitizeFields,
    extractFieldsWithLocalAi: extractFieldsWithLocalAi,
    extractFieldsViaBridgeVlm: extractFieldsViaBridgeVlm
  };
})();
