import { useState } from 'react';
import useAppStore from '../store/appStore.js';
import { showToast } from '../store/toastStore.js';
import { useI18n } from '../i18n/useI18n.js';
import CompareView from './CompareView.jsx';

const highlightJson = (text) => {
  try {
    JSON.parse(text);
  } catch {
    return text;
  }

  const parts = [];
  const pattern = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  let last = 0;
  let match = pattern.exec(text);
  while (match) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    if (match[1] && match[2]) {
      parts.push(<span key={parts.length} className="json-key">{match[1]}</span>);
      parts.push(match[2]);
    } else if (match[1]) {
      parts.push(<span key={parts.length} className="json-string">{match[1]}</span>);
    } else if (match[3]) {
      parts.push(<span key={parts.length} className="json-boolean">{match[3]}</span>);
    } else if (match[0] === 'null') {
      parts.push(<span key={parts.length} className="json-null">null</span>);
    } else {
      parts.push(<span key={parts.length} className="json-number">{match[0]}</span>);
    }
    last = match.index + match[0].length;
    match = pattern.exec(text);
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
};

// Панель ответа — статус, время, headers, body
export default function ResponsePanel() {
  const { t } = useI18n();
  const { response, loading, compareBaseline, setCompareBaseline } = useAppStore();
  const [tab, setTab] = useState('body');
  const [viewMode, setViewMode] = useState('pretty');

  if (loading) {
    return <div className="response-panel empty">{t('sendingRequest', 'Sending request...')}</div>;
  }

  if (!response) {
    return (
      <div className="response-panel empty">
        <div className="response-empty-card">
          <h2>{t('responseAppearsHere', 'The response will appear here')}</h2>
          <p>
            {t('responseEmptyBefore', 'Enter an address and press')}
            {' '}
            <kbd>Ctrl</kbd>
            {' + '}
            <kbd>Enter</kbd>
            {t('responseEmptyAfter', ', or start with a ready example.')}
          </p>
          <button
            type="button"
            className="btn-example"
            onClick={() => window.dispatchEvent(new Event('apiflow:try-example'))}
          >
            {t('tryExample', 'Try an example')}
          </button>
        </div>
      </div>
    );
  }

  if (response.error) {
    return <div className="response-panel empty error">{t('requestError', 'Error')}: {response.error}</div>;
  }

  const statusBad = response.status == null || response.status >= 400;

  const bodyText = typeof response.body === 'string'
    ? response.body
    : JSON.stringify(response.body, null, 2);
  const bodyBytes = new TextEncoder().encode(bodyText || '').length;
  const sizeLabel = bodyBytes < 1024 ? `${bodyBytes} B` : `${(bodyBytes / 1024).toFixed(1)} KB`;
  const rawBodyText = typeof response.body === 'string'
    ? response.body
    : JSON.stringify(response.body);

  const rememberResponse = () => {
    setCompareBaseline({
      label: `${response.status ?? 'ERR'} · ${response.durationMs ?? 0} ms`,
      capturedAt: new Date().toISOString(),
      response: {
        status: response.status,
        body: response.body,
        headers: response.headers || {},
        durationMs: response.durationMs,
      },
    });
    showToast(t('responseRemembered', 'Response saved for comparison'), 'success');
  };

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(viewMode === 'pretty' ? bodyText : rawBodyText);
      showToast(t('responseCopied', 'Response copied'), 'success');
    } catch {
      showToast(t('failedCopyResponse', 'Failed to copy response'), 'error');
    }
  };

  return (
    <div className="response-panel">
      {/* Строка статуса */}
      <div className="response-meta">
        <span className={`status-badge ${statusBad ? 'bad' : ''}`}>
          {response.status ?? 'ERR'}
        </span>
        <span className="duration">{response.durationMs} ms</span>
        <span className="response-size">{sizeLabel}</span>
        <div className="response-meta-actions">
          <button className={`btn-icon ${viewMode === 'pretty' ? 'active' : ''}`} onClick={() => setViewMode('pretty')}>{t('pretty', 'Pretty')}</button>
          <button className={`btn-icon ${viewMode === 'raw' ? 'active' : ''}`} onClick={() => setViewMode('raw')}>{t('raw', 'Raw')}</button>
          <button className="btn-icon" onClick={copyBody}>{t('copy', 'Copy')}</button>
          <button className="btn-icon" onClick={rememberResponse}>{t('rememberResponse', 'Keep')}</button>
          <button
            className={`btn-icon ${tab === 'compare' ? 'active' : ''}`}
            onClick={() => setTab('compare')}
          >
            {t('compare', 'Compare')}
          </button>
        </div>
      </div>

      {/* Вкладки */}
      <div className="tabs">
        {['body', 'headers', 'compare'].map((tabKey) => (
          <button
            key={tabKey}
            className={`tab ${tab === tabKey ? 'active' : ''}`}
            onClick={() => setTab(tabKey)}
          >
            {tabKey === 'body' ? t('body', 'Body') : tabKey === 'headers' ? t('headers', 'Headers') : t('compare', 'Compare')}
          </button>
        ))}
      </div>

      <div className="tab-content">
        {tab === 'body' && (
          <pre className="response-body">
            {viewMode === 'pretty' ? highlightJson(bodyText) : rawBodyText}
          </pre>
        )}
        {tab === 'compare' && (
          compareBaseline ? (
            <CompareView
              left={compareBaseline.response}
              right={{
                status: response.status,
                body: response.body,
                headers: response.headers || {},
                durationMs: response.durationMs,
              }}
              leftLabel={`${t('rememberedResponse', 'Saved')} · ${compareBaseline.label}`}
              rightLabel={t('currentResponse', 'Current response')}
            />
          ) : (
            <p className="empty-state">{t('pinResponseHint', 'Keep a response, send the request again, then compare the two results.')}</p>
          )
        )}
        {tab === 'headers' && (
          <table className="headers-table">
            <tbody>
              {Object.entries(response.headers || {}).map(([k, v]) => (
                <tr key={k}>
                  <td className="header-key">{k}</td>
                  <td className="header-val">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
