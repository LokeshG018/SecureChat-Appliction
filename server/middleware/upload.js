const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');

const UPLOAD_DIR = path.join(__dirname, '../uploads');
const MAX_SIZE = 25 * 1024 * 1024; // 25MB

['images', 'files', 'audio'].forEach(d => {
  const dir = path.join(UPLOAD_DIR, d);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

const ALLOWED_MIME = {
  images: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
  audio:  ['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/mp4'],
  files:  [
    'application/pdf','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain','application/zip',
  ],
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let subdir = 'files';
    if (ALLOWED_MIME.images.includes(file.mimetype)) subdir = 'images';
    else if (ALLOWED_MIME.audio.includes(file.mimetype)) subdir = 'audio';
    cb(null, path.join(UPLOAD_DIR, subdir));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '';
    cb(null, `${uuidv4()}${ext}`);
  },
});

function fileFilter(req, file, cb) {
  const allAllowed = [...ALLOWED_MIME.images, ...ALLOWED_MIME.audio, ...ALLOWED_MIME.files];
  if (allAllowed.includes(file.mimetype)) cb(null, true);
  else cb(new Error(`File type ${file.mimetype} not allowed`), false);
}

const upload = multer({ storage, fileFilter, limits: { fileSize: MAX_SIZE } });
module.exports = { upload, UPLOAD_DIR, ALLOWED_MIME };
