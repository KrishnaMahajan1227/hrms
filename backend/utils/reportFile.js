// Writes report tables to Excel or PDF. A table: { title, columns: [[name, width, numeric]], rows, totals: [columnIndex] }
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

const footer = t => !t.totals?.length ? null : t.columns.map((_, i) => t.totals.includes(i)
  ? Math.round(t.rows.reduce((s, r) => s + Number(r[i] || 0), 0) * 100) / 100 : i === 0 ? 'Total' : '');

async function excel(res, tables, period) {
  const book = new ExcelJS.Workbook();
  const line = { style: 'thin', color: { argb: 'FFBFC5CD' } };
  for (const table of tables) {
    const cols = table.columns, total = footer(table);
    const sheet = book.addWorksheet(table.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 3 }],
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3' } });
    sheet.columns = cols.map(c => ({ width: c[1] + 2 }));
    sheet.addRow([table.title]).font = { bold: true, size: 14 };
    sheet.addRow([period]);
    [cols.map(c => c[0]), ...table.rows, ...(total ? [total] : [])].forEach((values, i) => {
      const head = i === 0, foot = total && i === table.rows.length + 1;
      sheet.addRow(values).eachCell({ includeEmpty: true }, (cell, n) => {
        const numeric = cols[n - 1][2];
        cell.border = { top: line, bottom: line, left: line, right: line };
        cell.alignment = { vertical: 'top', wrapText: true, horizontal: numeric ? 'right' : 'left' };
        if (numeric && !head && typeof cell.value === 'number') cell.numFmt = Number.isInteger(cell.value) ? '0' : '0.00';
        if (head) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3E8EF' } };
        if (head || foot) cell.font = { bold: true };
      });
    });
    if (table.rows.length) sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + table.rows.length, column: cols.length } };
  }
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(Buffer.from(await book.xlsx.writeBuffer()));
}

function pdf(res, tables, period) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, bufferPages: true });
  res.type('application/pdf');
  doc.pipe(res);
  const left = 28, width = doc.page.width - 56, bottom = doc.page.height - 44, pad = 3;
  tables.forEach((table, t) => {
    if (t) doc.addPage();
    const cols = table.columns, total = footer(table);
    const scale = width / cols.reduce((s, c) => s + c[1], 0), widths = cols.map(c => c[1] * scale);
    doc.font('Helvetica-Bold').fontSize(13).text(table.title, left, 28);
    doc.font('Helvetica').fontSize(9).text(period);
    let y = doc.y + 8;
    const draw = (values, bold, head) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(cols.length > 11 ? 7 : 8);
      // A very long note is shortened so one row always fits on a page. Excel keeps all of it.
      const text = values.map(v => { const s = String(v ?? ''); return s.length > 600 ? s.slice(0, 600) + '...' : s; });
      const height = Math.max(...text.map((v, i) => doc.heightOfString(v || ' ', { width: widths[i] - 2 * pad }))) + 2 * pad;
      if (y + height > bottom) { doc.addPage(); y = 28; if (!head) { draw(cols.map(c => c[0]), true, true); doc.font(bold ? 'Helvetica-Bold' : 'Helvetica'); } }
      let x = left;
      text.forEach((v, i) => {
        if (head) doc.rect(x, y, widths[i], height).fill('#e3e8ef');
        doc.lineWidth(0.5).rect(x, y, widths[i], height).stroke('#bfc5cd');
        doc.fillColor('black').text(v, x + pad, y + pad, { width: widths[i] - 2 * pad, height: height - pad, align: cols[i][2] ? 'right' : 'left' });
        x += widths[i];
      });
      y += height;
    };
    draw(cols.map(c => c[0]), true, true);
    table.rows.forEach(r => draw(r));
    if (total) draw(total, true);
  });
  const pages = doc.bufferedPageRange().count;
  for (let i = 0; i < pages; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).text(`Page ${i + 1} of ${pages}`, left, doc.page.height - 28, { width, align: 'right', lineBreak: false });
  }
  doc.end();
}

module.exports = (res, format, tables, period) => format === 'xlsx' ? excel(res, tables, period) : pdf(res, tables, period);
