import { useEffect, useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useAppStore from '../store/appStore.js';
import { getCollections, createCollection, deleteCollection, exportCollection, importCollection, runCollection } from '../api/collections.js';
import CollectionRunModal from './CollectionRunModal.jsx';
import { getRequestsByCollection, deleteRequest, createRequest } from '../api/requests.js';
import { showConfirm } from '../lib/showConfirm.jsx';
import { showToast } from '../store/toastStore.js';
import { useI18n } from '../i18n/useI18n.js';
import {
  Activity, Clock3, Copy, Download, FileText, FlaskConical, Globe, Play, Plus, Star, Trash2, Upload,
} from 'lucide-react';

// Сайдбар с деревом коллекций и навигацией
export default function Sidebar() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    collections,
    setCollections,
    setActiveRequest,
    favoriteRequestIds,
    toggleFavoriteRequest,
    collectionRequests,
    setCollectionRequests,
    addCollectionRequest,
    removeCollectionRequest,
    activeEnvironmentId,
  } = useAppStore();
  const [runModal, setRunModal] = useState(null);
  const [expanded, setExpanded] = useState({});
  const [newColName, setNewColName] = useState('');
  const [adding, setAdding] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const importRef = useRef(null); // скрытый input для импорта файла

  // Импорт коллекции из JSON-файла
  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await importCollection(json);
      setCollections([res.data.data, ...collections]);
    } catch (err) {
      showToast(`${t('importFailed', 'Import failed')}: ${err.response?.data?.message || err.message}`, 'error');
    }
    // Сбрасываем input чтобы можно было импортировать тот же файл повторно
    e.target.value = '';
  };

  useEffect(() => {
    getCollections()
      .then((res) => setCollections(res.data.data))
      .catch(console.error);
  }, []);

  const toggleCollection = async (col) => {
    const isOpen = expanded[col.id];
    setExpanded((prev) => ({ ...prev, [col.id]: !isOpen }));
    if (!isOpen && collectionRequests[col.id] === undefined) {
      try {
        const res = await getRequestsByCollection(col.id);
        setCollectionRequests(col.id, res.data.data);
      } catch (e) { console.error(e); }
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    try {
      const res = await createCollection({ name: newColName.trim() });
      setCollections([res.data.data, ...collections]);
      setNewColName('');
      setAdding(false);
    } catch (e) { console.error(e); }
  };

  const handleDeleteCol = async (e, id) => {
    e.stopPropagation();
    if (!await showConfirm(t('deleteCollectionConfirm', 'All requests inside this folder will be removed permanently.'), {
      title: t('deleteCollection', 'Delete collection'),
      confirmLabel: t('delete', 'Delete'),
    })) return;
    try {
      await deleteCollection(id);
      setCollections(collections.filter((c) => c.id !== id));
    } catch (e) { console.error(e); }
  };

  const openRequest = (req) => {
    setActiveRequest({
      id: req.id,
      name: req.name,
      method: req.method,
      url: req.url,
      headers: JSON.parse(req.headers || '{}'),
      queryParams: JSON.parse(req.queryParams || '{}'),
      body: req.body || '',
      localVariables: {},
      collectionId: req.collectionId,
    });
    // Если мы не на главной — переходим туда
    if (location.pathname !== '/') navigate('/');
  };

  const handleDeleteReq = async (e, colId, reqId) => {
    e.stopPropagation();
    if (!await showConfirm(t('deleteRequestConfirm', 'This cannot be undone.'), {
      title: t('deleteRequest', 'Delete request'),
      confirmLabel: t('delete', 'Delete'),
    })) return;
    try {
      await deleteRequest(reqId);
      removeCollectionRequest(colId, reqId);
    } catch (e) { console.error(e); }
  };

  const handleDuplicateReq = async (e, colId, req) => {
    e.stopPropagation();
    try {
      const res = await createRequest({
        name: `${req.name} ${t('copySuffix', 'Copy')}`,
        method: req.method,
        url: req.url,
        headers: JSON.parse(req.headers || '{}'),
        queryParams: JSON.parse(req.queryParams || '{}'),
        body: req.body || '',
        collectionId: colId,
      });
      addCollectionRequest(colId, res.data.data);
      showToast(t('requestDuplicated', 'Request duplicated'), 'success');
    } catch (error) {
      showToast(t('failedDuplicateRequest', 'Failed to duplicate request'), 'error');
    }
  };

  const handleRunCollection = async (e, col) => {
    e.stopPropagation();
    setRunModal({ name: col.name, loading: true, error: '', report: null });
    try {
      const res = await runCollection(col.id, {
        environmentId: activeEnvironmentId || undefined,
      });
      setRunModal({ name: col.name, loading: false, error: '', report: res.data.data });
    } catch (err) {
      setRunModal({
        name: col.name,
        loading: false,
        error: err.response?.data?.message || err.message,
        report: null,
      });
    }
  };

  const methodLabel = (method) => (method === 'DELETE' ? 'DEL' : method);

  return (
    <>
    <aside className="sidebar">
      {/* Верхняя навигация */}
      <nav className="sidebar-nav" aria-label="Main">
        <button
          type="button"
          className={`sidebar-nav-btn ${location.pathname === '/' ? 'active' : ''}`}
          onClick={() => navigate('/')}
        >
          <FileText size={18} strokeWidth={1.75} aria-hidden />
          {t('requests', 'Requests')}
        </button>
        <button
          type="button"
          className={`sidebar-nav-btn ${location.pathname === '/environments' ? 'active' : ''}`}
          onClick={() => navigate('/environments')}
        >
          <Globe size={18} strokeWidth={1.75} aria-hidden />
          {t('environments', 'Environments')}
        </button>
        <button
          type="button"
          className={`sidebar-nav-btn ${location.pathname === '/history' ? 'active' : ''}`}
          onClick={() => navigate('/history')}
        >
          <Clock3 size={18} strokeWidth={1.75} aria-hidden />
          {t('history', 'History')}
        </button>
        <button
          type="button"
          className={`sidebar-nav-btn ${location.pathname === '/load-testing' ? 'active' : ''}`}
          onClick={() => navigate('/load-testing')}
        >
          <Activity size={18} strokeWidth={1.75} aria-hidden />
          {t('loadTesting', 'Load Testing')}
        </button>
      </nav>

      <div className="sidebar-divider" />

      {/* Заголовок коллекций */}
      <div className="sidebar-header">
        <span>{t('collections', 'Collections')}</span>
        <div className="sidebar-header-actions">
          <button className="btn-icon" onClick={() => importRef.current?.click()} aria-label={t('importCollection', 'Import collection')}>
            <Upload size={18} strokeWidth={1.75} />
          </button>
          <button className="btn-icon" onClick={() => setAdding((v) => !v)} aria-label={t('newCollection', 'New collection')}>
            <Plus size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div className="sidebar-search-wrap">
        <input
          className="sidebar-search"
          placeholder={t('searchRequests', 'Search requests or URL')}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>
      {/* Скрытый input для выбора файла импорта */}
      <input
        ref={importRef}
        type="file"
        accept=".json"
        style={{ display: 'none' }}
        onChange={handleImportFile}
      />

      {adding && (
        <form className="new-col-form" onSubmit={handleCreate}>
          <input
            autoFocus
            placeholder={t('collectionName', 'Collection name')}
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
          />
          <button type="submit" className="btn-col-add">{t('add', 'Add')}</button>
        </form>
      )}

      <ul className="collection-list">
        {collections.map((col) => (
          <li key={col.id}>
            <div className="col-item" onClick={() => toggleCollection(col)}>
              <span className="col-arrow">{expanded[col.id] ? '▾' : '▸'}</span>
              <span className="col-name">{col.name}</span>
              <button
                className="btn-icon"
                title={t('runCollection', 'Run collection')}
                aria-label={t('runCollection', 'Run collection')}
                onClick={(e) => handleRunCollection(e, col)}
              >
                <Play size={18} strokeWidth={1.75} />
              </button>
              <button
                className="btn-icon"
                aria-label={t('exportCollection', 'Export collection')}
                onClick={(e) => { e.stopPropagation(); exportCollection(col.id, col.name); }}
              >
                <Download size={18} strokeWidth={1.75} />
              </button>
              <button className="btn-icon danger" aria-label={t('deleteCollection', 'Delete collection')} onClick={(e) => handleDeleteCol(e, col.id)}>
                <Trash2 size={18} strokeWidth={1.75} />
              </button>
            </div>
            <div className={`request-list-wrap ${expanded[col.id] ? 'expanded' : ''}`}>
              <ul className="request-list">
                {(collectionRequests[col.id] || [])
                  .filter((req) => {
                    const query = searchTerm.trim().toLowerCase();
                    if (!query) return true;
                    return req.name.toLowerCase().includes(query) || req.url.toLowerCase().includes(query);
                  })
                  .sort((a, b) => {
                    const aFav = favoriteRequestIds.includes(a.id) ? 1 : 0;
                    const bFav = favoriteRequestIds.includes(b.id) ? 1 : 0;
                    return bFav - aFav;
                  })
                  .map((req) => (
                  <li key={req.id} className="req-item" onClick={() => openRequest(req)}>
                    <button
                      type="button"
                      className={`btn-icon ${favoriteRequestIds.includes(req.id) ? 'active-star' : ''}`}
                      aria-label={t('favorite', 'Favorite')}
                      onClick={(e) => { e.stopPropagation(); toggleFavoriteRequest(req.id); }}
                    >
                      <Star size={18} strokeWidth={1.75} />
                    </button>
                    <span className={`method-badge method-${req.method}`}>
                      {methodLabel(req.method)}
                    </span>
                    <span className="req-name">{req.name}</span>
                    <div className="req-item-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="btn-icon"
                        aria-label={t('duplicateRequest', 'Duplicate request')}
                        onClick={(e) => handleDuplicateReq(e, col.id, req)}
                      >
                        <Copy size={18} strokeWidth={1.75} />
                      </button>
                      <button
                        className="btn-icon"
                        aria-label={t('testScripts', 'Test scripts')}
                        onClick={(e) => { e.stopPropagation(); navigate(`/test-scripts/${req.id}`); }}
                      >
                        <FlaskConical size={18} strokeWidth={1.75} />
                      </button>
                      <button className="btn-icon danger" aria-label={t('deleteRequest', 'Delete request')} onClick={(e) => handleDeleteReq(e, col.id, req.id)}>
                        <Trash2 size={18} strokeWidth={1.75} />
                      </button>
                    </div>
                  </li>
                ))}
                {(collectionRequests[col.id] || []).length === 0 && (
                  <li className="req-empty">{t('noRequests', 'No requests')}</li>
                )}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </aside>
    {runModal && (
      <CollectionRunModal
        name={runModal.name}
        loading={runModal.loading}
        error={runModal.error}
        report={runModal.report}
        onClose={() => setRunModal(null)}
      />
    )}
    </>
  );
}
