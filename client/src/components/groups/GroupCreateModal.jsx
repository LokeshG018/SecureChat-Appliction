import { useState, useEffect } from 'react';
import { useAuth } from '../../utils/AuthContext';
import { api } from '../../utils/api';

export default function GroupCreateModal({ onClose }) {
  const { auth } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [selected, setSelected] = useState([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!search.trim()) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      try { setSearchResults(await api.searchUsers(search, auth.token)); } catch {}
    }, 300);
    return () => clearTimeout(t);
  }, [search, auth.token]);

  function toggleMember(user) {
    setSelected(p => p.find(u => u._id === user._id)
      ? p.filter(u => u._id !== user._id)
      : [...p, user]
    );
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!name.trim()) { setError('Group name is required'); return; }
    setCreating(true); setError('');
    try {
      await api.createGroup({ name, description, memberIds: selected.map(u => u._id) }, auth.token);
      onClose();
    } catch (err) { setError(err.message); }
    finally { setCreating(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Create Group</h2>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleCreate}>
            <div className="form-group">
              <label>Group name *</label>
              <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="My Group" maxLength={50} autoFocus required />
            </div>
            <div className="form-group">
              <label>Description (optional)</label>
              <input type="text" value={description} onChange={e => setDescription(e.target.value)} placeholder="What's this group about?" maxLength={300} />
            </div>

            <div className="form-group">
              <label>Add members</label>
              <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search users…" />
              {searchResults.length > 0 && (
                <div className="member-search-results">
                  {searchResults.map(u => {
                    const isSelected = selected.find(s => s._id === u._id);
                    return (
                      <button key={u._id} type="button" className={`member-result ${isSelected ? 'selected' : ''}`} onClick={() => toggleMember(u)}>
                        <span className="avatar sm">{(u.displayName || u.username)[0].toUpperCase()}</span>
                        <div>
                          <div className="member-name">{u.displayName || u.username}</div>
                          <div className="member-handle">@{u.username}</div>
                        </div>
                        <span className="member-check">{isSelected ? '✓' : '+'}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selected.length > 0 && (
              <div className="selected-members">
                <div className="selected-label">{selected.length} member{selected.length !== 1 ? 's' : ''} selected</div>
                <div className="selected-chips">
                  {selected.map(u => (
                    <span key={u._id} className="member-chip">
                      {u.displayName || u.username}
                      <button type="button" onClick={() => toggleMember(u)}>✕</button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {error && <p className="form-error">{error}</p>}

            <div className="modal-footer">
              <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={creating || !name.trim()}>
                {creating ? 'Creating…' : 'Create group'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
