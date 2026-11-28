'use client';

import { Clapperboard } from 'lucide-react';

/**
 * The full screen shown while a project opens: the project's own picture (sharp in the middle,
 * blurred behind everything), its name, what is happening and how far along.
 * progress is 0..1, or null when there is no measure (then the bar sweeps). detail is a second
 * line under the bar, e.g. which files are downloading and how many MB have arrived.
 */
export function StudioLoading({ name, thumb, label = 'Loading', progress = null, detail, note, theme }) {
  const pct = progress == null ? null : Math.max(0, Math.min(100, Math.round(progress * 100)));
  return (
    <div className="studio st-open fixed inset-0 z-30" data-theme={theme} role="status" aria-live="polite" aria-label={`${name ? `${name}: ` : ''}${label}${pct != null ? ` ${pct}%` : ''}`}>
      {thumb && <div className="st-open-backdrop" style={{ backgroundImage: `url(${thumb})` }} aria-hidden="true" />}
      <div className="st-open-veil" aria-hidden="true" />

      <div className="st-open-center">
        <div className="st-open-frame">
          <span className="st-open-glow" aria-hidden="true" />
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} alt="" />
          ) : (
            <span className="st-open-placeholder"><Clapperboard className="w-8 h-8" /></span>
          )}
          <span className="st-open-shine" aria-hidden="true" />
        </div>

        <h1 className="st-open-name" title={name || undefined}>{name || 'Opening project'}</h1>

        <div className="st-open-progress">
          <div className="st-open-row">
            <span key={label} className="st-open-label">{label}</span>
            <span className="st-open-pct">{pct != null ? `${pct}%` : ''}</span>
          </div>
          <div className={`st-open-bar ${pct == null ? 'busy' : ''}`}>
            <div style={pct == null ? undefined : { width: `${pct}%` }} />
          </div>
          {detail && <p className="st-open-detail" title={detail}>{detail}</p>}
        </div>

        {note && <p className="st-open-note">{note}</p>}
      </div>
    </div>
  );
}
