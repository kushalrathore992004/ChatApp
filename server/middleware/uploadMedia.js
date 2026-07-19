const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = path.join(__dirname, '..', 'uploads', 'media');

// Ensure the media uploads directory exists
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${req.user ? req.user._id : 'anon'}-${uniqueSuffix}${ext}`);
  }
});

// Map allowed mime types to a normalized messageType so the controller
// doesn't need to re-derive it from the raw mime string.
const mimeToMessageType = (mimetype) => {
  if (mimetype.startsWith('image/')) return 'image';
  if (mimetype.startsWith('video/')) return 'video';
  if (mimetype.startsWith('audio/')) return 'audio';
  return 'file';
};

const allowedMimePrefixes = ['image/', 'video/', 'audio/'];
// A modest allowlist of generic file types in addition to image/video/audio
const allowedFileMimes = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain'
];

const fileFilter = (req, file, cb) => {
  const isMediaType = allowedMimePrefixes.some((prefix) => file.mimetype.startsWith(prefix));
  const isAllowedFile = allowedFileMimes.includes(file.mimetype);

  if (isMediaType || isAllowedFile) {
    cb(null, true);
  } else {
    cb(new Error('Unsupported file type. Allowed: images, video, audio, pdf, doc/docx, txt'), false);
  }
};

// Chat media can be much larger than an avatar (e.g. short videos), so this
// uses its own, higher limit rather than reusing MAX_UPLOAD_SIZE from avatars.
const MAX_MEDIA_SIZE = parseInt(process.env.MAX_MEDIA_UPLOAD_SIZE, 10) || 50 * 1024 * 1024; // 50MB default

const uploadMedia = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_MEDIA_SIZE }
});

module.exports = { uploadMedia, mimeToMessageType };