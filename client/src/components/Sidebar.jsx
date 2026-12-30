import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../utils/AuthContext';
import { useSocket } from '../utils/SocketContext';
import { api } from '../utils/api';
import ProfileModal from './profile/ProfileModal';
import GroupCreateModal from './groups/GroupCreateModal';
import SettingsModal from './settings/SettingsModal';

const BASE_URL = import.meta.env.VITE_API_URL || '';

export default function Sidebar({ activeRoom, onSelectRoom }) {
  const { auth, profile, logout } = useAuth();
  const { connected, onlineUsers } = useSocket();
  const [rooms, setRooms] = useState([]);
  const [groups, setGroups] = useState([]);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [activeTab, setActiveTab] = useState('chats'); // chats|groups
  const [showProfile, setShowProfile] = useState(false);
  const [showGroupCreate, setShowGroupCreate] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const menuRef = useRef(null);

  const loadRooms = useCallback(async () => {
    try { const data = await api.getRooms(auth.token); setRooms(data); } catch {}
  }, [auth.token]);

  const loadGroups = useCallback(async () => {
    try { const data = await api.getGroups(auth.token); setGroups(data); } catch {}
  }, [auth.token]);

  useEffect(() => { loadRooms(); loadGroups(); }, [loadRooms, loadGroups]);

  // Close menu on outside click
  useEffect(() => {
    function handle(e) { if (menuRef.current && !menuRef.current.contains(e.target)) setShowUserMenu(false); }
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  // Live search with debounce
  useEffect(() => {
    if (!query.trim()) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try { setSearchResults(await api.searchUsers(query, auth.token)); } catch {}
      finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [query, auth.token]);

  async function openDM(peer) {
    try {
      const { roomId } = await api.createRoom(peer._id, auth.token);
      onSelectRoom({ roomId, peerId: peer._id, peerUsername: peer.username, peerDisplayName: peer.displayName, isGroup: false });
      setQuery(''); setSearchResults([]);
      await loadRooms();
    } catch {}
  }

  function getPeer(room) { return room.participants?.find(p => p._id !== auth.userId); }

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function getAvatarUrl(path) { return path ? `${BASE_URL}${path}` : null; }

  function AvatarEl({ name, avatarPath, size = '' }) {
    const url = getAvatarUrl(avatarPath);
    if (url) return <img src={url} alt={name} className={`avatar ${size}`} style={{ objectFit: 'cover' }} />;
    return <span className={`avatar ${size}`}>{name?.[0]?.toUpperCase() || '?'}</span>;
  }

  return (
    <aside className="sidebar">
      {/* Header */}
      <div className="sidebar-header">
        <div className="sidebar-brand">SecureChat</div>
        <div className="sidebar-header-actions">
          {activeTab === 'groups' && (
            <button className="btn-icon" onClick={() => setShowGroupCreate(true)} title="New group">👥</button>
          )}
          <div className="user-menu-wrapper" ref={menuRef}>
            <button className="btn-avatar" onClick={() => setShowUserMenu(p => !p)}>
              <AvatarEl name={profile?.displayName || auth.username} avatarPath={profile?.avatar} size="sm" />
              <span className={`status-dot ${connected ? 'online' : 'offline'}`} />
            </button>
            {showUserMenu && (
              <div className="user-dropdown">
                <div className="dropdown-user-info">
                  <AvatarEl name={profile?.displayName || auth.username} avatarPath={profile?.avatar} />
                  <div>
                    <div className="dropdown-username">{profile?.displayName || auth.username}</div>
                    <div className="dropdown-handle">@{auth.username}</div>
                  </div>
                </div>
                <div className="dropdown-divider" />
                <button onClick={() => { setShowProfile(true); setShowUserMenu(false); }}>👤 Profile</button>
                <button onClick={() => { setShowSettings(true); setShowUserMenu(false); }}>⚙️ Settings</button>
                <div className="dropdown-divider" />
                <button className="dropdown-logout" onClick={logout}>🚪 Sign out</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="sidebar-search">
        <span className="search-icon">🔍</span>
        <input type="text" placeholder="Search users…" value={query} onChange={e => setQuery(e.target.value)} />
        {query && <button className="search-clear" onClick={() => setQuery('')}>✕</button>}
      </div>

      {/* Search results */}
      {query ? (
        <div className="search-results">
          {searching && <p className="hint">Searching…</p>}
          {!searching && searchResults.length === 0 && <p className="hint">No users found</p>}
          {searchResults.map(u => (
            <button key={u._id} className="search-user-row" onClick={() => openDM(u)}>
              <AvatarEl name={u.displayName || u.username} avatarPath={u.avatar} size="sm" />
              <div className="search-user-info">
                <span className="search-user-name">{u.displayName || u.username}</span>
                <span className="search-user-handle">@{u.username}</span>
              </div>
              {onlineUsers.has(u._id) && <span className="badge-online">●</span>}
            </button>
          ))}
        </div>
      ) : (
        <>
          {/* Tabs */}
          <div className="sidebar-tabs">
            <button className={`stab ${activeTab==='chats'?'active':''}`} onClick={() => setActiveTab('chats')}>Chats</button>
            <button className={`stab ${activeTab==='groups'?'active':''}`} onClick={() => setActiveTab('groups')}>Groups</button>
          </div>

          {/* DM list */}
          {activeTab === 'chats' && (
            <nav className="rooms-list">
              {rooms.length === 0 && <p className="hint sidebar-hint">No conversations yet.<br/>Search for a user above.</p>}
              {rooms.map(room => {
                const peer = getPeer(room);
                if (!peer) return null;
                const isActive = activeRoom?.roomId === room.roomId;
                const isOnline = onlineUsers.has(peer._id);
                return (
                  <button key={room.roomId} className={`room-row ${isActive ? 'active' : ''}`}
                    onClick={() => onSelectRoom({ roomId: room.roomId, peerId: peer._id, peerUsername: peer.username, peerDisplayName: peer.displayName || peer.username, isGroup: false })}>
                    <div className="room-avatar-wrap">
                      <AvatarEl name={peer.displayName || peer.username} avatarPath={peer.avatar} size="sm" />
                      {isOnline && <span className="online-dot" />}
                    </div>
                    <div className="room-info">
                      <div className="room-top">
                        <span className="room-name">{peer.displayName || peer.username}</span>
                        <span className="room-time">{formatTime(room.lastMessage?.timestamp)}</span>
                      </div>
                      <div className="room-preview">
                        <span className="room-last">{room.lastMessage?.type === 'image' ? '📷 Photo' : room.lastMessage?.type === 'audio' ? '🎤 Voice' : room.lastMessage?.type === 'file' ? '📎 File' : room.lastMessage?.text || 'No messages yet'}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Groups list */}
          {activeTab === 'groups' && (
            <nav className="rooms-list">
              {groups.length === 0 && <p className="hint sidebar-hint">No groups yet.<br/>Click 👥 to create one.</p>}
              {groups.map(group => (
                <button key={group._id} className={`room-row ${activeRoom?.roomId === group.roomId ? 'active' : ''}`}
                  onClick={() => onSelectRoom({ roomId: group.roomId, groupId: group._id, peerUsername: group.name, isGroup: true, group })}>
                  <div className="room-avatar-wrap">
                    <AvatarEl name={group.name} avatarPath={group.avatar} size="sm" />
                  </div>
                  <div className="room-info">
                    <div className="room-top">
                      <span className="room-name">{group.name}</span>
                      <span className="room-time">{formatTime(group.lastMessage?.timestamp)}</span>
                    </div>
                    <div className="room-preview">
                      <span className="room-last">{group.lastMessage?.senderUsername ? `${group.lastMessage.senderUsername}: ` : ''}{group.lastMessage?.text || 'No messages yet'}</span>
                    </div>
                  </div>
                </button>
              ))}
            </nav>
          )}
        </>
      )}

      {/* Footer */}
      <div className="sidebar-footer">
        <span className="enc-badge">🔒 E2E Encrypted</span>
      </div>

      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      {showGroupCreate && <GroupCreateModal onClose={() => { setShowGroupCreate(false); loadGroups(); }} />}
    </aside>
  );
}
