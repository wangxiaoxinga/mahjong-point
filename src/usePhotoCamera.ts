import { useCallback, useEffect, useRef, useState } from 'react';

function stopTracks(stream: MediaStream | null) {
  stream?.getTracks().forEach(track => track.stop());
}

export function usePhotoCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const currentStream = useRef<MediaStream | null>(null);
  const attempt = useRef(0);
  const [session, setSession] = useState<MediaStream | 'opening' | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [message, setMessage] = useState('');

  const release = useCallback(() => {
    attempt.current++;
    const stream = currentStream.current;
    currentStream.current = null;
    stopTracks(stream);
  }, []);
  useEffect(() => release, [release]);

  const close = useCallback(() => {
    release();
    setSession(null);
    setSize(null);
  }, [release]);

  useEffect(() => {
    const player = video.current;
    if (!player || !session || session === 'opening') return;
    const tracks = session.getVideoTracks();
    const interrupted = () => {
      if (currentStream.current !== session) return;
      close();
      setMessage('相机预览已中断。可以重新打开相机，或使用系统相机。');
    };
    const playing = () => {
      if (currentStream.current === session && player.videoWidth && player.videoHeight) {
        setSize({ width: player.videoWidth, height: player.videoHeight });
      }
    };
    player.addEventListener('playing', playing);
    player.addEventListener('resize', playing);
    player.addEventListener('error', interrupted);
    tracks.forEach(track => track.addEventListener('ended', interrupted));
    player.srcObject = session;
    void player.play().then(playing, interrupted);

    return () => {
      player.removeEventListener('playing', playing);
      player.removeEventListener('resize', playing);
      player.removeEventListener('error', interrupted);
      tracks.forEach(track => track.removeEventListener('ended', interrupted));
      player.srcObject = null;
    };
  }, [session, close]);

  async function open() {
    const ticket = ++attempt.current;
    setMessage('');
    setSize(null);
    setSession('opening');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (ticket !== attempt.current) { stopTracks(stream); return; }
      currentStream.current = stream;
      setSession(stream);
    } catch (error) {
      if (ticket !== attempt.current) return;
      close();
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      setMessage(denied ? '相机权限未开启。请允许浏览器访问相机，或使用系统相机。'
        : '无法开启实时取景。可以尝试使用系统相机，或选择照片。');
    }
  }

  return { video, active: session !== null, ready: size !== null, size, message, setMessage, open, close };
}
