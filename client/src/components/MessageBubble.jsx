import { useState, useRef } from 'react';

const REACTIONS = ['❤️','👍','😂','😮','😢','👏'];

export default function MessageBubble({ msg, isGroup, onReply, onEdit, onDelete, onReact, onPin, onMediaClick, peerId, baseUrl }) {
  const [showMenu, setShowMenu] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const menuRef = useRef(null);

  function formatTime(ts) { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }

  function MessageStatus() {
    if (!msg.mine) return null;
    const readCount = msg.readBy?.filter(id => id !== msg.senderId).length || 0;
    const deliveredCount = msg.deliveredTo?.length || 0;
    if (readCount > 0) return <span className="msg-status read" title="Read">✓✓</span>;
    if (deliveredCount > 0) return <span className="msg-status delivered" title="Delivered">✓✓</span>;
    return <span className="msg-status sent" title="Sent">✓</span>;
  }

  function renderContent() {
    if (msg.deleted) return <span className="deleted-msg">🚫 This message was deleted</span>;
    if (msg.type === 'image' && msg.attachment?.url) {
      return (
        <div className="msg-image-wrap" onClick={() => onMediaClick?.(msg.attachment)}>
          <img src={`${baseUrl}${msg.attachment.url}`} alt="Image" className="msg-image" loading="lazy" />
          <div className="img-overlay">🔍</div>
        </div>
      );
    }
    if ((msg.type === 'voice' || msg.type === 'audio') && msg.attachment?.url) {
      return (
        <div className="msg-audio">
          <span>🎤</span>
          <audio controls src={`${baseUrl}${msg.attachment.url}`} className="audio-player" />
        </div>
      );
    }
    if (msg.type === 'file' && msg.attachment?.url) {
      return (
        <a href={`${baseUrl}${msg.attachment.url}`} download={msg.attachment.filename} className="msg-file" target="_blank" rel="noopener noreferrer">
          <span className="file-icon">📎</span>
          <div className="file-info">
            <span className="file-name">{msg.attachment.filename}</span>
            <span className="file-size">{msg.attachment.size ? `${(msg.attachment.size/1024).toFixed(0)} KB` : ''}</span>
          </div>
        </a>
      );
    }
    return <span className="msg-text">{msg.text}</span>;
  }

  const reactionEntries = msg.reactions ? Object.entries(typeof msg.reactions?.entries === 'function' ? Object.fromEntries(msg.reactions) : msg.reactions) : [];

  return (
    <div className={`message-wrap ${msg.mine ? 'mine' : 'theirs'}`}>
      {isGroup && !msg.mine && (
        <span className="group-sender-name">{msg.senderUsername}</span>
      )}
      <div className="message-row">
        {!msg.mine && <span className="msg-avatar">{msg.senderUsername?.[0]?.toUpperCase()}</span>}
        <div className="bubble-group">
          {/* Reply preview */}
          {msg.replyPreview && (
            <div className="reply-in-bubble">
              <span className="reply-in-sender">{msg.replyPreview.senderUsername}</span>
              <span className="reply-in-text">{msg.replyPreview.text}</span>
            </div>
          )}
          <div className={`bubble ${msg.mine ? 'mine' : 'theirs'} ${msg.error ? 'error-bubble' : ''} ${msg.deleted ? 'deleted-bubble' : ''}`}
            onContextMenu={e => { e.preventDefault(); setShowMenu(true); }}>
            {renderContent()}
            <div className="msg-meta">
              <span className="msg-time">{formatTime(msg.timestamp)}</span>
              {msg.edited && <span className="edited-tag">edited</span>}
              {msg.pinned && <span className="pinned-tag">📌</span>}
              <MessageStatus />
            </div>
          </div>

          {/* Reactions */}
          {reactionEntries.length > 0 && (
            <div className="reactions-row">
              {reactionEntries.map(([emoji, users]) => (
                <button key={emoji} className={`reaction-chip ${users.includes?.(msg.senderId) ? 'mine' : ''}`}
                  onClick={() => onReact(msg, emoji)}>
                  {emoji} <span>{users.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Message menu */}
        <div className="msg-actions">
          <button className="msg-action-btn" onClick={() => setShowReactions(p => !p)}>😊</button>
          <button className="msg-action-btn" onClick={() => { setShowMenu(p => !p); }}>⋮</button>
        </div>
      </div>

      {showReactions && (
        <div className={`reaction-picker ${msg.mine ? 'mine' : ''}`}>
          {REACTIONS.map(e => <button key={e} onClick={() => { onReact(msg, e); setShowReactions(false); }}>{e}</button>)}
        </div>
      )}

      {showMenu && !msg.deleted && (
        <div className={`msg-menu ${msg.mine ? 'mine' : ''}`} ref={menuRef}>
          <button onClick={() => { onReply(msg); setShowMenu(false); }}>↩️ Reply</button>
          {msg.mine && !msg.deleted && <button onClick={() => { onEdit(msg); setShowMenu(false); }}>✏️ Edit</button>}
          <button onClick={() => { navigator.clipboard.writeText(msg.text || ''); setShowMenu(false); }}>📋 Copy</button>
          <button onClick={() => { onPin(msg); setShowMenu(false); }}>📌 {msg.pinned ? 'Unpin' : 'Pin'}</button>
          {msg.mine && <button className="danger" onClick={() => { onDelete(msg); setShowMenu(false); }}>🗑️ Delete</button>}
          <button onClick={() => setShowMenu(false)}>✕ Close</button>
        </div>
      )}
    </div>
  );
}
