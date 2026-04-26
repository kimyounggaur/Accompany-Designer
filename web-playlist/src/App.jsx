import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ClipInspector from './ClipInspector.jsx';
import PlaylistCanvas from './PlaylistCanvas.jsx';
import { audioEngine } from './audioEngine.js';
import './styles.css';

const MIN_CLIP_SECONDS = 0.05;

function makeId() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `clip-${Date.now()}-${Math.round(Math.random() * 100000)}`;
}

function formatTime(value) {
  const safe = Math.max(0, value || 0);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${seconds.toFixed(3).padStart(6, '0')}`;
}

function sanitizeClip(clip, audioDuration) {
  const inPoint = Math.max(0, Math.min(audioDuration - MIN_CLIP_SECONDS, clip.inPoint));
  const outPoint = Math.max(inPoint + MIN_CLIP_SECONDS, Math.min(audioDuration, clip.outPoint));
  const startTime = Math.max(0, clip.startTime);
  return {
    ...clip,
    inPoint,
    outPoint,
    startTime,
    endTime: startTime + (outPoint - inPoint),
    fadeInMs: Math.max(0, clip.fadeInMs || 0),
    fadeOutMs: Math.max(0, clip.fadeOutMs || 0),
  };
}

function getTopZ(clips) {
  return clips.reduce((max, clip) => Math.max(max, clip.zIndex || 0), 0);
}

function getTopClipAtTime(clips, time) {
  return clips
    .filter(clip => clip.startTime + MIN_CLIP_SECONDS < time && clip.endTime - MIN_CLIP_SECONDS > time)
    .sort((a, b) => b.zIndex - a.zIndex)[0] || null;
}

function App() {
  const [audioBuffer, setAudioBuffer] = useState(null);
  const [fileName, setFileName] = useState('');
  const [clips, setClips] = useState([]);
  const [selectedClipId, setSelectedClipId] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadTime, setPlayheadTime] = useState(0);
  const [pixelsPerSecond, setPixelsPerSecond] = useState(100);
  const [loadState, setLoadState] = useState('No file loaded');
  const rafRef = useRef(null);
  const playbackRef = useRef({ timelineStart: 0, startedAt: 0 });

  const selectedClip = useMemo(
    () => clips.find(clip => clip.id === selectedClipId) || null,
    [clips, selectedClipId],
  );

  const timelineDuration = useMemo(() => {
    const clipEnd = clips.reduce((max, clip) => Math.max(max, clip.endTime), 0);
    const sourceEnd = audioBuffer?.duration || 0;
    return Math.max(30, clipEnd + 5, sourceEnd + 5);
  }, [audioBuffer, clips]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    audioEngine.dispose();
  }, []);

  function stopPlayback(resetPlayhead = false) {
    audioEngine.stop();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsPlaying(false);
    if (resetPlayhead) setPlayheadTime(0);
  }

  async function handleFile(file) {
    if (!file) return;
    try {
      stopPlayback(false);
      setLoadState('Decoding audio...');
      const buffer = await audioEngine.decodeFile(file);
      audioEngine.setBuffer(buffer);
      const firstClip = {
        id: makeId(),
        name: file.name,
        startTime: 0,
        endTime: buffer.duration,
        audioOffset: 0,
        inPoint: 0,
        outPoint: buffer.duration,
        fadeInMs: 0,
        fadeOutMs: 0,
        zIndex: 1,
      };
      setAudioBuffer(buffer);
      setFileName(file.name);
      setClips([firstClip]);
      setSelectedClipId(firstClip.id);
      setPlayheadTime(0);
      setLoadState('Ready');
    } catch (error) {
      console.error(error);
      setLoadState(`Load failed: ${error.message}`);
    }
  }

  async function startPlayback() {
    if (!audioBuffer || clips.length === 0) return;
    await audioEngine.ensureStarted();
    const startAt = Math.min(playheadTime, timelineDuration);
    audioEngine.play({ clips, timelineStart: startAt });
    playbackRef.current = { timelineStart: startAt, startedAt: performance.now() };
    setIsPlaying(true);

    const tick = () => {
      const elapsed = (performance.now() - playbackRef.current.startedAt) / 1000;
      const next = playbackRef.current.timelineStart + elapsed;
      setPlayheadTime(Math.min(next, timelineDuration));
      if (next >= timelineDuration) {
        stopPlayback(false);
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function selectClip(id) {
    setSelectedClipId(id);
    if (!id) return;
    bringClipToTop(id);
  }

  function bringClipToTop(id) {
    setClips(previous => {
      const maxZ = getTopZ(previous);
      return previous.map(clip => (clip.id === id ? { ...clip, zIndex: maxZ + 1 } : clip));
    });
  }

  function updateClip(nextClip) {
    if (!audioBuffer) return;
    setClips(previous => previous.map(clip => (
      clip.id === nextClip.id ? sanitizeClip({ ...clip, ...nextClip }, audioBuffer.duration) : clip
    )));
  }

  function patchSelectedClip(patch) {
    if (!selectedClip || !audioBuffer) return;
    updateClip({ ...selectedClip, ...patch });
  }

  function deleteSelectedClip() {
    if (!selectedClip) return;
    setClips(previous => previous.filter(clip => clip.id !== selectedClip.id));
    setSelectedClipId(null);
  }

  function duplicateSelectedClip() {
    if (!selectedClip || !audioBuffer) return;
    const clone = sanitizeClip({
      ...selectedClip,
      id: makeId(),
      name: `${selectedClip.name} copy`,
      startTime: selectedClip.endTime + 0.25,
      zIndex: getTopZ(clips) + 1,
    }, audioBuffer.duration);
    setClips(previous => [...previous, clone]);
    setSelectedClipId(clone.id);
  }

  function splitAtPlayhead() {
    if (!audioBuffer) return;
    const target = selectedClip && playheadTime > selectedClip.startTime && playheadTime < selectedClip.endTime
      ? selectedClip
      : getTopClipAtTime(clips, playheadTime);
    if (!target) return;

    const sourceSplit = target.inPoint + (playheadTime - target.startTime);
    if (sourceSplit - target.inPoint < MIN_CLIP_SECONDS || target.outPoint - sourceSplit < MIN_CLIP_SECONDS) return;

    const maxZ = getTopZ(clips);
    const left = {
      ...target,
      outPoint: sourceSplit,
      endTime: playheadTime,
      zIndex: maxZ + 1,
    };
    const right = {
      ...target,
      id: makeId(),
      name: `${target.name} cut`,
      startTime: playheadTime,
      inPoint: sourceSplit,
      zIndex: maxZ + 2,
    };
    right.endTime = right.startTime + (right.outPoint - right.inPoint);

    setClips(previous => previous.flatMap(clip => (clip.id === target.id ? [left, right] : [clip])));
    setSelectedClipId(right.id);
  }

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <div className="logo">FL PLAYLIST <span>MVP</span></div>
          <p>{fileName || 'Load one master audio file to create the first playlist clip.'}</p>
        </div>
        <label className="upload-button">
          Upload Audio
          <input
            type="file"
            accept="audio/*"
            onChange={event => handleFile(event.target.files?.[0])}
          />
        </label>
      </header>

      <section className="transport">
        <button type="button" className="primary" disabled={!audioBuffer} onClick={() => (isPlaying ? stopPlayback(false) : startPlayback())}>
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <button type="button" disabled={!audioBuffer} onClick={() => stopPlayback(true)}>Stop</button>
        <button type="button" disabled={!audioBuffer} onClick={splitAtPlayhead}>Cut at Playhead</button>
        <div className="time-display">{formatTime(playheadTime)} / {formatTime(timelineDuration)}</div>
        <label className="zoom-control">
          Zoom
          <input
            type="range"
            min="40"
            max="180"
            step="5"
            value={pixelsPerSecond}
            onChange={event => setPixelsPerSecond(parseInt(event.target.value, 10))}
          />
          <span>{pixelsPerSecond}px/s</span>
        </label>
        <div className="load-state">{loadState}</div>
      </section>

      <section className="main-grid">
        <PlaylistCanvas
          audioBuffer={audioBuffer}
          clips={clips}
          selectedClipId={selectedClipId}
          playheadTime={playheadTime}
          pixelsPerSecond={pixelsPerSecond}
          timelineDuration={timelineDuration}
          onSelectClip={selectClip}
          onUpdateClip={updateClip}
          onBringToTop={bringClipToTop}
          onSeek={time => setPlayheadTime(Math.min(time, timelineDuration))}
        />
        <ClipInspector
          clip={selectedClip}
          audioDuration={audioBuffer?.duration || 0}
          playheadTime={playheadTime}
          onUpdate={patchSelectedClip}
          onDelete={deleteSelectedClip}
          onDuplicate={duplicateSelectedClip}
          onSplit={splitAtPlayhead}
        />
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
