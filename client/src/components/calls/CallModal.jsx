import { useEffect, useRef } from 'react';

export default function CallModal({ callState, onAnswer, onReject, onEnd }) {
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const { type, direction, status, peerUsername, localStream, remoteStream } = callState;

  useEffect(() => {
    if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) remoteVideoRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  const isVideo = type === 'video';
  const isIncoming = direction === 'incoming';
  const isConnected = status === 'connected';

  return (
    <div className="call-overlay">
      <div className="call-modal">
        {isVideo && (
          <div className="call-videos">
            {remoteStream && <video ref={remoteVideoRef} className="call-remote-video" autoPlay playsInline />}
            {localStream && <video ref={localVideoRef} className="call-local-video" autoPlay playsInline muted />}
            {!remoteStream && <div className="call-video-placeholder"><span className="avatar lg">{peerUsername?.[0]?.toUpperCase()}</span></div>}
          </div>
        )}

        <div className="call-info">
          {!isVideo && <span className="avatar xl">{peerUsername?.[0]?.toUpperCase()}</span>}
          <h3>{peerUsername}</h3>
          <p className="call-status">
            {status === 'calling' && `Calling… (${isVideo ? 'Video' : 'Voice'})`}
            {status === 'ringing' && `Incoming ${isVideo ? 'video' : 'voice'} call`}
            {status === 'connected' && `${isVideo ? 'Video' : 'Voice'} call connected`}
          </p>
        </div>

        <div className="call-actions">
          {status === 'ringing' && (
            <>
              <button className="call-btn reject" onClick={onReject} title="Reject">📵</button>
              <button className="call-btn answer" onClick={onAnswer} title="Answer">📞</button>
            </>
          )}
          {(status === 'calling' || status === 'connected') && (
            <button className="call-btn end" onClick={onEnd} title="End call">📵</button>
          )}
        </div>
      </div>
    </div>
  );
}
