// Aturan data karyawan yang dipakai bersama oleh formulir admin dan impor Excel.
const { bad, int } = require('./routes/util');
const { isValidDate } = require('./time');

const ROLES = ['karyawan', 'atasan', 'admin', 'it'];

const TEXT_FIELDS = ['name', 'department', 'position', 'nik', 'birth_place', 'birth_date', 'gender', 'religion',
  'marital_status', 'address', 'phone', 'email', 'join_date', 'employment_status', 'bank_name', 'bank_account',
  'bank_holder', 'npwp', 'bpjs_kes', 'bpjs_tk', 'emergency_name', 'emergency_phone', 'notes'];
const MONEY_FIELDS = ['salary_basic', 'allow_position', 'allow_transport', 'allow_meal', 'allow_other'];

// Data pribadi & gaji: hanya admin HRD. Peran IT tidak boleh melihat atau mengubahnya.
const PRIVATE_FIELDS = ['nik', 'birth_place', 'birth_date', 'gender', 'religion', 'marital_status', 'address', 'phone',
  'bank_name', 'bank_account', 'bank_holder', 'npwp', 'bpjs_kes', 'bpjs_tk', 'emergency_name', 'emergency_phone', 'notes',
  ...MONEY_FIELDS, 'ktp_id'];

function cleanEmployee(b, id = null) {
  const v = {};
  v.pin = String(b.pin || '').trim();
  if (!v.pin) throw bad('ID karyawan (ID mesin) wajib diisi.');
  if (!/^[0-9A-Za-z]{1,24}$/.test(v.pin)) throw bad('ID karyawan hanya boleh huruf/angka.');
  for (const f of TEXT_FIELDS) v[f] = String(b[f] ?? '').trim().slice(0, f === 'address' || f === 'notes' ? 500 : 120);
  if (!v.name) throw bad('Nama wajib diisi.');
  if (v.nik && !/^\d{16}$/.test(v.nik)) throw bad('NIK KTP harus 16 digit angka.');
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) throw bad('Format email tidak valid.');
  for (const f of ['birth_date', 'join_date']) if (v[f] && !isValidDate(v[f])) throw bad('Format tanggal tidak valid.');
  for (const f of MONEY_FIELDS) { v[f] = int(b[f]); if (v[f] < 0) throw bad('Nominal gaji tidak boleh negatif.'); }
  v.shift_id = b.shift_id ? Number(b.shift_id) : null;
  v.supervisor_id = b.supervisor_id ? Number(b.supervisor_id) : null;
  if ('branch_id' in b) v.branch_id = b.branch_id ? Number(b.branch_id) : null; // tidak dikirim = tidak diubah
  if (id && v.supervisor_id === Number(id)) throw bad('Atasan tidak boleh dirinya sendiri.');
  v.role = ROLES.includes(b.role) ? b.role : 'karyawan';
  v.active = b.active === false || b.active === 0 || b.active === '0' ? 0 : 1;
  v.field_work = b.field_work === true || b.field_work === 1 || b.field_work === '1' || b.field_work === 'on' ? 1 : 0;
  return v;
}

// Peran IT tidak boleh menyentuh akun admin HRD (mengubah, memberi peran admin, atau mengganti sandinya),
// karena itu sama saja membuka data gaji & pribadi.
function guardItEdit(user, existing, next) {
  if (!user?.isIT) return;
  if (existing && existing.role === 'admin') throw bad('Akun admin HRD hanya bisa diubah oleh admin HRD.', 403);
  if (next && next.role === 'admin') throw bad('Peran IT tidak bisa memberi akses admin HRD.', 403);
}

module.exports = { ROLES, TEXT_FIELDS, MONEY_FIELDS, PRIVATE_FIELDS, cleanEmployee, guardItEdit };
