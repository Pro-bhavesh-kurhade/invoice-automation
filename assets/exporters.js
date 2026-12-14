(function () {
  function escXml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function escCsv(val) {
    var s = String(val == null ? '' : val);
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function toTallyDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      return new Date().toISOString().slice(0, 10).replace(/-/g, '');
    }
    return iso.replace(/-/g, '');
  }

  function triggerDownload(content, filename, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function buildTallyXML(invoices) {
    var createdLedgers = {};
    var masterMessages = [];

    invoices.forEach(function (inv) {
      var party = (inv.party_ledger || inv.party_name || '').trim();
      if (!party || !inv.create_party_ledger) return;
      var key = party.toLowerCase();
      if (createdLedgers[key]) return;
      createdLedgers[key] = true;

      var parent = inv.doc_type === 'Sales' ? 'Sundry Debtors' : 'Sundry Creditors';
      masterMessages.push(
        '        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n' +
        '          <LEDGER NAME="' + escXml(party) + '" ACTION="Create">\n' +
        '            <NAME>' + escXml(party) + '</NAME>\n' +
        '            <PARENT>' + parent + '</PARENT>\n' +
        '            <ISBILLWISEON>Yes</ISBILLWISEON>\n' +
        (inv.gstin ? '            <PARTYGSTIN>' + escXml(inv.gstin) + '</PARTYGSTIN>\n' : '') +
        (inv.gstin ? '            <GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE>\n' : '') +
        '          </LEDGER>\n' +
        '        </TALLYMESSAGE>'
      );
    });

    var voucherMessages = invoices.map(function (inv) {
      var vchType = inv.doc_type === 'Sales' ? 'Sales' : 'Purchase';
      var isPurchase = vchType === 'Purchase';
      var dateStr = toTallyDate(inv.invoice_date);
      var party = escXml((inv.party_ledger || inv.party_name || 'Sundry Party').trim());
      var ledger = escXml((inv.ledger_name || (isPurchase ? 'Purchase Accounts' : 'Sales Accounts')).trim());
      var invNo = escXml(inv.invoice_number || ('INV-' + inv.id));
      var narration = escXml((inv.notes ? inv.notes + ' | ' : '') + 'Imported via InvoiceDesk Online | File: ' + inv.original_name);

      var taxable = parseFloat(inv.taxable_value || 0);
      var tax = parseFloat(inv.tax_amount || 0);
      var total = parseFloat(inv.invoice_total || 0);
      if (total === 0 && (taxable > 0 || tax > 0)) total = taxable + tax;
      if (taxable === 0 && total > 0) taxable = Math.max(0, total - tax);

      var partySign = isPurchase ? total : -total;
      var partyDeemed = isPurchase ? 'No' : 'Yes';
      var expSign = isPurchase ? -taxable : taxable;
      var expDeemed = isPurchase ? 'Yes' : 'No';

      var taxEntries = '';
      if (tax > 0) {
        if ((inv.tax_mode || 'CGST+SGST') === 'IGST') {
          var igstAmt = isPurchase ? -tax : tax;
          taxEntries =
            '            <ALLLEDGERENTRIES.LIST>\n' +
            '              <LEDGERNAME>' + (isPurchase ? 'Input IGST' : 'Output IGST') + '</LEDGERNAME>\n' +
            '              <ISDEEMEDPOSITIVE>' + expDeemed + '</ISDEEMEDPOSITIVE>\n' +
            '              <AMOUNT>' + igstAmt.toFixed(2) + '</AMOUNT>\n' +
            '            </ALLLEDGERENTRIES.LIST>\n';
        } else {
          var half = tax / 2;
          var halfAmt = isPurchase ? -half : half;
          taxEntries =
            '            <ALLLEDGERENTRIES.LIST>\n' +
            '              <LEDGERNAME>' + (isPurchase ? 'Input CGST' : 'Output CGST') + '</LEDGERNAME>\n' +
            '              <ISDEEMEDPOSITIVE>' + expDeemed + '</ISDEEMEDPOSITIVE>\n' +
            '              <AMOUNT>' + halfAmt.toFixed(2) + '</AMOUNT>\n' +
            '            </ALLLEDGERENTRIES.LIST>\n' +
            '            <ALLLEDGERENTRIES.LIST>\n' +
            '              <LEDGERNAME>' + (isPurchase ? 'Input SGST' : 'Output SGST') + '</LEDGERNAME>\n' +
            '              <ISDEEMEDPOSITIVE>' + expDeemed + '</ISDEEMEDPOSITIVE>\n' +
            '              <AMOUNT>' + halfAmt.toFixed(2) + '</AMOUNT>\n' +
            '            </ALLLEDGERENTRIES.LIST>\n';
        }
      }

      return (
        '        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n' +
        '          <VOUCHER VCHTYPE="' + vchType + '" ACTION="Create">\n' +
        '            <DATE>' + dateStr + '</DATE>\n' +
        '            <VOUCHERTYPENAME>' + vchType + '</VOUCHERTYPENAME>\n' +
        '            <VOUCHERNUMBER>' + invNo + '</VOUCHERNUMBER>\n' +
        '            <REFERENCE>' + invNo + '</REFERENCE>\n' +
        '            <PARTYLEDGERNAME>' + party + '</PARTYLEDGERNAME>\n' +
        (inv.gstin ? '            <PARTYGSTIN>' + escXml(inv.gstin) + '</PARTYGSTIN>\n' : '') +
        '            <NARRATION>' + narration + '</NARRATION>\n' +
        '            <ALLLEDGERENTRIES.LIST>\n' +
        '              <LEDGERNAME>' + party + '</LEDGERNAME>\n' +
        '              <ISDEEMEDPOSITIVE>' + partyDeemed + '</ISDEEMEDPOSITIVE>\n' +
        '              <AMOUNT>' + partySign.toFixed(2) + '</AMOUNT>\n' +
        '            </ALLLEDGERENTRIES.LIST>\n' +
        '            <ALLLEDGERENTRIES.LIST>\n' +
        '              <LEDGERNAME>' + ledger + '</LEDGERNAME>\n' +
        '              <ISDEEMEDPOSITIVE>' + expDeemed + '</ISDEEMEDPOSITIVE>\n' +
        '              <AMOUNT>' + expSign.toFixed(2) + '</AMOUNT>\n' +
        '            </ALLLEDGERENTRIES.LIST>\n' +
        taxEntries +
        '          </VOUCHER>\n' +
        '        </TALLYMESSAGE>'
      );
    });

    var allMessages = masterMessages.concat(voucherMessages).join('\n');

    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<ENVELOPE>\n' +
      '  <HEADER>\n' +
      '    <TALLYREQUEST>Import Data</TALLYREQUEST>\n' +
      '  </HEADER>\n' +
      '  <BODY>\n' +
      '    <IMPORTDATA>\n' +
      '      <REQUESTDESC>\n' +
      '        <REPORTNAME>Vouchers</REPORTNAME>\n' +
      '      </REQUESTDESC>\n' +
      '      <REQUESTDATA>\n' +
      allMessages + '\n' +
      '      </REQUESTDATA>\n' +
      '    </IMPORTDATA>\n' +
      '  </BODY>\n' +
      '</ENVELOPE>\n'
    );
  }

  function exportCSV(invoices) {
    var headers = [
      'ID', 'File Name', 'Doc Type', 'Party Name', 'Party Tally Ledger', 'Create New Ledger',
      'GSTIN', 'Invoice Number', 'Invoice Date', 'Tax Mode',
      'Taxable Value', 'Tax Amount', 'Invoice Total',
      'Expense/Purchase Ledger', 'Status', 'Notes', 'Updated At'
    ];
    var rows = [headers.map(escCsv).join(',')];
    invoices.forEach(function (inv) {
      rows.push([
        inv.id,
        inv.original_name,
        inv.doc_type,
        inv.party_name,
        inv.party_ledger || inv.party_name,
        inv.create_party_ledger ? 'Yes' : 'No',
        inv.gstin,
        inv.invoice_number,
        inv.invoice_date,
        inv.tax_mode || 'CGST+SGST',
        inv.taxable_value,
        inv.tax_amount,
        inv.invoice_total,
        inv.ledger_name,
        inv.review_status,
        inv.notes,
        inv.updated_at
      ].map(escCsv).join(','));
    });
    triggerDownload('\uFEFF' + rows.join('\r\n'), 'InvoiceDesk_Export.csv', 'text/csv;charset=utf-8;');
  }

  function exportTallyXML(invoices) {
    var xml = buildTallyXML(invoices);
    triggerDownload(xml, 'Tally_Vouchers_Import.xml', 'application/xml;charset=utf-8;');
  }

  window.InvoiceExporters = {
    buildTallyXML: buildTallyXML,
    exportCSV: exportCSV,
    exportTallyXML: exportTallyXML
  };
})();
