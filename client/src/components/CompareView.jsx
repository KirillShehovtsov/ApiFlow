import { useMemo } from 'react';
import { diffResponses } from '../lib/responseDiff.js';
import { useI18n } from '../i18n/useI18n.js';

const formatValue = (value) => {
  if (value == null) return '—';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
};

export default function CompareView({ left, right, leftLabel, rightLabel }) {
  const { t } = useI18n();
  const diff = useMemo(() => diffResponses(left || {}, right || {}), [left, right]);
  const visible = diff.changes.slice(0, 120);

  return (
    <div className="compare-view">
      <div className="compare-summary">
        <span>{leftLabel}</span>
        <span className="compare-arrow">→</span>
        <span>{rightLabel}</span>
      </div>
      <p className={diff.identical ? 'compare-ok' : 'compare-changed'}>
        {diff.identical
          ? t('noChanges', 'Responses are identical')
          : t('changesFound', 'Changes found') + `: ${diff.changes.length}`}
        {diff.durationDeltaMs ? ` · Δ ${diff.durationDeltaMs} ms` : ''}
      </p>
      {!diff.identical && (
        <ul className="compare-list">
          {visible.map((change, index) => (
            <li key={`${change.path}-${index}`} className={`compare-row compare-row--${change.kind}`}>
              <span className="compare-path">{change.path}</span>
              <span className="compare-kind">{t(change.kind, change.kind)}</span>
              <span className="compare-value">{formatValue(change.left)}</span>
              <span className="compare-value">{formatValue(change.right)}</span>
            </li>
          ))}
        </ul>
      )}
      {diff.changes.length > visible.length && (
        <p className="curl-hint">+{diff.changes.length - visible.length}</p>
      )}
    </div>
  );
}
