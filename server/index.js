require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { socketAuth } = require('./authMiddleware');
const { Message, Room, Group, User } = require('./models');
const routes = require('./routes');

const app = express();
const server = http.createServer(app);

const allowedOrigins = [process.env.CLIENT_URL || 'http://localhost:5173'];

// ── Security middleware ────────────────────────────────────────────────────────
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: (o, cb) => (!o || allowedOrigins.includes(o)) ? cb(null,true) : cb(new Error('CORS')), credentials: true }));
app.use(express.json({ limit: '10mb' }));

// Rate limiting
const limiter = rateLimit({ windowMs: 15*60*1000, max: 200, standardHeaders: true, legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15*60*1000, max: 20, message: { error: 'Too many attempts, try again later' } });
app.use('/api', limiter);
app.use('/api/login', authLimiter);
app.use('/api/register', authLimiter);

// Static file serving for uploads
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use('/api', routes);
app.get('/health', (_, res) => res.json({ status: 'ok', ts: Date.now() }));

// ── Socket.io ──────────────────────────────────────────────────────────────────
const io = new Server(server, {
  cors: { origin: allowedOrigins, credentials: true },
  pingTimeout: 60000,
});
io.use(socketAuth);

// Track: userId -> Set of socketIds (multiple tabs support)
const onlineUsers = new Map();

function addOnlineUser(userId, socketId) {
  if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
  onlineUsers.get(userId).add(socketId);
}
function removeOnlineUser(userId, socketId) {
  const sockets = onlineUsers.get(userId);
  if (!sockets) return false;
  sockets.delete(socketId);
  if (sockets.size === 0) { onlineUsers.delete(userId); return true; }
  return false;
}
function isOnline(userId) { return onlineUsers.has(userId.toString()); }

function getDisappearMs(setting) {
  const map = { '30s':30000,'5m':300000,'1h':3600000,'24h':86400000,'7d':604800000 };
  return map[setting] || null;
}

io.on('connection', async (socket) => {
  const { userId, username } = socket.user;
  console.log(`[socket] ${username} connected (${socket.id})`);

  addOnlineUser(userId, socket.id);
  await User.findByIdAndUpdate(userId, { isOnline: true, lastSeen: new Date() });

  // Broadcast online status
  io.emit('user:online', { userId, username });
  socket.emit('users:online', Array.from(onlineUsers.keys()));

  // ── Room management ───────────────────────────────────────────────────────
  socket.on('room:join', async ({ roomId }) => {
    try {
      const room = await Room.findOne({ roomId });
      const group = await Group.findOne({ roomId });
      const hasAccess = room
        ? room.participants.map(String).includes(userId)
        : group?.members.map(String).includes(userId);
      if (!hasAccess) return socket.emit('error', { message: 'Access denied' });
      socket.join(roomId);
    } catch { socket.emit('error', { message: 'Could not join room' }); }
  });

  // ── Send E2EE message (DM) ────────────────────────────────────────────────
  socket.on('message:send', async ({ roomId, ciphertext, iv, replyToId, type }) => {
    try {
      const room = await Room.findOne({ roomId });
      if (!room || !room.participants.map(String).includes(userId))
        return socket.emit('error', { message: 'Not a room participant' });

      let replyPreview = null;
      if (replyToId) {
        const replyMsg = await Message.findById(replyToId);
        if (replyMsg) replyPreview = { senderUsername: replyMsg.senderUsername, text: replyMsg.deleted ? '[deleted]' : '🔒 encrypted' };
      }

      // Disappearing messages
      let expiresAt = null;
      if (room.disappearingMessages !== 'off') {
        const ms = getDisappearMs(room.disappearingMessages);
        if (ms) expiresAt = new Date(Date.now() + ms);
      }

      const msg = await Message.create({
        roomId, senderId: userId, senderUsername: username,
        ciphertext, iv, type: type || 'text',
        replyTo: replyToId || null, replyPreview, expiresAt,
      });

      // Update room last message
      await Room.findOneAndUpdate({ roomId }, {
        'lastMessage.text': '🔒 encrypted', 'lastMessage.senderId': userId,
        'lastMessage.timestamp': new Date(), 'lastMessage.type': type || 'text',
      });

      const payload = {
        _id: msg._id, roomId, senderId: userId, senderUsername: username,
        ciphertext, iv, type: msg.type, replyTo: replyToId,
        replyPreview, timestamp: msg.timestamp, expiresAt, reactions: {},
        deliveredTo: [], readBy: [],
      };

      io.to(roomId).emit('message:new', payload);

      // Deliver notification to offline peer
      room.participants.forEach(pid => {
        if (pid.toString() !== userId) {
          const peerSockets = onlineUsers.get(pid.toString());
          if (peerSockets) {
            // Mark as delivered
            Message.findByIdAndUpdate(msg._id, { $addToSet: { deliveredTo: pid } }).exec();
            io.to(roomId).emit('message:delivered', { _id: msg._id, userId: pid.toString() });
          }
        }
      });
    } catch (err) {
      console.error('[socket] message:send error', err.message);
      socket.emit('error', { message: 'Failed to send message' });
    }
  });

  // ── Send group message (plaintext — group E2EE is complex, documented below) ─
  socket.on('group:message:send', async ({ roomId, content, type, replyToId, attachment }) => {
    try {
      const group = await Group.findOne({ roomId });
      if (!group || !group.members.map(String).includes(userId))
        return socket.emit('error', { message: 'Not a group member' });

      const canSend = group.permissions.whoCanSend === 'everyone' || group.admins.map(String).includes(userId);
      if (!canSend) return socket.emit('error', { message: 'Only admins can send' });

      let replyPreview = null;
      if (replyToId) {
        const rm = await Message.findById(replyToId);
        if (rm) replyPreview = { senderUsername: rm.senderUsername, text: rm.deleted ? '[deleted]' : rm.content?.substring(0,80) };
      }

      let expiresAt = null;
      if (group.disappearingMessages !== 'off') {
        const ms = getDisappearMs(group.disappearingMessages);
        if (ms) expiresAt = new Date(Date.now() + ms);
      }

      const msg = await Message.create({
        roomId, senderId: userId, senderUsername: username,
        content, type: type || 'text', attachment: attachment || {},
        replyTo: replyToId || null, replyPreview, expiresAt,
      });

      await Group.findOneAndUpdate({ roomId }, {
        'lastMessage.text': content?.substring(0,50) || `[${type}]`,
        'lastMessage.senderUsername': username,
        'lastMessage.timestamp': new Date(),
        'lastMessage.type': type || 'text',
      });

      const payload = {
        _id: msg._id, roomId, senderId: userId, senderUsername: username,
        content, type: msg.type, attachment: msg.attachment,
        replyTo: replyToId, replyPreview, timestamp: msg.timestamp,
        expiresAt, reactions: {}, isGroup: true,
      };

      io.to(roomId).emit('message:new', payload);
    } catch (err) {
      socket.emit('error', { message: 'Failed to send group message' });
    }
  });

  // ── Message editing ───────────────────────────────────────────────────────
  socket.on('message:edit', async ({ messageId, content, roomId }) => {
    try {
      const msg = await Message.findById(messageId);
      if (!msg || msg.senderId.toString() !== userId || msg.deleted) return;
      msg.content = content; msg.edited = true; msg.editedAt = new Date();
      await msg.save();
      io.to(roomId).emit('message:edited', { _id: messageId, content, editedAt: msg.editedAt });
    } catch {}
  });

  // ── Message deletion ──────────────────────────────────────────────────────
  socket.on('message:delete', async ({ messageId, roomId }) => {
    try {
      const msg = await Message.findById(messageId);
      if (!msg || msg.senderId.toString() !== userId) return;
      msg.deleted = true; msg.deletedAt = new Date(); msg.content = null;
      msg.ciphertext = null; msg.iv = null; msg.attachment = {};
      await msg.save();
      io.to(roomId).emit('message:deleted', { _id: messageId, roomId });
    } catch {}
  });

  // ── Reactions ─────────────────────────────────────────────────────────────
  socket.on('message:react', async ({ messageId, emoji, roomId }) => {
    try {
      const msg = await Message.findById(messageId);
      if (!msg) return;
      const reactors = msg.reactions.get(emoji) || [];
      const idx = reactors.indexOf(userId);
      if (idx === -1) reactors.push(userId);
      else reactors.splice(idx, 1);
      if (reactors.length === 0) msg.reactions.delete(emoji);
      else msg.reactions.set(emoji, reactors);
      await msg.save();
      io.to(roomId).emit('message:reaction', { _id: messageId, reactions: Object.fromEntries(msg.reactions) });
    } catch {}
  });

  // ── Pin message ───────────────────────────────────────────────────────────
  socket.on('message:pin', async ({ messageId, roomId }) => {
    try {
      const msg = await Message.findById(messageId);
      if (!msg) return;
      msg.pinned = !msg.pinned;
      await msg.save();
      io.to(roomId).emit('message:pinned', { _id: messageId, pinned: msg.pinned, roomId });
    } catch {}
  });

  // ── Read receipts ─────────────────────────────────────────────────────────
  socket.on('message:read', async ({ messageId, roomId }) => {
    try {
      const msg = await Message.findById(messageId);
      if (!msg) return;
      if (!msg.readBy.map(String).includes(userId)) {
        msg.readBy.push(userId);
        msg.readAt.set(userId, new Date());
        await msg.save();
        io.to(roomId).emit('message:read', { _id: messageId, userId, readAt: new Date() });
      }
    } catch {}
  });

  // ── Mark room as read ─────────────────────────────────────────────────────
  socket.on('room:markRead', async ({ roomId }) => {
    try {
      await Message.updateMany(
        { roomId, readBy: { $ne: userId } },
        { $addToSet: { readBy: userId } }
      );
      socket.to(roomId).emit('room:read', { roomId, userId });
    } catch {}
  });

  // ── Typing ────────────────────────────────────────────────────────────────
  let typingTimeout = null;
  socket.on('typing:start', async ({ roomId }) => {
    const user = await User.findById(userId).select('privacy');
    if (!user?.privacy?.typingIndicator) return;
    socket.to(roomId).emit('typing:start', { userId, username });
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => socket.to(roomId).emit('typing:stop', { userId }), 3000);
  });
  socket.on('typing:stop', ({ roomId }) => {
    clearTimeout(typingTimeout);
    socket.to(roomId).emit('typing:stop', { userId });
  });

  // ── WebRTC call signaling ─────────────────────────────────────────────────
  socket.on('call:offer', ({ to, offer, callType, roomId }) => {
    const targetSockets = onlineUsers.get(to);
    if (targetSockets) {
      targetSockets.forEach(sid => io.to(sid).emit('call:incoming', { from: userId, fromUsername: username, offer, callType, roomId }));
    } else {
      socket.emit('call:unavailable', { userId: to });
    }
  });

  socket.on('call:answer', ({ to, answer }) => {
    const targetSockets = onlineUsers.get(to);
    if (targetSockets) targetSockets.forEach(sid => io.to(sid).emit('call:answered', { from: userId, answer }));
  });

  socket.on('call:ice-candidate', ({ to, candidate }) => {
    const targetSockets = onlineUsers.get(to);
    if (targetSockets) targetSockets.forEach(sid => io.to(sid).emit('call:ice-candidate', { from: userId, candidate }));
  });

  socket.on('call:reject', ({ to }) => {
    const targetSockets = onlineUsers.get(to);
    if (targetSockets) targetSockets.forEach(sid => io.to(sid).emit('call:rejected', { from: userId }));
  });

  socket.on('call:end', ({ to }) => {
    const targetSockets = onlineUsers.get(to);
    if (targetSockets) targetSockets.forEach(sid => io.to(sid).emit('call:ended', { from: userId }));
  });

  // ── Group socket events ───────────────────────────────────────────────────
  socket.on('group:join', async ({ groupId }) => {
    try {
      const group = await Group.findById(groupId);
      if (!group || !group.members.map(String).includes(userId)) return;
      socket.join(group.roomId);
    } catch {}
  });

  socket.on('group:update', async ({ groupId }) => {
    try {
      const group = await Group.findById(groupId).populate('members admins', 'username displayName avatar');
      if (!group) return;
      io.to(group.roomId).emit('group:updated', group);
    } catch {}
  });

  // ── Disconnect ────────────────────────────────────────────────────────────
  socket.on('disconnect', async () => {
    console.log(`[socket] ${username} disconnected`);
    clearTimeout(typingTimeout);
    const fullyOffline = removeOnlineUser(userId, socket.id);
    if (fullyOffline) {
      await User.findByIdAndUpdate(userId, { isOnline: false, lastSeen: new Date() });
      io.emit('user:offline', { userId, lastSeen: new Date() });
    }
  });
});

// ── Disappearing messages cleanup ──────────────────────────────────────────────
setInterval(async () => {
  try {
    await Message.updateMany(
      { expiresAt: { $lt: new Date() }, deleted: false },
      { $set: { deleted: true, content: null, ciphertext: null, iv: null, attachment: {} } }
    );
  } catch {}
}, 30000); // every 30s

// ── MongoDB ───────────────────────────────────────────────────────────────────
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('[db] Connected to MongoDB');
    const PORT = process.env.PORT || 3001;
    server.listen(PORT, () => console.log(`[server] Listening on :${PORT}`));
  })
  .catch(err => { console.error('[db] Connection failed:', err.message); process.exit(1); });
