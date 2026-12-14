(function () {
  var STORAGE_KEY = 'invoicedesk_v2_records';
  var DB_NAME = 'invoicedesk_files';
  var STORE_PREVIEWS = 'previews';
  var STORE_TEXT = 'raw_text';

  var state = {
    invoices: [],
    ledgers: [],
    bridgeConnected: false,
    queueFilter: 'all',
    selectedId: null,
    zoom: 1,
    previewCache: {},
    textCache: {}
  };

  // IndexedDB v2: stores both JPEG previews and raw OCR/PDF text so localStorage stays tiny
  function openIdb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE_PREVIEWS)) db.createObjectStore(STORE_PREVIEWS);
        if (!db.objectStoreNames.contains(STORE_TEXT)) db.createObjectStore(STORE_TEXT);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function idbPut(store, key, val) {
    try {
      var db = await openIdb();
      await new Promise(function (resolve, reject) {
        var tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(val, String(key));
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });
    } catch (e) {}
  }

  async function idbGet(store, key) {
    try {
      var db = await openIdb();
      return await new Promise(function (resolve) {
        var tx = db.transaction(store, 'readonly');
        var r = tx.objectStore(store).get(String(key));
        r.onsuccess = function () { resolve(r.result || ''); };
        r.onerror = function () { resolve(''); };
      });
    } catch (e) {
      return '';
    }
  }

  async function idbDel(store, key) {
    try {
      var db = await openIdb();
      await new Promise(function (resolve) {
        var tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).delete(String(key));
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (e) {}
  }

  async function idbClearAll() {
    state.previewCache = {};
    state.textCache = {};
    try {
      var db = await openIdb();
      await new Promise(function (resolve) {
        var tx = db.transaction([STORE_PREVIEWS, STORE_TEXT], 'readwrite');
        tx.objectStore(STORE_PREVIEWS).clear();
        tx.objectStore(STORE_TEXT).clear();
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (e) {}
  }

  function loadRecords() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('invoicedesk_v1_records');
      state.invoices = raw ? JSON.parse(raw) : [];
    } catch (e) {
      state.invoices = [];
    }
  }

  function saveRecords() {
    try {
      // Strip raw_text from localStorage copy so 5MB quota is never hit
      var light = state.invoices.map(function (inv) {
        var copy = Object.assign({}, inv);
        delete copy.raw_text;
        return copy;
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(light));
    } catch (e) {}
  }

  function nowIso() {
    return new Date().toISOString().replace('T', ' ').slice(0, 19);
  }

  function nextId() {
    return state.invoices.reduce(function (m, i) { return Math.max(m, i.id); }, 0) + 1;
  }

  function fmtInr(num) {
    var n = parseFloat(num || 0);
    if (isNaN(n)) return '0';
    return n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  // DOM refs
  var statSummary = document.getElementById('statSummary');
  var statPending = document.getElementById('statPending');
  var statValue = document.getElementById('statValue');
  var tallyMenuBtn = document.getElementById('tallyMenuBtn');
  var tallyMenu = document.getElementById('tallyMenu');
  var tallyDot = document.getElementById('tallyDot');
  var tallyBtnLabel = document.getElementById('tallyBtnLabel');
  var tallyStatus = document.getElementById('tallyStatus');
  var exportMenuBtn = document.getElementById('exportMenuBtn');
  var exportMenu = document.getElementById('exportMenu');
  var ledgerFileInput = document.getElementById('ledgerFileInput');
  var connectBridgeBtn = document.getElementById('connectBridgeBtn');
  var sampleLedgersBtn = document.getElementById('sampleLedgersBtn');
  var clearLedgersBtn = document.getElementById('clearLedgersBtn');
  var pushLiveBtn = document.getElementById('pushLiveBtn');
  var exportXmlBtn = document.getElementById('exportXmlBtn');
  var exportCsvBtn = document.getElementById('exportCsvBtn');
  var clearAllBtn = document.getElementById('clearAllBtn');
  var themeBtn = document.getElementById('themeBtn');

  var dropzone = document.getElementById('dropzone');
  var previewStage = document.getElementById('previewStage');
  var fileInput = document.getElementById('fileInput');
  var sampleBtn = document.getElementById('sampleBtn');
  var emptySampleBtn = document.getElementById('emptySampleBtn');
  var progressWrap = document.getElementById('progressWrap');
  var progressLabel = document.getElementById('progressLabel');
  var progressBar = document.getElementById('progressBar');
  var filterAllBtn = document.getElementById('filterAllBtn');
  var filterAttentionBtn = document.getElementById('filterAttentionBtn');
  var queueCount = document.getElementById('queueCount');
  var queueList = document.getElementById('queueList');

  var previewFilename = document.getElementById('previewFilename');
  var previewSource = document.getElementById('previewSource');
  var zoomControls = document.getElementById('zoomControls');
  var zoomOutBtn = document.getElementById('zoomOutBtn');
  var zoomFitBtn = document.getElementById('zoomFitBtn');
  var zoomInBtn = document.getElementById('zoomInBtn');
  var emptyStage = document.getElementById('emptyStage');
  var previewBox = document.getElementById('previewBox');

  var formHeading = document.getElementById('formHeading');
  var deleteInvBtn = document.getElementById('deleteInvBtn');
  var nextBillBtn = document.getElementById('nextBillBtn');
  var formEmpty = document.getElementById('formEmpty');
  var reviewForm = document.getElementById('reviewForm');
  var formFooter = document.getElementById('formFooter');
  var saveBtn = document.getElementById('saveBtn');
  var approveBtn = document.getElementById('approveBtn');
  var validationAlerts = document.getElementById('validationAlerts');
  var auditList = document.getElementById('auditList');

  var aiModelSelect = document.getElementById('aiModelSelect');
  var autoRunAiToggle = document.getElementById('autoRunAiToggle');
  var runAiBtn = document.getElementById('runAiBtn');
  var aiProgressWrap = document.getElementById('aiProgressWrap');
  var aiProgressLabel = document.getElementById('aiProgressLabel');
  var aiProgressBar = document.getElementById('aiProgressBar');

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
  var fNotes = document.getElementById('fNotes');
  var allLedgersList = document.getElementById('allLedgersList');

  var toastEl = document.getElementById('toast');
  var toastTimer = null;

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

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2200);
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

  // Popovers
  function closeMenus() {
    tallyMenu.hidden = true;
    exportMenu.hidden = true;
    tallyMenuBtn.setAttribute('aria-expanded', 'false');
    exportMenuBtn.setAttribute('aria-expanded', 'false');
  }
  tallyMenuBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = tallyMenu.hidden;
    closeMenus();
    tallyMenu.hidden = !open;
    tallyMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  exportMenuBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = exportMenu.hidden;
    closeMenus();
    exportMenu.hidden = !open;
    exportMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.menu-wrap')) closeMenus();
  });

  // Zoom controls
  function applyZoom() {
    var pct = Math.round(state.zoom * 100);
    zoomFitBtn.textContent = pct + '%';
    previewBox.style.width = pct + '%';
  }
  zoomInBtn.addEventListener('click', function () {
    state.zoom = Math.min(2.0, +(state.zoom + 0.2).toFixed(2));
    applyZoom();
  });
  zoomOutBtn.addEventListener('click', function () {
    state.zoom = Math.max(0.6, +(state.zoom - 0.2).toFixed(2));
    applyZoom();
  });
  zoomFitBtn.addEventListener('click', function () {
    state.zoom = 1;
    applyZoom();
  });

  function renderStats() {
    var total = state.invoices.length;
    var approved = state.invoices.filter(function (i) { return i.review_status === 'Approved'; });
    var pending = total - approved.length;
    var value = approved.reduce(function (s, i) { return s + (parseFloat(i.invoice_total || 0) || 0); }, 0);

    statSummary.textContent = total + (total === 1 ? ' bill' : ' bills');
    statPending.textContent = pending + ' to check';
    statValue.textContent = '₹' + fmtInr(value);

    var hasAny = total > 0;
    exportXmlBtn.disabled = !hasAny;
    exportCsvBtn.disabled = !hasAny;
    clearAllBtn.disabled = !hasAny;
  }

  function renderLedgersUI() {
    var count = state.ledgers.length;
    allLedgersList.innerHTML = '';
    var frag = document.createDocumentFragment();
    state.ledgers.forEach(function (l) {
      var opt = document.createElement('option');
      opt.value = l.name;
      if (l.parent || l.gstin) opt.label = (l.parent || '') + (l.gstin ? ' | ' + l.gstin : '');
      frag.appendChild(opt);
    });
    allLedgersList.appendChild(frag);

    tallyDot.className = 'status-dot' + (state.bridgeConnected ? ' is-live' : count > 0 ? ' is-loaded' : '');
    if (count > 0) {
      tallyBtnLabel.textContent = state.bridgeConnected ? 'Tally Live (' + count + ')' : 'Ledgers (' + count + ')';
      tallyStatus.textContent = count + ' ledgers loaded' + (state.bridgeConnected ? ' (Live Bridge)' : '');
      clearLedgersBtn.hidden = false;
    } else {
      tallyBtnLabel.textContent = 'Tally Ledgers';
      tallyStatus.textContent = 'No ledgers loaded';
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
    if (remembered) inv.ledger_name = remembered;
  }

  function updatePartyMatchBadge(inv) {
    partyMatchBadge.className = 'inline-badge';
    var m = inv.party_match_method;
    if (m === 'exact_gstin') {
      partyMatchBadge.textContent = 'GSTIN match';
      partyMatchBadge.classList.add('is-ok');
    } else if (m === 'exact_name' || m === 'fuzzy_name') {
      partyMatchBadge.textContent = 'Name match';
      partyMatchBadge.classList.add('is-ok');
    } else if (m === 'not_found') {
      partyMatchBadge.textContent = 'New ledger';
      partyMatchBadge.classList.add('is-warn');
    } else {
      partyMatchBadge.textContent = '';
    }
  }

  function renderQueue() {
    var dupMap = window.InvoiceExtractor.buildDuplicateMap(state.invoices);
    var rows = state.invoices.slice().reverse().filter(function (inv) {
      if (state.queueFilter !== 'attention') return true;
      var iss = window.InvoiceExtractor.validateInvoice(inv, state.invoices, dupMap);
      return iss.length > 0 || inv.review_status !== 'Approved';
    });

    queueCount.textContent = rows.length;
    queueList.innerHTML = '';

    if (state.invoices.length === 0) {
      queueList.innerHTML = '<div class="queue-empty">No invoices uploaded yet.</div>';
      return;
    }
    if (rows.length === 0) {
      queueList.innerHTML = '<div class="queue-empty">All caught up. Nothing needs attention.</div>';
      return;
    }

    var frag = document.createDocumentFragment();
    rows.forEach(function (inv) {
      var issues = window.InvoiceExtractor.validateInvoice(inv, state.invoices, dupMap);
      var errCount = issues.filter(function (x) { return x.level === 'error'; }).length;
      var warnCount = issues.filter(function (x) { return x.level === 'warn'; }).length;

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'q-item' + (inv.id === state.selectedId ? ' is-selected' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', inv.id === state.selectedId ? 'true' : 'false');

      var dotClass = errCount > 0 ? 'is-err' : warnCount > 0 ? 'is-warn' : 'is-ok';
      var flagText = errCount > 0 ? errCount + (errCount === 1 ? ' error' : ' errors')
        : warnCount > 0 ? warnCount + ' to check'
          : (inv.review_status === 'Approved' ? 'Approved' : 'Clean');

      var top = document.createElement('div');
      top.className = 'q-top';
      var partyWrap = document.createElement('div');
      partyWrap.className = 'q-party-wrap';
      var dot = document.createElement('span');
      dot.className = 'q-dot ' + dotClass;
      var pName = document.createElement('span');
      pName.className = 'q-party';
      pName.textContent = inv.party_name || inv.original_name;
      partyWrap.append(dot, pName);

      var tot = document.createElement('span');
      tot.className = 'q-total mono';
      tot.textContent = inv.invoice_total ? '₹' + fmtInr(inv.invoice_total) : '-';
      top.append(partyWrap, tot);

      var meta = document.createElement('div');
      meta.className = 'q-meta';
      var invNo = document.createElement('span');
      invNo.className = 'mono';
      invNo.textContent = inv.invoice_number || ('#' + inv.id);
      var flag = document.createElement('span');
      flag.className = 'q-flag ' + dotClass;
      flag.textContent = flagText;
      meta.append(invNo, flag);

      btn.append(top, meta);
      btn.addEventListener('click', function () { selectInvoice(inv.id); });
      frag.appendChild(btn);
    });
    queueList.appendChild(frag);
  }

  function applyFieldHighlights(issues) {
    Object.keys(FIELD_MAP).forEach(function (key) {
      var input = FIELD_MAP[key];
      if (!input) return;
      var wrap = input.closest('.field');
      if (!wrap) return;
      wrap.classList.remove('is-error', 'is-warn', 'is-ok');
      var old = wrap.querySelector('.field-hint');
      if (old) old.remove();

      var list = issues.filter(function (x) { return x.field === key; });
      if (list.length > 0) {
        var top = list.find(function (x) { return x.level === 'error'; }) || list[0];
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

  function renderValidation(inv) {
    var dupMap = window.InvoiceExtractor.buildDuplicateMap(state.invoices);
    var issues = window.InvoiceExtractor.validateInvoice(inv, state.invoices, dupMap);
    applyFieldHighlights(issues);
    validationAlerts.innerHTML = '';
    var errCount = issues.filter(function (x) { return x.level === 'error'; }).length;
    var warnCount = issues.filter(function (x) { return x.level === 'warn'; }).length;
    var box = document.createElement('div');
    if (errCount === 0 && warnCount === 0) {
      box.className = 'alert alert-ok';
      box.textContent = 'All checks passed.';
    } else {
      box.className = 'alert ' + (errCount > 0 ? 'alert-error' : 'alert-warn');
      box.textContent = (errCount ? errCount + ' error(s)' : '') + (errCount && warnCount ? ', ' : '') + (warnCount ? warnCount + ' to check' : '');
    }
    validationAlerts.appendChild(box);
  }

  function renderAudit(inv) {
    auditList.innerHTML = '';
    (inv.audit || []).slice().reverse().forEach(function (a) {
      var d = document.createElement('div');
      d.className = 'audit-item';
      d.innerHTML = '<strong>' + a.action + '</strong> · ' + a.at + (a.details ? ' (' + a.details + ')' : '');
      auditList.appendChild(d);
    });
  }

  function clearSelectionUI() {
    state.selectedId = null;
    previewFilename.textContent = 'No invoice selected';
    previewSource.textContent = '';
    zoomControls.hidden = true;
    emptyStage.hidden = false;
    previewBox.hidden = true;
    formHeading.textContent = 'Voucher Details';
    deleteInvBtn.disabled = true;
    nextBillBtn.disabled = true;
    formEmpty.hidden = false;
    reviewForm.hidden = true;
    formFooter.hidden = true;
  }

  async function selectInvoice(id) {
    var inv = state.invoices.find(function (x) { return x.id === id; });
    if (!inv) return;
    state.selectedId = id;
    state.zoom = 1;
    applyZoom();

    previewFilename.textContent = inv.original_name;
    previewSource.textContent = inv.source || 'Manual';
    zoomControls.hidden = false;
    emptyStage.hidden = true;
    previewBox.hidden = false;

    formHeading.textContent = 'Invoice #' + inv.id;
    deleteInvBtn.disabled = false;
    nextBillBtn.disabled = state.invoices.length <= 1;
    formEmpty.hidden = true;
    reviewForm.hidden = false;
    formFooter.hidden = false;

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
    fNotes.value = inv.notes || '';
    updatePartyMatchBadge(inv);
    renderValidation(inv);
    renderAudit(inv);
    renderQueue();

    var dataUrl = state.previewCache[id] || await idbGet(STORE_PREVIEWS, id);
    if (dataUrl) state.previewCache[id] = dataUrl;
    if (state.selectedId !== id) return;
    previewBox.innerHTML = dataUrl
      ? '<img src="' + dataUrl + '" alt="Preview of ' + inv.original_name.replace(/"/g, '') + '" />'
      : '<div style="padding:24px;color:#666;font-size:13px">No preview available.</div>';
  }

  function readForm(inv) {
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
    if (inv.ledger_name) window.TallyLedgerEngine.rememberVendorLedger(inv);
  }

  function saveCurrent(forcedStatus) {
    var inv = state.invoices.find(function (x) { return x.id === state.selectedId; });
    if (!inv) return null;
    if (forcedStatus) fStatus.value = forcedStatus;
    readForm(inv);
    inv.audit = inv.audit || [];
    inv.audit.push({ action: forcedStatus === 'Approved' ? 'Approved' : 'Saved', at: nowIso(), details: inv.review_status });
    saveRecords();
    renderStats();
    renderQueue();
    renderValidation(inv);
    renderAudit(inv);
    return inv;
  }

  function findNextUnreviewed(currentId) {
    var list = state.invoices;
    if (list.length <= 1) return null;
    var idx = list.findIndex(function (x) { return x.id === currentId; });
    for (var s = 1; s < list.length; s++) {
      var cand = list[(idx + s) % list.length];
      if (cand && cand.review_status !== 'Approved') return cand.id;
    }
    return null;
  }

  saveBtn.addEventListener('click', function () {
    if (saveCurrent()) showToast('Saved changes');
  });

  approveBtn.addEventListener('click', function () {
    var cur = state.selectedId;
    if (!saveCurrent('Approved')) return;
    var next = findNextUnreviewed(cur);
    if (next != null) {
      selectInvoice(next);
      showToast('Approved. Opened next bill.');
    } else {
      showToast('All caught up! Ready to export.');
    }
  });

  nextBillBtn.addEventListener('click', function () {
    var next = findNextUnreviewed(state.selectedId);
    if (next != null) selectInvoice(next);
    else showToast('No other bills need review.');
  });

  deleteInvBtn.addEventListener('click', async function () {
    if (state.selectedId == null) return;
    var id = state.selectedId;
    state.invoices = state.invoices.filter(function (x) { return x.id !== id; });
    delete state.previewCache[id];
    delete state.textCache[id];
    await idbDel(STORE_PREVIEWS, id);
    await idbDel(STORE_TEXT, id);
    saveRecords();
    renderStats();
    if (state.invoices.length > 0) {
      selectInvoice(state.invoices[state.invoices.length - 1].id);
    } else {
      clearSelectionUI();
      renderQueue();
    }
    showToast('Invoice deleted');
  });

  filterAllBtn.addEventListener('click', function () {
    state.queueFilter = 'all';
    filterAllBtn.classList.add('is-active');
    filterAttentionBtn.classList.remove('is-active');
    renderQueue();
  });

  filterAttentionBtn.addEventListener('click', function () {
    state.queueFilter = 'attention';
    filterAttentionBtn.classList.add('is-active');
    filterAllBtn.classList.remove('is-active');
    renderQueue();
  });

  // Live validation while typing
  Object.keys(FIELD_MAP).forEach(function (k) {
    var inp = FIELD_MAP[k];
    var evt = inp.tagName === 'SELECT' ? 'change' : 'input';
    inp.addEventListener(evt, function () {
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
      renderValidation(draft);
    });
  });

  async function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var lastId = null;

    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      if (['pdf', 'png', 'jpg', 'jpeg', 'webp'].indexOf(ext) === -1) {
        showToast('Skipped unsupported: ' + file.name);
        continue;
      }
      setProgress(10, 'Processing ' + file.name + ' (' + (i + 1) + '/' + files.length + ')');
      var res;
      try {
        res = ext === 'pdf'
          ? await window.InvoiceExtractor.extractFromPdf(file, setProgress)
          : await window.InvoiceExtractor.extractFromImage(file, setProgress);
      } catch (err) {
        res = { text: '', previewDataUrl: '', source: 'Manual' };
      }

      var fields = window.InvoiceExtractor.parseInvoiceText(res.text);
      var id = nextId();
      var ts = nowIso();
      var rawText = (res.text || '').slice(0, 6000);
      var inv = Object.assign({
        id: id,
        original_name: file.name,
        source: res.source,
        review_status: 'Needs review',
        notes: '',
        uploaded_at: ts,
        updated_at: ts,
        audit: [{ action: 'Uploaded', at: ts, details: res.source }]
      }, fields);
      applyLedgerMatching(inv);

      if (autoRunAiToggle.checked && rawText) {
        try {
          var modelKey = aiModelSelect.value || 'accurate';
          var aiFields = await window.LocalAiExtractor.extractFieldsWithLocalAi(rawText, modelKey, setProgress);
          if (Object.keys(aiFields).length > 0) {
            Object.assign(inv, aiFields);
            inv.source = 'Local AI (' + (modelKey === 'fast' ? 'SmolLM2' : 'Qwen2.5') + ')';
            inv.audit.push({ action: 'Local AI', at: nowIso(), details: inv.source });
            applyLedgerMatching(inv);
          }
        } catch (aiErr) {
          showToast('Local AI skipped: ' + (aiErr.message || 'error'));
        }
      }

      state.invoices.push(inv);
      if (res.previewDataUrl) {
        state.previewCache[id] = res.previewDataUrl;
        await idbPut(STORE_PREVIEWS, id, res.previewDataUrl);
      }
      if (rawText) {
        state.textCache[id] = rawText;
        await idbPut(STORE_TEXT, id, rawText);
      }
      lastId = id;
    }

    setProgress(null);
    saveRecords();
    renderStats();
    if (lastId != null) {
      selectInvoice(lastId);
      showToast('Processed ' + files.length + ' file(s).');
    } else {
      renderQueue();
    }
    fileInput.value = '';
  }

  async function addSampleInvoice() {
    var sample = window.InvoiceExtractor.generateSampleInvoice();
    var id = nextId();
    var ts = nowIso();
    var rawText = 'TAX INVOICE\nApex Office Supplies Pvt. Ltd.\nGSTIN: 27AAECA1234F1Z6\nInvoice No: AOS/2026-27/0148\nInvoice Date: 2026-12-10\nTaxable Value: 35000.00\nCGST @ 9%: 3150.00\nSGST @ 9%: 3150.00\nGrand Total: 41300.00';
    var inv = Object.assign({
      id: id,
      original_name: sample.original_name,
      source: sample.source,
      review_status: 'Needs review',
      notes: 'Synthetic demo invoice',
      uploaded_at: ts,
      updated_at: ts,
      audit: [{ action: 'Sample loaded', at: ts, details: 'Demo GST invoice' }]
    }, sample.fields);
    applyLedgerMatching(inv);
    state.invoices.push(inv);
    state.previewCache[id] = sample.previewDataUrl;
    state.textCache[id] = rawText;
    await idbPut(STORE_PREVIEWS, id, sample.previewDataUrl);
    await idbPut(STORE_TEXT, id, rawText);
    saveRecords();
    renderStats();
    selectInvoice(id);
    showToast('Sample invoice loaded');
  }

  fileInput.addEventListener('change', function () { handleFiles(fileInput.files); });
  sampleBtn.addEventListener('click', addSampleInvoice);
  emptySampleBtn.addEventListener('click', addSampleInvoice);

  // Drag & drop on both left queue strip and center preview stage
  [dropzone, previewStage].forEach(function (el) {
    ['dragenter', 'dragover'].forEach(function (ev) {
      el.addEventListener(ev, function (e) { e.preventDefault(); el.classList.add('is-dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      el.addEventListener(ev, function (e) { e.preventDefault(); el.classList.remove('is-dragover'); });
    });
    el.addEventListener('drop', function (e) { handleFiles(e.dataTransfer.files); });
  });

  // Tally ledger master handlers
  function rematchAll() {
    state.invoices.forEach(function (inv) { applyLedgerMatching(inv); });
    saveRecords();
    renderQueue();
    if (state.selectedId != null) {
      var cur = state.invoices.find(function (x) { return x.id === state.selectedId; });
      if (cur) {
        fPartyLedger.value = cur.party_ledger || '';
        fCreateParty.checked = Boolean(cur.create_party_ledger);
        if (cur.ledger_name) fLedger.value = cur.ledger_name;
        updatePartyMatchBadge(cur);
        renderValidation(cur);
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
    closeMenus();
    if (parsed.length === 0) {
      showToast('No ledgers found in file');
    } else {
      state.ledgers = parsed;
      state.bridgeConnected = false;
      window.TallyLedgerEngine.saveLedgers(parsed);
      renderLedgersUI();
      rematchAll();
      showToast('Loaded ' + parsed.length + ' Tally ledgers');
    }
    ledgerFileInput.value = '';
  });

  sampleLedgersBtn.addEventListener('click', function () {
    closeMenus();
    state.ledgers = window.TallyLedgerEngine.getSampleLedgers();
    state.bridgeConnected = false;
    window.TallyLedgerEngine.saveLedgers(state.ledgers);
    renderLedgersUI();
    rematchAll();
    showToast('Loaded ' + state.ledgers.length + ' sample ledgers');
  });

  clearLedgersBtn.addEventListener('click', function () {
    closeMenus();
    state.ledgers = [];
    state.bridgeConnected = false;
    window.TallyLedgerEngine.saveLedgers([]);
    renderLedgersUI();
    showToast('Cleared Tally ledgers');
  });

  connectBridgeBtn.addEventListener('click', async function () {
    connectBridgeBtn.disabled = true;
    try {
      var ledgers = await window.TallyLedgerEngine.fetchLedgersFromBridge();
      state.ledgers = ledgers;
      state.bridgeConnected = true;
      window.TallyLedgerEngine.saveLedgers(ledgers);
      closeMenus();
      renderLedgersUI();
      rematchAll();
      showToast('Connected! Loaded ' + ledgers.length + ' live ledgers.');
    } catch (err) {
      showToast('Bridge not running on 127.0.0.1:9001.');
    } finally {
      connectBridgeBtn.disabled = false;
    }
  });

  // Export handlers
  function getExportTargets() {
    var approved = state.invoices.filter(function (i) { return i.review_status === 'Approved'; });
    return approved.length > 0 ? approved : state.invoices;
  }

  exportXmlBtn.addEventListener('click', function () {
    closeMenus();
    var targets = getExportTargets();
    if (!targets.length) return;
    window.InvoiceExporters.exportTallyXML(targets);
    showToast('Exported ' + targets.length + ' voucher(s) to Tally XML');
  });

  exportCsvBtn.addEventListener('click', function () {
    closeMenus();
    var targets = getExportTargets();
    if (!targets.length) return;
    window.InvoiceExporters.exportCSV(targets);
    showToast('Exported ' + targets.length + ' invoice(s) to CSV');
  });

  pushLiveBtn.addEventListener('click', async function () {
    closeMenus();
    var targets = getExportTargets();
    if (!targets.length) return;
    try {
      var xml = window.InvoiceExporters.buildTallyXML(targets);
      await window.TallyLedgerEngine.pushXmlToBridge(undefined, xml);
      showToast('Pushed ' + targets.length + ' voucher(s) to TallyPrime');
    } catch (err) {
      showToast('Live push failed: ' + err.message);
    }
  });

  clearAllBtn.addEventListener('click', async function () {
    closeMenus();
    if (!confirm('Clear all saved invoices from this browser?')) return;
    state.invoices = [];
    await idbClearAll();
    saveRecords();
    clearSelectionUI();
    renderStats();
    renderQueue();
    showToast('Cleared all invoices');
  });

  // Local AI button (supports Bridge VLM + in-browser Transformers.js)
  runAiBtn.addEventListener('click', async function () {
    var inv = state.invoices.find(function (x) { return x.id === state.selectedId; });
    if (!inv) return;
    var modelKey = aiModelSelect.value || 'accurate';
    runAiBtn.disabled = true;
    aiModelSelect.disabled = true;
    runAiBtn.textContent = 'Running...';
    aiProgressWrap.hidden = false;
    aiProgressBar.style.width = '6%';
    aiProgressLabel.textContent = 'Starting Local AI...';
    try {
      var aiFields = {};
      var labelSource = '';

      if (modelKey === 'bridge') {
        var previewUrl = state.previewCache[inv.id] || await idbGet(STORE_PREVIEWS, inv.id);
        var bRes = await window.LocalAiExtractor.extractFieldsViaBridgeVlm(previewUrl, function (pct, msg) {
          aiProgressBar.style.width = pct + '%';
          aiProgressLabel.textContent = msg;
        });
        aiFields = bRes.fields;
        labelSource = 'Bridge VLM (' + bRes.engine + ')';
      } else {
        var rawText = state.textCache[inv.id] || inv.raw_text || await idbGet(STORE_TEXT, inv.id);
        if (!rawText) {
          showToast('Re-upload this invoice to run Browser AI.');
          return;
        }
        aiFields = await window.LocalAiExtractor.extractFieldsWithLocalAi(rawText, modelKey, function (pct, msg) {
          aiProgressBar.style.width = Math.max(0, Math.min(100, pct)) + '%';
          aiProgressLabel.textContent = msg;
        });
        labelSource = 'Local AI (' + (modelKey === 'fast' ? 'SmolLM2' : 'Qwen2.5') + ')';
      }

      var count = Object.keys(aiFields).length;
      if (count === 0) {
        showToast('AI found no clear fields.');
      } else {
        Object.assign(inv, aiFields);
        inv.source = labelSource;
        inv.audit = inv.audit || [];
        inv.audit.push({ action: 'AI extraction', at: nowIso(), details: labelSource + ', ' + count + ' field(s)' });
        applyLedgerMatching(inv);
        saveRecords();
        selectInvoice(inv.id);
        showToast('Updated ' + count + ' field(s) via ' + labelSource);
      }
    } catch (err) {
      aiProgressLabel.textContent = err.message || 'Local AI failed';
      showToast(err.message || 'Local AI failed');
    } finally {
      runAiBtn.disabled = false;
      aiModelSelect.disabled = false;
      runAiBtn.textContent = 'Run Local AI';
      setTimeout(function () { aiProgressWrap.hidden = true; }, 3500);
    }
  });

  themeBtn.addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('inv-theme', next); } catch (e) {}
  });

  // Boot
  state.ledgers = window.TallyLedgerEngine.loadLedgers();
  loadRecords();
  renderLedgersUI();
  renderStats();
  renderQueue();
  if (state.invoices.length > 0) {
    selectInvoice(state.invoices[state.invoices.length - 1].id);
  }
})();
