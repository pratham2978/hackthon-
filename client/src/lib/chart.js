export function niceMax(n) {
  if (!Number.isFinite(n) || n <= 1) return 1;
  const pow = 10 ** Math.floor(Math.log10(n));
  for (const step of [1, 2, 5, 10]) if (n <= step * pow) return step * pow;
  return 10 * pow;
}

export function barPct(value, max) {
  if (!(max > 0) || !(value > 0)) return 0;
  return Math.round(Math.min(100, (value / max) * 100) * 100) / 100;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDay(day) {
  const [, m, d] = day.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? ""}`.trim();
}
