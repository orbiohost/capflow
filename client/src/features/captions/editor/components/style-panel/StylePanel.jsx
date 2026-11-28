import { useState } from 'react';
import { ALL_PRESETS } from '@capflow/shared';
import { GroupingTab } from './GroupingTab';
import { PresetsTab } from './PresetsTab';
import { StyleTab } from './StyleTab';

const TABS = [
  { id: 'presets', label: `Templates · ${ALL_PRESETS.length}` },
  { id: 'style', label: 'Style' },
  { id: 'grouping', label: 'Grouping' },
];

/**
 * Templates, style and grouping. On desktop it is split in two: the templates library on the
 * left and the inspector (style + grouping) on the right, chosen with `tabs`.
 */
export function StylePanel({ className = '', tabs = ['presets', 'style', 'grouping'], title }) {
  const shown = TABS.filter((t) => tabs.includes(t.id));
  const [activeTab, setActiveTab] = useState(shown[0].id);

  return (
    <div className={`glass-panel flex flex-col h-full min-h-0 overflow-hidden ${className}`}>
      {title && <div className="nle-panel-header">{title}</div>}

      {shown.length > 1 && (
        <div className="shrink-0 p-2 border-b border-white/[0.06]">
          <div role="tablist" className="flex gap-0.5 p-0.5 rounded-lg bg-white/[0.05]">
            {shown.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 h-7 rounded-md text-[12px] font-medium transition-colors ${
                  activeTab === tab.id ? 'bg-white/[0.12] text-white shadow-sm' : 'text-white/50 hover:text-white/85'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 sm:px-4 custom-scrollbar overscroll-contain">
        {activeTab === 'presets' && <PresetsTab />}
        {activeTab === 'style' && <StyleTab />}
        {activeTab === 'grouping' && <GroupingTab />}
      </div>
    </div>
  );
}
