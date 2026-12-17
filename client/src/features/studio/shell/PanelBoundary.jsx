'use client';

/*
 * Keeps one broken panel from closing the whole editor: a panel that throws while rendering
 * shows a short message and a "Reload panel" button instead; the rest keeps working.
 */
import { Component } from 'react';
import { useT } from '../i18n';

function PanelError({ name, onReload }) {
  const t = useT();
  return (
    <div role="alert" className="h-full flex flex-col items-center justify-center gap-2 p-4 text-center text-[12px]" style={{ color: 'var(--s-dim)' }}>
      <span>{name ? `${t(name)}: ${t('this panel stopped working.')}` : t('This panel stopped working.')}</span>
      <span style={{ color: 'var(--s-faint)' }}>{t('Your project is safe.')}</span>
      <button type="button" className="st-btn sm" onClick={onReload}>{t('Reload panel')}</button>
    </div>
  );
}

export class PanelBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, attempt: 0 };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(`[studio] panel "${this.props.name || '?'}" crashed`, error, info?.componentStack);
  }

  render() {
    if (this.state.error) return <PanelError name={this.props.name} onReload={() => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))} />;
    // a new key on reload mounts the panel afresh
    return <div key={this.state.attempt} className="dk-panel-root">{this.props.children}</div>;
  }
}
