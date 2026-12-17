// Local calendar controls have no time zone. Keep the original precision on an unchanged punch.
const two = n => String(n).padStart(2, '0');
export function localDay(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isFinite(+d) ? [d.getFullYear(),two(d.getMonth()+1),two(d.getDate())].join('-') : '';
}
export function localMinute(value) {
  const day = localDay(value);
  const d = new Date(value);
  return day ? day + 'T' + two(d.getHours()) + ':' + two(d.getMinutes()) : '';
}
export function punchInstant(value, original) {
  if (!value) return null;
  if (value === localMinute(original)) return original;
  return new Date(value).toISOString();
}
