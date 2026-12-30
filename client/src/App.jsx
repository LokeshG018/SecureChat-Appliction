import { useAuth } from './utils/AuthContext';
import { SocketProvider } from './utils/SocketContext';
import AuthPage from './pages/AuthPage';
import ChatPage from './pages/ChatPage';

export default function App() {
  const { auth, keypair } = useAuth();

  if (!auth) return <AuthPage />;

  // Wait until keypair is ready before entering chat
  if (!keypair) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Generating encryption keys…</p>
      </div>
    );
  }

  return (
    <SocketProvider>
      <ChatPage />
    </SocketProvider>
  );
}
