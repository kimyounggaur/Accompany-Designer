import * as Tone from 'tone';

class PlaylistAudioEngine {
  constructor() {
    this.toneBuffer = null;
    this.activeNodes = [];
    this.timelineStart = 0;
    this.startedAt = 0;
  }

  async ensureStarted() {
    await Tone.start();
    return Tone.getContext().rawContext;
  }

  async decodeFile(file) {
    const ctx = await this.ensureStarted();
    const arrayBuffer = await file.arrayBuffer();
    return ctx.decodeAudioData(arrayBuffer);
  }

  setBuffer(audioBuffer) {
    if (this.toneBuffer) {
      try { this.toneBuffer.dispose(); } catch (err) {}
    }
    this.toneBuffer = new Tone.ToneAudioBuffer(audioBuffer);
  }

  play({ clips, timelineStart = 0, fadeEnabled = false }) {
    if (!this.toneBuffer) return [];
    this.stop();
    const now = Tone.now();
    this.timelineStart = timelineStart;
    this.startedAt = now;

    const segments = resolveTopmostSegments(clips, timelineStart);
    segments.forEach(segment => {
      const clip = segment.clip;
      const when = now + Math.max(0, segment.start - timelineStart);
      const duration = Math.max(0.01, segment.end - segment.start);
      const offset = Math.max(0, clip.inPoint + (segment.start - clip.startTime));
      const gain = new Tone.Gain(0).toDestination();
      const player = new Tone.GrainPlayer({
        url: this.toneBuffer,
        grainSize: 0.08,
        overlap: 0.04,
      }).connect(gain);

      const fadeIn = fadeEnabled ? clip.fadeInMs / 1000 : 0;
      const fadeOut = fadeEnabled ? clip.fadeOutMs / 1000 : 0;
      gain.gain.setValueAtTime(fadeIn > 0 ? 0 : 1, when);
      if (fadeIn > 0) gain.gain.linearRampToValueAtTime(1, when + Math.min(fadeIn, duration));
      if (fadeOut > 0) {
        gain.gain.setValueAtTime(1, when + Math.max(0, duration - fadeOut));
        gain.gain.linearRampToValueAtTime(0, when + duration);
      }

      player.start(when, offset, duration);
      this.activeNodes.push({ player, gain });
    });

    return segments;
  }

  stop() {
    this.activeNodes.forEach(({ player, gain }) => {
      try { player.stop(); } catch (err) {}
      try { player.dispose(); } catch (err) {}
      try { gain.dispose(); } catch (err) {}
    });
    this.activeNodes = [];
  }

  dispose() {
    this.stop();
    if (this.toneBuffer) {
      try { this.toneBuffer.dispose(); } catch (err) {}
      this.toneBuffer = null;
    }
  }
}

function resolveTopmostSegments(clips, fromTime) {
  const activeClips = clips
    .filter(clip => clip.endTime > fromTime && clip.outPoint > clip.inPoint)
    .sort((a, b) => a.zIndex - b.zIndex);

  const boundaries = new Set([fromTime]);
  activeClips.forEach(clip => {
    boundaries.add(Math.max(fromTime, clip.startTime));
    boundaries.add(clip.endTime);
  });

  const times = [...boundaries]
    .filter(time => Number.isFinite(time))
    .sort((a, b) => a - b);

  const segments = [];
  for (let i = 0; i < times.length - 1; i++) {
    const start = times[i];
    const end = times[i + 1];
    if (end - start <= 0.001) continue;
    const candidates = activeClips.filter(clip => clip.startTime < end && clip.endTime > start);
    if (!candidates.length) continue;
    const clip = candidates.reduce((top, item) => (item.zIndex > top.zIndex ? item : top), candidates[0]);
    const last = segments[segments.length - 1];
    if (last && last.clip.id === clip.id && Math.abs(last.end - start) < 0.001) {
      last.end = end;
    } else {
      segments.push({ clip, start, end });
    }
  }

  return segments;
}

export const audioEngine = new PlaylistAudioEngine();
export { resolveTopmostSegments };
