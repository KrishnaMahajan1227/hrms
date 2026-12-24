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

export const toMinutes = (v) => v.split(":")[0] * 60 + Number(v.split(":")[1]);
export const fromMinutes = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
// Understands "10", "1030", "7:30 pm" and "19:00". Without AM/PM it picks office hours,
// and for an end time the first reading that falls after the start.
export const parseTime = (text, after) => {
  const match = /^(\d{1,2})(?:[:.]?(\d{2}))?\s*(?:([ap])\.?(?:m\.?)?)?$/i.exec(text.trim());
  if (!match) return "";
  let h = Number(match[1]);
  const m = Number(match[2] || 0), half = match[3]?.toLowerCase();
  if (m > 59 || h > 23 || (half && (h < 1 || h > 12))) return "";
  if (half) h = (h % 12) + (half === "p" ? 12 : 0);
  else if (h >= 1 && h <= 12) {
    const am = (h % 12) * 60 + m;
    if (after) h = am > toMinutes(after) ? h % 12 : h === 12 && 720 + m <= toMinutes(after) ? 0 : (h % 12) + 12;
    else h = h >= 7 && h <= 11 ? h : (h % 12) + 12;
  }
  return fromMinutes(h * 60 + m);
};
