export const timeLabel = (v) => {
  if (!v) return "";
  const [h, m] = v.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const duration = (hours) => {
  const total = Math.round(Number(hours || 0) * 60);
  return `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, "0")}m`;
};
// Returns 0 until both times make a valid range. An end of 12:00 AM means midnight.
export const hoursBetween = (start, end) => {
  if (!start || !end) return 0;
  const min = (v) => v.split(":")[0] * 60 + Number(v.split(":")[1]);
  return Math.max(0, ((min(end) || 1440) - min(start)) / 60);
};
