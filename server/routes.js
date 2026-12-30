const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const path = require('path');
const { User, Room, Group, Message, Session } = require('./models');
const { authMiddleware } = require('./authMiddleware');
const { upload } = require('./middleware/upload');

const router = express.Router();

// ─── Helpers ──────────────────────────────────────────────────────────────────
function genToken(user) {
  return jwt.sign({ userId: user._id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '7d' });
}
function safeUser(u) {
  const obj = u.toObject ? u.toObject() : u;
  delete obj.passwordHash; delete obj.twoFactorSecret; delete obj.twoFactorRecoveryCodes;
  return obj;
}
function getDisappearMs(setting) {
  const map = { '30s':30000,'5m':300000,'1h':3600000,'24h':86400000,'7d':604800000 };
  return map[setting] || null;
}

// ─── AUTH ─────────────────────────────────────────────────────────────────────
router.post('/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
    if (username.length < 3 || username.length > 24) return res.status(400).json({ error: 'Username must be 3-24 chars' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    if (await User.findOne({ username })) return res.status(409).json({ error: 'Username taken' });
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ username, displayName: username, passwordHash });
    const token = genToken(user);
    res.status(201).json({ token, userId: user._id, username: user.username });
  } catch (err) { res.status(500).json({ error: 'Registration failed' }); }
});

router.post('/login', async (req, res) => {
  try {
    const { username, password, totpCode } = req.body;
    const user = await User.findOne({ username });
    if (!user || !(await bcrypt.compare(password, user.passwordHash)))
      return res.status(401).json({ error: 'Invalid credentials' });
    // 2FA check
    if (user.twoFactorEnabled) {
      if (!totpCode) return res.status(200).json({ requires2FA: true });
      const valid = speakeasy.totp.verify({ secret: user.twoFactorSecret, encoding: 'base32', token: totpCode, window: 1 });
      if (!valid) {
        // Check recovery codes
        const idx = user.twoFactorRecoveryCodes.indexOf(totpCode);
        if (idx === -1) return res.status(401).json({ error: 'Invalid 2FA code' });
        user.twoFactorRecoveryCodes.splice(idx, 1);
        await user.save();
      }
    }
    await User.findByIdAndUpdate(user._id, { lastSeen: new Date(), isOnline: true });
    const token = genToken(user);
    // Create session
    const ua = req.headers['user-agent'] || 'Unknown';
    await Session.create({ userId: user._id, token, deviceInfo: ua.substring(0,200), ipAddress: req.ip || '' });
    res.json({ token, userId: user._id, username: user.username });
  } catch (err) { res.status(500).json({ error: 'Login failed' }); }
});

router.post('/logout', authMiddleware, async (req, res) => {
  try {
    await Session.deleteOne({ token: req.token });
    await User.findByIdAndUpdate(req.user.userId, { isOnline: false, lastSeen: new Date() });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Logout failed' }); }
});

// ─── 2FA ─────────────────────────────────────────────────────────────────────
router.post('/auth/2fa/setup', authMiddleware, async (req, res) => {
  try {
    const secret = speakeasy.generateSecret({ name: `SecureChat:${req.user.username}`, length: 20 });
    await User.findByIdAndUpdate(req.user.userId, { twoFactorSecret: secret.base32 });
    const qr = await QRCode.toDataURL(secret.otpauth_url);
    res.json({ secret: secret.base32, qrCode: qr });
  } catch { res.status(500).json({ error: '2FA setup failed' }); }
});

router.post('/auth/2fa/verify', authMiddleware, async (req, res) => {
  try {
    const { token } = req.body;
    const user = await User.findById(req.user.userId);
    const valid = speakeasy.totp.verify({ secret: user.twoFactorSecret, encoding: 'base32', token, window: 1 });
    if (!valid) return res.status(400).json({ error: 'Invalid code' });
    // Generate recovery codes
    const codes = Array.from({ length: 8 }, () => Math.random().toString(36).substring(2, 10).toUpperCase());
    await User.findByIdAndUpdate(req.user.userId, { twoFactorEnabled: true, twoFactorRecoveryCodes: codes });
    res.json({ ok: true, recoveryCodes: codes });
  } catch { res.status(500).json({ error: 'Verification failed' }); }
});

router.post('/auth/2fa/disable', authMiddleware, async (req, res) => {
  try {
    const { password } = req.body;
    const user = await User.findById(req.user.userId);
    if (!(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ error: 'Invalid password' });
    await User.findByIdAndUpdate(req.user.userId, { twoFactorEnabled: false, twoFactorSecret: null, twoFactorRecoveryCodes: [] });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

// ─── SESSIONS ─────────────────────────────────────────────────────────────────
router.get('/sessions', authMiddleware, async (req, res) => {
  try {
    const sessions = await Session.find({ userId: req.user.userId }).sort({ lastActive: -1 }).limit(10);
    res.json(sessions.map(s => ({
      _id: s._id, deviceInfo: s.deviceInfo, lastActive: s.lastActive,
      createdAt: s.createdAt, current: s.token === req.token,
    })));
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.delete('/sessions/:id', authMiddleware, async (req, res) => {
  try {
    await Session.deleteOne({ _id: req.params.id, userId: req.user.userId });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.delete('/sessions', authMiddleware, async (req, res) => {
  try {
    await Session.deleteMany({ userId: req.user.userId, token: { $ne: req.token } });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

// ─── USERS ─────────────────────────────────────────────────────────────────────
router.get('/users/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(safeUser(user));
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.patch('/users/me', authMiddleware, async (req, res) => {
  try {
    const { displayName, bio } = req.body;
    const updates = {};
    if (displayName !== undefined) updates.displayName = displayName.substring(0, 50);
    if (bio !== undefined) updates.bio = bio.substring(0, 200);
    const user = await User.findByIdAndUpdate(req.user.userId, updates, { new: true });
    res.json(safeUser(user));
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.patch('/users/privacy', authMiddleware, async (req, res) => {
  try {
    const { showOnlineStatus, showLastSeen, readReceipts, typingIndicator } = req.body;
    const update = {};
    if (showOnlineStatus !== undefined) update['privacy.showOnlineStatus'] = showOnlineStatus;
    if (showLastSeen !== undefined) update['privacy.showLastSeen'] = showLastSeen;
    if (readReceipts !== undefined) update['privacy.readReceipts'] = readReceipts;
    if (typingIndicator !== undefined) update['privacy.typingIndicator'] = typingIndicator;
    const user = await User.findByIdAndUpdate(req.user.userId, update, { new: true });
    res.json(safeUser(user));
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.patch('/users/password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 8) return res.status(400).json({ error: 'New password too short' });
    const user = await User.findById(req.user.userId);
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) return res.status(401).json({ error: 'Wrong current password' });
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await User.findByIdAndUpdate(req.user.userId, { passwordHash });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.get('/users/search', authMiddleware, async (req, res) => {
  try {
    const q = req.query.q?.trim();
    if (!q) return res.json([]);
    const users = await User.find({ username: { $regex: q, $options: 'i' }, _id: { $ne: req.user.userId } })
      .select('username displayName avatar isOnline lastSeen privacy').limit(10);
    res.json(users);
  } catch { res.status(500).json({ error: 'Search failed' }); }
});

router.get('/users/:userId/public-key', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('publicKey username');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ publicKey: user.publicKey, username: user.username });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.put('/users/public-key', authMiddleware, async (req, res) => {
  try {
    const { publicKey } = req.body;
    if (!publicKey) return res.status(400).json({ error: 'publicKey required' });
    await User.findByIdAndUpdate(req.user.userId, { publicKey });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

// Avatar upload
router.post('/users/avatar', authMiddleware, upload.single('avatar'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const url = `/uploads/images/${req.file.filename}`;
    await User.findByIdAndUpdate(req.user.userId, { avatar: url });
    res.json({ url });
  } catch { res.status(500).json({ error: 'Upload failed' }); }
});

// ─── ROOMS ────────────────────────────────────────────────────────────────────
router.post('/rooms', authMiddleware, async (req, res) => {
  try {
    const { peerId } = req.body;
    if (!peerId) return res.status(400).json({ error: 'peerId required' });
    const ids = [req.user.userId.toString(), peerId].sort();
    const roomId = ids.join(':');
    let room = await Room.findOne({ roomId });
    if (!room) room = await Room.create({ roomId, participants: ids });
    res.json({ roomId: room.roomId });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.get('/rooms', authMiddleware, async (req, res) => {
  try {
    const rooms = await Room.find({ participants: req.user.userId })
      .populate('participants', 'username displayName avatar isOnline lastSeen privacy');
    res.json(rooms);
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.patch('/rooms/:roomId/disappearing', authMiddleware, async (req, res) => {
  try {
    const { setting } = req.body;
    const allowed = ['off','30s','5m','1h','24h','7d'];
    if (!allowed.includes(setting)) return res.status(400).json({ error: 'Invalid setting' });
    const room = await Room.findOne({ roomId: req.params.roomId });
    if (!room || !room.participants.map(String).includes(req.user.userId))
      return res.status(403).json({ error: 'Access denied' });
    room.disappearingMessages = setting;
    await room.save();
    res.json({ ok: true, setting });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

// ─── GROUPS ───────────────────────────────────────────────────────────────────
router.post('/groups', authMiddleware, async (req, res) => {
  try {
    const { name, description, memberIds } = req.body;
    if (!name) return res.status(400).json({ error: 'Group name required' });
    const members = [...new Set([req.user.userId, ...(memberIds || [])])];
    const roomId = `group:${Date.now()}:${req.user.userId}`;
    const group = await Group.create({
      name, description: description || '', creator: req.user.userId,
      admins: [req.user.userId], members, roomId,
    });
    await group.populate('members', 'username displayName avatar');
    res.status(201).json(group);
  } catch { res.status(500).json({ error: 'Failed to create group' }); }
});

router.get('/groups', authMiddleware, async (req, res) => {
  try {
    const groups = await Group.find({ members: req.user.userId })
      .populate('members', 'username displayName avatar isOnline');
    res.json(groups);
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.get('/groups/:id', authMiddleware, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id).populate('members admins creator', 'username displayName avatar');
    if (!group) return res.status(404).json({ error: 'Group not found' });
    res.json(group);
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.patch('/groups/:id', authMiddleware, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Not found' });
    if (!group.admins.map(String).includes(req.user.userId))
      return res.status(403).json({ error: 'Admins only' });
    const { name, description, permissions } = req.body;
    if (name) group.name = name.substring(0, 50);
    if (description !== undefined) group.description = description.substring(0, 300);
    if (permissions) group.permissions = { ...group.permissions, ...permissions };
    await group.save();
    res.json(group);
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.post('/groups/:id/members', authMiddleware, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Not found' });
    const canAdd = group.permissions.whoCanAddMembers === 'everyone' || group.admins.map(String).includes(req.user.userId);
    if (!canAdd) return res.status(403).json({ error: 'Not allowed' });
    const { userId } = req.body;
    if (!group.members.map(String).includes(userId)) group.members.push(userId);
    await group.save();
    await group.populate('members', 'username displayName avatar');
    res.json(group);
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.delete('/groups/:id/members/:userId', authMiddleware, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Not found' });
    const isAdmin = group.admins.map(String).includes(req.user.userId);
    const isSelf = req.params.userId === req.user.userId;
    if (!isAdmin && !isSelf) return res.status(403).json({ error: 'Not allowed' });
    group.members = group.members.filter(m => m.toString() !== req.params.userId);
    group.admins = group.admins.filter(a => a.toString() !== req.params.userId);
    await group.save();
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.post('/groups/:id/avatar', authMiddleware, upload.single('avatar'), async (req, res) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Not found' });
    if (!group.admins.map(String).includes(req.user.userId)) return res.status(403).json({ error: 'Admins only' });
    const url = `/uploads/images/${req.file.filename}`;
    group.avatar = url; await group.save();
    res.json({ url });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

// ─── MESSAGES ─────────────────────────────────────────────────────────────────
router.get('/messages/:roomId', authMiddleware, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const skip = (page - 1) * limit;

    // Verify access
    const room = await Room.findOne({ roomId: req.params.roomId });
    const group = await Group.findOne({ roomId: req.params.roomId });
    if (!room && !group) return res.status(404).json({ error: 'Room not found' });
    const hasAccess = room
      ? room.participants.map(String).includes(req.user.userId)
      : group.members.map(String).includes(req.user.userId);
    if (!hasAccess) return res.status(403).json({ error: 'Access denied' });

    const total = await Message.countDocuments({ roomId: req.params.roomId, deleted: false });
    const messages = await Message.find({ roomId: req.params.roomId })
      .sort({ timestamp: -1 }).skip(skip).limit(limit)
      .populate('replyTo', 'content senderUsername ciphertext');
    res.json({ messages: messages.reverse(), total, page, pages: Math.ceil(total / limit) });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.patch('/messages/:id', authMiddleware, async (req, res) => {
  try {
    const msg = await Message.findById(req.params.id);
    if (!msg) return res.status(404).json({ error: 'Not found' });
    if (msg.senderId.toString() !== req.user.userId) return res.status(403).json({ error: 'Not your message' });
    if (msg.deleted) return res.status(400).json({ error: 'Cannot edit deleted message' });
    const { content } = req.body;
    msg.content = content; msg.edited = true; msg.editedAt = new Date();
    await msg.save();
    res.json(msg);
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.delete('/messages/:id', authMiddleware, async (req, res) => {
  try {
    const msg = await Message.findById(req.params.id);
    if (!msg) return res.status(404).json({ error: 'Not found' });
    if (msg.senderId.toString() !== req.user.userId) return res.status(403).json({ error: 'Not your message' });
    msg.deleted = true; msg.deletedAt = new Date(); msg.content = null; msg.ciphertext = null; msg.iv = null;
    if (msg.attachment?.url) msg.attachment = {};
    await msg.save();
    res.json({ ok: true, _id: msg._id, roomId: msg.roomId });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.post('/messages/:id/react', authMiddleware, async (req, res) => {
  try {
    const { emoji } = req.body;
    if (!emoji) return res.status(400).json({ error: 'emoji required' });
    const msg = await Message.findById(req.params.id);
    if (!msg) return res.status(404).json({ error: 'Not found' });
    const reactors = msg.reactions.get(emoji) || [];
    const uid = req.user.userId;
    const idx = reactors.indexOf(uid);
    if (idx === -1) reactors.push(uid);
    else reactors.splice(idx, 1);
    if (reactors.length === 0) msg.reactions.delete(emoji);
    else msg.reactions.set(emoji, reactors);
    await msg.save();
    res.json({ reactions: Object.fromEntries(msg.reactions) });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.post('/messages/:id/read', authMiddleware, async (req, res) => {
  try {
    const msg = await Message.findById(req.params.id);
    if (!msg) return res.status(404).json({ error: 'Not found' });
    const uid = req.user.userId;
    if (!msg.readBy.map(String).includes(uid)) {
      msg.readBy.push(uid);
      msg.readAt.set(uid, new Date());
      await msg.save();
    }
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

router.post('/messages/:id/pin', authMiddleware, async (req, res) => {
  try {
    const msg = await Message.findById(req.params.id);
    if (!msg) return res.status(404).json({ error: 'Not found' });
    msg.pinned = !msg.pinned;
    await msg.save();
    res.json({ ok: true, pinned: msg.pinned, _id: msg._id, roomId: msg.roomId });
  } catch { res.status(500).json({ error: 'Failed' }); }
});

// Message search
router.get('/search/messages', authMiddleware, async (req, res) => {
  try {
    const { q, roomId } = req.query;
    if (!q || q.length < 2) return res.json([]);
    const filter = { content: { $regex: q, $options: 'i' }, deleted: false };
    if (roomId) filter.roomId = roomId;
    const results = await Message.find(filter).sort({ timestamp: -1 }).limit(30);
    res.json(results);
  } catch { res.status(500).json({ error: 'Failed' }); }
});

// ─── FILE UPLOAD ──────────────────────────────────────────────────────────────
router.post('/upload', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const { mimetype, filename, originalname, size } = req.file;
    let subdir = 'files';
    const imgTypes = ['image/jpeg','image/png','image/gif','image/webp'];
    const audioTypes = ['audio/webm','audio/ogg','audio/mpeg','audio/wav','audio/mp4'];
    if (imgTypes.includes(mimetype)) subdir = 'images';
    else if (audioTypes.includes(mimetype)) subdir = 'audio';
    const url = `/uploads/${subdir}/${filename}`;
    res.json({ url, filename: originalname, mimetype, size });
  } catch (err) {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File too large (max 25MB)' });
    res.status(500).json({ error: err.message || 'Upload failed' });
  }
});

module.exports = router;
