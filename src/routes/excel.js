// API impor & ekspor Excel. Admin HRD: semua data. IT: tanpa data pribadi & gaji.
const express = require('express');
const auth = require('../auth');
const excel = require('../excel');
const { h, bad } = require('./util');

const router = express.Router();
router.use(auth.requireAdmin);

async function sendWorkbook(res, { wb, filename }) {
  const buf = await excel.toBuffer(wb); // tulis penuh dulu, agar error tetap bisa dikirim sebagai JSON
  res.setHeader('Content-Type', excel.XLSX_MIME);
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(buf);
}

router.get('/datasets', h((req, res) => res.json({ rows: excel.list(req.user), isIT: !!req.user.isIT })));
router.get('/export/:key', h(async (req, res) => sendWorkbook(res, await excel.exportWorkbook(req.params.key, req.query, req.user))));
router.get('/template/:key', h(async (req, res) => sendWorkbook(res, excel.templateWorkbook(req.params.key, req.user))));

router.post('/import/:key',
  express.raw({ type: () => true, limit: '25mb' }),
  h(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('Pilih berkas Excel (.xlsx) terlebih dahulu.');
    res.json(await excel.runImport(req.params.key, req.body, req.user, { dry: req.query.dry === '1' }));
  }));

module.exports = router;
