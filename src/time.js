const pad = (n) => String(n).padStart(2, '0');

function fmtDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function fmtDateTime(d) {
  return `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function today() { return fmtDate(new Date()); }

function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

// Semua tanggal YYYY-MM-DD dalam satu bulan "YYYY-MM"
function daysOfMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
}

function isValidDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); }
function isValidMonth(s) { return /^\d{4}-\d{2}$/.test(s || ''); }

module.exports = { pad, fmtDate, fmtDateTime, today, toMinutes, daysOfMonth, isValidDate, isValidMonth };
