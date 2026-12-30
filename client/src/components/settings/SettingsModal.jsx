import { useState, useEffect } from 'react';
import { useAuth } from '../../utils/AuthContext';
import { api } from '../../utils/api';

export default function SettingsModal({ onClose }) {
  const { auth, profile, refreshProfile } = useAuth();
  const [tab, setTab] = useState('privacy');
  const [privacy, setPrivacy] = useState({ showOnlineStatus: true, showLastSeen: true, readReceipts: true, typingIndicator: true });
  const [sessions, setSessions] = useState([]);
  const [qrCode, setQrCode] = useState(null);
  const [totpSetupCode, setTotpSetupCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [twoFASecret, set2FASecret] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [msg, setMsg] = useState({ text: '', ok: false });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (profile?.privacy) setPrivacy(profile.privacy);
    if (tab === 'sessions') loadSessions();
  }, [profile, tab]);

  async function loadSessions() {
    try { setSessions(await api.getSessions(auth.token)); } catch {}
  }

  async function savePrivacy(key, val) {
    const updated = { ...privacy, [key]: val };
    setPrivacy(updated);
    try { await api.updatePrivacy({ [key]: val }, auth.token); } catch {}
  }

  async function setup2FA() {
    setLoading(true);
    try {
      const data = await api.setup2FA(auth.token);
      setQrCode(data.qrCode); set2FASecret(data.secret);
    } catch { setMsg({ text: '2FA setup failed', ok: false }); }
    finally { setLoading(false); }
  }

  async function verify2FA() {
    setLoading(true);
    try {
      const data = await api.verify2FA(auth.token, totpSetupCode);
      setRecoveryCodes(data.recoveryCodes);
      setQrCode(null); set2FASecret(''); setTotpSetupCode('');
      await refreshProfile();
      setMsg({ text: '2FA enabled!', ok: true });
    } catch { setMsg({ text: 'Invalid code', ok: false }); }
    finally { setLoading(false); }
  }

  async function disable2FA() {
    if (!disablePassword) return;
    setLoading(true);
    try {
      await api.disable2FA(auth.token, disablePassword);
      setDisablePassword('');
      await refreshProfile();
      setMsg({ text: '2FA disabled.', ok: true });
    } catch (err) { setMsg({ text: err.message, ok: false }); }
    finally { setLoading(false); }
  }

  async function changePassword(e) {
    e.preventDefault();
    setLoading(true);
    try {
      await api.changePassword(currentPw, newPw, auth.token);
      setCurrentPw(''); setNewPw('');
      setMsg({ text: 'Password changed!', ok: true });
    } catch (err) { setMsg({ text: err.message, ok: false }); }
    finally { setLoading(false); }
  }

  async function deleteSession(id) {
    try { await api.deleteSession(id, auth.token); await loadSessions(); } catch {}
  }

  async function deleteOtherSessions() {
    try { await api.deleteOtherSessions(auth.token); await loadSessions(); setMsg({ text: 'Other sessions signed out.', ok: true }); } catch {}
  }

  const TABS = [
    { id: 'privacy', label: '🔒 Privacy' },
    { id: 'security', label: '🛡️ Security' },
    { id: 'sessions', label: '📱 Sessions' },
    { id: 'notifications', label: '🔔 Alerts' },
  ];

  const Toggle = ({ checked, onChange, label, desc }) => (
    <div className="setting-row">
      <div className="setting-info">
        <span className="setting-label">{label}</span>
        {desc && <span className="setting-desc">{desc}</span>}
      </div>
      <button className={`toggle ${checked ? 'on' : 'off'}`} onClick={() => onChange(!checked)}>
        <span className="toggle-knob" />
      </button>
    </div>
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Settings</h2>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="settings-layout">
          <nav className="settings-tabs">
            {TABS.map(t => (
              <button key={t.id} className={`settings-tab ${tab === t.id ? 'active' : ''}`} onClick={() => { setTab(t.id); setMsg({ text: '', ok: false }); }}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="settings-content">
            {msg.text && <div className={`settings-msg ${msg.ok ? 'success' : 'error'}`}>{msg.text}</div>}

            {tab === 'privacy' && (
              <div>
                <h3 className="settings-section-title">Privacy</h3>
                <Toggle checked={privacy.showOnlineStatus} onChange={v => savePrivacy('showOnlineStatus', v)} label="Show online status" desc="Let others see when you're online" />
                <Toggle checked={privacy.showLastSeen} onChange={v => savePrivacy('showLastSeen', v)} label="Show last seen" desc="Let others see when you last used the app" />
                <Toggle checked={privacy.readReceipts} onChange={v => savePrivacy('readReceipts', v)} label="Read receipts" desc="Let others know when you've read their messages" />
                <Toggle checked={privacy.typingIndicator} onChange={v => savePrivacy('typingIndicator', v)} label="Typing indicator" desc="Show others when you're typing" />
              </div>
            )}

            {tab === 'security' && (
              <div className="security-tab">
                <h3 className="settings-section-title">Two-Factor Authentication</h3>
                {profile?.twoFactorEnabled ? (
                  <div>
                    <div className="twofa-status enabled">✅ 2FA is enabled</div>
                    <div className="form-group">
                      <label>Confirm password to disable</label>
                      <input type="password" value={disablePassword} onChange={e => setDisablePassword(e.target.value)} placeholder="Password" />
                    </div>
                    <button className="btn-danger" onClick={disable2FA} disabled={loading || !disablePassword}>Disable 2FA</button>
                  </div>
                ) : qrCode ? (
                  <div>
                    <p className="settings-desc">Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.)</p>
                    <img src={qrCode} alt="QR code" className="qr-code" />
                    <p className="settings-desc">Or enter manually: <code className="secret-code">{twoFASecret}</code></p>
                    <div className="form-group">
                      <label>Enter 6-digit code to confirm</label>
                      <input type="text" value={totpSetupCode} onChange={e => setTotpSetupCode(e.target.value)} placeholder="000000" maxLength={6} />
                    </div>
                    <button className="btn-primary" onClick={verify2FA} disabled={loading || totpSetupCode.length < 6}>Verify &amp; Enable</button>
                  </div>
                ) : (
                  <div>
                    <div className="twofa-status disabled">❌ 2FA is not enabled</div>
                    <p className="settings-desc">Protect your account with a one-time password generated by an authenticator app.</p>
                    <button className="btn-primary" onClick={setup2FA} disabled={loading}>Set up 2FA</button>
                  </div>
                )}

                {recoveryCodes.length > 0 && (
                  <div className="recovery-codes">
                    <h4>Save your recovery codes</h4>
                    <p className="settings-desc">Store these somewhere safe. Each code can be used once to log in if you lose your authenticator.</p>
                    <div className="codes-grid">
                      {recoveryCodes.map(c => <code key={c} className="recovery-code">{c}</code>)}
                    </div>
                  </div>
                )}

                <div className="divider" />
                <h3 className="settings-section-title">Change Password</h3>
                <form onSubmit={changePassword} className="form-group-stack">
                  <div className="form-group">
                    <label>Current password</label>
                    <input type="password" value={currentPw} onChange={e => setCurrentPw(e.target.value)} placeholder="Current password" required />
                  </div>
                  <div className="form-group">
                    <label>New password (min 8 chars)</label>
                    <input type="password" value={newPw} onChange={e => setNewPw(e.target.value)} placeholder="New password" minLength={8} required />
                  </div>
                  <button type="submit" className="btn-primary" disabled={loading}>Change password</button>
                </form>
              </div>
            )}

            {tab === 'sessions' && (
              <div>
                <div className="sessions-header">
                  <h3 className="settings-section-title">Active Sessions</h3>
                  <button className="btn-secondary btn-sm" onClick={deleteOtherSessions}>Sign out others</button>
                </div>
                {sessions.map(s => (
                  <div key={s._id} className={`session-card ${s.current ? 'current' : ''}`}>
                    <div className="session-info">
                      <div className="session-device">
                        <span className="session-icon">💻</span>
                        <span className="session-name">{s.current ? 'This device' : (s.deviceInfo?.substring(0,60) || 'Unknown device')}</span>
                        {s.current && <span className="badge-current">current</span>}
                      </div>
                      <div className="session-meta">
                        <span>Last active: {new Date(s.lastActive).toLocaleString()}</span>
                        <span>Signed in: {new Date(s.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                    {!s.current && (
                      <button className="btn-danger btn-sm" onClick={() => deleteSession(s._id)}>Sign out</button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {tab === 'notifications' && (
              <div>
                <h3 className="settings-section-title">Notifications</h3>
                <div className="setting-row">
                  <div className="setting-info">
                    <span className="setting-label">Browser notifications</span>
                    <span className="setting-desc">Show desktop notifications for new messages</span>
                  </div>
                  <button className="btn-secondary btn-sm" onClick={async () => {
                    const p = await Notification.requestPermission();
                    setMsg({ text: p === 'granted' ? 'Notifications enabled!' : 'Permission denied', ok: p === 'granted' });
                  }}>
                    {Notification.permission === 'granted' ? '✅ Allowed' : 'Enable'}
                  </button>
                </div>
                <div className="settings-note">
                  <p>🔒 Notification content is minimal for privacy — only the sender's name is shown, never the message content.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
