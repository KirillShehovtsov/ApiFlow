import { useEffect, useState } from 'react';
import useAppStore from '../store/appStore.js';
import { executeRequest } from '../api/proxy.js';
import { createRequest, updateRequest } from '../api/requests.js';
import { getCollections } from '../api/collections.js';
import CurlImportModal from './CurlImportModal.jsx';
import BodyGenerateModal from './BodyGenerateModal.jsx';
import KVEditor from './KVEditor.jsx';
import { showToast } from '../store/toastStore.js';
import { useI18n } from '../i18n/useI18n.js';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

const VAR_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g;

const resolveTemplate = (value, variables) => {
  if (typeof value !== 'string') return value;
  return value.replace(VAR_PATTERN, (_, variableName) => {
    const key = String(variableName || '').trim();
    if (!key) return _;
    return Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : _;
  });
};

const resolveObjectTemplates = (obj, variables) => Object.fromEntries(
  Object.entries(obj || {}).map(([key, val]) => [resolveTemplate(key, variables), resolveTemplate(val, variables)])
);

const buildCodeSnippets = ({ method, url, headers, body }) => {
  const normalizedMethod = (method || 'GET').toUpperCase();
  const bodyValue = typeof body === 'string' ? body : JSON.stringify(body ?? {}, null, 2);
  const hasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(normalizedMethod) && bodyValue?.trim();
  const headerEntries = Object.entries(headers || {});
  const jsHeaders = headerEntries.length
    ? `headers: ${JSON.stringify(headers, null, 2)},\n`
    : '';
  const fetchBody = hasBody ? `body: JSON.stringify(${bodyValue}),\n` : '';
  const axiosBody = hasBody ? `,\n  ${bodyValue}` : '';
  const curlHeaders = headerEntries.map(([k, v]) => `  -H "${k}: ${String(v).replace(/"/g, '\\"')}"`).join(' \\\n');
  const curlBody = hasBody ? ` \\\n  -d '${bodyValue.replace(/'/g, "\\'")}'` : '';

  return {
    curl: `curl -X ${normalizedMethod} "${url}"${curlHeaders ? ` \\\n${curlHeaders}` : ''}${curlBody}`,
    fetch: `const response = await fetch(${JSON.stringify(url)}, {
  method: ${JSON.stringify(normalizedMethod)},
  ${jsHeaders}${fetchBody}});

const data = await response.json();
console.log(data);`,
    axios: `import axios from 'axios';

const response = await axios.${normalizedMethod.toLowerCase()}(
  ${JSON.stringify(url)}${axiosBody ? axiosBody : ''}
  ${headerEntries.length ? `,\n  { headers: ${JSON.stringify(headers, null, 2)} }` : ''}
);

console.log(response.data);`,
  };
};

// Редактор запроса — URL-строка, метод, вкладки params/headers/body
export default function RequestEditor() {
  const { t } = useI18n();
  const {
    activeRequest,
    updateActiveRequest,
    setActiveRequest,
    setResponse,
    setLoading,
    loading,
    collections,
    setCollections,
    activeEnvironmentId,
    environments,
    addCollectionRequest,
    updateCollectionRequest,
  } = useAppStore();

  const [tab, setTab] = useState('params');
  const [saveModal, setSaveModal] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveColId, setSaveColId] = useState('');
  const [curlModal, setCurlModal] = useState(false);
  const [genModal, setGenModal] = useState(false);
  const [snippetModal, setSnippetModal] = useState(false);
  const [snippetTab, setSnippetTab] = useState('curl');
  const [methodMenuOpen, setMethodMenuOpen] = useState(false);

  // Загрузить распарсенный curl в редактор
  const handleCurlImport = (parsed) => {
    updateActiveRequest({
      method: parsed.method,
      url: parsed.url,
      headers: parsed.headers,
      queryParams: parsed.queryParams,
      body: parsed.body,
      name: t('importedFromCurl', 'Imported from cURL'),
      localVariables: {},
    });
  };

  const cleanObj = (obj) => Object.fromEntries(
    Object.entries(obj || {}).filter(([k]) => k && !k.startsWith('__new_') && k.trim() !== '')
  );

  const getResolvedRequestData = (request = activeRequest) => {
    const activeEnvironment = environments.find((env) => env.id === activeEnvironmentId);
    const envVars = Object.fromEntries((activeEnvironment?.variables || [])
      .filter((item) => item?.key)
      .map((item) => [String(item.key).trim(), item.value ?? '']));
    const localVars = cleanObj(request.localVariables);
    const mergedVars = { ...envVars, ...localVars };

    return {
      method: request.method,
      url: resolveTemplate(request.url, mergedVars),
      headers: resolveObjectTemplates(cleanObj(request.headers), mergedVars),
      queryParams: resolveObjectTemplates(cleanObj(request.queryParams), mergedVars),
      body: resolveTemplate(request.body || '', mergedVars) || undefined,
    };
  };

  // Отправить запрос
  const handleSend = async (override) => {
    const source = override?.url ? { ...activeRequest, ...override } : activeRequest;
    if (!source.url) return;
    setLoading(true);
    setResponse(null);
    try {
      const resolved = getResolvedRequestData(source);
      const res = await executeRequest(resolved);
      setResponse(res.data.data);
    } catch (e) {
      setResponse({ error: e.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        handleSend();
      }
    };
    const onExample = () => {
      const demo = { method: 'GET', url: 'https://jsonplaceholder.typicode.com/todos/1' };
      updateActiveRequest(demo);
      handleSend(demo);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('apiflow:try-example', onExample);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('apiflow:try-example', onExample);
    };
  });

  const filledCount = (value) => Object.entries(value || {}).filter(([key, item]) => (
    key && !key.startsWith('__new_') && key.trim() && String(item ?? '').trim()
  )).length;

  const tabCount = (tabKey) => {
    if (tabKey === 'params') return filledCount(activeRequest.queryParams);
    if (tabKey === 'headers') return filledCount(activeRequest.headers);
    if (tabKey === 'variables') return filledCount(activeRequest.localVariables);
    if (tabKey === 'body') return activeRequest.body?.trim() ? 1 : 0;
    return 0;
  };

  // Сохранить запрос в коллекцию
  const handleSave = async (e, forceCreate = false) => {
    e.preventDefault();
    if (!saveName || !saveColId) return;
    const collectionId = parseInt(saveColId, 10);
    const payload = {
      name: saveName,
      method: activeRequest.method,
      url: activeRequest.url,
      headers: activeRequest.headers,
      queryParams: activeRequest.queryParams,
      body: activeRequest.body,
    };
    try {
      if (activeRequest.id && !forceCreate) {
        await updateRequest(activeRequest.id, payload);
        const colId = activeRequest.collectionId;
        if (colId) {
          updateCollectionRequest(colId, activeRequest.id, {
            name: saveName,
            method: activeRequest.method,
            url: activeRequest.url,
            headers: JSON.stringify(activeRequest.headers || {}),
            queryParams: JSON.stringify(activeRequest.queryParams || {}),
            body: activeRequest.body || '',
          });
        }
        setActiveRequest({ ...activeRequest, name: saveName });
      } else {
        const res = await createRequest({ ...payload, collectionId });
        const saved = res.data.data;
        addCollectionRequest(collectionId, saved);
        setActiveRequest({
          ...activeRequest,
          id: saved.id,
          name: saveName,
          collectionId: saved.collectionId,
        });
      }
      setSaveModal(false);
      showToast(forceCreate ? t('requestSavedAsNew', 'Request saved as new') : t('requestSaved', 'Request saved'), 'success');
    } catch (e) {
      console.error(e);
      showToast(t('failedSaveRequest', 'Failed to save request'), 'error');
    }
  };

  const handleCopySnippet = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('codeCopied', 'Code copied to clipboard'), 'success');
    } catch {
      showToast(t('failedCopyCode', 'Failed to copy code'), 'error');
    }
  };

  const snippets = buildCodeSnippets(getResolvedRequestData());

  const openSaveModal = async () => {
    setSaveName(activeRequest.name || '');
    setSaveColId(collections[0]?.id || '');
    if (!collections.length) {
      const res = await getCollections();
      setCollections(res.data.data);
      setSaveColId(res.data.data[0]?.id || '');
    }
    setSaveModal(true);
  };

  return (
    <div className="request-editor">
      {/* URL-строка */}
      <div className="url-bar">
        <div className="request-capsule">
          <div className="method-select-wrap">
            <select
              className={`method-select method-${activeRequest.method} ${methodMenuOpen ? 'open' : ''}`}
              value={activeRequest.method}
              onChange={(e) => updateActiveRequest({ method: e.target.value })}
              onFocus={() => setMethodMenuOpen(true)}
              onBlur={() => setMethodMenuOpen(false)}
              onClick={() => setMethodMenuOpen(true)}
              aria-label="HTTP method"
            >
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
          <div className="url-field">
            <input
              className="url-input url-input-full"
              placeholder={t('requestUrlPlaceholder', 'https://api.example.com/users or {{baseUrl}}/users')}
              value={activeRequest.url}
              onChange={(e) => updateActiveRequest({ url: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              aria-label="Request URL"
            />
          </div>
          <button className="btn-send" onClick={() => handleSend()} disabled={loading}>
            {loading ? '…' : t('send', 'Send')}
          </button>
        </div>
        <button className="btn-quiet" onClick={openSaveModal}>{t('save', 'Save')}</button>
        <button className="btn-quiet" onClick={() => setSnippetModal(true)}>{t('code', 'Code')}</button>
        <button className="btn-quiet" onClick={() => setCurlModal(true)} aria-label={t('importFromCurl', 'Import from cURL')}>
          cURL
        </button>
      </div>

      {/* Вкладки */}
      <div className="tabs">
        {['params', 'headers', 'body', 'variables'].map((tabKey) => (
          <button
            key={tabKey}
            className={`tab ${tab === tabKey ? 'active' : ''}`}
            onClick={() => setTab(tabKey)}
          >
            {tabKey === 'params' ? t('params', 'Params')
              : tabKey === 'headers' ? t('headers', 'Headers')
              : tabKey === 'body' ? t('body', 'Body')
              : t('variables', 'Variables')}
            {tabCount(tabKey) > 0 && <span className="tab-count">{tabCount(tabKey)}</span>}
          </button>
        ))}
      </div>

      {/* Содержимое вкладки */}
      <div className="tab-content">
        {tab === 'params' && (
          <KVEditor
            value={activeRequest.queryParams}
            onChange={(v) => updateActiveRequest({ queryParams: v })}
            addLabel={t('addParam', 'Add parameter')}
          />
        )}
        {tab === 'headers' && (
          <KVEditor
            value={activeRequest.headers}
            onChange={(v) => updateActiveRequest({ headers: v })}
          />
        )}
        {tab === 'body' && (
          <div className="body-panel">
            {activeRequest.method === 'GET' && (
              <p className="body-hint">{t('getBodyHint', 'GET does not send a body. Choose POST or PUT to add JSON.')}</p>
            )}
            <div className="body-toolbar">
              <button type="button" className="btn-save" onClick={() => setGenModal(true)}>
                {t('generateBody', 'Generate body')}
              </button>
            </div>
            <textarea
              className="body-editor"
              placeholder='{"key": "value"}'
              value={activeRequest.body}
              onChange={(e) => updateActiveRequest({ body: e.target.value })}
            />
          </div>
        )}
        {tab === 'variables' && (
          <KVEditor
            value={activeRequest.localVariables || {}}
            onChange={(v) => updateActiveRequest({ localVariables: v })}
          />
        )}
      </div>

      {curlModal && (
        <CurlImportModal
          onClose={() => setCurlModal(false)}
          onImport={handleCurlImport}
        />
      )}
      {genModal && (
        <BodyGenerateModal
          onClose={() => setGenModal(false)}
          onApply={(body) => updateActiveRequest({ body })}
        />
      )}

      {/* Модалка сохранения */}
      {saveModal && (
        <div className="modal-overlay" onClick={() => setSaveModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{t('saveRequest', 'Save request')}</h3>
            <form onSubmit={handleSave}>
              <input
                placeholder={t('requestName', 'Request name')}
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                required
              />
              <select value={saveColId} onChange={(e) => setSaveColId(e.target.value)} required>
                <option value="">{t('selectCollection', 'Select collection')}</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <div className="modal-actions">
                <button type="submit">{t('save', 'Save')}</button>
                <button type="button" onClick={(e) => handleSave(e, true)}>{t('saveAsNew', 'Save as new')}</button>
                <button type="button" onClick={() => setSaveModal(false)}>{t('cancel', 'Cancel')}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {snippetModal && (
        <div className="modal-overlay" onClick={() => setSnippetModal(false)}>
          <div className="modal code-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{t('generateSnippet', 'Generate code snippet')}</h3>
            <div className="tabs">
              {['curl', 'fetch', 'axios'].map((t) => (
                <button
                  key={t}
                  className={`tab ${snippetTab === t ? 'active' : ''}`}
                  onClick={() => setSnippetTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <pre className="snippet-block">{snippets[snippetTab]}</pre>
            <div className="modal-actions">
              <button type="button" onClick={() => handleCopySnippet(snippets[snippetTab])}>{t('copy', 'Copy')}</button>
              <button type="button" onClick={() => setSnippetModal(false)}>{t('close', 'Close')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
