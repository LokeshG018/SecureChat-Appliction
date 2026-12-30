import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAuth } from '../utils/AuthContext';
import { useSocket } from '../utils/SocketContext';
import { api } from '../utils/api';
import { importPublicKey, deriveSharedKey, encryptMessage, decryptMessage } from '../utils/crypto';
import MessageBubble from './MessageBubble';
import MediaViewer from './media/MediaViewer';
import VoiceRecorder from './media/VoiceRecorder';
import EmojiPicker from './common/EmojiPicker';

const BASE = import.meta.env.VITE_API_URL || '';

export default function ChatPanel({ room, onBack, onStartCall }) {
  const { auth, keypair } = useAuth();
  const { socket, onlineUsers } = useSocket();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sharedKey, setSharedKey] = useState(null);
  const [keyStatus, setKeyStatus] = useState('deriving');
  const [typingUsers, setTypingUsers] = useState([]);
  const [sending, setSending] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [editingMsg, setEditingMsg] = useState(null);
  const [mediaViewer, setMediaViewer] = useState(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const bottomRef = useRef(null);
  const topRef = useRef(null);
  const typingTimer = useRef(null);
  const sharedKeyRef = useRef(null);
  const fileInputRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { sharedKeyRef.current = sharedKey; }, [sharedKey]);

  // ── Key derivation (DM only) ────────────────────────────────────────────────
  useEffect(() => {
    if (room.isGroup) { setKeyStatus('ready'); return; }
    if (!keypair || !room.peerId) return;
    deriveKey();
  }, [keypair, room.peerId, room.isGroup]); // eslint-disable-line

  async function deriveKey() {
    setKeyStatus('deriving');
    try {
      const { publicKey: peerJwk } = await api.getPeerPublicKey(room.peerId, auth.token);
      if (!peerJwk) throw new Error('Peer has no public key yet');
      const peerPubKey = await importPublicKey(peerJwk);
      const sk = await deriveSharedKey(keypair.privateKey, peerPubKey);
      setSharedKey(sk); setKeyStatus('ready');
    } catch { setKeyStatus('error'); }
  }

  // ── Load messages ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (keyStatus !== 'ready' || !socket) return;
    socket.emit('room:join', { roomId: room.roomId });
    if (room.isGroup) socket.emit('group:join', { groupId: room.groupId });
    loadMessages(1);
  }, [keyStatus, socket, room.roomId]); // eslint-disable-line

  async function loadMessages(p = 1) {
    try {
      const data = await api.getMessages(room.roomId, auth.token, p);
      const msgs = await Promise.all(data.messages.map(decryptOne));
      if (p === 1) setMessages(msgs.filter(Boolean));
      else setMessages(prev => [...msgs.filter(Boolean), ...prev]);
      setPage(p);
      setHasMore(p < data.pages);
      if (p === 1) setTimeout(() => bottomRef.current?.scrollIntoView(), 100);
    } catch {}
  }

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    await loadMessages(page + 1);
    setLoadingMore(false);
  }

  // ── Decrypt one message ─────────────────────────────────────────────────────
  async function decryptOne(msg) {
    if (msg.deleted) return { ...msg, text: 'This message was deleted', deleted: true };
    if (room.isGroup || !msg.ciphertext) {
      return { ...msg, text: msg.content || `[${msg.type}]`, mine: msg.senderId === auth.userId };
    }
    const key = sharedKeyRef.current;
    if (!key) return null;
    try {
      const text = await decryptMessage(key, msg.ciphertext, msg.iv);
      return { ...msg, text, mine: msg.senderId === auth.userId };
    } catch {
      return { ...msg, text: '[Unable to decrypt]', error: true, mine: msg.senderId === auth.userId };
    }
  }

  // ── Socket listeners ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;
    const handlers = {};

    handlers.newMsg = async (msg) => {
      if (msg.roomId !== room.roomId) return;
      const dec = await decryptOne(msg);
      if (dec) {
        setMessages(prev => {
          if (prev.find(m => m._id === dec._id)) return prev;
          return [...prev, dec];
        });
        // Mark as read
        socket.emit('message:read', { messageId: msg._id, roomId: room.roomId });
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
      }
    };
    handlers.edited = ({ _id, content, editedAt }) => setMessages(prev => prev.map(m => m._id === _id ? { ...m, text: content, content, edited: true, editedAt } : m));
    handlers.deleted = ({ _id }) => setMessages(prev => prev.map(m => m._id === _id ? { ...m, text: 'This message was deleted', deleted: true } : m));
    handlers.reaction = ({ _id, reactions }) => setMessages(prev => prev.map(m => m._id === _id ? { ...m, reactions } : m));
    handlers.pinned = ({ _id, pinned }) => setMessages(prev => prev.map(m => m._id === _id ? { ...m, pinned } : m));
    handlers.read = ({ _id, userId }) => setMessages(prev => prev.map(m => m._id === _id ? { ...m, readBy: [...(m.readBy || []), userId] } : m));
    handlers.delivered = ({ _id, userId }) => setMessages(prev => prev.map(m => m._id === _id ? { ...m, deliveredTo: [...(m.deliveredTo || []), userId] } : m));
    handlers.typingStart = ({ userId, username }) => { if (userId === auth.userId) return; setTypingUsers(p => p.includes(username) ? p : [...p, username]); };
    handlers.typingStop = ({ userId }) => setTypingUsers(p => p.filter(u => u !== room.peerUsername));

    socket.on('message:new', handlers.newMsg);
    socket.on('message:edited', handlers.edited);
    socket.on('message:deleted', handlers.deleted);
    socket.on('message:reaction', handlers.reaction);
    socket.on('message:pinned', handlers.pinned);
    socket.on('message:read', handlers.read);
    socket.on('message:delivered', handlers.delivered);
    socket.on('typing:start', handlers.typingStart);
    socket.on('typing:stop', handlers.typingStop);

    return () => {
      Object.values(handlers).forEach(h => socket.off(undefined, h));
      socket.off('message:new', handlers.newMsg);
      socket.off('message:edited', handlers.edited);
      socket.off('message:deleted', handlers.deleted);
      socket.off('message:reaction', handlers.reaction);
      socket.off('message:pinned', handlers.pinned);
      socket.off('message:read', handlers.read);
      socket.off('message:delivered', handlers.delivered);
      socket.off('typing:start', handlers.typingStart);
      socket.off('typing:stop', handlers.typingStop);
    };
  }, [socket, room.roomId, room.isGroup]); // eslint-disable-line

  // ── Send message ────────────────────────────────────────────────────────────
  async function sendMessage(e) {
    e?.preventDefault();
    const text = editingMsg ? input : input.trim();
    if (!text || sending) return;

    // Edit mode
    if (editingMsg) {
      socket?.emit('message:edit', { messageId: editingMsg._id, content: text, roomId: room.roomId });
      setEditingMsg(null); setInput('');
      return;
    }

    setSending(true);
    try {
      if (room.isGroup) {
        socket?.emit('group:message:send', {
          roomId: room.roomId, content: text, type: 'text',
          replyToId: replyTo?._id,
        });
      } else {
        if (!sharedKey) return;
        const { ciphertext, iv } = await encryptMessage(sharedKey, text);
        socket?.emit('message:send', { roomId: room.roomId, ciphertext, iv, replyToId: replyTo?._id });
      }
      setInput(''); setReplyTo(null); stopTyping();
    } finally { setSending(false); }
  }

  // ── File upload ─────────────────────────────────────────────────────────────
  async function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setShowAttach(false); setUploading(true); setUploadProgress(0);
    try {
      const fd = new FormData(); fd.append('file', file);
      const result = await api.uploadFile(fd, auth.token);
      const isImage = file.type.startsWith('image/');
      const isAudio = file.type.startsWith('audio/');
      const type = isImage ? 'image' : isAudio ? 'audio' : 'file';
      const attachment = { url: result.url, filename: result.filename, mimetype: result.mimetype, size: result.size };
      const content = isImage ? '📷 Photo' : isAudio ? '🎤 Voice message' : `📎 ${result.filename}`;

      if (room.isGroup) {
        socket?.emit('group:message:send', { roomId: room.roomId, content, type, attachment, replyToId: replyTo?._id });
      } else if (sharedKey) {
        const { ciphertext, iv } = await encryptMessage(sharedKey, content);
        socket?.emit('message:send', { roomId: room.roomId, ciphertext, iv, type, replyToId: replyTo?._id });
        // Note: attachment metadata sent separately for DMs would need server-side handling
      }
      setReplyTo(null);
    } catch (err) { alert(err.message); }
    finally { setUploading(false); e.target.value = ''; }
  }

  async function handleVoiceMessage(blob) {
    setShowVoice(false); setUploading(true);
    try {
      const fd = new FormData(); fd.append('file', blob, 'voice.webm');
      const result = await api.uploadFile(fd, auth.token);
      const attachment = { url: result.url, filename: 'Voice message', mimetype: result.mimetype, size: result.size };
      if (room.isGroup) {
        socket?.emit('group:message:send', { roomId: room.roomId, content: '🎤 Voice message', type: 'voice', attachment });
      }
    } catch (err) { alert(err.message); }
    finally { setUploading(false); }
  }

  // ── Typing ──────────────────────────────────────────────────────────────────
  function handleInput(e) {
    setInput(e.target.value);
    socket?.emit('typing:start', { roomId: room.roomId });
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1500);
  }
  function stopTyping() { clearTimeout(typingTimer.current); socket?.emit('typing:stop', { roomId: room.roomId }); }

  // ── Message actions ─────────────────────────────────────────────────────────
  function handleReply(msg) { setReplyTo(msg); inputRef.current?.focus(); }
  function handleEdit(msg) { setEditingMsg(msg); setInput(msg.text); inputRef.current?.focus(); }
  function handleDelete(msg) { if (confirm('Delete this message?')) socket?.emit('message:delete', { messageId: msg._id, roomId: room.roomId }); }
  function handleReact(msg, emoji) { socket?.emit('message:react', { messageId: msg._id, emoji, roomId: room.roomId }); }
  function handlePin(msg) { socket?.emit('message:pin', { messageId: msg._id, roomId: room.roomId }); }

  // ── Search messages ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!searchQuery.trim()) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      try { setSearchResults(await api.searchMessages(searchQuery, room.roomId, auth.token)); } catch {}
    }, 400);
    return () => clearTimeout(t);
  }, [searchQuery, room.roomId, auth.token]);

  // ── Computed ────────────────────────────────────────────────────────────────
  const isOnline = !room.isGroup && onlineUsers.has(room.peerId);
  const pinnedMessages = useMemo(() => messages.filter(m => m.pinned), [messages]);

  function formatStatus() {
    if (room.isGroup) return `${room.group?.members?.length || ''} members`;
    if (isOnline) return 'Online';
    return 'Offline';
  }

  return (
    <div className="chat-panel">
      {/* Header */}
      <header className="chat-header">
        <button className="btn-icon mobile-back" onClick={onBack}>←</button>
        <span className={`avatar ${room.isGroup ? 'group-avatar' : ''}`}>
          {(room.peerUsername || room.group?.name || '?')[0].toUpperCase()}
        </span>
        <div className="chat-header-info">
          <span className="chat-peer-name">{room.peerDisplayName || room.peerUsername}</span>
          <span className={`chat-status ${isOnline ? 'online' : ''}`}>{formatStatus()}</span>
        </div>
        <div className="chat-header-actions">
          {!room.isGroup && (
            <>
              <button className="btn-icon" onClick={() => onStartCall?.(room.peerId, room.peerUsername, 'voice')} title="Voice call">📞</button>
              <button className="btn-icon" onClick={() => onStartCall?.(room.peerId, room.peerUsername, 'video')} title="Video call">📹</button>
            </>
          )}
          <button className="btn-icon" onClick={() => setShowSearch(p => !p)} title="Search">🔍</button>
          {keyStatus === 'ready' && !room.isGroup && <span className="enc-indicator" title="E2E Encrypted">🔒</span>}
        </div>
      </header>

      {/* Search bar */}
      {showSearch && (
        <div className="msg-search-bar">
          <input type="text" placeholder="Search messages…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} autoFocus />
          <button onClick={() => { setShowSearch(false); setSearchQuery(''); }}>✕</button>
          {searchResults.length > 0 && (
            <div className="msg-search-results">
              {searchResults.map(r => (
                <div key={r._id} className="msg-search-item">
                  <span className="msg-search-sender">{r.senderUsername}</span>
                  <span className="msg-search-text">{r.content?.substring(0, 80)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pinned messages */}
      {pinnedMessages.length > 0 && (
        <div className="pinned-bar">
          📌 {pinnedMessages.length} pinned message{pinnedMessages.length > 1 ? 's' : ''}
        </div>
      )}

      {/* Messages */}
      <div className="messages-area">
        {hasMore && (
          <div className="load-more-wrap">
            <button className="btn-load-more" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}
        {keyStatus === 'deriving' && (
          <div className="key-spinner"><div className="spinner" /><p>Establishing encrypted channel…</p></div>
        )}
        {keyStatus === 'error' && (
          <div className="key-error">
            <p>Key exchange failed. Peer may not have logged in yet.</p>
            <button className="btn-secondary" onClick={deriveKey}>Retry</button>
          </div>
        )}
        {keyStatus === 'ready' && messages.length === 0 && (
          <div className="messages-empty">
            <div className="empty-chat-icon">{room.isGroup ? '👥' : '🔒'}</div>
            <p>{room.isGroup ? 'Group created! Start chatting.' : 'No messages yet. Say something — it\'s end-to-end encrypted.'}</p>
          </div>
        )}

        {messages.map((msg, idx) => {
          const prevMsg = messages[idx - 1];
          const showDate = !prevMsg || new Date(msg.timestamp).toDateString() !== new Date(prevMsg.timestamp).toDateString();
          return (
            <div key={msg._id}>
              {showDate && (
                <div className="date-separator">
                  <span>{new Date(msg.timestamp).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</span>
                </div>
              )}
              <MessageBubble
                msg={msg}
                isGroup={room.isGroup}
                onReply={handleReply}
                onEdit={handleEdit}
                onDelete={handleDelete}
                onReact={handleReact}
                onPin={handlePin}
                onMediaClick={setMediaViewer}
                peerId={room.peerId}
                baseUrl={BASE}
              />
            </div>
          );
        })}

        {typingUsers.length > 0 && (
          <div className="typing-indicator">
            <div className="typing-dots"><span /><span /><span /></div>
            <span>{typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Upload progress */}
      {uploading && (
        <div className="upload-progress"><div className="upload-bar" style={{ width: '60%' }} /><span>Uploading…</span></div>
      )}

      {/* Reply preview */}
      {replyTo && (
        <div className="reply-preview">
          <div className="reply-bar" />
          <div className="reply-content">
            <span className="reply-sender">{replyTo.senderUsername}</span>
            <span className="reply-text">{replyTo.text?.substring(0, 60)}</span>
          </div>
          <button onClick={() => setReplyTo(null)}>✕</button>
        </div>
      )}

      {/* Edit indicator */}
      {editingMsg && (
        <div className="reply-preview editing">
          <div className="reply-bar edit" />
          <div className="reply-content">
            <span className="reply-sender">Editing message</span>
            <span className="reply-text">{editingMsg.text?.substring(0, 60)}</span>
          </div>
          <button onClick={() => { setEditingMsg(null); setInput(''); }}>✕</button>
        </div>
      )}

      {/* Input row */}
      <form className="chat-input-row" onSubmit={sendMessage}>
        <div className="input-actions-left">
          <button type="button" className="btn-icon" onClick={() => setShowAttach(p => !p)} title="Attach file">📎</button>
          {showAttach && (
            <div className="attach-menu">
              <button type="button" onClick={() => { fileInputRef.current.accept = 'image/*'; fileInputRef.current.click(); }}>🖼️ Image</button>
              <button type="button" onClick={() => { fileInputRef.current.accept = 'video/*'; fileInputRef.current.click(); }}>🎬 Video</button>
              <button type="button" onClick={() => { fileInputRef.current.accept = '*'; fileInputRef.current.click(); }}>📄 File</button>
            </div>
          )}
          <input ref={fileInputRef} type="file" style={{ display: 'none' }} onChange={handleFileUpload} />
        </div>

        <div className="input-wrapper">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={handleInput}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), sendMessage())}
            placeholder={keyStatus === 'ready' ? (room.isGroup ? 'Message group…' : 'Message (encrypted)…') : 'Waiting for key…'}
            disabled={keyStatus !== 'ready' || sending}
          />
          <button type="button" className="btn-emoji-toggle" onClick={() => setShowEmoji(p => !p)}>😊</button>
          {showEmoji && <EmojiPicker onSelect={emoji => { setInput(p => p + emoji); setShowEmoji(false); inputRef.current?.focus(); }} onClose={() => setShowEmoji(false)} />}
        </div>

        <div className="input-actions-right">
          {!input.trim() ? (
            <button type="button" className="btn-icon" onClick={() => setShowVoice(true)} title="Voice message">🎤</button>
          ) : (
            <button type="submit" className="btn-send" disabled={!input.trim() || keyStatus !== 'ready' || sending}>
              {sending ? '…' : '➤'}
            </button>
          )}
        </div>
      </form>

      {showVoice && <VoiceRecorder onSend={handleVoiceMessage} onCancel={() => setShowVoice(false)} />}
      {mediaViewer && <MediaViewer media={mediaViewer} onClose={() => setMediaViewer(null)} baseUrl={BASE} />}
    </div>
  );
}
