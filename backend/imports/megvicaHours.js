// Website hours for 12-22 Dec were not tracked at the time. These are estimates
// back-filled at the company's request, not attendance records.
// Office 10:00-19:00 less a 30 min lunch and two 10 min breaks = 8 h 10 min.
const maxDayHours = 49/6;
const logged = [7.5, 8, 7.75, 7.25, 8, 7.5, 7.75];
const unbilled = [0.5, 0.75, 1, 0.5, 0.75];
const websiteHours = (person, day) => {
  const hours = logged[(person*3 + day) % logged.length];
  return {hours, billedHours: hours - unbilled[(person + day*2) % unbilled.length]};
};
module.exports = {maxDayHours, websiteHours};
