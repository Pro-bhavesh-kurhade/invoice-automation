(function () {
  var LEDGERS_KEY = 'invoicedesk_v1_tally_ledgers';
  var MEMORY_KEY = 'invoicedesk_v1_vendor_memory';
  var BRIDGE_URL_DEFAULT = 'http://127.0.0.1:9001';

  function loadLedgers() {
    try {
      var raw = localStorage.getItem(LEDGERS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function saveLedgers(list) {
    try { localStorage.setItem(LEDGERS_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function loadMemory() {
    try {
      var raw = localStorage.getItem(MEMORY_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function saveMemory(mem) {
    try { localStorage.setItem(MEMORY_KEY, JSON.stringify(mem)); } catch (e) {}
  }

  function rememberVendorLedger(inv) {
    if (!inv || !inv.ledger_name) return;
    var mem = loadMemory();
    var gstin = (inv.gstin || '').trim().toUpperCase();
    var party = normalizeName(inv.party_name || '');
    if (gstin) mem['g:' + gstin] = inv.ledger_name;
    if (party) mem['p:' + party] = inv.ledger_name;
    saveMemory(mem);
  }

  function recallExpenseLedger(inv) {
    var mem = loadMemory();
    var gstin = (inv.gstin || '').trim().toUpperCase();
    var party = normalizeName(inv.party_name || '');
    if (gstin && mem['g:' + gstin]) return mem['g:' + gstin];
    if (party && mem['p:' + party]) return mem['p:' + party];
    return '';
  }

  function normalizeName(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/\b(pvt\.?|private|ltd\.?|limited|llp|inc\.?|co\.?|company|m\/s\.?)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenOverlapScore(a, b) {
    var ta = normalizeName(a).split(' ').filter(Boolean);
    var tb = normalizeName(b).split(' ').filter(Boolean);
    if (!ta.length || !tb.length) return 0;
    var setB = {};
    tb.forEach(function (w) { setB[w] = true; });
    var common = 0;
    ta.forEach(function (w) { if (setB[w]) common++; });
    return common / Math.max(ta.length, tb.length);
  }

  // Parse Tally XML ledger export (either Chart of Accounts export or live Tally XML response)
  function parseTallyLedgersXml(xmlText) {
    var parser = new DOMParser();
    var doc = parser.parseFromString(xmlText, 'text/xml');
    var nodes = doc.getElementsByTagName('LEDGER');
    var result = [];
    var seen = {};

    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var name = n.getAttribute('NAME') || '';
      if (!name) {
        var nameEl = n.getElementsByTagName('NAME')[0];
        if (nameEl) name = nameEl.textContent || '';
      }
      name = name.trim();
      if (!name || seen[name.toLowerCase()]) continue;
      seen[name.toLowerCase()] = true;

      var parentEl = n.getElementsByTagName('PARENT')[0];
      var gstinEl = n.getElementsByTagName('PARTYGSTIN')[0] || n.getElementsByTagName('GSTREGISTRATIONNUMBER')[0];
      var stateEl = n.getElementsByTagName('LEDSTATENAME')[0] || n.getElementsByTagName('PRIORSTATENAME')[0];

      result.push({
        name: name,
        parent: parentEl ? (parentEl.textContent || '').trim() : '',
        gstin: gstinEl ? (gstinEl.textContent || '').trim().toUpperCase() : '',
        state: stateEl ? (stateEl.textContent || '').trim() : ''
      });
    }
    return result;
  }

  // Parse CSV ledger export (supports columns: Name, Parent/Group, GSTIN, State)
  function parseTallyLedgersCsv(csvText) {
    var lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length === 0) return [];

    function splitCsvLine(line) {
      var out = [], cur = '', inQ = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (ch === ',' && !inQ) {
          out.push(cur.trim()); cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    }

    var header = splitCsvLine(lines[0]).map(function (h) { return h.toLowerCase(); });
    var idxName = header.findIndex(function (h) { return h.indexOf('name') !== -1 || h.indexOf('ledger') !== -1; });
    var idxParent = header.findIndex(function (h) { return h.indexOf('parent') !== -1 || h.indexOf('group') !== -1; });
    var idxGstin = header.findIndex(function (h) { return h.indexOf('gstin') !== -1; });
    var idxState = header.findIndex(function (h) { return h.indexOf('state') !== -1; });
    var startRow = idxName !== -1 ? 1 : 0;
    if (idxName === -1) idxName = 0;

    var result = [];
    var seen = {};
    for (var r = startRow; r < lines.length; r++) {
      var cols = splitCsvLine(lines[r]);
      var name = (cols[idxName] || '').trim();
      if (!name || seen[name.toLowerCase()]) continue;
      seen[name.toLowerCase()] = true;
      result.push({
        name: name,
        parent: idxParent !== -1 ? (cols[idxParent] || '').trim() : '',
        gstin: idxGstin !== -1 ? (cols[idxGstin] || '').trim().toUpperCase() : '',
        state: idxState !== -1 ? (cols[idxState] || '').trim() : ''
      });
    }
    return result;
  }

  function matchPartyLedger(inv, ledgers) {
    if (!Array.isArray(ledgers) || ledgers.length === 0) {
      return { ledger: '', method: 'no_master', parent: '' };
    }
    var gstin = (inv.gstin || '').trim().toUpperCase();
    var party = (inv.party_name || '').trim();

    // 1. Exact GSTIN match
    if (gstin) {
      var gMatch = ledgers.find(function (l) { return l.gstin && l.gstin.toUpperCase() === gstin; });
      if (gMatch) return { ledger: gMatch.name, method: 'exact_gstin', parent: gMatch.parent };
    }

    // 2. Exact normalized name match
    var normP = normalizeName(party);
    if (normP) {
      var exact = ledgers.find(function (l) { return normalizeName(l.name) === normP; });
      if (exact) return { ledger: exact.name, method: 'exact_name', parent: exact.parent };

      // 3. Fuzzy token overlap match (>= 0.6)
      var best = null;
      var bestScore = 0;
      ledgers.forEach(function (l) {
        var score = tokenOverlapScore(party, l.name);
        if (score > bestScore) { bestScore = score; best = l; }
      });
      if (best && bestScore >= 0.6) {
        return { ledger: best.name, method: 'fuzzy_name', parent: best.parent, score: bestScore };
      }
    }

    return { ledger: '', method: 'not_found', parent: '' };
  }

  function getSampleLedgers() {
    return [
      { name: 'Apex Office Supplies Pvt. Ltd.', parent: 'Sundry Creditors', gstin: '27AAECA1234F1Z5', state: 'Maharashtra' },
      { name: 'Mehta Logistics & Transport', parent: 'Sundry Creditors', gstin: '27AABCM9876K1Z2', state: 'Maharashtra' },
      { name: 'Shree Ganesh Electricals', parent: 'Sundry Creditors', gstin: '27AADCS5544B1Z9', state: 'Maharashtra' },
      { name: 'Acme Tech Solutions', parent: 'Sundry Debtors', gstin: '29AABCA4321D1Z8', state: 'Karnataka' },
      { name: 'Printing & Stationery Expenses', parent: 'Indirect Expenses', gstin: '', state: '' },
      { name: 'Freight & Cartage Inward', parent: 'Direct Expenses', gstin: '', state: '' },
      { name: 'Repairs & Maintenance', parent: 'Indirect Expenses', gstin: '', state: '' },
      { name: 'Software & Cloud Subscriptions', parent: 'Indirect Expenses', gstin: '', state: '' },
      { name: 'Purchase Accounts', parent: 'Purchase Accounts', gstin: '', state: '' },
      { name: 'Sales Accounts', parent: 'Sales Accounts', gstin: '', state: '' },
      { name: 'Input CGST', parent: 'Duties & Taxes', gstin: '', state: '' },
      { name: 'Input SGST', parent: 'Duties & Taxes', gstin: '', state: '' },
      { name: 'Input IGST', parent: 'Duties & Taxes', gstin: '', state: '' }
    ];
  }

  async function fetchLedgersFromBridge(bridgeUrl) {
    var base = (bridgeUrl || BRIDGE_URL_DEFAULT).replace(/\/+$/, '');
    var res = await fetch(base + '/ledgers', { method: 'GET' });
    if (!res.ok) throw new Error('Bridge returned HTTP ' + res.status);
    var data = await res.json();
    if (Array.isArray(data.ledgers)) return data.ledgers;
    if (typeof data.xml === 'string') return parseTallyLedgersXml(data.xml);
    return [];
  }

  async function pushXmlToBridge(bridgeUrl, xmlString) {
    var base = (bridgeUrl || BRIDGE_URL_DEFAULT).replace(/\/+$/, '');
    var res = await fetch(base + '/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: xmlString
    });
    if (!res.ok) throw new Error('Bridge returned HTTP ' + res.status);
    return await res.json();
  }

  window.TallyLedgerEngine = {
    BRIDGE_URL_DEFAULT: BRIDGE_URL_DEFAULT,
    loadLedgers: loadLedgers,
    saveLedgers: saveLedgers,
    rememberVendorLedger: rememberVendorLedger,
    recallExpenseLedger: recallExpenseLedger,
    parseTallyLedgersXml: parseTallyLedgersXml,
    parseTallyLedgersCsv: parseTallyLedgersCsv,
    matchPartyLedger: matchPartyLedger,
    getSampleLedgers: getSampleLedgers,
    fetchLedgersFromBridge: fetchLedgersFromBridge,
    pushXmlToBridge: pushXmlToBridge
  };
})();
