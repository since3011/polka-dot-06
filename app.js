const { useState, useEffect, useRef } = window.React;

const App = () => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [videoSrc, setVideoSrc] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  const spotsRef = useRef([]);
  const analyserRef = useRef(null);
  const dataArrayRef = useRef(null);
  const audioCtxRef = useRef(null);

  const handleDrag = (e) => { e.preventDefault(); setIsDragging(e.type === "dragover"); };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('video/')) {
      const url = URL.createObjectURL(file);
      setVideoSrc(url);
      initSpots();
    }
  };

  const setupAudio = () => {
    if (!videoRef.current || audioCtxRef.current) return;
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = audioCtx.createAnalyser();
    const source = audioCtx.createMediaElementSource(videoRef.current);
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.8;
    source.connect(analyser);
    analyser.connect(audioCtx.destination);
    analyserRef.current = analyser;
    audioCtxRef.current = audioCtx;
    dataArrayRef.current = new Uint8Array(analyser.frequencyBinCount);
  };

  const handleStart = () => {
    if (videoRef.current) {
      setupAudio();
      if (audioCtxRef.current) audioCtxRef.current.resume();
      videoRef.current.muted = false;
      videoRef.current.play();
    }
  };

  const initSpots = () => {
    const spots = [];
    for (let i = 0; i < 35; i++) {
      spots.push({
        // 추출 위치 (가장자리 잘림 방지를 위해 0.15 ~ 0.85 범위로 제한)
        relX: 0.15 + Math.random() * 0.7,
        relY: 0.15 + Math.random() * 0.7,
        rvx: (Math.random() - 0.5) * 0.0015,
        rvy: (Math.random() - 0.5) * 0.0015,
        // 유영하는 조각 위치
        tx: Math.random() * window.innerWidth,
        ty: Math.random() * window.innerHeight,
        vx: (Math.random() - 0.5) * 1.0,
        vy: (Math.random() - 0.5) * 1.0,
        size: 9 + Math.random() * 8
      });
    }
    spotsRef.current = spots;
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space' && videoRef.current) {
        e.preventDefault();
        videoRef.current.paused ? videoRef.current.play() : videoRef.current.pause();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    let requestID;
    const render = () => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;

      const ctx = canvas.getContext('2d');
      const { width, height } = canvas;

      ctx.fillStyle = '#fdfaf2';
      ctx.fillRect(0, 0, width, height);

      if (!videoSrc || video.readyState < 2) {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.textAlign = 'center';
        ctx.font = '16px serif';
        ctx.fillText('DROP VIDEO & CLICK SCREEN', width / 2, height / 2);
        requestID = requestAnimationFrame(render);
        return;
      }

      let volume = 0;
      if (analyserRef.current) {
        analyserRef.current.getByteFrequencyData(dataArrayRef.current);
        let sum = 0;
        for (let i = 0; i < 30; i++) sum += dataArrayRef.current[i];
        volume = sum / 30;
      }
      const speedMultiplier = 1.0 + (volume / 255) * 5.0;

      // --- 영상 중앙 배치 로직 ---
      const vWidth = width * 0.6; // 화면의 60% 크기로 중앙 배치
      const vHeight = (video.videoHeight / video.videoWidth) * vWidth;
      const vx = (width - vWidth) / 2;
      const vy = (height - vHeight) / 2;

      ctx.globalAlpha = 0.8;
      ctx.drawImage(video, vx, vy, vWidth, vHeight);
      ctx.globalAlpha = 1.0;

      spotsRef.current.forEach(spot => {
        // 위치 업데이트 (가장자리 0.1 ~ 0.9 범위 내에서만 유영)
        spot.relX += spot.rvx * speedMultiplier;
        spot.relY += spot.rvy * speedMultiplier;
        if (spot.relX < 0.1 || spot.relX > 0.9) spot.rvx *= -1;
        if (spot.relY < 0.1 || spot.relY > 0.9) spot.rvy *= -1;

        spot.tx += spot.vx * speedMultiplier;
        spot.ty += spot.vy * speedMultiplier;
        if (spot.tx < 0 || spot.tx > width) spot.vx *= -1;
        if (spot.ty < 0 || spot.ty > height) spot.vy *= -1;

        // 하얀 원 위치 (영상 좌표 기준)
        const hx = vx + spot.relX * vWidth;
        const hy = vy + spot.relY * vHeight;

        // --- 짝꿍 매칭 로직 ---
        // 하얀 원이 위치한 바로 그 지점의 비디오 좌표(Pixel) 계산
        const sx = spot.relX * video.videoWidth;
        const sy = spot.relY * video.videoHeight;

        const dynamicSize = spot.size + (volume / 255) * 12;

        // 연결 선
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(spot.tx, spot.ty);
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + (volume / 255) * 0.1})`;
        ctx.lineWidth = 0.6;
        ctx.stroke();

        // 하얀 원 (가려진 부분 표시)
        ctx.beginPath();
        ctx.arc(hx, hy, dynamicSize * 0.65, 0, Math.PI * 2);
        ctx.fillStyle = '#fdfaf2';
        ctx.fill();

        // 추출된 조각 (완벽한 원형 및 하얀 점 위치의 영상 내용)
        ctx.save();
        ctx.beginPath();
        ctx.arc(spot.tx, spot.ty, dynamicSize, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();

        // 샘플링 영역 (동그라미가 반원이 되지 않도록 적절한 크기로 줌)
        const sampleScale = 1.5;
        const sSize = (video.videoWidth / vWidth) * dynamicSize * sampleScale;

        ctx.drawImage(
          video,
          sx - sSize / 2, sy - sSize / 2, sSize, sSize,
          spot.tx - dynamicSize, spot.ty - dynamicSize, dynamicSize * 2, dynamicSize * 2
        );
        ctx.restore();
      });

      requestID = requestAnimationFrame(render);
    };

    requestID = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(requestID);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [videoSrc]);

  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        const dpr = window.devicePixelRatio || 1;
        canvasRef.current.width = window.innerWidth * dpr;
        canvasRef.current.height = window.innerHeight * dpr;
        const ctx = canvasRef.current.getContext('2d');
        ctx.scale(dpr, dpr);
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return React.createElement('div', {
    onDragOver: handleDrag,
    onDragLeave: handleDrag,
    onDrop: handleDrop,
    onClick: handleStart,
    style: { width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden', cursor: 'pointer', background: '#fdfaf2' }
  },
    React.createElement('canvas', { ref: canvasRef, style: { width: '100vw', height: '100vh', display: 'block' } }),
    React.createElement('video', {
      ref: videoRef, src: videoSrc, loop: true, muted: true, playsInline: true,
      style: { display: 'none' }
    })
  );
};

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(React.createElement(App));