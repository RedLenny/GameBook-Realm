// "Dnes v 14:27", "Včera v 21:03" or "12. 1. 2025 v 10:14" (local time).
export function formatLastPlayed(value, now = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((day(now) - day(date)) / 86400000);
  if (diffDays === 0) return `Dnes v ${time}`;
  if (diffDays === 1) return `Včera v ${time}`;
  return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()} v ${time}`;
}
