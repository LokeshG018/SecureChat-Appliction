import { useState } from 'react';
import { useAuth } from '../utils/AuthContext';

export default function AuthPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault(); setError(''); setLoading(true);
    try {
      if (mode === 'login') {
        const result = await login(username, password, requires2FA ? totpCode : undefined);
        if (result?.requires2FA) { setRequires2FA(true); setLoading(false); return; }
      } else {
        await register(username, password);
      }
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-logo">
          <div className="auth-logo-icon">🔒</div>
          <h1>SecureChat</h1>
          <p>End-to-end encrypted messaging</p>
        </div>

        {!requires2FA && (
          <div className="tab-row">
            <button className={`tab ${mode==='login'?'active':''}`} onClick={() => {setMode('login');setError('')}}>Sign in</button>
            <button className={`tab ${mode==='register'?'active':''}`} onClick={() => {setMode('register');setError('')}}>Create account</button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          {!requires2FA ? (
            <>
              <label>Username<input type="text" value={username} onChange={e=>setUsername(e.target.value)} placeholder="alice" minLength={3} maxLength={24} required autoFocus autoComplete="username" /></label>
              <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" minLength={8} required autoComplete={mode==='login'?'current-password':'new-password'} /></label>
            </>
          ) : (
            <div className="totp-prompt">
              <div className="totp-icon">🔐</div>
              <p>Enter your 6-digit authentication code</p>
              <input type="text" value={totpCode} onChange={e=>setTotpCode(e.target.value)} placeholder="000000" maxLength={8} required autoFocus className="totp-input" />
              <button type="button" className="btn-link" onClick={() => setRequires2FA(false)}>← Back</button>
            </div>
          )}
          {error && <p className="auth-error">{error}</p>}
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Please wait…' : requires2FA ? 'Verify' : mode==='login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="auth-features">
          <span>🔒 AES-GCM 256-bit</span>
          <span>🔑 ECDH P-256</span>
          <span>🛡️ Zero-knowledge</span>
        </div>
      </div>
    </div>
  );
}
