// Downloadable timesheet and assignment reports (Admin and Manager only).
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const Timesheet = require('../models/Timesheet');
const Employee = require('../models/Employee');
const Project = require('../models/Project');
const Task = require('../models/ProjectTask');
const { managerScope, fail } = require('../utils/workforce');
const { weekOf, isBreakRow, same } = require('../utils/projectRules');

const round = n => Math.round(n * 100) / 100;
const iso = d => new Date(d).toLocaleDateString('en-CA');
const day = d => d ? new Date(d).toISOString().slice(0, 10) : '';

// [title, width, numeric]
const columns = {
  detail: [['Date', 11], ['Employee', 18], ['Department', 14], ['Project', 18], ['Task', 22], ['Start', 7], ['End', 7], ['Hours', 7, true], ['Notes (work done)', 40], ['Status', 10]],
  employee: [['Employee', 24], ['Department', 20], ['Designation', 22], ['Days worked', 12, true], ['Projects', 40], ['Total hours', 12, true]],
  project: [['Project', 28], ['Employee', 24], ['Days worked', 12, true], ['Total hours', 12, true]],
  task: [['Project', 24], ['Task', 32], ['Employee', 20], ['Days worked', 11, true], ['Total hours', 11, true]],
  assignments: [['Employee', 18], ['Project', 20], ['Project status', 11], ['Task', 26], ['Task status', 11], ['Priority', 9], ['Progress %', 9, true], ['Deadline', 11], ['Est. hours', 8, true], ['Hours in period', 9, true]],
};
const titles = { detail: 'Work log', employee: 'Employee summary', project: 'Project summary', task: 'Task summary', assignments: 'Assignments' };

function group(rows, keys, build) {
  const map = new Map();
  for (const r of rows) {
    const key = keys.map(k => r[k]).join('\u0000');
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return [...map.values()].map(list => build(list[0], new Set(list.map(r => r.date)).size, round(list.reduce((t, r) => t + r.hours, 0)), list))
    .sort((a, b) => a.join(' ').localeCompare(b.join(' ')));
}

async function collect(u, { from, to, employeeId, projectId }) {
  const valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  if (!valid(from) || !valid(to) || from > to) fail(400, 'Choose a valid From and To date');
  if (Date.parse(to) - Date.parse(from) > 366 * 86400000) fail(400, 'Choose a period of one year or less');
  if ([employeeId, projectId].some(v => v && !/^[a-f0-9]{24}$/i.test(v))) fail(400, 'Invalid filter');
  const { tenantId } = u, scope = await managerScope(u, true);
  const people = await Employee.find({ tenantId, ...(scope.employeeId ? { _id: scope.employeeId } : {}) }).select('name department designation').lean();
  const chosen = people.filter(p => !employeeId || same(p._id, employeeId));
  const ids = chosen.map(p => p._id), byId = new Map(chosen.map(p => [String(p._id), p]));
  const [sheets, projects, tasks] = await Promise.all([
    Timesheet.find({ tenantId, employeeId: { $in: ids }, weekStart: { $gte: weekOf(from).weekStart, $lte: weekOf(to).weekStart } }).lean(),
    Project.find({ tenantId, archived: false }).select('name status memberIds dueDate').lean(),
    Task.find({ tenantId, assigneeId: { $in: ids }, archived: false }).lean(),
  ]);
  const log = [];
  for (const s of sheets) {
    const p = byId.get(String(s.employeeId));
    for (const e of s.entries) {
      const d = new Date(s.weekStart); d.setDate(d.getDate() + e.day);
      const date = iso(d);
      if (date < from || date > to || !(e.hours > 0) || isBreakRow(e) || (projectId && !same(e.projectId, projectId))) continue;
      log.push({ date, employeeId: String(p._id), name: p.name, department: p.department || '', designation: p.designation || '',
        project: e.project || 'Other work', projectId: String(e.projectId || ''), task: e.task || 'Work', taskId: String(e.taskId || ''),
        start: e.start || '', end: e.end || '', hours: e.hours, notes: e.notes || '', status: s.status === 'Pending' ? 'Submitted' : s.status });
    }
  }
  log.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name) || a.start.localeCompare(b.start));

  const hoursFor = (person, key, id) => round(log.filter(r => r.employeeId === person && r[key] === id).reduce((t, r) => t + r.hours, 0));
  const assignments = [];
  for (const project of projects.filter(p => !projectId || same(p._id, projectId))) {
    const own = tasks.filter(t => same(t.projectId, project._id));
    const members = new Set([...(project.memberIds || []), ...own.map(t => t.assigneeId)].map(String));
    for (const id of members) {
      const person = byId.get(id);
      if (!person) continue;
      const mine = own.filter(t => same(t.assigneeId, id));
      if (!mine.length) assignments.push([person.name, project.name, project.status, 'No task assigned', '', '', '', day(project.dueDate), '', hoursFor(id, 'projectId', String(project._id))]);
      for (const t of mine) assignments.push([person.name, project.name, project.status, t.title, t.status, t.priority, t.progress || 0, day(project.dueDate), t.estimatedHours || 0, hoursFor(id, 'taskId', String(t._id))]);
    }
  }
  assignments.sort((a, b) => a.slice(0, 4).join(' ').localeCompare(b.slice(0, 4).join(' ')));

  return {
    people: people.map(p => ({ _id: p._id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    projects: projects.filter(p => !scope.employeeId || p.memberIds.some(m => people.some(x => same(x._id, m))))
      .map(p => ({ _id: p._id, name: p.name })),
    totalHours: round(log.reduce((t, r) => t + r.hours, 0)),
    tables: {
      detail: log.map(r => [r.date, r.name, r.department, r.project, r.task, r.start, r.end, r.hours, r.notes, r.status]),
      employee: group(log, ['employeeId'], (r, days, hours, list) => [r.name, r.department, r.designation, days, [...new Set(list.map(x => x.project))].join(', '), hours]),
      project: group(log, ['project', 'employeeId'], (r, days, hours) => [r.project, r.name, days, hours]),
      task: group(log, ['project', 'task', 'employeeId'], (r, days, hours) => [r.project, r.task, r.name, days, hours]),
      assignments,
    },
  };
}

// The column that holds hours worked, totalled at the foot of each table.
const totalColumn = { detail: 7, employee: 5, project: 3, task: 4, assignments: 9 };
const footer = (type, rows) => columns[type].map((_, i) => i === 0 ? 'Total' : i === totalColumn[type] ? round(rows.reduce((t, r) => t + r[i], 0)) : '');

async function excel(res, data, types, period) {
  const book = new ExcelJS.Workbook();
  const line = { style: 'thin', color: { argb: 'FFBFC5CD' } };
  for (const type of types) {
    const cols = columns[type], rows = data.tables[type];
    const sheet = book.addWorksheet(titles[type], { views: [{ state: 'frozen', ySplit: 3 }],
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3' } });
    sheet.columns = cols.map(c => ({ width: c[1] + 2 }));
    sheet.addRow([titles[type]]).font = { bold: true, size: 14 };
    sheet.addRow([period]);
    [cols.map(c => c[0]), ...rows, footer(type, rows)].forEach((values, i) => {
      const row = sheet.addRow(values);
      row.eachCell({ includeEmpty: true }, (cell, n) => {
        const numeric = cols[n - 1][2];
        cell.border = { top: line, bottom: line, left: line, right: line };
        cell.alignment = { vertical: 'top', wrapText: true, horizontal: numeric ? 'right' : 'left' };
        if (numeric && i) cell.numFmt = /hours/i.test(cols[n - 1][0]) ? '0.00' : '0';
        if (i === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3E8EF' } };
        if (i === 0 || i === rows.length + 1) cell.font = { bold: true };
      });
    });
    if (rows.length) sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + rows.length, column: cols.length } };
  }
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(Buffer.from(await book.xlsx.writeBuffer()));
}

function pdf(res, data, types, period) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, bufferPages: true });
  res.type('application/pdf');
  doc.pipe(res);
  const left = 28, width = doc.page.width - 56, bottom = doc.page.height - 44, pad = 3;
  types.forEach((type, t) => {
    if (t) doc.addPage();
    const cols = columns[type], rows = data.tables[type];
    const scale = width / cols.reduce((s, c) => s + c[1], 0), widths = cols.map(c => c[1] * scale);
    doc.font('Helvetica-Bold').fontSize(13).text(titles[type], left, 28);
    doc.font('Helvetica').fontSize(9).text(period);
    let y = doc.y + 8;
    const draw = (values, bold, fill) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      // A very long note is shortened so one row always fits on a page. Excel keeps all of it.
      const text = values.map(v => { const s = String(v ?? ''); return s.length > 600 ? s.slice(0, 600) + '...' : s; });
      const height = Math.max(...text.map((v, i) => doc.heightOfString(v || ' ', { width: widths[i] - 2 * pad }))) + 2 * pad;
      if (y + height > bottom) { doc.addPage(); y = 28; if (!fill) { draw(cols.map(c => c[0]), true, true); doc.font(bold ? 'Helvetica-Bold' : 'Helvetica'); } }
      let x = left;
      text.forEach((v, i) => {
        if (fill) doc.rect(x, y, widths[i], height).fill('#e3e8ef');
        doc.lineWidth(0.5).rect(x, y, widths[i], height).stroke('#bfc5cd');
        doc.fillColor('black').text(v, x + pad, y + pad, { width: widths[i] - 2 * pad, height: height - pad, align: cols[i][2] ? 'right' : 'left' });
        x += widths[i];
      });
      y += height;
    };
    draw(cols.map(c => c[0]), true, true);
    rows.forEach(r => draw(r));
    draw(footer(type, rows), true);
  });
  const pages = doc.bufferedPageRange().count;
  for (let i = 0; i < pages; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).text(`Page ${i + 1} of ${pages}`, left, doc.page.height - 28, { width, align: 'right', lineBreak: false });
  }
  doc.end();
}

async function report(req, res) {
  const { type = 'detail', format = 'json', from, to } = req.query;
  const types = type === 'all' ? Object.keys(columns) : [type];
  if (!types.every(t => Object.hasOwn(columns, t)) || !['json', 'xlsx', 'pdf'].includes(format)) fail(400, 'Invalid report');
  const data = await collect(req.user, req.query);
  if (format === 'json') return res.json({ people: data.people, projects: data.projects, totalHours: data.totalHours,
    tables: types.map(t => ({ type: t, title: titles[t], columns: columns[t].map(c => c[0]), rows: data.tables[t] })) });
  const period = `Period: ${from} to ${to}` + (types.includes('assignments') ? '  (assignments show the current position)' : '');
  res.attachment(`timesheet-${type}-${from}-to-${to}.${format}`);
  return format === 'xlsx' ? excel(res, data, types, period) : pdf(res, data, types, period);
}
module.exports = { report };
