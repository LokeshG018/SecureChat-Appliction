import { useState, useRef, useEffect } from 'react';

export default function VoiceRecorder({ onSend, onCancel }) {
  const [state, setState] = useState('idle'); // idle | recording | preview
  const [duration, setDuration] = useState(0);
  const [audioURL, setAudioURL] = useState(null);
  const [audioBlob, setAudioBlob] = useState(null);
  const mediaRecorder = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);

  useEffect(() => () => { clearInterval(timer.current); stopStream(); }, []);

  function stopStream() {
    mediaRecorder.current?.stream?.getTracks().forEach(t => t.stop());
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg' });
      chunks.current = [];
      mr.ondataavailable = e => { if (e.data.size > 0) chunks.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(chunks.current, { type: mr.mimeType });
        setAudioBlob(blob);
        setAudioURL(URL.createObjectURL(blob));
        setState('preview');
        stopStream();
      };
      mr.start();
      mediaRecorder.current = mr;
      setState('recording');
      setDuration(0);
      timer.current = setInterval(() => setDuration(d => d + 1), 1000);
    } catch {
      alert('Microphone access denied. Please allow microphone access.');
    }
  }

  function stopRecording() {
    clearInterval(timer.current);
    mediaRecorder.current?.stop();
  }

  function handleSend() {
    if (audioBlob) onSend(audioBlob, duration);
    cleanup();
  }

  function handleCancel() {
    stopStream();
    cleanup();
    onCancel();
  }

  function cleanup() {
    clearInterval(timer.current);
    if (audioURL) URL.revokeObjectURL(audioURL);
    setAudioURL(null); setAudioBlob(null); setDuration(0); setState('idle');
  }

  function fmt(s) { return `${Math.floor(s/60).toString().padStart(2,'0')}:${(s%60).toString().padStart(2,'0')}`; }

  return (
    <div className="voice-recorder">
      {state === 'idle' && (
        <div className="voice-idle">
          <button className="voice-start-btn" onClick={startRecording}>
            <span className="voice-mic-icon">🎤</span>
            <span>Tap to record</span>
          </button>
          <button className="btn-icon voice-cancel" onClick={handleCancel}>✕</button>
        </div>
      )}

      {state === 'recording' && (
        <div className="voice-recording">
          <div className="voice-pulse">
            <div className="pulse-ring" />
            <span className="voice-mic-icon recording">🎤</span>
          </div>
          <span className="voice-timer recording">{fmt(duration)}</span>
          <button className="voice-stop-btn" onClick={stopRecording}>⏹ Stop</button>
          <button className="btn-icon voice-cancel" onClick={handleCancel}>✕</button>
        </div>
      )}

      {state === 'preview' && (
        <div className="voice-preview">
          <div className="voice-preview-player">
            <span>🎤</span>
            <audio src={audioURL} controls className="voice-audio-preview" />
            <span className="voice-duration">{fmt(duration)}</span>
          </div>
          <div className="voice-preview-actions">
            <button className="btn-secondary" onClick={cleanup}>🔄 Redo</button>
            <button className="btn-icon voice-cancel" onClick={handleCancel}>✕</button>
            <button className="btn-primary" onClick={handleSend}>Send ➤</button>
          </div>
        </div>
      )}
    </div>
  );
}
