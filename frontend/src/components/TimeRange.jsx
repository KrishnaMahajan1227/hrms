import { useState } from "react";
import { duration, hoursBetween } from "./time";
import "../styles/TimesheetPage.css";

// Hour, minute and AM/PM pickers. The value stays "" until an hour is chosen.
function TimeSelect({ label, value, onChange, required, disabled }) {
  const [h, m] = value ? value.split(":").map(Number) : [null, 0];
  const [half, setHalf] = useState(label === "From" ? "AM" : "PM");
  const period = h === null ? half : h < 12 ? "AM" : "PM";
  const hour = h === null ? "" : h % 12 || 12;
  const build = (nh, nm, p) => nh === "" ? "" : `${String((Number(nh) % 12) + (p === "PM" ? 12 : 0)).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), m])].sort((a, b) => a - b);
  return (
    <fieldset className="tm" disabled={disabled}>
      <legend>{label}</legend>
      <select aria-label={label + " hour"} required={required} value={hour} onChange={(e) => onChange(build(e.target.value, m, period))}>
        <option value="">Hr</option>
        {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <select aria-label={label + " minute"} value={m} onChange={(e) => onChange(build(hour, e.target.value, period))} disabled={hour === ""}>
        {minutes.map((x) => <option key={x} value={x}>{String(x).padStart(2, "0")}</option>)}
      </select>
      <select aria-label={label + " AM or PM"} value={period} onChange={(e) => { setHalf(e.target.value); onChange(build(hour, m, e.target.value)); }}>
        <option>AM</option>
        <option>PM</option>
      </select>
    </fieldset>
  );
}

export default function TimeRange({ start, end, onChange, required, disabled }) {
  const hours = hoursBetween(start, end);
  return (
    <div className="tm-range">
      <TimeSelect label="From" value={start} required={required} disabled={disabled} onChange={(v) => onChange(v, end)} />
      <TimeSelect label="To" value={end} required={required} disabled={disabled} onChange={(v) => onChange(start, v)} />
      <output className={start && end && !hours ? "tm-total bad" : "tm-total"}>
        {start && end && !hours ? "End must be after start" : duration(hours)}
      </output>
    </div>
  );
}
