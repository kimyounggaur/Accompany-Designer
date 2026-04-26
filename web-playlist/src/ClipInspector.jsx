function formatTime(value) {
  if (!Number.isFinite(value)) return '00:00.000';
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return `${String(minutes).padStart(2, '0')}:${seconds.toFixed(3).padStart(6, '0')}`;
}

function NumberField({ label, value, step = 0.01, onChange, suffix = 's' }) {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="number-input">
        <input
          type="number"
          step={step}
          value={Number.isFinite(value) ? value.toFixed(step < 0.01 ? 3 : 2) : '0.00'}
          onChange={event => onChange(parseFloat(event.target.value) || 0)}
        />
        <em>{suffix}</em>
      </div>
    </label>
  );
}

export default function ClipInspector({
  clip,
  audioDuration,
  playheadTime,
  onUpdate,
  onDelete,
  onDuplicate,
  onSplit,
}) {
  if (!clip) {
    return (
      <aside className="inspector empty">
        <div className="panel-title">
          <span>Clip Inspector</span>
          <b>No Selection</b>
        </div>
        <p>Canvas에서 클립을 선택하면 start, in/out, fade 값을 여기에서 확인하고 조정할 수 있습니다.</p>
      </aside>
    );
  }

  const duration = Math.max(0, clip.outPoint - clip.inPoint);

  return (
    <aside className="inspector">
      <div className="panel-title">
        <span>Clip Inspector</span>
        <b>{clip.name}</b>
      </div>

      <div className="clip-meta">
        <div>
          <span>Timeline</span>
          <strong>{formatTime(clip.startTime)} - {formatTime(clip.endTime)}</strong>
        </div>
        <div>
          <span>Source</span>
          <strong>{formatTime(clip.inPoint)} - {formatTime(clip.outPoint)}</strong>
        </div>
        <div>
          <span>Length</span>
          <strong>{formatTime(duration)}</strong>
        </div>
      </div>

      <div className="field-grid">
        <NumberField
          label="Start"
          value={clip.startTime}
          onChange={value => onUpdate({ startTime: Math.max(0, value), endTime: Math.max(0, value) + duration })}
        />
        <NumberField
          label="In"
          value={clip.inPoint}
          onChange={value => {
            const inPoint = Math.min(Math.max(0, value), Math.max(0, clip.outPoint - 0.05));
            onUpdate({ inPoint, endTime: clip.startTime + Math.max(0.05, clip.outPoint - inPoint) });
          }}
        />
        <NumberField
          label="Out"
          value={clip.outPoint}
          onChange={value => {
            const outPoint = Math.max(clip.inPoint + 0.05, Math.min(audioDuration, value));
            onUpdate({ outPoint, endTime: clip.startTime + Math.max(0.05, outPoint - clip.inPoint) });
          }}
        />
        <NumberField
          label="Fade In"
          value={clip.fadeInMs}
          step={1}
          suffix="ms"
          onChange={value => onUpdate({ fadeInMs: Math.max(0, value) })}
        />
        <NumberField
          label="Fade Out"
          value={clip.fadeOutMs}
          step={1}
          suffix="ms"
          onChange={value => onUpdate({ fadeOutMs: Math.max(0, value) })}
        />
      </div>

      <div className="inspector-actions">
        <button type="button" onClick={onSplit}>Cut at {formatTime(playheadTime)}</button>
        <button type="button" onClick={onDuplicate}>Duplicate</button>
        <button type="button" className="danger" onClick={onDelete}>Delete</button>
      </div>
    </aside>
  );
}
