import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from './api';
import { generateKeypair, exportPublicKey } from './crypto';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => {
    try { const r = localStorage.getItem('sc_auth'); return r ? JSON.parse(r) : null; }
    catch { return null; }
  });
  const [keypair, setKeypair] = useState(null);
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    if (auth) { initKeypair(auth.token); loadProfile(auth.token); }
  }, []); // eslint-disable-line

  async function loadProfile(token) {
    try { const p = await api.getMe(token); setProfile(p); } catch {}
  }

  async function initKeypair(token) {
    try {
      const kp = await generateKeypair();
      const publicKey = await exportPublicKey(kp.publicKey);
      await api.uploadPublicKey(publicKey, token);
      setKeypair(kp);
    } catch (err) { console.error('Keypair init failed', err); }
  }

  const login = useCallback(async (username, password, totpCode) => {
    const data = await api.login(username, password, totpCode);
    if (data.requires2FA) return { requires2FA: true };
    const session = { token: data.token, userId: data.userId, username: data.username };
    localStorage.setItem('sc_auth', JSON.stringify(session));
    setAuth(session);
    await initKeypair(data.token);
    await loadProfile(data.token);
    return session;
  }, []);

  const register = useCallback(async (username, password) => {
    const data = await api.register(username, password);
    const session = { token: data.token, userId: data.userId, username: data.username };
    localStorage.setItem('sc_auth', JSON.stringify(session));
    setAuth(session);
    await initKeypair(data.token);
    await loadProfile(data.token);
    return session;
  }, []);

  const logout = useCallback(async () => {
    try { if (auth?.token) await api.logout(auth.token); } catch {}
    localStorage.removeItem('sc_auth');
    setAuth(null); setKeypair(null); setProfile(null);
  }, [auth]);

  const refreshProfile = useCallback(async () => {
    if (auth?.token) { const p = await api.getMe(auth.token); setProfile(p); return p; }
  }, [auth]);

  return (
    <AuthContext.Provider value={{ auth, keypair, profile, login, register, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
};
