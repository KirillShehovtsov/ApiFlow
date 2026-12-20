import { X } from 'lucide-react';
import { useI18n } from '../i18n/useI18n.js';

// Отдельный компонент: иначе поле теряет фокус при каждом изменении родителя.
export default function KVEditor({ value, onChange, addLabel }) {
  const { t } = useI18n();
  const entries = Object.entries(value || {});

  const update = (idx, field, val) => {
    const next = [...entries];
    next[idx] = field === 'key'
      ? [val, next[idx][1]]
      : [next[idx][0], val];
    onChange(Object.fromEntries(next));
  };

  const add = () => {
    const tempKey = `__new_${Date.now()}`;
    onChange({ ...value, [tempKey]: '' });
  };

  const remove = (idx) => {
    const next = entries.filter((_, i) => i !== idx);
    onChange(Object.fromEntries(next));
  };

  return (
    <div className="kv-editor">
      {entries.map(([k, v], i) => (
        <div key={i} className="kv-row">
          <input
            placeholder={t('key', 'Key')}
            value={k.startsWith('__new_') ? '' : k}
            onChange={(e) => update(i, 'key', e.target.value)}
          />
          <input
            placeholder={t('value', 'Value')}
            value={v}
            onChange={(e) => update(i, 'value', e.target.value)}
          />
          <button type="button" className="kv-remove" aria-label={t('delete', 'Delete')} onClick={() => remove(i)}>
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      ))}
      <button type="button" className="btn-add-kv" onClick={add}>
        + {addLabel || t('add', 'Add')}
      </button>
    </div>
  );
}
