const mongoose = require('mongoose');

// ── User ─────────────────────────────────────────────────────────────────────
const UserSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true, minlength: 3, maxlength: 24 },
  passwordHash: { type: String, required: true },
  displayName: { type: String, default: '' },
  bio: { type: String, default: '', maxlength: 200 },
  avatar: { type: String, default: null }, // URL path
  publicKey: { type: Object, default: null }, // ECDH JWK
  // Presence
  isOnline: { type: Boolean, default: false },
  lastSeen: { type: Date, default: Date.now },
  // Privacy settings
  privacy: {
    showOnlineStatus: { type: Boolean, default: true },
    showLastSeen: { type: Boolean, default: true },
    readReceipts: { type: Boolean, default: true },
    typingIndicator: { type: Boolean, default: true },
  },
  // 2FA
  twoFactorSecret: { type: String, default: null },
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorRecoveryCodes: [{ type: String }],
  // Notification settings
  notificationsEnabled: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});
UserSchema.index({ username: 'text' });

// ── Room (1-on-1 conversation) ────────────────────────────────────────────────
const RoomSchema = new mongoose.Schema({
  roomId: { type: String, required: true, unique: true },
  participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  // Last message preview (for sidebar)
  lastMessage: {
    text: { type: String, default: '' },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    timestamp: { type: Date, default: null },
    type: { type: String, default: 'text' },
  },
  // Per-participant unread counts
  unreadCounts: { type: Map, of: Number, default: {} },
  // Pinned messages
  pinnedMessages: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Message' }],
  // Disappearing messages
  disappearingMessages: { type: String, default: 'off' }, // off|30s|5m|1h|24h|7d
  createdAt: { type: Date, default: Date.now },
});

// ── Group ─────────────────────────────────────────────────────────────────────
const GroupSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 50 },
  description: { type: String, default: '', maxlength: 300 },
  avatar: { type: String, default: null },
  creator: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  admins: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  roomId: { type: String, required: true, unique: true },
  // Permissions
  permissions: {
    whoCanSend: { type: String, default: 'everyone' }, // everyone|admins
    whoCanAddMembers: { type: String, default: 'admins' }, // everyone|admins
    whoCanEditInfo: { type: String, default: 'admins' }, // everyone|admins
  },
  lastMessage: {
    text: { type: String, default: '' },
    senderUsername: { type: String, default: '' },
    timestamp: { type: Date, default: null },
    type: { type: String, default: 'text' },
  },
  unreadCounts: { type: Map, of: Number, default: {} },
  pinnedMessages: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Message' }],
  disappearingMessages: { type: String, default: 'off' },
  createdAt: { type: Date, default: Date.now },
});

// ── Message ───────────────────────────────────────────────────────────────────
const MessageSchema = new mongoose.Schema({
  roomId: { type: String, required: true, index: true },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  senderUsername: { type: String, required: true },
  // E2EE fields (for DMs)
  ciphertext: { type: String, default: null },
  iv: { type: String, default: null },
  // Plain text for group messages (server-side only, no E2EE for groups yet)
  content: { type: String, default: null },
  type: { type: String, default: 'text' }, // text|image|video|audio|file|system|voice
  // Attachment metadata
  attachment: {
    url: { type: String, default: null },
    filename: { type: String, default: null },
    mimetype: { type: String, default: null },
    size: { type: Number, default: null },
    duration: { type: Number, default: null }, // for audio/video
    thumbnail: { type: String, default: null },
  },
  // Reply
  replyTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  replyPreview: { text: String, senderUsername: String },
  // State
  edited: { type: Boolean, default: false },
  editedAt: { type: Date, default: null },
  deleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  pinned: { type: Boolean, default: false },
  // Status tracking
  deliveredTo: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  readAt: { type: Map, of: Date, default: {} },
  // Reactions: { emoji -> [userId, ...] }
  reactions: { type: Map, of: [String], default: {} },
  // Disappearing
  expiresAt: { type: Date, default: null },
  timestamp: { type: Date, default: Date.now },
});
MessageSchema.index({ roomId: 1, timestamp: -1 });
MessageSchema.index({ content: 'text' });

// ── Session ───────────────────────────────────────────────────────────────────
const SessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  token: { type: String, required: true, unique: true },
  deviceInfo: { type: String, default: 'Unknown device' },
  ipAddress: { type: String, default: '' },
  lastActive: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
});
SessionSchema.index({ userId: 1 });

const User = mongoose.model('User', UserSchema);
const Room = mongoose.model('Room', RoomSchema);
const Group = mongoose.model('Group', GroupSchema);
const Message = mongoose.model('Message', MessageSchema);
const Session = mongoose.model('Session', SessionSchema);

module.exports = { User, Room, Group, Message, Session };
