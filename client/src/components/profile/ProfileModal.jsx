import { useState, useRef } from 'react';
import { useAuth } from '../../utils/AuthContext';
import { api } from '../../utils/api';

const BASE_URL = import.meta.env.VITE_API_URL || '';

export default function ProfileModal({ onClose }) {
  const { auth, profile, refreshProfile } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileRef = useRef(null);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true); setMsg('');
    try {
      await api.updateProfile({ displayName, bio }, auth.token);
      await refreshProfile();
      setMsg('Profile saved!');
    } catch (err) { setMsg(err.message); }
    finally { setSaving(false); }
  }

  async function handleAvatarChange(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setMsg('Avatar must be under 5MB'); return; }
    setUploadingAvatar(true);
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      await api.uploadAvatar(fd, auth.token);
      await refreshProfile();
      setMsg('Avatar updated!');
    } catch { setMsg('Avatar upload failed'); }
    finally { setUploadingAvatar(false); }
  }

  const avatarUrl = profile?.avatar ? `${BASE_URL}${profile.avatar}` : null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Profile</h2>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {/* Avatar */}
          <div className="profile-avatar-section">
            <div className="profile-avatar-wrap" onClick={() => fileRef.current?.click()}>
              {avatarUrl
                ? <img src={avatarUrl} alt="avatar" className="profile-avatar-img" />
                : <span className="avatar xl">{(profile?.displayName || auth.username)[0]?.toUpperCase()}</span>
              }
              <div className="avatar-overlay">{uploadingAvatar ? '…' : '📷'}</div>
            </div>
            <input ref={fileRef} type="file" accept="image/*" style={{ display:'none' }} onChange={handleAvatarChange} />
            <div className="profile-id-info">
              <div className="profile-username">@{auth.username}</div>
              <div className="profile-joined">Joined {new Date(profile?.createdAt).toLocaleDateString()}</div>
            </div>
          </div>

          <form onSubmit={handleSave} className="profile-form">
            <label>
              Display name
              <input type="text" value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Your name" maxLength={50} />
            </label>
            <label>
              Bio
              <textarea value={bio} onChange={e => setBio(e.target.value)} placeholder="Tell people about yourself…" maxLength={200} rows={3} />
              <span className="char-count">{bio.length}/200</span>
            </label>
            {msg && <p className={`form-msg ${msg.includes('!') ? 'success' : 'error'}`}>{msg}</p>}
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          </form>

          <div className="profile-stats">
            <div className="stat-item">
              <span className="stat-val">🔒</span>
              <span className="stat-label">E2E Encrypted</span>
            </div>
            <div className="stat-item">
              <span className="stat-val">🔑</span>
              <span className="stat-label">ECDH P-256</span>
            </div>
            <div className="stat-item">
              <span className="stat-val">{profile?.twoFactorEnabled ? '✅' : '❌'}</span>
              <span className="stat-label">2FA</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
