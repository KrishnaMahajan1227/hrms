// Weekly off days are a per-company setting. Numbers follow Date#getDay: 0 is Sunday.
const Company = require('../models/Company');

// Companies that have not saved a choice keep Saturday and Sunday off, so their
// leave and payroll figures do not change. Megvica works Monday to Saturday.
function resolveWeeklyOffs(company) {
  if (Array.isArray(company?.weeklyOffs)) return company.weeklyOffs;
  return /^megvica\b/i.test(String(company?.name || '').trim()) ? [0] : [0, 6];
}

async function companyWeeklyOffs(tenantId, session = null) {
  return resolveWeeklyOffs(await Company.findOne({ tenantId }).select('name weeklyOffs').session(session).lean());
}

const validWeeklyOffs = value => Array.isArray(value) && value.length < 7 &&
  value.every(day => Number.isInteger(day) && day >= 0 && day <= 6) && new Set(value).size === value.length;

module.exports = { resolveWeeklyOffs, companyWeeklyOffs, validWeeklyOffs };
