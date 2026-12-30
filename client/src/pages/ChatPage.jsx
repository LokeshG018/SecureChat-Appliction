import { useState } from 'react';
import Sidebar from '../components/Sidebar';
import ChatPanel from '../components/ChatPanel';
import CallModal from '../components/calls/CallModal';
import { useCall } from '../hooks/useCall';

export default function ChatPage() {
  const [activeRoom, setActiveRoom] = useState(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(true);
  const { callState, startCall, answerCall, rejectCall, endCall } = useCall();

  function handleSelectRoom(room) {
    setActiveRoom(room);
    setMobileSidebarOpen(false);
  }

  return (
    <div className="chat-layout">
      <div className={`sidebar-wrapper ${mobileSidebarOpen ? 'mobile-open' : ''}`}>
        <Sidebar activeRoom={activeRoom} onSelectRoom={handleSelectRoom} onStartCall={startCall} />
      </div>
      <main className="chat-main">
        {activeRoom ? (
          <ChatPanel
            key={activeRoom.roomId}
            room={activeRoom}
            onBack={() => setMobileSidebarOpen(true)}
            onStartCall={startCall}
          />
        ) : (
          <div className="chat-empty">
            <div className="chat-empty-inner">
              <div className="empty-icon">💬</div>
              <h2>Welcome to SecureChat</h2>
              <p>Select a conversation or search for a user to get started.</p>
              <p className="empty-sub">All messages are end-to-end encrypted.</p>
            </div>
          </div>
        )}
        {/* Mobile back button */}
        {!mobileSidebarOpen && (
          <button className="mobile-back-btn" onClick={() => setMobileSidebarOpen(true)}>☰</button>
        )}
      </main>
      {callState.active && (
        <CallModal callState={callState} onAnswer={answerCall} onReject={rejectCall} onEnd={endCall} />
      )}
    </div>
  );
}
