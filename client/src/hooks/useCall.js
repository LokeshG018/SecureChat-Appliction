import { useState, useRef, useCallback, useEffect } from 'react';
import { useSocket } from '../utils/SocketContext';

export function useCall() {
  const { socket } = useSocket();
  const [callState, setCallState] = useState({
    active: false, type: null, direction: null,
    peerId: null, peerUsername: null, status: null,
    offer: null, localStream: null, remoteStream: null,
  });
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

  function cleanup() {
    if (localStreamRef.current) { localStreamRef.current.getTracks().forEach(t => t.stop()); localStreamRef.current = null; }
    if (pcRef.current) { pcRef.current.close(); pcRef.current = null; }
    setCallState({ active: false, type: null, direction: null, peerId: null, peerUsername: null, status: null, offer: null, localStream: null, remoteStream: null });
  }

  function createPC(peerId) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.onicecandidate = ({ candidate }) => { if (candidate) socket?.emit('call:ice-candidate', { to: peerId, candidate }); };
    pc.ontrack = (e) => { setCallState(p => ({ ...p, remoteStream: e.streams[0] })); };
    pc.onconnectionstatechange = () => {
      if (['disconnected','failed','closed'].includes(pc.connectionState)) cleanup();
      if (pc.connectionState === 'connected') setCallState(p => ({ ...p, status: 'connected' }));
    };
    pcRef.current = pc; return pc;
  }

  const startCall = useCallback(async (peerId, peerUsername, callType = 'video') => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: callType === 'video' });
      localStreamRef.current = stream;
      const pc = createPC(peerId);
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket?.emit('call:offer', { to: peerId, offer, callType });
      setCallState({ active: true, type: callType, direction: 'outgoing', peerId, peerUsername, status: 'calling', offer, localStream: stream, remoteStream: null });
    } catch { alert('Could not access camera/microphone. Check permissions.'); }
  }, [socket]);

  const answerCall = useCallback(async () => {
    const { peerId, type, offer } = callState;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === 'video' });
      localStreamRef.current = stream;
      const pc = createPC(peerId);
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket?.emit('call:answer', { to: peerId, answer });
      setCallState(p => ({ ...p, status: 'connected', localStream: stream }));
    } catch { console.error('Answer failed'); }
  }, [callState, socket]);

  const rejectCall = useCallback(() => {
    socket?.emit('call:reject', { to: callState.peerId });
    cleanup();
  }, [callState, socket]);

  const endCall = useCallback(() => {
    socket?.emit('call:end', { to: callState.peerId });
    cleanup();
  }, [callState, socket]);

  useEffect(() => {
    if (!socket) return;
    const onIncoming = ({ from, fromUsername, offer, callType }) =>
      setCallState({ active: true, type: callType, direction: 'incoming', peerId: from, peerUsername: fromUsername, status: 'ringing', offer, localStream: null, remoteStream: null });
    const onAnswered = async ({ answer }) => { try { await pcRef.current?.setRemoteDescription(answer); } catch {} };
    const onIce = async ({ candidate }) => { try { await pcRef.current?.addIceCandidate(candidate); } catch {} };
    socket.on('call:incoming', onIncoming);
    socket.on('call:answered', onAnswered);
    socket.on('call:ice-candidate', onIce);
    socket.on('call:rejected', cleanup);
    socket.on('call:ended', cleanup);
    socket.on('call:unavailable', () => { alert('User is offline'); cleanup(); });
    return () => { socket.off('call:incoming'); socket.off('call:answered'); socket.off('call:ice-candidate'); socket.off('call:rejected'); socket.off('call:ended'); socket.off('call:unavailable'); };
  }, [socket]);

  return { callState, startCall, answerCall, rejectCall, endCall };
}
