import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api';

const AuthContext = createContext(null);

// Pembanding isi user: refreshUser tidak perlu mengganti objek bila datanya sama
// (identitas objek yang berubah memicu ulang efek yang bergantung pada `user`).
export function sameUserSnapshot(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function AuthProvider({ children }) {
  // TIDAK ada data user di localStorage/browser storage —
  // satu-satunya sumber = backend via cookie httpOnly (/auth/me).
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function login(username, password) {
    const res = await api.post('/auth/login', { username, password });
    setUser(res.user);
    return res.user;
  }

  async function devLogin(name) {
    const res = await api.post('/auth/dev-login', { user: name });
    setUser(res.user);
    return res.user;
  }

  async function logout() {
    try {
      await api.post('/auth/logout');
    } catch {
      // abaikan: state tetap dibersihkan
    }
    setUser(null);
  }

  // Dipakai Layout tiap pindah halaman: perubahan hak akses langsung terlihat.
  async function refreshUser() {
    try {
      const res = await api.get('/auth/me');
      setUser((prev) => (sameUserSnapshot(prev, res.user) ? prev : res.user));
    } catch {
      // sesi habis: biarkan route guard yang mengarahkan ke login
    }
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, devLogin, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
