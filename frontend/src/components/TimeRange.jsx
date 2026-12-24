import { useState } from "react";
import { duration, fromMinutes, hoursBetween, parseTime, timeLabel, toMinutes } from "./time";
import "../styles/TimesheetPage.css";

// One box per time: type it, or pick from the list.
export function TimeBox({ label, value, after, onChange, required, placeholder }) {
  const [draft, setDraft] = useState(null);
  const first = after ? toMinutes(after) + 15 : 0;
  const options = [];
  for (let m = first; m <= (after ? 1440 : 1425); m += 15) options.push(fromMinutes(m));
  const invalid = draft !== null && draft !== "" && !parseTime(draft, after);
  const pick = (v) => { onChange(v); setDraft(null); document.activeElement?.blur(); };
  const scrollToStart = (node) => {
    const target = node?.querySelector(`[data-t="${value || (after ? "" : "09:00")}"]`);
    if (target) node.scrollTop = target.offsetTop - 6;
  };
  return (
    <label className="tm">
      <span>{label}</span>
      <input
        value={draft ?? timeLabel(value)} placeholder={placeholder} required={required} autoComplete="off" aria-invalid={invalid}
        ref={(el) => el?.setCustomValidity(invalid ? "Type a time like 10:00 AM" : "")}
        onFocus={(e) => { setDraft(timeLabel(value)); e.target.select(); }}
        onChange={(e) => { setDraft(e.target.value); onChange(parseTime(e.target.value, after)); }}
        onBlur={() => setDraft((d) => (d && !parseTime(d, after) ? d : null))}
        onKeyDown={(e) => { if (e.key === "Enter" && invalid) e.preventDefault(); }}
      />
      <span className="tm-list" ref={scrollToStart}>
        {options.map((t) => (
          <button type="button" tabIndex={-1} key={t} data-t={t} className={t === value ? "on" : ""}
            onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); pick(t); }}>
            {timeLabel(t)}{after && <small>{duration(hoursBetween(after, t))}</small>}
          </button>
        ))}
      </span>
    </label>
  );
}

export default function TimeRange({ start, end, onChange, required }) {
  const hours = hoursBetween(start, end);
  const bad = start && end && !hours;
  return (
    <div className="tm-range">
      <TimeBox label="Start time" placeholder="10:00 AM" value={start} required={required} onChange={(v) => onChange(v, end)} />
      <TimeBox label="End time" placeholder="7:00 PM" value={end} after={start} required={required} onChange={(v) => onChange(start, v)} />
      <div className="tm">
        <span>Duration</span>
        <output className={bad ? "tm-total bad" : "tm-total"}>{bad ? "Check end time" : duration(hours)}</output>
      </div>
    </div>
  );
}
