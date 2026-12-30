// CSV cells that start like a formula are neutralised, so Excel never runs user-typed text.
const cell = value => {
  if (typeof value !== 'string') return value ?? '';
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};
module.exports = rows => rows.map(r => r.map(cell).join(',')).join('\n');
