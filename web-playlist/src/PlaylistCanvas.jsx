import { useEffect, useMemo, useRef, useState } from 'react';

const RULER_HEIGHT = 42;
const TRACK_TOP = 66;
const CLIP_HEIGHT = 76;
const HANDLE_WIDTH = 20;
const MIN_CLIP_SECONDS = 0.05;

function formatTime(value) {
  const safe = Math.max(0, value || 0);
  const minutes = Math.floor(safe / 60);
  const seconds = Math.floor(safe % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function getPointerPosition(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function getClipRect(clip, pixelsPerSecond) {
  const x = clip.startTime * pixelsPerSecond;
  const width = Math.max(1, (clip.endTime - clip.startTime) * pixelsPerSecond);
  const y = TRACK_TOP + 22;
  return { x, y, width, height: CLIP_HEIGHT };
}

function hitTest(clips, x, y, pixelsPerSecond) {
  const sorted = [...clips].sort((a, b) => b.zIndex - a.zIndex);
  for (const clip of sorted) {
    const rect = getClipRect(clip, pixelsPerSecond);
    if (x < rect.x || x > rect.x + rect.width || y < rect.y || y > rect.y + rect.height) continue;
    if (x <= rect.x + HANDLE_WIDTH) return { clip, mode: 'trim-left' };
    if (x >= rect.x + rect.width - HANDLE_WIDTH) return { clip, mode: 'trim-right' };
    return { clip, mode: 'move' };
  }
  return null;
}

function drawWaveform(ctx, clip, rect, audioBuffer, color) {
  if (!audioBuffer || rect.width < 4) return;
  const data = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const startSample = Math.floor(clip.inPoint * sampleRate);
  const endSample = Math.min(data.length, Math.floor(clip.outPoint * sampleRate));
  const columns = Math.max(1, Math.floor(rect.width / 2));
  const samplesPerColumn = Math.max(1, Math.floor((endSample - startSample) / columns));
  const mid = rect.y + rect.height / 2;
  const amp = rect.height * 0.36;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x + 3, rect.y + 18, Math.max(1, rect.width - 6), rect.height - 28);
  ctx.clip();
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = color;
  for (let column = 0; column < columns; column++) {
    const sampleStart = startSample + column * samplesPerColumn;
    const sampleEnd = Math.min(endSample, sampleStart + samplesPerColumn);
    let min = 1;
    let max = -1;
    for (let i = sampleStart; i < sampleEnd; i++) {
      const value = data[i] || 0;
      if (value < min) min = value;
      if (value > max) max = value;
    }
    const y1 = mid - max * amp;
    const y2 = mid - min * amp;
    ctx.fillRect(rect.x + column * 2, y1, 1.4, Math.max(1, y2 - y1));
  }
  ctx.restore();
}

export default function PlaylistCanvas({
  audioBuffer,
  clips,
  selectedClipId,
  playheadTime,
  pixelsPerSecond,
  timelineDuration,
  onSelectClip,
  onUpdateClip,
  onBringToTop,
  onSeek,
}) {
  const canvasRef = useRef(null);
  const dragRef = useRef(null);
  const [cursor, setCursor] = useState('crosshair');

  const canvasWidth = useMemo(() => (
    Math.max(1100, Math.ceil(timelineDuration * pixelsPerSecond) + 180)
  ), [timelineDuration, pixelsPerSecond]);
  const canvasHeight = 230;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasWidth * dpr;
    canvas.height = canvasHeight * dpr;
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${canvasHeight}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    ctx.fillStyle = '#090909';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    ctx.fillStyle = '#141414';
    ctx.fillRect(0, 0, canvasWidth, RULER_HEIGHT);
    ctx.strokeStyle = '#2a2a2a';
    ctx.beginPath();
    ctx.moveTo(0, RULER_HEIGHT + 0.5);
    ctx.lineTo(canvasWidth, RULER_HEIGHT + 0.5);
    ctx.stroke();

    const gridStep = pixelsPerSecond < 70 ? 5 : 1;
    const labelStep = pixelsPerSecond < 70 ? 10 : 5;
    for (let time = 0; time <= timelineDuration + 1; time += gridStep) {
      const x = Math.round(time * pixelsPerSecond) + 0.5;
      const isLabel = time % labelStep === 0;
      ctx.strokeStyle = isLabel ? '#2d2d2d' : '#1a1a1a';
      ctx.beginPath();
      ctx.moveTo(x, RULER_HEIGHT);
      ctx.lineTo(x, canvasHeight);
      ctx.stroke();
      if (isLabel) {
        ctx.fillStyle = '#888';
        ctx.font = '11px "Segoe UI", sans-serif';
        ctx.fillText(formatTime(time), x + 6, 25);
      }
    }

    ctx.fillStyle = '#101010';
    ctx.fillRect(0, TRACK_TOP, canvasWidth, 118);
    ctx.strokeStyle = '#252525';
    ctx.strokeRect(0.5, TRACK_TOP + 0.5, canvasWidth - 1, 118);
    ctx.fillStyle = '#666';
    ctx.font = '12px "Segoe UI", sans-serif';
    ctx.fillText('Track 1', 12, TRACK_TOP + 17);

    [...clips].sort((a, b) => a.zIndex - b.zIndex).forEach(clip => {
      const rect = getClipRect(clip, pixelsPerSecond);
      const selected = clip.id === selectedClipId;
      ctx.save();
      ctx.fillStyle = selected ? 'rgba(0, 212, 255, 0.18)' : 'rgba(255, 149, 0, 0.12)';
      ctx.strokeStyle = selected ? '#00d4ff' : '#ff9500';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);

      ctx.fillStyle = selected ? 'rgba(0, 212, 255, 0.28)' : 'rgba(255, 149, 0, 0.22)';
      ctx.fillRect(rect.x, rect.y, Math.min(HANDLE_WIDTH, rect.width / 2), rect.height);
      ctx.fillRect(rect.x + Math.max(0, rect.width - HANDLE_WIDTH), rect.y, Math.min(HANDLE_WIDTH, rect.width / 2), rect.height);

      drawWaveform(ctx, clip, rect, audioBuffer, selected ? '#00d4ff' : '#ffb84d');

      ctx.fillStyle = '#f2f2f2';
      ctx.font = '600 12px "Segoe UI", sans-serif';
      ctx.fillText(clip.name, rect.x + 28, rect.y + 18);
      ctx.fillStyle = '#999';
      ctx.font = '11px "Segoe UI", sans-serif';
      ctx.fillText(`${clip.inPoint.toFixed(2)}s - ${clip.outPoint.toFixed(2)}s`, rect.x + 28, rect.y + rect.height - 10);
      ctx.restore();
    });

    const playheadX = playheadTime * pixelsPerSecond;
    ctx.save();
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = '#00d4ff';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(playheadX + 0.5, 0);
    ctx.lineTo(playheadX + 0.5, canvasHeight);
    ctx.stroke();
    ctx.restore();
  }, [audioBuffer, canvasHeight, canvasWidth, clips, pixelsPerSecond, playheadTime, selectedClipId, timelineDuration]);

  function updateHover(event) {
    const canvas = canvasRef.current;
    if (!canvas || dragRef.current) return;
    const { x, y } = getPointerPosition(event, canvas);
    const hit = hitTest(clips, x, y, pixelsPerSecond);
    if (!hit) {
      setCursor('crosshair');
      return;
    }
    setCursor(hit.mode === 'move' ? 'grab' : 'ew-resize');
  }

  function handlePointerDown(event) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { x, y } = getPointerPosition(event, canvas);
    const hit = hitTest(clips, x, y, pixelsPerSecond);
    if (!hit) {
      onSelectClip(null);
      onSeek(Math.max(0, x / pixelsPerSecond));
      return;
    }

    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    onSelectClip(hit.clip.id);
    onBringToTop(hit.clip.id);
    setCursor(hit.mode === 'move' ? 'grabbing' : 'ew-resize');
    dragRef.current = {
      pointerId: event.pointerId,
      mode: hit.mode,
      startX: x,
      original: { ...hit.clip },
    };
  }

  function handlePointerMove(event) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    updateHover(event);
    const drag = dragRef.current;
    if (!drag) return;

    const { x } = getPointerPosition(event, canvas);
    const dxSeconds = (x - drag.startX) / pixelsPerSecond;
    const original = drag.original;
    let nextClip = { ...original };

    if (drag.mode === 'move') {
      const duration = original.endTime - original.startTime;
      const nextStart = Math.max(0, original.startTime + dxSeconds);
      nextClip.startTime = nextStart;
      nextClip.endTime = nextStart + duration;
    }

    if (drag.mode === 'trim-left') {
      const desiredIn = original.inPoint + dxSeconds;
      const nextIn = Math.min(Math.max(0, desiredIn), original.outPoint - MIN_CLIP_SECONDS);
      nextClip.inPoint = nextIn;
      nextClip.startTime = Math.max(0, original.startTime + (nextIn - original.inPoint));
      nextClip.endTime = nextClip.startTime + (nextClip.outPoint - nextClip.inPoint);
    }

    if (drag.mode === 'trim-right') {
      const maxOut = audioBuffer?.duration || original.outPoint;
      const desiredOut = original.outPoint + dxSeconds;
      const nextOut = Math.max(original.inPoint + MIN_CLIP_SECONDS, Math.min(maxOut, desiredOut));
      nextClip.outPoint = nextOut;
      nextClip.endTime = nextClip.startTime + (nextClip.outPoint - nextClip.inPoint);
    }

    onUpdateClip(nextClip);
  }

  function endDrag(event) {
    const canvas = canvasRef.current;
    if (canvas && dragRef.current) {
      try { canvas.releasePointerCapture(event.pointerId); } catch (err) {}
    }
    dragRef.current = null;
    setCursor('crosshair');
  }

  return (
    <div className="playlist-shell">
      <div className="canvas-scroll">
        <canvas
          ref={canvasRef}
          className="playlist-canvas"
          style={{ cursor }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={updateHover}
        />
      </div>
    </div>
  );
}
