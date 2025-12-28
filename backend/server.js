
// backend/server.js
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 5000;

// Trust proxy so req.protocol respects x-forwarded-proto (https behind proxy)
app.set('trust proxy', true);

// Ensure uploads dir exists
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

// Multer storage config
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, unique + '-' + safeName);
  }
});
const upload = multer({ storage });

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Serve files; hint PDFs to display inline in browser
app.use(
  '/uploads',
  (req, res, next) => {
    if (req.path.toLowerCase().endsWith('.pdf')) {
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }
    next();
  },
  express.static(UPLOAD_DIR)
);

// SQLite setup
const db = new sqlite3.Database(path.join(__dirname, 'wanless.db'));
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS rows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      savedState TEXT,
      date TEXT,
      event TEXT,
      bin TEXT,
      serviceType TEXT,
      comments TEXT,
      fileUrl TEXT,
      fileType TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);
});

// Helpers (promisified db ops)
const run = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });

const all = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });

const get = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });

// Routes

// Get all rows
app.get('/api/rows', async (req, res) => {
  try {
    const rows = await all('SELECT * FROM rows ORDER BY id ASC');
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Create a new empty row (locked by default)
app.post('/api/rows', async (req, res) => {
  const {
    savedState = 'locked',
    date = '',
    event = '',
    bin = '',
    serviceType = '',
    comments = '',
    fileUrl = null,
    fileType = null
  } = req.body || {};

  try {
    const result = await run(
      `INSERT INTO rows (savedState, date, event, bin, serviceType, comments, fileUrl, fileType)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [savedState, date, event, bin, serviceType, comments, fileUrl, fileType]
    );

    const inserted = await get('SELECT * FROM rows WHERE id = ?', [result.id]);
    res.status(201).json(inserted);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Update a row
app.put('/api/rows/:id', async (req, res) => {
  const id = req.params.id;
  const { savedState, date, event, bin, serviceType, comments, fileUrl, fileType } = req.body;

  try {
    await run(
      `UPDATE rows
       SET savedState = ?, date = ?, event = ?, bin = ?, serviceType = ?, comments = ?, fileUrl = ?, fileType = ?
       WHERE id = ?`,
      [savedState, date, event, bin, serviceType, comments, fileUrl, fileType, id]
    );
    const updated = await get('SELECT * FROM rows WHERE id = ?', [id]);
    res.json(updated);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Delete a row (and remove file from disk if present)
app.delete('/api/rows/:id', async (req, res) => {
  const id = req.params.id;
  try {
    const row = await get('SELECT * FROM rows WHERE id = ?', [id]);

    if (row?.fileUrl) {
      // Works for both absolute URLs and relative paths
      const marker = '/uploads/';
      const idx = row.fileUrl.indexOf(marker);
      if (idx !== -1) {
        const filename = row.fileUrl.substring(idx + marker.length);
        const localPath = path.join(UPLOAD_DIR, filename);
        if (fs.existsSync(localPath)) {
          fs.unlinkSync(localPath);
        }
      } else {
        // Fallback for legacy relative paths
        const p = path.join(__dirname, row.fileUrl.replace(/^\/+/, ''));
        if (fs.existsSync(p)) {
          fs.unlinkSync(p);
        }
      }
    }

    await run('DELETE FROM rows WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// File upload: return ABSOLUTE file URL so the frontend can open it cross-origin
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided' });

  // Respect proxy headers (e.g., https) if present
  const forwardedProto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const protocol = forwardedProto || req.protocol || 'http';
  const host = req.get('host'); // includes host:port

  const fileUrl = `${protocol}://${host}/uploads/${req.file.filename}`; // absolute URL
  res.json({ fileUrl, fileType: req.file.mimetype });
});

app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
