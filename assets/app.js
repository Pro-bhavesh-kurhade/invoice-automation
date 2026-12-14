(function () {
  var STORAGE_KEY = 'invoicedesk_v1_records';
  var DB_NAME = 'invoicedesk_files';
  var STORE_NAME = 'previews';

  var state = {
    invoices: [],
    ledgers: [],
    bridgeConnected: false,
    queueFilter: 'all',
    selectedId: null,
    previewCache: {}
  };

  // IndexedDB for storing preview images privately in browser without hitting localStorage 5MB limit
  function openIdb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function savePreview(id, dataUrl) {
    state.previewCache[id] = dataUrl;
    try {
      var db = await openIdb();
      await new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(dataUrl, String(id));
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });
    } catch (e) {}
  }

  async function loadPreview(id) {
    if (state.previewCache[id]) return state.previewCache[id];
    try {
      var db = await openIdb();
      var res = await new Promise(function (resolve) {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var r = tx.objectStore(STORE_NAME).get(String(id));
        r.onsuccess = function () { resolve(r.result || ''); };
        r.onerror = function () { resolve(''); };
      });
      if (res) state.previewCache[id] = res;
      return res;
    } catch (e) {
      return '';
    }
  }

  async function deletePreview(id) {
    delete state.previewCache[id];
    try {
      var db = await openIdb();
      await new Promise(function (resolve) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(String(id));
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (e) {}
  }

  async function clearPreviews() {
    state.previewCache = {};
    try {
      var db = await openIdb();
      await new Promise(function (resolve) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (e) {}
  }

  function loadRecords() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      state.invoices = raw ? JSON.parse(raw) : [];
    } catch (e) {
      state.invoices = [];
    }
  }

  function saveRecords() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.invoices));
    } catch (e) {}
  }

  function nowIso() {
    return new Date().toISOString().replace('T', ' ').slice(0, 19);
  }

  function nextId() {
    return state.invoices.reduce(function (max, inv) { return Math.max(max, inv.id); }, 0) + 1;
  }

  function fmtInr(num) {
    var n = parseFloat(num || 0);
    if (isNaN(n)) return '0';
    return n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  // DOM refs
  var statTotal = document.getElementById('statTotal');
  var statReview = document.getElementById('statReview');
  var statApproved = document.getElementById('statApproved');
  var statValue = document.getElementById('statValue');
  var tableWrap = document.getElementById('tableWrap');
  var dropzone = document.getElementById('dropzone');
  var fileInput = document.getElementById('fileInput');
  var sampleBtn = document.getElementById('sampleBtn');
  var topSampleBtn = document.getElementById('topSampleBtn');
  var progressWrap = document.getElementById('progressWrap');
  var progressLabel = document.getElementById('progressLabel');
  var progressBar = document.getElementById('progressBar');
  var exportXmlBtn = document.getElementById('exportXmlBtn');
  var exportCsvBtn = document.getElementById('exportCsvBtn');
  var clearAllBtn = document.getElementById('clearAllBtn');
  var workspace = document.getElementById('workspace');
  var workspaceHeading = document.getElementById('workspace-heading');
  var previewBox = document.getElementById('previewBox');
  var previewMeta = document.getElementById('previewMeta');
  var validationAlerts = document.getElementById('validationAlerts');
  var reviewForm = document.getElementById('reviewForm');
  var auditList = document.getElementById('auditList');
  var deleteInvBtn = document.getElementById('deleteInvBtn');
  var closeWorkspaceBtn = document.getElementById('closeWorkspaceBtn');
  var nextBillBtn = document.getElementById('nextBillBtn');
  var filterAllBtn = document.getElementById('filterAllBtn');
  var filterAttentionBtn = document.getElementById('filterAttentionBtn');
  var approveBtn = document.getElementById('approveBtn');
  var themeBtn = document.getElementById('themeBtn');
  var toastEl = document.getElementById('toast');
  var toastTimer = null;

  var fDocType = document.getElementById('fDocType');
  var fStatus = document.getElementById('fStatus');
  var fParty = document.getElementById('fParty');
  var fGstin = document.getElementById('fGstin');
  var fInvNo = document.getElementById('fInvNo');
  var fInvDate = document.getElementById('fInvDate');
  var fTaxMode = document.getElementById('fTaxMode');
  var fTaxable = document.getElementById('fTaxable');
  var fTax = document.getElementById('fTax');
  var fTotal = document.getElementById('fTotal');
  var fLedger = document.getElementById('fLedger');
  var fPartyLedger = document.getElementById('fPartyLedger');
  var fCreateParty = document.getElementById('fCreateParty');
  var partyMatchBadge = document.getElementById('partyMatchBadge');
  var allLedgersList = document.getElementById('allLedgersList');
  var tallyStatus = document.getElementById('tallyStatus');
  var ledgerFileInput = document.getElementById('ledgerFileInput');
  var connectBridgeBtn = document.getElementById('connectBridgeBtn');
  var sampleLedgersBtn = document.getElementById('sampleLedgersBtn');
  var clearLedgersBtn = document.getElementById('clearLedgersBtn');
  var pushLiveBtn = document.getElementById('pushLiveBtn');
  var aiModelSelect = document.getElementById('aiModelSelect');
  var topAiModelSelect = document.getElementById('topAiModelSelect');
  var autoRunAiToggle = document.getElementById('autoRunAiToggle');
  var runAiBtn = document.getElementById('runAiBtn');
  var aiProgressWrap = document.getElementById('aiProgressWrap');
  var aiProgressLabel = document.getElementById('aiProgressLabel');
  var aiProgressBar = document.getElementById('aiProgressBar');
  var fNotes = document.getElementById('fNotes');

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2400);
  }

  function setProgress(pct, label) {
    if (pct === null) {
      progressWrap.hidden = true;
      return;
    }
    progressWrap.hidden = false;
    progressBar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    progressLabel.textContent = label || 'Processing...';
  }

  function badgeClass(status) {
    if (status === 'Approved') return 'badge badge-approved';
    if (status === 'Rejected') return 'badge badge-rejected';
    return 'badge badge-review';
  }

  function renderStats() {
    var total = state.invoices.length;
    var approved = state.invoices.filter(function (i) { return i.review_status === 'Approved'; });
    var review = total - approved.length;
    var value = approved.reduce(function (sum, i) { return sum + (parseFloat(i.invoice_total || 0) || 0); }, 0);

    statTotal.textContent = total;
    statReview.textContent = review;
    statApproved.textContent = approved.length;
    statValue.textContent = fmtInr(value);

    var hasAny = total > 0;
    exportXmlBtn.disabled = !hasAny;
    exportCsvBtn.disabled = !hasAny;
    clearAllBtn.disabled = !hasAny;
  }

  function getFilteredInvoices() {
    var list = state.invoices.slice().reverse();
    if (state.queueFilter === 'attention') {
      list = list.filter(function (inv) {
        var iss = window.InvoiceExtractor.validateInvoice(inv, state.invoices);
        return iss.length > 0 || inv.review_status !== 'Approved';
      });
    }
    return list;
  }

  function renderTable() {
    if (state.invoices.length === 0) {
      tableWrap.innerHTML = '<div class="empty-table">No invoices yet. Upload a PDF/image above or click <strong>Try Sample Invoice</strong> to test the full flow.</div>';
      return;
    }

    var rows = getFilteredInvoices();
    if (rows.length === 0) {
      tableWrap.innerHTML = '<div class="empty-table">All caught up! No invoices need attention right now.</div>';
      return;
    }

    var table = document.createElement('table');
    table.innerHTML =
      '<thead><tr>' +
      '<th>#</th><th>Party / File</th><th>GSTIN</th><th>Invoice No.</th><th>Date</th><th>Total (INR)</th><th>Checks</th><th>Status</th><th></th>' +
      '</tr></thead>';
    var tbody = document.createElement('tbody');

    rows.forEach(function (inv) {
      var tr = document.createElement('tr');
      if (inv.id === state.selectedId) tr.className = 'is-selected';

      var issues = window.InvoiceExtractor.validateInvoice(inv, state.invoices);
      var errCount = issues.filter(function (x) { return x.level === 'error'; }).length;
      var warnCount = issues.filter(function (x) { return x.level === 'warn'; }).length;

      var tdId = document.createElement('td');
      tdId.className = 'mono';
      tdId.textContent = inv.id;

      var tdParty = document.createElement('td');
      var strong = document.createElement('strong');
      strong.textContent = inv.party_name || inv.original_name;
      tdParty.appendChild(strong);
      if (inv.party_name) {
        var sub = document.createElement('div');
        sub.style.fontSize = '12px';
        sub.style.color = 'var(--text-muted)';
        sub.textContent = inv.original_name;
        tdParty.appendChild(sub);
      }

      var tdGstin = document.createElement('td');
      tdGstin.className = 'mono';
      tdGstin.textContent = inv.gstin || '-';

      var tdNo = document.createElement('td');
      tdNo.className = 'mono';
      tdNo.textContent = inv.invoice_number || '-';

      var tdDate = document.createElement('td');
      tdDate.className = 'mono';
      tdDate.textContent = inv.invoice_date || '-';

      var tdTotal = document.createElement('td');
      tdTotal.className = 'mono';
      tdTotal.textContent = inv.invoice_total ? fmtInr(inv.invoice_total) : '-';

      var tdChecks = document.createElement('td');
      var chip = document.createElement('span');
      if (errCount > 0) {
        chip.className = 'check-chip is-err';
        chip.textContent = errCount + (errCount === 1 ? ' error' : ' errors');
      } else if (warnCount > 0) {
        chip.className = 'check-chip is-warn';
        chip.textContent = warnCount + ' to check';
      } else {
        chip.className = 'check-chip is-ok';
        chip.textContent = 'Clean';
      }
      tdChecks.appendChild(chip);

      var tdStatus = document.createElement('td');
      var b = document.createElement('span');
      b.className = badgeClass(inv.review_status);
      b.textContent = inv.review_status;
      tdStatus.appendChild(b);

      var tdAct = document.createElement('td');
      var openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-secondary btn-sm';
      openBtn.textContent = 'Review';
      openBtn.addEventListener('click', function () { selectInvoice(inv.id); });
      tdAct.appendChild(openBtn);

      tr.append(tdId, tdParty, tdGstin, tdNo, tdDate, tdTotal, tdChecks, tdStatus, tdAct);
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    tableWrap.innerHTML = '';
    tableWrap.appendChild(table);
  }

  var FIELD_MAP = {
    party_name: fParty,
    gstin: fGstin,
    invoice_number: fInvNo,
    invoice_date: fInvDate,
    tax_mode: fTaxMode,
    taxable_value: fTaxable,
    tax_amount: fTax,
    invoice_total: fTotal,
    party_ledger: fPartyLedger
  };

  function applyFieldHighlights(issues) {
    Object.keys(FIELD_MAP).forEach(function (key) {
      var input = FIELD_MAP[key];
      if (!input) return;
      var wrap = input.closest('.field');
      if (!wrap) return;
      wrap.classList.remove('is-error', 'is-warn', 'is-ok');
      var oldHint = wrap.querySelector('.field-hint');
      if (oldHint) oldHint.remove();

      var fieldIssues = issues.filter(function (x) { return x.field === key; });
      if (fieldIssues.length > 0) {
        var top = fieldIssues.find(function (x) { return x.level === 'error'; }) || fieldIssues[0];
        wrap.classList.add(top.level === 'error' ? 'is-error' : 'is-warn');
        var hint = document.createElement('div');
        hint.className = 'field-hint';
        hint.textContent = top.msg;
        wrap.appendChild(hint);
      } else if (String(input.value || '').trim()) {
        wrap.classList.add('is-ok');
      }
    });
  }

  function renderValidationAlerts(inv) {
    var issues = window.InvoiceExtractor.validateInvoice(inv, state.invoices);
    applyFieldHighlights(issues);
    validationAlerts.innerHTML = '';
    if (issues.length === 0) {
      var ok = document.createElement('div');
      ok.className = 'alert alert-ok';
      ok.textContent = 'All checks passed: GSTIN format, invoice fields, math, and duplicate check look clean.';
      validationAlerts.appendChild(ok);
      return;
    }
    var errCount = issues.filter(function (x) { return x.level === 'error'; }).length;
    var warnCount = issues.filter(function (x) { return x.level === 'warn'; }).length;
    var summary = document.createElement('div');
    summary.className = 'alert ' + (errCount > 0 ? 'alert-error' : 'alert-warn');
    summary.textContent = (errCount ? errCount + ' error(s)' : '') + (errCount && warnCount ? ' and ' : '') + (warnCount ? warnCount + ' field(s) to double-check' : '') + ': highlighted below.';
    validationAlerts.appendChild(summary);
  }

  function renderAudit(inv) {
    auditList.innerHTML = '<h3>Audit Log</h3>';
    (inv.audit || []).slice().reverse().forEach(function (a) {
      var div = document.createElement('div');
      div.className = 'audit-item';
      div.innerHTML = '<strong>' + a.action + '</strong> (' + a.at + ')' + (a.details ? ' - ' + a.details : '');
      auditList.appendChild(div);
    });
  }

  async function selectInvoice(id) {
    var inv = state.invoices.find(function (x) { return x.id === id; });
    if (!inv) return;
    state.selectedId = id;
    workspace.hidden = false;
    workspaceHeading.textContent = 'Review Invoice #' + inv.id + ' (' + inv.original_name + ')';

    fDocType.value = inv.doc_type || 'Purchase';
    fStatus.value = inv.review_status || 'Needs review';
    fParty.value = inv.party_name || '';
    fGstin.value = inv.gstin || '';
    fInvNo.value = inv.invoice_number || '';
    fInvDate.value = inv.invoice_date || '';
    fTaxMode.value = inv.tax_mode || 'CGST+SGST';
    fTaxable.value = inv.taxable_value || '';
    fTax.value = inv.tax_amount || '';
    fTotal.value = inv.invoice_total || '';
    fLedger.value = inv.ledger_name || '';
    fPartyLedger.value = inv.party_ledger || '';
    fCreateParty.checked = Boolean(inv.create_party_ledger);
    updatePartyMatchBadge(inv);
    fNotes.value = inv.notes || '';

    renderValidationAlerts(inv);
    renderAudit(inv);
    renderTable();

    previewBox.innerHTML = '<div style="padding:20px;color:var(--text-muted);font-size:13px">Loading preview...</div>';
    var dataUrl = await loadPreview(id);
    if (dataUrl) {
      var img = document.createElement('img');
      img.src = dataUrl;
      img.alt = 'Preview of ' + inv.original_name;
      previewBox.innerHTML = '';
      previewBox.appendChild(img);
    } else {
      previewBox.innerHTML = '<div style="padding:20px;color:var(--text-muted);font-size:13px">No preview available for this record.</div>';
    }
    previewMeta.textContent = 'Extraction source: ' + (inv.source || 'Manual') + ' | Uploaded: ' + inv.uploaded_at;
    workspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function readFormIntoInvoice(inv) {
    inv.doc_type = fDocType.value;
    inv.review_status = fStatus.value;
    inv.party_name = fParty.value.trim();
    inv.gstin = fGstin.value.trim().toUpperCase();
    inv.invoice_number = fInvNo.value.trim();
    inv.invoice_date = fInvDate.value;
    inv.tax_mode = fTaxMode.value;
    inv.taxable_value = fTaxable.value;
    inv.tax_amount = fTax.value;
    inv.invoice_total = fTotal.value;
    inv.ledger_name = fLedger.value.trim();
    inv.party_ledger = fPartyLedger.value.trim();
    inv.create_party_ledger = fCreateParty.checked;
    inv.notes = fNotes.value.trim();
    inv.updated_at = nowIso();
    if (inv.ledger_name) {
      window.TallyLedgerEngine.rememberVendorLedger(inv);
    }
  }

  function saveCurrent(forcedStatus) {
    var inv = state.invoices.find(function (x) { return x.id === state.selectedId; });
    if (!inv) return;
    if (forcedStatus) fStatus.value = forcedStatus;
    readFormIntoInvoice(inv);
    inv.audit = inv.audit || [];
    inv.audit.push({ action: forcedStatus === 'Approved' ? 'Approved' : 'Saved', at: nowIso(), details: 'Status: ' + inv.review_status });
    saveRecords();
    renderStats();
    renderTable();
    renderValidationAlerts(inv);
    renderAudit(inv);
    showToast(forcedStatus === 'Approved' ? 'Invoice approved and saved' : 'Changes saved');
  }

  reviewForm.addEventListener('submit', function (e) {
    e.preventDefault();
    saveCurrent();
  });

  function findNextUnreviewedId(currentId) {
    var list = state.invoices;
    if (list.length <= 1) return null;
    var idx = list.findIndex(function (x) { return x.id === currentId; });
    for (var step = 1; step < list.length; step++) {
      var cand = list[(idx + step) % list.length];
      if (cand && cand.review_status !== 'Approved') return cand.id;
    }
    return null;
  }

  approveBtn.addEventListener('click', function () {
    var prevId = state.selectedId;
    saveCurrent('Approved');
    var nextIdToOpen = findNextUnreviewedId(prevId);
    if (nextIdToOpen != null) {
      selectInvoice(nextIdToOpen);
      showToast('Approved! Opened next invoice to review.');
    } else {
      showToast('All caught up! Every invoice is approved and ready to export.');
    }
  });

  nextBillBtn.addEventListener('click', function () {
    var nextIdToOpen = findNextUnreviewedId(state.selectedId);
    if (nextIdToOpen != null) {
      selectInvoice(nextIdToOpen);
    } else {
      showToast('No other bills need review.');
    }
  });

  filterAllBtn.addEventListener('click', function () {
    state.queueFilter = 'all';
    filterAllBtn.classList.add('is-active');
    filterAttentionBtn.classList.remove('is-active');
    renderTable();
  });

  filterAttentionBtn.addEventListener('click', function () {
    state.queueFilter = 'attention';
    filterAttentionBtn.classList.add('is-active');
    filterAllBtn.classList.remove('is-active');
    renderTable();
  });

  // Live re-highlight while user edits any field
  [fParty, fGstin, fInvNo, fInvDate, fTaxMode, fTaxable, fTax, fTotal, fPartyLedger].forEach(function (inp) {
    if (!inp) return;
    var evtName = inp.tagName === 'SELECT' ? 'change' : 'input';
    inp.addEventListener(evtName, function () {
      var inv = state.invoices.find(function (x) { return x.id === state.selectedId; });
      if (!inv) return;
      var draft = Object.assign({}, inv, {
        party_name: fParty.value.trim(),
        gstin: fGstin.value.trim().toUpperCase(),
        invoice_number: fInvNo.value.trim(),
        invoice_date: fInvDate.value,
        tax_mode: fTaxMode.value,
        taxable_value: fTaxable.value,
        tax_amount: fTax.value,
        invoice_total: fTotal.value,
        party_ledger: fPartyLedger.value.trim()
      });
      renderValidationAlerts(draft);
    });
  });

  closeWorkspaceBtn.addEventListener('click', function () {
    state.selectedId = null;
    workspace.hidden = true;
    renderTable();
  });

  deleteInvBtn.addEventListener('click', async function () {
    if (state.selectedId == null) return;
    var id = state.selectedId;
    state.invoices = state.invoices.filter(function (x) { return x.id !== id; });
    await deletePreview(id);
    saveRecords();
    state.selectedId = null;
    workspace.hidden = true;
    renderStats();
    renderTable();
    showToast('Invoice deleted');
  });

  async function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (files.length === 0) return;

    var addedId = null;
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      if (['pdf', 'png', 'jpg', 'jpeg', 'webp'].indexOf(ext) === -1) {
        showToast('Skipped unsupported file: ' + file.name);
        continue;
      }

      setProgress(10, 'Processing ' + file.name + ' (' + (i + 1) + '/' + files.length + ')...');
      var res;
      try {
        if (ext === 'pdf') {
          res = await window.InvoiceExtractor.extractFromPdf(file, setProgress);
        } else {
          res = await window.InvoiceExtractor.extractFromImage(file, setProgress);
        }
      } catch (err) {
        res = { text: '', previewDataUrl: '', source: 'Manual (extraction skipped)' };
      }

      var fields = window.InvoiceExtractor.parseInvoiceText(res.text);
      var id = nextId();
      var ts = nowIso();
      var inv = Object.assign({
        id: id,
        original_name: file.name,
        source: res.source,
        raw_text: (res.text || '').slice(0, 6000),
        review_status: 'Needs review',
        notes: '',
        uploaded_at: ts,
        updated_at: ts,
        audit: [{ action: 'Uploaded', at: ts, details: res.source }]
      }, fields);
      applyLedgerMatching(inv);

      // If user enabled "Auto-run Local AI after upload", run it right away
      if (autoRunAiToggle && autoRunAiToggle.checked && inv.raw_text) {
        try {
          var modelKey = (topAiModelSelect && topAiModelSelect.value) || 'accurate';
          var aiFields = await window.LocalAiExtractor.extractFieldsWithLocalAi(inv.raw_text, modelKey, setProgress);
          if (Object.keys(aiFields).length > 0) {
            Object.assign(inv, aiFields);
            inv.source = 'Local AI (' + (modelKey === 'fast' ? 'SmolLM2-360M' : 'Qwen2.5-0.5B') + ')';
            inv.audit.push({ action: 'Local AI extraction', at: nowIso(), details: inv.source });
            applyLedgerMatching(inv);
          }
        } catch (aiErr) {
          showToast('Local AI skipped: ' + (aiErr.message || 'error'));
        }
      }

      state.invoices.push(inv);
      if (res.previewDataUrl) {
        await savePreview(id, res.previewDataUrl);
      }
      addedId = id;
    }

    setProgress(null);
    saveRecords();
    renderStats();
    renderTable();
    if (addedId != null) {
      selectInvoice(addedId);
      showToast('Extraction complete. Please verify fields.');
    }
    fileInput.value = '';
  }

  async function addSampleInvoice() {
    var sample = window.InvoiceExtractor.generateSampleInvoice();
    var id = nextId();
    var ts = nowIso();
    var inv = Object.assign({
      id: id,
      original_name: sample.original_name,
      source: sample.source,
      raw_text: 'TAX INVOICE\nApex Office Supplies Pvt. Ltd.\nGSTIN: 27AAECA1234F1Z6\nInvoice No: AOS/2026-27/0148\nInvoice Date: 2026-12-10\nTaxable Value: 35000.00\nCGST @ 9%: 3150.00\nSGST @ 9%: 3150.00\nGrand Total: 41300.00',
      review_status: 'Needs review',
      notes: 'Synthetic demo invoice',
      uploaded_at: ts,
      updated_at: ts,
      audit: [{ action: 'Sample loaded', at: ts, details: 'Auto-populated synthetic GST invoice' }]
    }, sample.fields);
    applyLedgerMatching(inv);

    state.invoices.push(inv);
    await savePreview(id, sample.previewDataUrl);
    saveRecords();
    renderStats();
    renderTable();
    selectInvoice(id);
    showToast('Sample GST invoice loaded');
  }

  fileInput.addEventListener('change', function () { handleFiles(fileInput.files); });
  sampleBtn.addEventListener('click', addSampleInvoice);
  topSampleBtn.addEventListener('click', addSampleInvoice);

  ['dragenter', 'dragover'].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
    });
  });
  dropzone.addEventListener('drop', function (e) {
    handleFiles(e.dataTransfer.files);
  });

  function getExportTargets() {
    var approved = state.invoices.filter(function (i) { return i.review_status === 'Approved'; });
    if (approved.length > 0) return approved;
    return state.invoices;
  }

  exportXmlBtn.addEventListener('click', function () {
    var targets = getExportTargets();
    if (targets.length === 0) return;
    window.InvoiceExporters.exportTallyXML(targets);
    showToast('Exported ' + targets.length + ' voucher(s) to Tally XML');
  });

  exportCsvBtn.addEventListener('click', function () {
    var targets = getExportTargets();
    if (targets.length === 0) return;
    window.InvoiceExporters.exportCSV(targets);
    showToast('Exported ' + targets.length + ' invoice(s) to CSV');
  });

  clearAllBtn.addEventListener('click', async function () {
    if (!confirm('Clear all saved invoices from this browser?')) return;
    state.invoices = [];
    state.selectedId = null;
    await clearPreviews();
    saveRecords();
    workspace.hidden = true;
    renderStats();
    renderTable();
    showToast('Cleared all invoices');
  });

  themeBtn.addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('inv-theme', next); } catch (e) {}
  });

  function renderLedgersUI() {
    var count = state.ledgers.length;
    allLedgersList.innerHTML = '';
    state.ledgers.forEach(function (l) {
      var opt = document.createElement('option');
      opt.value = l.name;
      if (l.parent || l.gstin) {
        opt.label = (l.parent || '') + (l.gstin ? ' | ' + l.gstin : '');
      }
      allLedgersList.appendChild(opt);
    });

    if (count > 0) {
      var liveTag = state.bridgeConnected ? ' (Live Tally Bridge connected)' : '';
      tallyStatus.textContent = count + ' Tally ledgers loaded' + liveTag + '. Auto-matching is active on upload and in searchable dropdowns.';
      clearLedgersBtn.hidden = false;
    } else {
      tallyStatus.textContent = 'No ledgers loaded yet. Import your Tally XML/CSV export, connect the optional Live Bridge, or load sample ledgers to enable auto-matching and dropdowns.';
      clearLedgersBtn.hidden = true;
    }
    pushLiveBtn.hidden = !state.bridgeConnected;
  }

  function applyLedgerMatching(inv) {
    if (state.ledgers.length > 0) {
      var match = window.TallyLedgerEngine.matchPartyLedger(inv, state.ledgers);
      inv.party_match_method = match.method;
      if (match.ledger) {
        inv.party_ledger = match.ledger;
        inv.create_party_ledger = false;
      } else {
        inv.party_ledger = inv.party_name || '';
        inv.create_party_ledger = Boolean(inv.party_name);
      }
    } else {
      inv.party_match_method = 'no_master';
      inv.party_ledger = inv.party_ledger || inv.party_name || '';
    }
    var remembered = window.TallyLedgerEngine.recallExpenseLedger(inv);
    if (remembered) {
      inv.ledger_name = remembered;
    }
  }

  function updatePartyMatchBadge(inv) {
    partyMatchBadge.className = 'inline-badge';
    var m = inv.party_match_method;
    if (m === 'exact_gstin') {
      partyMatchBadge.textContent = 'Matched via GSTIN';
      partyMatchBadge.classList.add('is-ok');
    } else if (m === 'exact_name' || m === 'fuzzy_name') {
      partyMatchBadge.textContent = 'Matched by name';
      partyMatchBadge.classList.add('is-ok');
    } else if (m === 'not_found') {
      partyMatchBadge.textContent = 'New ledger';
      partyMatchBadge.classList.add('is-warn');
    } else {
      partyMatchBadge.textContent = '';
    }
  }

  function rematchAllInvoices() {
    state.invoices.forEach(function (inv) { applyLedgerMatching(inv); });
    saveRecords();
    renderTable();
    if (state.selectedId != null) {
      var cur = state.invoices.find(function (x) { return x.id === state.selectedId; });
      if (cur) {
        fPartyLedger.value = cur.party_ledger || '';
        fCreateParty.checked = Boolean(cur.create_party_ledger);
        if (cur.ledger_name) fLedger.value = cur.ledger_name;
        updatePartyMatchBadge(cur);
      }
    }
  }

  ledgerFileInput.addEventListener('change', async function () {
    var file = ledgerFileInput.files && ledgerFileInput.files[0];
    if (!file) return;
    var text = await file.text();
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    var parsed = ext === 'xml'
      ? window.TallyLedgerEngine.parseTallyLedgersXml(text)
      : window.TallyLedgerEngine.parseTallyLedgersCsv(text);
    if (parsed.length === 0) {
      showToast('No ledgers found in that file');
    } else {
      state.ledgers = parsed;
      state.bridgeConnected = false;
      window.TallyLedgerEngine.saveLedgers(parsed);
      renderLedgersUI();
      rematchAllInvoices();
      showToast('Loaded ' + parsed.length + ' Tally ledgers');
    }
    ledgerFileInput.value = '';
  });

  sampleLedgersBtn.addEventListener('click', function () {
    state.ledgers = window.TallyLedgerEngine.getSampleLedgers();
    state.bridgeConnected = false;
    window.TallyLedgerEngine.saveLedgers(state.ledgers);
    renderLedgersUI();
    rematchAllInvoices();
    showToast('Loaded ' + state.ledgers.length + ' sample Tally ledgers');
  });

  clearLedgersBtn.addEventListener('click', function () {
    state.ledgers = [];
    state.bridgeConnected = false;
    window.TallyLedgerEngine.saveLedgers([]);
    renderLedgersUI();
    showToast('Cleared loaded Tally ledgers');
  });

  connectBridgeBtn.addEventListener('click', async function () {
    connectBridgeBtn.disabled = true;
    connectBridgeBtn.textContent = 'Connecting...';
    try {
      var ledgers = await window.TallyLedgerEngine.fetchLedgersFromBridge();
      state.ledgers = ledgers;
      state.bridgeConnected = true;
      window.TallyLedgerEngine.saveLedgers(ledgers);
      renderLedgersUI();
      rematchAllInvoices();
      showToast('Connected! Loaded ' + ledgers.length + ' live ledgers from TallyPrime.');
    } catch (err) {
      showToast('Bridge not detected on 127.0.0.1:9001. Run tally-bridge/start_bridge.bat first.');
    } finally {
      connectBridgeBtn.disabled = false;
      connectBridgeBtn.textContent = 'Connect Live Bridge';
    }
  });

  pushLiveBtn.addEventListener('click', async function () {
    var targets = getExportTargets();
    if (targets.length === 0) return;
    pushLiveBtn.disabled = true;
    try {
      var xml = window.InvoiceExporters.buildTallyXML(targets);
      await window.TallyLedgerEngine.pushXmlToBridge(undefined, xml);
      showToast('Pushed ' + targets.length + ' voucher(s) directly to TallyPrime!');
    } catch (err) {
      showToast('Live push failed: ' + err.message);
    } finally {
      pushLiveBtn.disabled = false;
    }
  });

  if (topAiModelSelect && aiModelSelect) {
    topAiModelSelect.addEventListener('change', function () { aiModelSelect.value = topAiModelSelect.value; });
    aiModelSelect.addEventListener('change', function () { topAiModelSelect.value = aiModelSelect.value; });
  }

  runAiBtn.addEventListener('click', async function () {
    var inv = state.invoices.find(function (x) { return x.id === state.selectedId; });
    if (!inv) return;
    if (!inv.raw_text) {
      showToast('Re-upload this file to run Local AI extraction.');
      return;
    }
    var modelKey = aiModelSelect.value || 'accurate';
    runAiBtn.disabled = true;
    aiModelSelect.disabled = true;
    runAiBtn.textContent = 'Running...';
    aiProgressWrap.hidden = false;
    aiProgressBar.style.width = '5%';
    aiProgressLabel.textContent = 'Preparing Local AI...';

    try {
      var aiFields = await window.LocalAiExtractor.extractFieldsWithLocalAi(
        inv.raw_text,
        modelKey,
        function (pct, msg) {
          aiProgressBar.style.width = Math.max(0, Math.min(100, pct)) + '%';
          aiProgressLabel.textContent = msg;
        }
      );
      var count = Object.keys(aiFields).length;
      if (count === 0) {
        showToast('Local AI could not extract fields from this text.');
      } else {
        Object.assign(inv, aiFields);
        inv.source = 'Local AI (' + (modelKey === 'fast' ? 'SmolLM2-360M' : 'Qwen2.5-0.5B') + ')';
        inv.updated_at = nowIso();
        inv.audit = inv.audit || [];
        inv.audit.push({ action: 'Local AI extraction', at: nowIso(), details: inv.source + ', updated ' + count + ' field(s)' });
        applyLedgerMatching(inv);
        saveRecords();
        selectInvoice(inv.id);
        showToast('Local AI updated ' + count + ' field(s). Please review.');
      }
    } catch (err) {
      aiProgressLabel.textContent = err.message || 'Local AI failed.';
      showToast(err.message || 'Local AI failed.');
    } finally {
      runAiBtn.disabled = false;
      aiModelSelect.disabled = false;
      runAiBtn.textContent = 'Run Local AI';
      setTimeout(function () { aiProgressWrap.hidden = true; }, 3000);
    }
  });

  state.ledgers = window.TallyLedgerEngine.loadLedgers();
  loadRecords();
  renderLedgersUI();
  renderStats();
  renderTable();
})();
