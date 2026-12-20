import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import {
  getScriptsByRequest, createScript, updateScript,
  deleteScript, runScript, getScriptRuns, generateScriptCode,
} from '../api/testscripts.js';
import { getRequestById } from '../api/requests.js';
import useAppStore from '../store/appStore.js';
import { showConfirm } from '../lib/showConfirm.jsx';
import { useI18n } from '../i18n/useI18n.js';
import { downloadJson } from '../lib/downloadJson.js';
import { showToast } from '../store/toastStore.js';
import { getEnvironments } from '../api/environments.js';

const CODE_TEMPLATE = `status = 200
time < 1000
body.id = 1
body.id exists
save body.id as todoId
`;

const SYNTAX_LINES = `status = 200
status != 404
time < 1000
time >= 100
body.id = 1
body.title != "draft"
body.title includes "текст"
body.id exists
save body.id as todoId

# комментарий
// комментарий`;

const PROMPT_EXAMPLE = `статус 200, время меньше 500
id существует
title содержит "todo"
сохрани id как todoId`;

const SYNTAX_JAVASCRIPT = `pm.test("status", () => {
  pm.expect(pm.response.status).to.equal(200);
  pm.expect(pm.response.time).to.be.below(1000);
  pm.environment.set("todoId", pm.response.body.id);
});`;

export default function TestScriptsPage() {
  const { t } = useI18n();
  const { requestId } = useParams();
  const { activeEnvironmentId } = useAppStore();

  const [request, setRequest] = useState(null);
  const [scripts, setScripts] = useState([]);
  const [selected, setSelected] = useState(null);   // id выбранного скрипта
  const [form, setForm] = useState({
    name: '',
    description: '',
    code: CODE_TEMPLATE,
    iterations: 1,
    intervalMs: 0,
    stopOnFailure: true,
  });
  const [runs, setRuns] = useState([]);
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [liveRun, setLiveRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('editor'); // editor | runs
  const [syntaxOpen, setSyntaxOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genNote, setGenNote] = useState('');
  const wsRef = useRef(null);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${protocol}://${window.location.host}/ws/load-tests?token=${encodeURIComponent(token)}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type !== 'test-script:update') return;
        const payload = data.payload || {};
        if (payload.event === 'started') {
          setLiveRun({ runId: payload.runId, status: 'running', results: [], summary: payload.summary || null });
          setActiveTab('runs');
          return;
        }
        if (payload.event === 'progress') {
          setLiveRun({
            runId: payload.runId,
            status: 'running',
            results: payload.results || [],
            summary: payload.summary || null,
          });
          setActiveTab('runs');
          return;
        }
        if (payload.event === 'completed') {
          setLiveRun({
            runId: payload.runId,
            status: payload.status,
            results: payload.results || [],
            summary: payload.summary || null,
          });
        }
      } catch {
        // ignore malformed ws payload
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, []);

  useEffect(() => {
    getEnvironments()
      .then((res) => useAppStore.setState({ environments: res.data.data }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const id = parseInt(requestId);
    Promise.all([
      getRequestById(id),
      getScriptsByRequest(id),
    ]).then(([reqRes, scriptsRes]) => {
      setRequest(reqRes.data.data);
      setScripts(scriptsRes.data.data);
    }).catch(console.error)
      .finally(() => setLoading(false));
  }, [requestId]);

  // Открыть скрипт для редактирования
  const openScript = async (script) => {
    setSelected(script.id);
    setForm({
      name: script.name,
      description: script.description || '',
      code: script.code,
      iterations: script.iterations || 1,
      intervalMs: script.intervalMs || 0,
      stopOnFailure: script.stopOnFailure !== false,
    });
    setGenNote('');
    setLastResult(null);
    // Загружаем историю запусков
    const res = await getScriptRuns(script.id);
    setRuns(res.data.data);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'subscribe:test-script', scriptId: String(script.id) }));
    } else {
      wsRef.current?.addEventListener('open', () => {
        wsRef.current?.send(JSON.stringify({ type: 'subscribe:test-script', scriptId: String(script.id) }));
      }, { once: true });
    }
    setActiveTab('editor');
  };

  // Новый скрипт
  const newScript = () => {
    setSelected('new');
    setForm({
      name: '',
      description: '',
      code: CODE_TEMPLATE,
      iterations: 1,
      intervalMs: 0,
      stopOnFailure: true,
    });
    setGenNote('');
    setRuns([]);
    setLastResult(null);
    setActiveTab('editor');
  };

  // Сохранить
  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      if (selected === 'new') {
        const res = await createScript({ requestId: parseInt(requestId), ...form });
        setScripts((prev) => [...prev, res.data.data]);
        setSelected(res.data.data.id);
      } else {
        const res = await updateScript(selected, form);
        setScripts((prev) => prev.map((s) => s.id === selected ? res.data.data : s));
      }
    } catch (err) {
      showToast(err.response?.data?.message || t('saveFailed', 'Could not save the script'), 'error');
    }
  };

  // Запустить скрипт — сначала выполняем запрос, потом прогоняем скрипт
  const handleRun = async () => {
    if (!request || selected === 'new') return;
    setRunning(true);
    setLastResult(null);
    setLiveRun(null);
    try {
      const saved = await updateScript(selected, {
        name: form.name,
        description: form.description,
        code: form.code,
        iterations: Number(form.iterations) || 1,
        intervalMs: Number(form.intervalMs) || 0,
        stopOnFailure: form.stopOnFailure,
      });
      setScripts((prev) => prev.map((script) => (script.id === selected ? saved.data.data : script)));

      const runRes = await runScript(selected, {
        environmentId: activeEnvironmentId || undefined,
      });
      if (activeEnvironmentId) {
        const environments = await getEnvironments();
        useAppStore.setState({ environments: environments.data.data });
      }
      setLastResult(runRes.data.data);
      setLiveRun((prev) => prev?.runId === runRes.data.data.runId ? { ...prev, status: runRes.data.data.status } : prev);

      // Обновляем историю запусков
      const runsRes = await getScriptRuns(selected);
      setRuns(runsRes.data.data);
      setActiveTab('runs');
    } catch (err) {
      showToast(err.response?.data?.message || t('scriptRunFailed', 'Could not run the script'), 'error');
    } finally {
      setRunning(false);
    }
  };

  // Удалить скрипт
  const handleDelete = async (id) => {
    if (!await showConfirm(t('deleteScriptConfirm', 'The script and its past run results will be removed.'), {
      title: t('deleteTestScript', 'Delete test script'),
      confirmLabel: t('delete', 'Delete'),
    })) return;
    await deleteScript(id);
    setScripts((prev) => prev.filter((s) => s.id !== id));
    if (selected === id) { setSelected(null); setLastResult(null); }
  };

  const handleGenerate = async () => {
    const description = form.description.trim();
    if (!description || generating) return;
    setGenerating(true);
    setGenNote('');
    try {
      const res = await generateScriptCode({
        description,
        method: request?.method,
        url: request?.url,
      });
      const data = res.data.data;
      setForm((current) => ({ ...current, code: data.code || '' }));
      const note = data.source === 'model'
        ? t('generatedScriptByModel', 'Generated by the model')
        : data.fallback
          ? t('generatedScriptFallback', 'The model did not answer, so the code was built from the description')
          : t('generatedScriptLocally', 'No model key is set, so the code was built from the description');
      setGenNote(data.warning && !data.fallback ? `${note}. ${data.warning}` : note);
      setActiveTab('editor');
    } catch (err) {
      showToast(err.response?.data?.message || t('scriptGenerationFailed', 'Could not generate the script'), 'error');
    } finally {
      setGenerating(false);
    }
  };

  const statusColor = (s) => s === 'passed' ? 'var(--green)' : s === 'failed' ? 'var(--red)' : 'var(--text-muted)';

  return (
    <div className="app-layout">
      <Navbar />
      <div className="page-content ts-page">

        {/* Левая панель — список скриптов */}
        <div className="ts-sidebar">
          <div className="ts-sidebar-header">
            <div>
              <div className="ts-request-label">{t('testScriptsFor', 'Test scripts for')}</div>
              <div className="ts-request-name">{request?.name || '...'}</div>
            </div>
            <button className="btn-new-small" onClick={newScript}>+ {t('new', 'New')}</button>
          </div>

          {loading && <p style={{ padding: '8px 12px', color: 'var(--text-muted)' }}>{t('loading', 'Loading...')}</p>}

          <ul className="ts-list">
            {scripts.map((s) => (
              <li
                key={s.id}
                className={`ts-item ${selected === s.id ? 'active' : ''}`}
                onClick={() => openScript(s)}
              >
                <span className="ts-item-name">{s.name}</span>
                <button
                  className="btn-icon danger"
                  onClick={(e) => { e.stopPropagation(); handleDelete(s.id); }}
                >✕</button>
              </li>
            ))}
            {!loading && scripts.length === 0 && (
              <li className="ts-empty">{t('noScriptsYet', 'No scripts yet')}</li>
            )}
          </ul>
        </div>

        {/* Правая панель — редактор + результаты */}
        {selected ? (
          <div className="ts-editor">
            {/* Заголовок */}
            <div className="ts-editor-header">
              <input
                className="ts-name-input"
                placeholder={t('scriptName', 'Script name')}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              <div className="ts-editor-actions">
                <button className="btn-save" onClick={handleSave}>{t('save', 'Save')}</button>
                <button
                  className="btn-save"
                  onClick={() => {
                    downloadJson(`test-report-${form.name || 'script'}.json`, {
                      exportedAt: new Date().toISOString(),
                      request: request
                        ? { id: request.id, name: request.name, method: request.method, url: request.url }
                        : { id: Number(requestId) },
                      script: {
                        id: selected === 'new' ? null : selected,
                        name: form.name,
                        description: form.description,
                        code: form.code,
                        iterations: Number(form.iterations) || 1,
                        intervalMs: Number(form.intervalMs) || 0,
                        stopOnFailure: form.stopOnFailure,
                      },
                      latest: lastResult,
                      runs,
                    });
                    showToast(t('reportExported', 'Report exported'), 'success');
                  }}
                >
                  {t('exportReport', 'Export report')}
                </button>
                <button
                  className="btn-run"
                  onClick={handleRun}
                  disabled={running || selected === 'new'}
                >
                  {running ? t('running', 'Running...') : `▶ ${t('run', 'Run')}`}
                </button>
              </div>
            </div>

            <div className="ts-schedule">
              <label>
                {t('repeatCount', 'Repeats')}
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={form.iterations}
                  onChange={(e) => setForm((current) => ({ ...current, iterations: e.target.value }))}
                />
              </label>
              <label>
                {t('repeatInterval', 'Pause, ms')}
                <input
                  type="number"
                  min="0"
                  max="60000"
                  value={form.intervalMs}
                  onChange={(e) => setForm((current) => ({ ...current, intervalMs: e.target.value }))}
                />
              </label>
              <label className="ts-schedule-check">
                <input
                  type="checkbox"
                  checked={form.stopOnFailure}
                  onChange={(e) => setForm((current) => ({ ...current, stopOnFailure: e.target.checked }))}
                />
                {t('stopOnFailure', 'Stop on first failure')}
              </label>
            </div>

            {/* Вкладки */}
            <div className="tabs">
              {['editor', 'runs'].map((tabKey) => (
                <button
                  key={tabKey}
                  className={`tab ${activeTab === tabKey ? 'active' : ''}`}
                  onClick={() => setActiveTab(tabKey)}
                >
                  {tabKey === 'editor' ? t('script', 'Script') : t('runHistory', 'Run History')}
                </button>
              ))}
              <button
                type="button"
                className={`ts-help-btn ${syntaxOpen ? 'open' : ''}`}
                aria-expanded={syntaxOpen}
                onClick={() => setSyntaxOpen((open) => !open)}
              >
                {t('syntaxHelp', 'Syntax')}
              </button>
            </div>

            {syntaxOpen && (
              <div className="ts-syntax-help" role="region" aria-label={t('syntaxHelp', 'Syntax')}>
                <div className="ts-syntax-help-label">{t('scriptPromptPlaceholder', 'What to check')}</div>
                <pre>{PROMPT_EXAMPLE}</pre>
                <pre>{SYNTAX_LINES}</pre>
                <div className="ts-syntax-help-label">JavaScript</div>
                <pre>{SYNTAX_JAVASCRIPT}</pre>
              </div>
            )}

            {activeTab === 'editor' && (
              <>
                <div className="ts-prompt">
                  <textarea
                    className="ts-prompt-input"
                    rows={2}
                    placeholder={t('scriptPromptPlaceholder', 'What to check')}
                    value={form.description}
                    onChange={(e) => setForm((current) => ({ ...current, description: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="btn-secondary ts-generate-btn"
                    onClick={handleGenerate}
                    disabled={generating || !form.description.trim()}
                  >
                    {generating ? t('generating', 'Generating...') : t('generateScript', 'Generate')}
                  </button>
                </div>
                {genNote && <p className="ts-gen-note">{genNote}</p>}
                <textarea
                  className="ts-code-editor"
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  spellCheck={false}
                />
              </>
            )}

            {/* История запусков */}
            {activeTab === 'runs' && (
              <div className="ts-runs">
                {/* Последний результат — показываем сразу после запуска */}
                {lastResult && (
                  <div className="ts-run-result">
                    <div className="ts-run-header">
                      <span style={{ color: statusColor(lastResult.status), fontWeight: 700 }}>
                        {lastResult.status.toUpperCase()}
                      </span>
                      <span className="ts-run-meta">
                        <RunSummary summary={lastResult.summary} results={lastResult.results} />
                      </span>
                    </div>
                    <ResultList results={lastResult.results} />
                  </div>
                )}

                {liveRun && liveRun.runId !== lastResult?.runId && (
                  <div className="ts-run-result">
                    <div className="ts-run-header">
                      <span style={{ color: statusColor(liveRun.status), fontWeight: 700 }}>
                        {liveRun.status.toUpperCase()}
                      </span>
                      <span className="ts-run-meta">
                        <RunSummary summary={liveRun.summary} results={liveRun.results} />
                      </span>
                    </div>
                    <ResultList results={liveRun.results} />
                  </div>
                )}

                {/* История предыдущих запусков */}
                {runs.length > 0 && (
                  <div className="ts-runs-history">
                    <h4>{t('previousRuns', 'Previous runs')}</h4>
                    {runs.map((run) => (
                      <div key={run.id} className="ts-run-card">
                        <div className="ts-run-card-header">
                          <span style={{ color: statusColor(run.status), fontWeight: 600 }}>
                            {run.status.toUpperCase()}
                          </span>
                          <span className="ts-run-meta">
                            <RunSummary summary={run.summary} results={run.results} />
                          </span>
                          <span className="ts-run-date">
                            {new Date(run.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <ResultList results={run.results} />
                      </div>
                    ))}
                  </div>
                )}

                {!lastResult && runs.length === 0 && (
                  <p className="empty-state">{t('noRunsYet', 'No runs yet. Click ▶ Run to execute the script.')}</p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="ts-editor empty-state">
            {t('selectOrCreateScript', 'Select a script or create a new one')}
          </div>
        )}
      </div>
    </div>
  );
}

function RunSummary({ summary, results }) {
  const { t } = useI18n();
  const passed = (results || []).filter((result) => result.passed).length;
  const total = (results || []).length;
  if (!summary || summary.iterations <= 1) {
    return <>{passed} / {total} {t('passedShort', 'passed')}</>;
  }
  return (
    <>
      {summary.passedIterations}/{summary.completed} {t('ofRepeats', 'of')} {summary.iterations}
      {summary.stoppedEarly ? ` · ${t('stoppedAt', 'stopped at')} ${summary.failedIteration}` : ''}
      {` · ${summary.minMs}/${summary.avgMs}/${summary.maxMs} ${t('ms', 'ms')}`}
      {summary.savedVariables?.length ? ` · ${summary.savedVariables.join(', ')}` : ''}
    </>
  );
}

function ResultList({ results }) {
  const rows = results || [];
  const showIteration = rows.some((result) => (result.iteration || 1) > 1);
  return (
    <ul className="ts-results-list">
      {rows.map((result, index) => (
        <li key={`${result.iteration || 1}-${index}`} className={`ts-result-item ${result.passed ? 'passed' : 'failed'}`}>
          <span className="ts-result-icon">{result.passed ? '✓' : '✗'}</span>
          <span className="ts-result-name">
            {showIteration ? `#${result.iteration || 1} ` : ''}
            {result.assertion}
          </span>
          {!result.passed && <span className="ts-result-msg">{result.message}</span>}
        </li>
      ))}
    </ul>
  );
}
