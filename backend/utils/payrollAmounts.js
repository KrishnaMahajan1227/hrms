const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const midOf = (y, m) => new Date(y, m - 1, 15, 0, 0, 0, 0);

// Map a variety of “state names” (or codes) to PT slab codes
const PT_STATE_MAP = {
  'MAHARASHTRA': 'MH', 'MH': 'MH',
  'KARNATAKA': 'KA', 'KA': 'KA',
  'WEST BENGAL': 'WB', 'WB': 'WB',
  'TAMIL NADU': 'TN', 'TN': 'TN',
};

function normalizePtState(input) {
  if (!input) return '';
  const raw = String(input).trim().toUpperCase();
  // Often location is “City, State” or “Pune, Maharashtra”
  const parts = raw.split(/[,\-]/).map(s => s.trim());
  for (const p of parts) {
    if (PT_STATE_MAP[p]) return PT_STATE_MAP[p];
  }
  return PT_STATE_MAP[raw] || '';
}

function computePT(ptState, gross) {
  const code = normalizePtState(ptState);
  const g = Number(gross) || 0;
  switch (code) {
    case 'MH': return g > 10000 ? 200 : 0;
    case 'KA': return g > 15000 ? 200 : 0;
    case 'WB': return g > 10000 ? 110 : 0;
    case 'TN': return g > 21000 ? 208 : 0;
    default:   return 0;
  }
}

function computePF(pfEligible, basicProrated) {
  if (!pfEligible) return 0;
  const capWage = 15000; // usual statutory ceiling
  const basis = Math.min(Number(basicProrated) || 0, capWage);
  return round2(basis * 0.12);
}

function computeESI(esiEligible, grossProrated) {
  if (!esiEligible) return 0;
  const g = Number(grossProrated) || 0;
  return g <= 21000 ? round2(g * 0.0075) : 0; // employee contribution
}

/**
 * Normalize a salary structure so the engine can compute from any of:
 * - explicit monthly amounts: basicMonthly/hraMonthly/specialMonthly/allowances[{amountMonthly}]
 * - base + percentages: baseMonthly (or monthlyBase) with basicPct/hraPct/specialPct and allowances[{amountMonthly|pctOfBase}]
 * - fallback to Employee.salary (monthlyBase or ctcMonthly)
 */
function normalizeStructure({ ss, employee, defaultMonthlyBase }) {
  // Gather base
  let baseMonthly =
    Number(ss?.baseMonthly) || Number(ss?.monthlyBase) || Number(ss?.fixedMonthly) ||
    Number(employee?.salary?.monthlyBase) || Number(employee?.salary?.baseMonthly) ||
    Number(employee?.salary?.ctcMonthly) || Number(employee?.monthlyBase) || Number(employee?.monthlySalary) || Number(employee?.ctcMonthly) || (typeof employee?.salary === 'number' ? employee.salary : 0) || Number(defaultMonthlyBase) || 0;

  // If explicit monthlies exist, take them; else derive from base + pct
  const hasExplicit = Number(ss?.basicMonthly) || Number(ss?.hraMonthly) || Number(ss?.specialMonthly);

  const basicPct   = Number(ss?.basicPct)   || 0;
  const hraPct     = Number(ss?.hraPct)     || 0;
  const specialPct = Number(ss?.specialPct) || 0;

  // Allowances can be fixed monthly or % of base
  const allowances = Array.isArray(ss?.allowances) ? ss.allowances.map(a => ({
    amountMonthly: Number(a.amountMonthly) || 0,
    pctOfBase: Number(a.pctOfBase) || 0,
    name: a.name || 'Allowance',
  })) : [];

  // Overtime
  let otRatePerHour =
    Number(ss?.otRatePerHour) ||
    (baseMonthly ? Number(baseMonthly) / 26 / 8 : 0); // fallback: 1 hour = base / 26 / 8

  // Statutory flags
  const pfEligible = !!ss?.pfEligible;
  const esiEligible = !!ss?.esiEligible;
  const ptState = ss?.ptState || employee?.location || '';

  // If explicit amounts not present, derive from base + pct
  let basicMonthly   = Number(ss?.basicMonthly)   || 0;
  let hraMonthly     = Number(ss?.hraMonthly)     || 0;
  let specialMonthly = Number(ss?.specialMonthly) || 0;
  let allowancesMonthly = allowances.reduce((a, x) => a + Number(x.amountMonthly || 0), 0);

  if (!hasExplicit && baseMonthly) {
    if (!basicMonthly && basicPct)   basicMonthly   = round2(baseMonthly * basicPct / 100);
    if (!hraMonthly && hraPct)       hraMonthly     = round2(baseMonthly * hraPct / 100);
    if (!specialMonthly && specialPct) specialMonthly = round2(baseMonthly * specialPct / 100);
    // % of base in allowances
    const pctSum = allowances.reduce((a, x) => a + (x.pctOfBase || 0), 0);
    if (pctSum) {
      allowancesMonthly += round2(baseMonthly * pctSum / 100);
    }
    // If still everything zero but baseMonthly exists, just treat as Special to avoid full zeros:
    if (!(basicMonthly || hraMonthly || specialMonthly)) {
      specialMonthly = round2(baseMonthly);
    }
  }

  return {
    basicMonthly,
    hraMonthly,
    specialMonthly,
    allowancesMonthly,
    otRatePerHour,
    pfEligible,
    esiEligible,
    ptState,
    bank: ss?.bank || {},
  };
}

function computeFromNormalized({ att, emp, ns }) {
  // pro-rata factor
  const factor = att.workingDays > 0 ? clamp(Number(att.payableDays) / Number(att.workingDays), 0, 1) : 0;

  const basic     = round2(ns.basicMonthly * factor);
  const hra       = round2(ns.hraMonthly * factor);
  const special   = round2(ns.specialMonthly * factor);
  const allowances= round2(ns.allowancesMonthly * factor);
  const overtime  = round2((Number(ns.otRatePerHour) || 0) * (Number(att.otHours) || 0));

  const gross = round2(basic + hra + special + allowances + overtime);

  const pf   = computePF(ns.pfEligible, basic);
  const esi  = computeESI(ns.esiEligible, gross);
  const pt   = computePT(ns.ptState || emp?.location || '', gross);
  const tds  = 0;
  const others = 0;
  const deductionsTotal = round2(pf + esi + pt + tds + others);
  const net  = round2(gross - deductionsTotal);

  return {
    workingDays: Number(att.workingDays) || 0,
    payableDays: Number(att.payableDays) || 0,
    lopDays: Number(att.lopDays) || 0,
    otHours: Number(att.otHours) || 0,
    earnings: { basic, hra, special, allowances, overtime, gross },
    deductions: { pf, esi, pt, tds, others, total: deductionsTotal },
    netPay: net,
  };
}

async function structuresForMonth(tenantId, employeeIds, year, month) {
  const mid = midOf(year, month);
  const rows = await require('../models/SalaryStructure').find({ tenantId, employeeId: { $in: employeeIds },
    effectiveFrom: { $lte: mid }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: mid } }],
  }).sort({ effectiveFrom: 1 }).lean();
  return new Map(rows.map(row => [String(row.employeeId), row]));
}

const earningsKeys = { BASIC:'basic', HRA:'hra', SPECIAL:'special', ALLOW:'allowances', OT:'overtime' };
const deductionKeys = { PF:'pf', ESI:'esi', PT:'pt', TDS:'tds', OTH:'others' };

function groupedMoney(items, keys, other) {
  const result = Object.fromEntries(Object.values(keys).map(key => [key, 0]));
  for (const item of items) {
    const key = keys[item.code] || other;
    result[key] = round2(result[key] + item.amount);
  }
  return result;
}

module.exports = { normalizeStructure, computeFromNormalized, normalizePtState, structuresForMonth, round2,
  earningsKeys, deductionKeys, groupedMoney };
