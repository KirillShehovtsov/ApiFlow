import { useRef, useState, useEffect } from 'react';
import Navbar from '../components/Navbar.jsx';
import KVEditor from '../components/KVEditor.jsx';
import useAppStore from '../store/appStore.js';
import { startLoadTest, getLoadTestStatus, getLoadTestReport, getLoadTestHistory } from '../api/loadtests.js';
import { getCollections } from '../api/collections.js';
import { getRequestById } from '../api/requests.js';
import { showToast } from '../store/toastStore.js';
import { useI18n } from '../i18n/useI18n.js';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const STORAGE_KEY = 'apiflow-load-request';

const emptyRequest = () => ({
  method: 'GET',
  url: '',
  headers: {},
  queryParams: {},
  body: '',
});

const asObject = (value) => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const requestFrom = (source) => ({
  method: source?.method || 'GET',
  url: source?.url || '',
  headers: asObject(source?.headers),
  queryParams: asObject(source?.queryParams),
  body: typeof source?.body === 'string' ? source.body : '',
});

const readStoredRequest = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? requestFrom(parsed) : null;
  } catch {
    return null;
  }
};

const cleanMap = (value) => Object.fromEntries(
  Object.entries(value || {}).filter(([key]) => key && !key.startsWith('__new_') && key.trim())
);

const filledCount = (value) => Object.entries(value || {}).filter(([key, item]) => (
  key && !key.startsWith('__new_') && key.trim() && String(item ?? '').trim()
)).length;

export default function LoadTestingPage() {
  const { t } = useI18n();
  const { activeRequest, activeEnvironmentId } = useAppStore();
  const [request, setRequest] = useState(() => {
    const stored = readStoredRequest();
    if (stored?.url) return stored;
    const fromEditor = requestFrom(useAppStore.getState().activeRequest);
    return fromEditor.url ? fromEditor : (stored || emptyRequest());
  });
  const [savedRequests, setSavedRequests] = useState([]);
  const [requestTab, setRequestTab] = useState('params');
  const [form, setForm] = useState({
    totalRequests: 200,
    concurrency: 20,
    timeoutMs: 10000,
    durationMs: 0,
    intervalMs: 0,
  });
  const [jobId, setJobId] = useState(null);
  const [stats, setStats] = useState(null);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [history, setHistory] = useState([]);
  const [liveNote, setLiveNote] = useState(null);
  const [reportNote, setReportNote] = useState(null);
  const wsRef = useRef(null);

  const canRun = Boolean(request.url.trim() && request.method);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(request));
  }, [request]);

  // Загружаем историю и сохранённые запросы при монтировании
  useEffect(() => {
    loadHistory();
    getCollections()
      .then((res) => {
        const rows = (res.data.data || []).flatMap((collection) => (
          (collection.requests || []).map((item) => ({
            id: item.id,
            name: item.name,
            method: item.method,
            collection: collection.name,
          }))
        ));
        setSavedRequests(rows);
      })
      .catch(() => {});
  }, []);

  const patchRequest = (patch) => setRequest((current) => ({ ...current, ...patch }));

  const takeFromEditor = () => {
    const next = requestFrom(activeRequest);
    if (!next.url) {
      showToast(t('selectRequestFirst', 'Enter a request URL'), 'error');
      return;
    }
    setRequest(next);
  };

  const pickSaved = async (id) => {
    if (!id) return;
    try {
      const res = await getRequestById(id);
      setRequest(requestFrom(res.data.data));
    } catch (error) {
      showToast(error.response?.data?.message || t('failedStartLoadTest', 'Failed to start load test'), 'error');
    }
  };

  const loadHistory = async () => {
    try {
      const res = await getLoadTestHistory(10);
      setHistory(res.data.data || []);
    } catch (error) {
      console.error('Failed to load history:', error);
    }
  };

  const connectWs = (nextJobId) => {
    wsRef.current?.close();
    const token = localStorage.getItem('token');
    if (!token) return;

    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${protocol}://${window.location.host}/ws/load-tests?token=${encodeURIComponent(token)}`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'subscribe', jobId: String(nextJobId) }));
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'load-test:update' && String(data.jobId) === String(nextJobId)) {
          setStats(data.payload);
          if (data.payload.state === 'completed' || data.payload.state === 'failed') {
            setRunning(false);
            // Загружаем полный отчёт после завершения
            loadReport(nextJobId);
            loadHistory();
          }
        }
      } catch {
        // ignore malformed ws payload
      }
    };
    ws.onerror = () => {
      // fallback polling is enough, no noisy errors
    };
  };

  const loadReport = async (jobId) => {
    try {
      const res = await getLoadTestReport(jobId);
      setReport(res.data.data);
    } catch (error) {
      console.error('Failed to load report:', error);
    }
  };

  const handleRun = async () => {
    if (!canRun) {
      showToast(t('selectRequestFirst', 'Select or open a request first'), 'error');
      return;
    }

    setRunning(true);
    setReport(null);
    setShowReport(false);
    setStats({
      state: 'queued',
      progress: 0,
      completed: 0,
      totalRequests: Number(form.totalRequests),
      success: 0,
      failed: 0,
      avg: 0,
      p95: 0,
      rps: 0,
    });

    try {
      const payload = {
        request: {
          method: request.method,
          url: request.url.trim(),
          headers: cleanMap(request.headers),
          queryParams: cleanMap(request.queryParams),
          body: request.body || undefined,
        },
        environmentId: activeEnvironmentId || null,
        options: {
          totalRequests: Number(form.totalRequests),
          concurrency: Number(form.concurrency),
          timeoutMs: Number(form.timeoutMs),
          durationMs: Number(form.durationMs),
          intervalMs: Number(form.intervalMs),
        },
      };
      const res = await startLoadTest(payload);
      const nextJobId = res.data.data.jobId;
      setJobId(nextJobId);
      connectWs(nextJobId);

      // Быстрый fallback на случай потери ws
      const poll = async () => {
        const statusRes = await getLoadTestStatus(nextJobId);
        const next = statusRes.data.data;
        setStats(next);
        if (next.state === 'completed' || next.state === 'failed') {
          setRunning(false);
          loadReport(nextJobId);
          loadHistory();
          return;
        }
        setTimeout(poll, 2000);
      };
      setTimeout(poll, 2200);
    } catch (err) {
      setRunning(false);
      showToast(err.response?.data?.message || t('failedStartLoadTest', 'Failed to start load test'), 'error');
    }
  };

  const handleViewReport = () => {
    setShowReport(!showReport);
  };

  const handleExportReport = () => {
    if (!report) return;
    
    const dataStr = JSON.stringify(report, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `load-test-report-${report.jobId}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    showToast(t('reportExported', 'Report exported successfully'), 'success');
  };

  const liveMetrics = [
    { id: 'avg', label: t('avg', 'Avg'), value: `${stats?.avg ?? 0} ms`, note: t('metricAvgNote', 'Average response time. All durations are added up and divided by the number of finished requests.') },
    { id: 'p95', label: t('p95', 'P95'), value: `${stats?.p95 ?? 0} ms`, note: t('metricP95Note', '95th percentile. 95% of requests finished no slower than this, and 5% were slower.') },
    { id: 'rps', label: 'RPS', value: String(stats?.rps ?? 0), note: t('metricRpsNote', 'Requests per second. Finished requests divided by the time the whole run took.') },
    { id: 'success', label: t('success', 'Success'), value: String(stats?.success ?? 0), note: t('metricSuccessNote', 'Responses with status 2xx. The server answered and accepted the call.') },
    { id: 'failed', label: t('failed', 'Failed'), value: String(stats?.failed ?? 0), note: t('metricFailedNote', 'Everything else: 4xx, 5xx, timeout, or a connection error.') },
  ];
  const openLive = liveMetrics.find((metric) => metric.id === liveNote);

  const summaryMetrics = report ? [
    { id: 'total', label: t('totalRequests', 'Total Requests'), value: report.summary.totalRequests, note: t('metricTotalNote', 'How many requests were planned. If a duration limit stops the run early, this number can be higher than the number actually sent.') },
    { id: 'successful', label: t('successful', 'Successful'), value: report.summary.successful, valueClass: 'report-success', note: t('metricSuccessNote', 'Responses with status 2xx. The server answered and accepted the call.') },
    { id: 'failed', label: t('failed', 'Failed'), value: report.summary.failed, valueClass: 'report-failed', note: t('metricFailedNote', 'Everything else: 4xx, 5xx, timeout, or a connection error.') },
    { id: 'rate', label: t('successRate', 'Success Rate'), value: `${report.summary.successRate}%`, note: t('metricSuccessRateNote', 'Share of 2xx responses among the planned requests, not only among the ones that were actually sent.') },
    { id: 'duration', label: t('totalDuration', 'Total Duration'), value: `${report.summary.totalDurationSec}s`, note: t('metricDurationNote', 'Wall-clock time from the first request to the end of the run, including pauses between batches.') },
  ] : [];
  const performanceMetrics = report ? [
    { id: 'avg', label: t('avgResponseTime', 'Average Response Time'), value: `${report.performance.avgResponseTime} ms`, note: t('metricAvgNote', 'Average response time. All durations are added up and divided by the number of finished requests.') },
    { id: 'min', label: t('minResponseTime', 'Min Response Time'), value: `${report.performance.minResponseTime} ms`, note: t('metricMinNote', 'The fastest single response in this run.') },
    { id: 'max', label: t('maxResponseTime', 'Max Response Time'), value: `${report.performance.maxResponseTime} ms`, note: t('metricMaxNote', 'The slowest single response in this run.') },
    { id: 'median', label: t('medianResponseTime', 'Median Response Time'), value: `${report.performance.medianResponseTime} ms`, note: t('metricMedianNote', 'The middle response after sorting by time. Half of the requests were faster, half were slower.') },
    { id: 'p95', label: t('p95ResponseTime', 'P95 Response Time'), value: `${report.performance.p95ResponseTime} ms`, note: t('metricP95Note', '95th percentile. 95% of requests finished no slower than this, and 5% were slower.') },
    { id: 'p99', label: t('p99ResponseTime', 'P99 Response Time'), value: `${report.performance.p99ResponseTime} ms`, note: t('metricP99Note', '99th percentile. Only about 1% of requests were slower than this.') },
    { id: 'std', label: t('stdDeviation', 'Std Deviation'), value: `${report.performance.stdDev} ms`, note: t('metricStdNote', 'How far response times scatter around the average. A small number means the responses were similarly fast.') },
    { id: 'rps', label: t('requestsPerSecond', 'Requests/Second'), value: report.performance.requestsPerSecond, note: t('metricRpsNote', 'Requests per second. Finished requests divided by the time the whole run took.') },
  ] : [];
  const openSummary = summaryMetrics.find((metric) => metric.id === reportNote);
  const openPerformance = performanceMetrics.find((metric) => metric.id === reportNote);

  return (
    <div className="app-layout">
      <Navbar />
      <div className="page-content load-page">
        <div className="load-header">
          <h1>{t('loadTesting', 'Load Testing')}</h1>
          <p>{t('loadTestingDescription', 'Run concurrent requests and track avg, p95 and RPS in real time.')}</p>
        </div>

        <div className="load-card">
          <div className="load-request-tools">
            <select
              aria-label={t('savedRequest', 'Saved request')}
              defaultValue=""
              onChange={(e) => {
                pickSaved(e.target.value);
                e.target.value = '';
              }}
            >
              <option value="">{t('chooseSavedRequest', 'Choose a request')}</option>
              {savedRequests.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.method} {item.name} · {item.collection}
                </option>
              ))}
            </select>
            <button type="button" className="btn-quiet" onClick={takeFromEditor}>
              {t('takeFromEditor', 'From editor')}
            </button>
          </div>

          <div className="request-capsule load-request-capsule">
            <div className="method-select-wrap">
              <select
                className={`method-select method-${request.method}`}
                aria-label="HTTP method"
                value={request.method}
                onChange={(e) => patchRequest({ method: e.target.value })}
              >
                {METHODS.map((method) => <option key={method}>{method}</option>)}
              </select>
            </div>
            <div className="url-field">
              <input
                className="url-input"
                aria-label="Request URL"
                placeholder={t('requestUrlPlaceholder', 'https://api.example.com/users или {{baseUrl}}/users')}
                value={request.url}
                onChange={(e) => patchRequest({ url: e.target.value })}
              />
            </div>
          </div>

          <div className="tabs">
            {['params', 'headers', 'body'].map((tabKey) => {
              const count = tabKey === 'params'
                ? filledCount(request.queryParams)
                : tabKey === 'headers'
                  ? filledCount(request.headers)
                  : (request.body?.trim() ? 1 : 0);
              return (
                <button
                  key={tabKey}
                  type="button"
                  className={`tab ${requestTab === tabKey ? 'active' : ''}`}
                  onClick={() => setRequestTab(tabKey)}
                >
                  {tabKey === 'params' ? t('params', 'Params')
                    : tabKey === 'headers' ? t('headers', 'Headers')
                    : t('body', 'Body')}
                  {count > 0 && <span className="tab-count">{count}</span>}
                </button>
              );
            })}
          </div>
          <div className="load-request-fields">
            {requestTab === 'params' && (
              <KVEditor
                value={request.queryParams}
                onChange={(queryParams) => patchRequest({ queryParams })}
                addLabel={t('addParam', 'Add parameter')}
              />
            )}
            {requestTab === 'headers' && (
              <KVEditor value={request.headers} onChange={(headers) => patchRequest({ headers })} />
            )}
            {requestTab === 'body' && (
              <div className="body-panel">
                {request.method === 'GET' && (
                  <p className="body-hint">{t('getBodyHint', 'GET does not send a body. Choose POST or PUT to add JSON.')}</p>
                )}
                <textarea
                  className="body-editor"
                  placeholder='{"key": "value"}'
                  value={request.body}
                  onChange={(e) => patchRequest({ body: e.target.value })}
                />
              </div>
            )}
          </div>

          <div className="load-form-grid">
            <label>
              {t('totalRequests', 'Total requests')}
              <input
                type="number"
                min="1"
                max="5000"
                value={form.totalRequests}
                onChange={(e) => setForm((s) => ({ ...s, totalRequests: e.target.value }))}
              />
            </label>
            <label>
              {t('concurrency', 'Concurrency')}
              <input
                type="number"
                min="1"
                max="200"
                value={form.concurrency}
                onChange={(e) => setForm((s) => ({ ...s, concurrency: e.target.value }))}
              />
            </label>
            <label>
              {t('timeoutMs', 'Timeout (ms)')}
              <input
                type="number"
                min="100"
                max="60000"
                value={form.timeoutMs}
                onChange={(e) => setForm((s) => ({ ...s, timeoutMs: e.target.value }))}
              />
            </label>
            <label>
              {t('durationMs', 'Duration (ms)')}
              <input
                type="number"
                min="0"
                max="3600000"
                value={form.durationMs}
                onChange={(e) => setForm((s) => ({ ...s, durationMs: e.target.value }))}
              />
            </label>
            <label>
              {t('intervalBetweenBatchesMs', 'Interval between batches (ms)')}
              <input
                type="number"
                min="0"
                max="60000"
                value={form.intervalMs}
                onChange={(e) => setForm((s) => ({ ...s, intervalMs: e.target.value }))}
              />
            </label>
          </div>

          <div className="load-actions">
            <button className="btn-primary" onClick={handleRun} disabled={running || !canRun}>
              {running ? t('running', 'Running...') : t('startLoadTest', 'Start load test')}
            </button>
            {jobId && <span className="load-job-id">{t('job', 'Job')}: {jobId}</span>}
          </div>
        </div>

        {stats && (
          <div className="load-metrics">
            <div className="load-progress">
              <div className="load-progress-bar" style={{ width: `${Math.min(100, stats.progress || 0)}%` }} />
            </div>
            <div className="load-progress-text">
              {stats.state || t('queued', 'queued')} • {stats.completed || 0}/{stats.totalRequests || 0}
            </div>

            <div className="load-metric-grid">
              {liveMetrics.map((metric) => (
                <Metric
                  key={metric.id}
                  label={metric.label}
                  value={metric.value}
                  open={liveNote === metric.id}
                  onToggle={() => setLiveNote((current) => (current === metric.id ? null : metric.id))}
                />
              ))}
            </div>
            {openLive && <MetricNote title={openLive.label} text={openLive.note} />}

            {/* Кнопки для просмотра отчёта */}
            {stats.state === 'completed' && report && (
              <div className="load-report-actions">
                <button className="btn-secondary" onClick={handleViewReport}>
                  {showReport ? t('hideReport', 'Hide Report') : t('viewFullReport', 'View Full Report')}
                </button>
                <button className="btn-secondary" onClick={handleExportReport}>
                  {t('exportReportJson', 'Export Report (JSON)')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Полный отчёт */}
        {showReport && report && (
          <div className="load-report">
            <h2>{t('loadTestReport', 'Load Test Report')}</h2>
            
            <div className="report-section">
              <h3>{t('summary', 'Summary')}</h3>
              <div className="report-grid">
                {summaryMetrics.map((metric) => (
                  <ReportMetric
                    key={metric.id}
                    label={metric.label}
                    value={metric.value}
                    valueClass={metric.valueClass}
                    open={reportNote === metric.id}
                    onToggle={() => setReportNote((current) => (current === metric.id ? null : metric.id))}
                  />
                ))}
              </div>
              {openSummary && <MetricNote title={openSummary.label} text={openSummary.note} />}
            </div>

            <div className="report-section">
              <h3>{t('performanceMetrics', 'Performance Metrics')}</h3>
              <div className="report-grid">
                {performanceMetrics.map((metric) => (
                  <ReportMetric
                    key={metric.id}
                    label={metric.label}
                    value={metric.value}
                    open={reportNote === metric.id}
                    onToggle={() => setReportNote((current) => (current === metric.id ? null : metric.id))}
                  />
                ))}
              </div>
              {openPerformance && <MetricNote title={openPerformance.label} text={openPerformance.note} />}
            </div>

            <div className="report-section">
              <h3>{t('statusCodesDistribution', 'Status Codes Distribution')}</h3>
              <div className="report-grid">
                {Object.entries(report.statusCodes || {}).map(([code, count]) => (
                  <div key={code} className="report-item">
                    <span className="report-label">{t('status', 'Status')} {code}:</span>
                    <span className="report-value">{count}</span>
                  </div>
                ))}
              </div>
            </div>

            {report.errors && report.errors.length > 0 && (
              <div className="report-section">
                <h3>{t('errors', 'Errors')} ({report.errorsCount || report.errors.length})</h3>
                <div className="report-errors">
                  {report.errors.slice(0, 10).map((error, index) => (
                    <div key={index} className="report-error-item">
                      <span className="error-request">{t('request', 'Request')} #{error.request}:</span>
                      <span className="error-message">{error.error}</span>
                      <span className="error-duration">({error.durationMs}ms)</span>
                    </div>
                  ))}
                  {report.errors.length > 10 && (
                    <div className="report-more-errors">
                      ... {t('andMoreErrors', 'and')} {report.errors.length - 10} {t('moreErrors', 'more errors')}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="report-section">
              <h3>{t('requestDetails', 'Request Details')}</h3>
              <div className="report-request-details">
                <div className="report-item">
                  <span className="report-label">{t('method', 'Method')}:</span>
                  <span className="report-value">{report.request.method}</span>
                </div>
                <div className="report-item">
                  <span className="report-label">URL:</span>
                  <span className="report-value report-url">{report.request.url}</span>
                </div>
              </div>
            </div>

            <div className="report-timestamp">
              <span>{t('testCompletedAt', 'Test completed at')}: {new Date(report.timestamp).toLocaleString()}</span>
            </div>
          </div>
        )}

        {/* История нагрузочных тестов */}
        {history.length > 0 && !running && (
          <div className="load-history">
            <h2>{t('recentLoadTests', 'Recent Load Tests')}</h2>
            <div className="history-list">
              {history.map((item, index) => (
                <div key={item.jobId || index} className="history-item" onClick={() => {
                  setJobId(item.jobId);
                  loadReport(item.jobId);
                  setShowReport(true);
                }}>
                  <div className="history-job-id">{t('job', 'Job')} #{item.jobId}</div>
                  <div className="history-date">{new Date(item.timestamp).toLocaleString()}</div>
                  <div className="history-stats">
                    <span className="history-success">{item.summary.successful} {t('success', 'success')}</span>
                    <span className="history-failed">{item.summary.failed} {t('failed', 'failed')}</span>
                  </div>
                  <div className="history-rps">{item.performance.requestsPerSecond} RPS</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value, open, onToggle }) {
  return (
    <button type="button" className={`load-metric-card ${open ? 'open' : ''}`} onClick={onToggle} aria-expanded={open}>
      <div className="load-metric-label">{label}</div>
      <div className="load-metric-value">{value}</div>
    </button>
  );
}

function ReportMetric({ label, value, valueClass, open, onToggle }) {
  return (
    <button type="button" className={`report-item report-item-button ${open ? 'open' : ''}`} onClick={onToggle} aria-expanded={open}>
      <span className="report-label">{label}</span>
      <span className={`report-value ${valueClass || ''}`}>{value}</span>
    </button>
  );
}

function MetricNote({ title, text }) {
  return (
    <p className="load-metric-note" role="note">
      <strong>{`${title}.`}</strong> {text}
    </p>
  );
}
