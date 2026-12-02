export const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

const logTimeParts = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'shortOffset',
});

export function formatLogTime(value: Date): string {
  const part = Object.fromEntries(logTimeParts.formatToParts(value).map((p) => [p.type, p.value]));
  return `${part.day}/${part.month}/${part.year}, ${part.hour}:${part.minute}:${part.second} ${part.timeZoneName}`;
}
