// The Vercel schedule runs at 19:00 UTC (00:30 IST the next day).
// Calculate the previous Indian calendar date regardless of the host timezone.
function previousIndiaDate(now = new Date()) {
  return new Date(now.getTime() + 330 * 60_000 - 86_400_000).toISOString().slice(0, 10);
}
module.exports = { previousIndiaDate };
