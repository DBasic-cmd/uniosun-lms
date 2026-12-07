// Test and assignment times are entered as wall-clock times ("01:30 PM") for the
// institution's local day. The server may run in a different timezone (Render
// runs in UTC), so turn them into real instants using a fixed timezone instead
// of whatever timezone the server happens to be in.
const SCHEDULE_TIMEZONE = process.env.APP_TIMEZONE || 'Africa/Lagos';

// Minutes the given timezone is ahead of UTC at the given instant.
const timezoneOffsetMinutes = (instant, timeZone) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const value = (type) => Number(parts.find((part) => part.type === type).value);
  const asUtc = Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second'));
  return Math.round((asUtc - instant.getTime()) / 60000);
};

// Date-only values are stored as UTC midnight, so read the calendar day in UTC.
const getCalendarDay = (dateField) => {
  if (typeof dateField === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateField)) {
    return dateField.slice(0, 10).split('-').map(Number);
  }
  const date = new Date(dateField);
  if (Number.isNaN(date.getTime())) return [];
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
};

// Accepts 12h ("01:30 PM") or 24h ("13:30") times. Returns an invalid Date on bad input.
const getScheduledTime = (dateField, timeStr, timeZone = SCHEDULE_TIMEZONE) => {
  const dateParts = getCalendarDay(dateField);
  if (dateParts.length !== 3 || typeof timeStr !== 'string') return new Date(NaN);

  const timeMatch = timeStr.trim().match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)?$/i);
  if (!timeMatch) return new Date(NaN);
  let hours = Number(timeMatch[1]);
  const minutes = Number(timeMatch[2]);
  const ampm = timeMatch[3]?.toUpperCase();

  if (ampm) {
    if (hours < 1 || hours > 12) return new Date(NaN);
    if (ampm === 'PM' && hours < 12) hours += 12;
    if (ampm === 'AM' && hours === 12) hours = 0;
  } else if (hours > 23) {
    return new Date(NaN);
  }

  const [year, month, day] = dateParts;
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hours, minutes);
  const check = new Date(wallClockAsUtc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return new Date(NaN);
  }

  // Shift by the timezone's offset; re-check once so DST changes land correctly.
  let instant = wallClockAsUtc - timezoneOffsetMinutes(new Date(wallClockAsUtc), timeZone) * 60000;
  instant = wallClockAsUtc - timezoneOffsetMinutes(new Date(instant), timeZone) * 60000;
  return new Date(instant);
};

module.exports = { getScheduledTime, SCHEDULE_TIMEZONE };
