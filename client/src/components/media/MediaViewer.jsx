import { useEffect } from 'react';

export default function MediaViewer({ media, onClose, baseUrl = '' }) {
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isImage = media.mimetype?.startsWith('image/') || media.url?.match(/\.(jpg|jpeg|png|gif|webp)(\?|$)/i);
  const isVideo = media.mimetype?.startsWith('video/') || media.url?.match(/\.(mp4|webm|ogg)(\?|$)/i);
  const isAudio = media.mimetype?.startsWith('audio/') || media.url?.match(/\.(mp3|wav|ogg|webm)(\?|$)/i);
  const fullUrl = media.url?.startsWith('http') ? media.url : `${baseUrl}${media.url}`;

  return (
    <div className="media-overlay" onClick={onClose}>
      <div className="media-viewer" onClick={e => e.stopPropagation()}>
        <button className="media-close" onClick={onClose}>✕</button>
        {media.filename && <div className="media-title">{media.filename}</div>}

        {isImage && (
          <img src={fullUrl} alt={media.filename || 'Image'} className="media-img" />
        )}
        {isVideo && (
          <video src={fullUrl} controls autoPlay className="media-video" />
        )}
        {isAudio && (
          <div className="media-audio-wrap">
            <div className="media-audio-icon">🎵</div>
            <p>{media.filename}</p>
            <audio src={fullUrl} controls autoPlay className="media-audio-player" />
          </div>
        )}
        {!isImage && !isVideo && !isAudio && (
          <div className="media-file-preview">
            <div className="media-file-icon">📄</div>
            <p>{media.filename}</p>
            <a href={fullUrl} download={media.filename} className="btn-primary" target="_blank" rel="noopener noreferrer">
              Download
            </a>
          </div>
        )}

        <div className="media-actions">
          <a href={fullUrl} download={media.filename || 'file'} className="btn-secondary" target="_blank" rel="noopener noreferrer">
            ⬇ Download
          </a>
          {media.size && <span className="media-size">{(media.size / 1024).toFixed(0)} KB</span>}
        </div>
      </div>
    </div>
  );
}
