// Reference dates only. Nothing here becomes a company holiday until Admin or HR marks it.
// 2026 and 2027 follow the Government of India (DoPT) lists for Delhi offices:
// OM F.No.12/2/2023-JCA dated 3 July 2025 and 16 July 2026. Entry: [MM-DD, name, type, moonDependent].
// Add a new year here when its official list is published.
const lists = {
  2026: [
    ["01-01", "New Year's Day", "restricted"],
    ["01-03", "Hazrat Ali's Birthday", "restricted"],
    ["01-14", "Makar Sankranti / Pongal", "restricted"],
    ["01-23", "Basant Panchami", "restricted"],
    ["01-26", "Republic Day", "gazetted"],
    ["02-01", "Guru Ravidas's Birthday", "restricted"],
    ["02-15", "Maha Shivratri", "restricted"],
    ["02-19", "Shivaji Jayanti", "restricted"],
    ["03-03", "Holika Dahan", "restricted"],
    ["03-04", "Holi", "gazetted"],
    ["03-19", "Ugadi / Gudi Padwa / Cheti Chand", "restricted"],
    ["03-21", "Id-ul-Fitr", "gazetted", true],
    ["03-26", "Ram Navami", "gazetted"],
    ["03-31", "Mahavir Jayanti", "gazetted"],
    ["04-03", "Good Friday", "gazetted"],
    ["04-05", "Easter Sunday", "restricted"],
    ["04-14", "Vaisakhi / Vishu / Tamil New Year", "restricted"],
    ["05-01", "Buddha Purnima", "gazetted"],
    ["05-09", "Rabindranath Tagore Jayanti", "restricted"],
    ["05-27", "Id-ul-Zuha (Bakrid)", "gazetted", true],
    ["06-26", "Muharram", "gazetted", true],
    ["07-16", "Rath Yatra", "restricted"],
    ["08-15", "Independence Day", "gazetted"],
    ["08-26", "Id-e-Milad", "gazetted", true],
    ["08-28", "Raksha Bandhan", "restricted"],
    ["09-04", "Janmashtami", "gazetted"],
    ["09-14", "Ganesh Chaturthi", "restricted"],
    ["10-02", "Gandhi Jayanti", "gazetted"],
    ["10-20", "Dussehra", "gazetted"],
    ["10-29", "Karva Chauth", "restricted"],
    ["11-08", "Diwali", "gazetted"],
    ["11-11", "Bhai Dooj", "restricted"],
    ["11-15", "Chhath Puja", "restricted"],
    ["11-24", "Guru Nanak Jayanti", "gazetted"],
    ["12-24", "Christmas Eve", "restricted"],
    ["12-25", "Christmas Day", "gazetted"]
  ],
  2027: [
    ["01-01", "New Year's Day", "restricted"],
    ["01-14", "Makar Sankranti / Magha Bihu", "restricted"],
    ["01-15", "Pongal / Guru Gobind Singh Jayanti", "restricted"],
    ["01-26", "Republic Day", "gazetted"],
    ["02-11", "Basant Panchami", "restricted"],
    ["02-19", "Shivaji Jayanti", "restricted"],
    ["02-20", "Guru Ravidas's Birthday", "restricted"],
    ["03-02", "Swami Dayananda Saraswati Jayanti", "restricted"],
    ["03-05", "Jamat-ul-Vida", "restricted"],
    ["03-06", "Maha Shivratri", "restricted"],
    ["03-10", "Id-ul-Fitr", "gazetted", true],
    ["03-22", "Holika Dahan", "restricted"],
    ["03-23", "Holi", "gazetted"],
    ["03-26", "Good Friday", "gazetted"],
    ["03-28", "Easter Sunday", "restricted"],
    ["04-07", "Ugadi / Gudi Padwa / Cheti Chand", "restricted"],
    ["04-14", "Vaisakhi / Vishu / Tamil New Year", "restricted"],
    ["04-15", "Ram Navami", "gazetted"],
    ["04-19", "Mahavir Jayanti", "gazetted"],
    ["05-09", "Rabindranath Tagore Jayanti", "restricted"],
    ["05-17", "Id-ul-Zuha (Bakrid)", "gazetted", true],
    ["05-20", "Buddha Purnima", "gazetted"],
    ["06-16", "Muharram", "gazetted", true],
    ["07-05", "Rath Yatra", "restricted"],
    ["08-15", "Independence Day", "gazetted"],
    ["08-15", "Id-e-Milad", "gazetted", true],
    ["08-15", "Parsi New Year", "restricted"],
    ["08-17", "Raksha Bandhan", "restricted"],
    ["08-25", "Janmashtami", "gazetted"],
    ["09-04", "Ganesh Chaturthi", "restricted"],
    ["09-12", "Onam", "restricted"],
    ["10-02", "Gandhi Jayanti", "gazetted"],
    ["10-09", "Dussehra", "gazetted"],
    ["10-15", "Maharishi Valmiki Jayanti", "restricted"],
    ["10-18", "Karwa Chauth", "restricted"],
    ["10-28", "Naraka Chaturdashi", "restricted"],
    ["10-29", "Diwali", "gazetted"],
    ["10-30", "Govardhan Puja", "restricted"],
    ["10-31", "Bhai Dooj", "restricted"],
    ["11-04", "Chhath Puja", "restricted"],
    ["11-14", "Guru Nanak Jayanti", "gazetted"],
    ["11-24", "Guru Teg Bahadur's Martyrdom Day", "restricted"],
    ["12-12", "Hazrat Ali's Birthday", "restricted"],
    ["12-24", "Christmas Eve", "restricted"],
    ["12-25", "Christmas Day", "gazetted"]
  ],
};

// Same calendar date every year.
const fixed = [
  ['01-01', "New Year's Day"], ['01-26', 'Republic Day'], ['04-14', 'Ambedkar Jayanti'],
  ['05-01', 'Maharashtra Day / Labour Day'], ['08-15', 'Independence Day'],
  ['10-02', 'Gandhi Jayanti'], ['12-25', 'Christmas Day'],
];

// Easter is calculable for any year (Gregorian computus); Good Friday is two days before.
function goodFriday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easter = Date.UTC(year, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  return new Date(easter - 2 * 86400000).toISOString().slice(5, 10);
}

// One row per date, because a company can only close once on a day.
function indianCalendar(year) {
  const official = Object.hasOwn(lists, year);
  const entries = [...(official ? lists[year] : []), ...fixed];
  if (!official) entries.push([goodFriday(year), 'Good Friday']);
  const days = new Map();
  for (const [md, name, type = 'fixed', moon = false] of entries) {
    const date = year + '-' + md;
    const day = days.get(date) || { date, names: [], type, moon: false };
    if (!day.names.includes(name)) day.names.push(name);
    if (type === 'gazetted') day.type = type;
    day.moon ||= moon;
    days.set(date, day);
  }
  return { year, official, items: [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
    .map(({ names, ...day }) => ({ ...day, name: names.join(' / ') })) };
}

module.exports = { indianCalendar };
