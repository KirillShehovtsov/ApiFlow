import { downloadJson } from '../lib/downloadJson.js';
import { showToast } from '../store/toastStore.js';
import { useI18n } from '../i18n/useI18n.js';

const statusColor = (status) => {
  if (status === 'passed') return 'var(--green)';
  if (status === 'failed') return 'var(--red)';
  return 'var(--text-muted)';
};

export default function CollectionRunModal({ name, loading, error, report, onClose }) {
  const { t } = useI18n();

  const handleExport = () => {
    if (!report) return;
    downloadJson(`collection-report-${name || report.collectionName || 'collection'}.json`, report);
    showToast(t('reportExported', 'Report exported'), 'success');
  };

  const summary = report?.summary;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal collection-report-modal" onClick={(e) => e.stopPropagation()}>
        <h3>{t('collectionReport', 'Collection report')}: {name || report?.collectionName}</h3>
        <p className="curl-hint">{t('executionOrder', 'Requests run in the order they were created. Saved test scripts run after each response.')}</p>
        {loading && <p>{t('runningCollection', 'Running collection...')}</p>}
        {error && <p className="error">{error}</p>}
        {summary && (
          <>
            <p style={{ color: statusColor(report.status), fontWeight: 700 }}>
              {String(report.status || '').toUpperCase()}
            </p>
            <div className="report-stats">
              <span>{t('requestsExecuted', 'Requests')}: {summary.totalRequests}</span>
              <span>{t('httpErrors', 'HTTP errors')}: {summary.httpErrors}</span>
              <span>{t('transportErrors', 'Network errors')}: {summary.transportErrors}</span>
              <span>{t('scriptsPassed', 'Scripts passed')}: {summary.passedScripts}/{summary.totalScripts}</span>
              <span>{t('assertionsPassed', 'Assertions passed')}: {summary.passedAssertions}/{summary.totalAssertions}</span>
              <span>{summary.totalDurationMs} ms</span>
            </div>
            <ul className="collection-report-list">
              {report.items.map((item) => (
                <li key={item.requestId} className="collection-report-item">
                  <div className="collection-report-item-head">
                    <span className="method-badge">{item.method}</span>
                    <span className="req-name">{item.name}</span>
                    <span className="status-badge">{item.status ?? 'ERR'}</span>
                    <span className="duration">{item.durationMs} ms</span>
                  </div>
                  {item.scripts.length > 0 && (
                    <ul className="ts-results-list">
                      {item.scripts.map((script) => (
                        <li key={script.id} className={`ts-result-item ${script.status === 'passed' ? 'passed' : 'failed'}`}>
                          <span className="ts-result-icon">{script.status === 'passed' ? '✓' : '✗'}</span>
                          <span className="ts-result-name">{script.name}</span>
                          <span className="ts-result-msg">
                            {script.summary?.iterations > 1
                              ? `${script.summary.passedIterations}/${script.summary.completed}`
                              : `${script.results.filter((result) => result.passed).length}/${script.results.length}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="modal-actions">
          <button type="button" onClick={handleExport} disabled={!report}>{t('exportReport', 'Export report')}</button>
          <button type="button" onClick={onClose}>{t('close', 'Close')}</button>
        </div>
      </div>
    </div>
  );
}
