const BASE = import.meta.env.VITE_API_URL || '';

async function request(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE}/api${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function upload(path, formData, token) {
  const res = await fetch(`${BASE}/api${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data;
}

export const api = {
  // Auth
  register: (u, p) => request('POST', '/register', { username: u, password: p }),
  login: (u, p, totpCode) => request('POST', '/login', { username: u, password: p, totpCode }),
  logout: (token) => request('POST', '/logout', null, token),
  // 2FA
  setup2FA: (token) => request('POST', '/auth/2fa/setup', null, token),
  verify2FA: (token, code) => request('POST', '/auth/2fa/verify', { token: code }, token),
  disable2FA: (token, password) => request('POST', '/auth/2fa/disable', { password }, token),
  // Sessions
  getSessions: (token) => request('GET', '/sessions', null, token),
  deleteSession: (id, token) => request('DELETE', `/sessions/${id}`, null, token),
  deleteOtherSessions: (token) => request('DELETE', '/sessions', null, token),
  // Users
  getMe: (token) => request('GET', '/users/me', null, token),
  updateProfile: (data, token) => request('PATCH', '/users/me', data, token),
  updatePrivacy: (data, token) => request('PATCH', '/users/privacy', data, token),
  changePassword: (currentPassword, newPassword, token) => request('PATCH', '/users/password', { currentPassword, newPassword }, token),
  searchUsers: (q, token) => request('GET', `/users/search?q=${encodeURIComponent(q)}`, null, token),
  getPeerPublicKey: (userId, token) => request('GET', `/users/${userId}/public-key`, null, token),
  uploadPublicKey: (publicKey, token) => request('PUT', '/users/public-key', { publicKey }, token),
  uploadAvatar: (formData, token) => upload('/users/avatar', formData, token),
  // Rooms
  createRoom: (peerId, token) => request('POST', '/rooms', { peerId }, token),
  getRooms: (token) => request('GET', '/rooms', null, token),
  setDisappearing: (roomId, setting, token) => request('PATCH', `/rooms/${roomId}/disappearing`, { setting }, token),
  // Groups
  createGroup: (data, token) => request('POST', '/groups', data, token),
  getGroups: (token) => request('GET', '/groups', null, token),
  getGroup: (id, token) => request('GET', `/groups/${id}`, null, token),
  updateGroup: (id, data, token) => request('PATCH', `/groups/${id}`, data, token),
  addGroupMember: (id, userId, token) => request('POST', `/groups/${id}/members`, { userId }, token),
  removeGroupMember: (id, userId, token) => request('DELETE', `/groups/${id}/members/${userId}`, null, token),
  uploadGroupAvatar: (id, formData, token) => upload(`/groups/${id}/avatar`, formData, token),
  // Messages
  getMessages: (roomId, token, page=1) => request('GET', `/messages/${roomId}?page=${page}&limit=50`, null, token),
  editMessage: (id, content, token) => request('PATCH', `/messages/${id}`, { content }, token),
  deleteMessage: (id, token) => request('DELETE', `/messages/${id}`, null, token),
  reactToMessage: (id, emoji, token) => request('POST', `/messages/${id}/react`, { emoji }, token),
  markMessageRead: (id, token) => request('POST', `/messages/${id}/read`, null, token),
  pinMessage: (id, token) => request('POST', `/messages/${id}/pin`, null, token),
  searchMessages: (q, roomId, token) => request('GET', `/search/messages?q=${encodeURIComponent(q)}${roomId ? `&roomId=${roomId}` : ''}`, null, token),
  // Upload
  uploadFile: (formData, token) => upload('/upload', formData, token),
};
