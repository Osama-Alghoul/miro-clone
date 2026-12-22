import { useState } from 'react';
import { create } from 'zustand';
import { useT, t as tr, type TKey } from '../i18n';
import { useUI } from '../store/ui';
import { useSession } from '../session/session';
import { hasText } from '../canvas/geom';
import { Icon } from '../ui/icons';
import { Modal } from '../ui/Modal';
import { toast } from '../ui/Toast';
import { PROVIDERS, hasOwnAI, modelFor, updateAISettings, useAISettings, type Provider } from './settings';
import { listModels, providerName } from './providers';
import { runTask, type GenerateKind, type TaskArgs } from './tasks';

// ---------- running state (survives closing the panel) ----------

const useAIRun = create<{ busy: TKey | null }>(() => ({ busy: null }));

async function run(args: TaskArgs, label: TKey, onDone?: () => void) {
  if (useAIRun.getState().busy) return;
  useAIRun.setState({ busy: label });
  try {
    await runTask(args);
    onDone?.();
  } catch (e) {
    console.warn('[ai]', e);
    toast(`${tr('aiFailed')}: ${(e as Error)?.message ?? e}`);
  } finally {
    useAIRun.setState({ busy: null });
  }
}

function useAIAvailable() {
  const settings = useAISettings();
  const hostAI = useSession((s) => s.hostAI && !s.isHost && s.status === 'connected');
  const own = hasOwnAI(settings);
  return { own, hostAI, any: own || hostAI, settings };
}

// ---------- top-bar button ----------

export function AIButton() {
  const t = useT();
  const readOnly = useUI((s) => s.readOnly);
  const busy = useAIRun((s) => s.busy);
  const [open, setOpen] = useState<'panel' | 'settings' | null>(null);
  if (readOnly && !open) return null;
  return (
    <>
      <button
        className={`tool ai-btn${busy ? ' busy' : ''}`}
        title={busy ? t(busy) : t('aiTitle')}
        aria-label={t('aiTitle')}
        onClick={() => setOpen('panel')}
      >
        <Icon name="sparkle" />
      </button>
      {open === 'panel' && <AIPanel onClose={() => setOpen(null)} onSettings={() => setOpen('settings')} />}
      {open === 'settings' && <AISettingsDialog onClose={() => setOpen('panel')} />}
    </>
  );
}

// ---------- the panel ----------

const KINDS: { id: GenerateKind; label: TKey }[] = [
  { id: 'auto', label: 'aiKindAuto' },
  { id: 'mindmap', label: 'aiKindMindmap' },
  { id: 'flowchart', label: 'aiKindFlowchart' },
  { id: 'brainstorm', label: 'aiKindBrainstorm' },
  { id: 'kanban', label: 'aiKindKanban' },
];

function AIPanel({ onClose, onSettings }: { onClose: () => void; onSettings: () => void }) {
  const t = useT();
  const { own, hostAI, any, settings } = useAIAvailable();
  const busy = useAIRun((s) => s.busy);
  const selection = useUI((s) => s.selection);
  const board = useUI((s) => s.board)!;
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<GenerateKind>('auto');

  if (!any) {
    return (
      <Modal title={t('aiTitle')} onClose={onClose}>
        <p>{t('aiIntro')}</p>
        <p className="muted small">{t('aiFreeHint')}</p>
        <button className="btn primary wide" onClick={onSettings}>
          <Icon name="gear" size={18} /> {t('aiSetUp')}
        </button>
      </Modal>
    );
  }

  const sel = selection.map((id) => board.get(id)).filter((e) => !!e);
  const textSel = sel.filter(hasText);
  const single = sel.length === 1 ? sel[0] : undefined;
  const image = single?.type === 'image' && single.src?.startsWith('data:') ? single : undefined;
  const expandable = single && (single.text || single.name) ? single : undefined;
  const go = (args: TaskArgs, label: TKey) => run(args, label, onClose);

  return (
    <Modal title={t('aiTitle')} onClose={onClose}>
      <label className="field">
        <span>{t('aiPromptLabel')}</span>
        <textarea
          rows={3}
          value={prompt}
          autoFocus
          placeholder={t('aiPromptPlaceholder')}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && prompt.trim()) go({ task: 'generate', prompt: prompt.trim(), kind }, 'aiGenerating');
          }}
        />
      </label>
      <div className="chips" role="radiogroup">
        {KINDS.map((k) => (
          <button key={k.id} role="radio" aria-checked={kind === k.id} className={`chip${kind === k.id ? ' on' : ''}`} onClick={() => setKind(k.id)}>
            {t(k.label)}
          </button>
        ))}
      </div>
      <button className="btn primary wide" disabled={!!busy || !prompt.trim()} onClick={() => go({ task: 'generate', prompt: prompt.trim(), kind }, 'aiGenerating')}>
        <Icon name="sparkle" size={18} /> {busy === 'aiGenerating' ? t('aiGenerating') : t('aiGenerate')}
      </button>

      <h3>{t('aiWithSelection')}</h3>
      <div className="ai-actions">
        <button className="btn" disabled={!!busy || textSel.length < 2} title={t('aiClusterHelp')} onClick={() => go({ task: 'cluster', ids: textSel.map((e) => e.id) }, 'aiClustering')}>
          {busy === 'aiClustering' ? t('aiClustering') : t('aiCluster')}
        </button>
        <button className="btn" disabled={!!busy || !expandable} title={t('aiExpandHelp')} onClick={() => go({ task: 'expand', id: expandable!.id, prompt: prompt.trim() }, 'aiExpanding')}>
          {busy === 'aiExpanding' ? t('aiExpanding') : t('aiExpand')}
        </button>
        <button className="btn" disabled={!!busy || !board.all().length} title={t('aiSummarizeHelp')} onClick={() => go({ task: 'summarize', ids: sel.map((e) => e.id) }, 'aiSummarizing')}>
          {busy === 'aiSummarizing' ? t('aiSummarizing') : sel.length ? t('aiSummarizeSel') : t('aiSummarizeBoard')}
        </button>
        <button className="btn" disabled={!!busy || !image} title={t('aiImageHelp')} onClick={() => go({ task: 'image', id: image!.id }, 'aiReadingImage')}>
          {busy === 'aiReadingImage' ? t('aiReadingImage') : t('aiImage')}
        </button>
      </div>
      <p className="muted small">{t('aiSelectHint')}</p>

      <div className="modal-foot ai-foot">
        <span className="muted small" dir="auto">
          {own ? `${providerName(settings.provider)} · ${modelFor(settings)}` : hostAI ? t('aiUsingHost') : ''}
        </span>
        <button className="btn ghost" onClick={onSettings}>
          <Icon name="gear" size={16} /> {t('aiSettings')}
        </button>
      </div>
    </Modal>
  );
}

// ---------- settings ----------

export function AISettingsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const settings = useAISettings();
  const isHost = useSession((s) => s.isHost && s.status !== 'idle');
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = settings.provider;
  const info = PROVIDERS.find((x) => x.id === p)!;

  const setProvider = (provider: Provider) => {
    updateAISettings({ provider });
    setModels([]);
    setError(null);
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listModels(p, useAISettings.getState());
      setModels(list);
      if (!list.length) setError(t('aiNoModels'));
      else toast(t('aiConnectionOk'));
    } catch (e) {
      setError((e as Error)?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal title={t('aiSettings')} onClose={onClose}>
      <p className="muted small">{t('aiKeyPrivacy')}</p>
      <label className="field">
        <span>{t('aiProvider')}</span>
        <select value={p} onChange={(e) => setProvider(e.target.value as Provider)}>
          {PROVIDERS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>

      {info.needsKey ? (
        <label className="field">
          <span>
            {t('aiKey')}{' '}
            {info.keyUrl && (
              <a href={info.keyUrl} target="_blank" rel="noreferrer">
                {t('aiGetKey')}
              </a>
            )}
          </span>
          <input
            type="password"
            dir="ltr"
            autoComplete="off"
            value={settings.keys[p] ?? ''}
            onChange={(e) => updateAISettings({ keys: { ...settings.keys, [p]: e.target.value.trim() } })}
          />
        </label>
      ) : (
        <>
          <label className="field">
            <span>{t('aiOllamaUrl')}</span>
            <input dir="ltr" value={settings.ollamaUrl} onChange={(e) => updateAISettings({ ollamaUrl: e.target.value.trim() })} />
          </label>
          <p className="muted small" dir="auto">
            {t('aiOllamaHelp')} <code dir="ltr">OLLAMA_ORIGINS={location.origin}</code>
          </p>
        </>
      )}

      <label className="field">
        <span>{t('aiModel')}</span>
        <div className="copy-row">
          <input
            dir="ltr"
            list="ai-models"
            value={settings.models[p] ?? info.defaultModel}
            placeholder={t('aiModelPlaceholder')}
            onChange={(e) => updateAISettings({ models: { ...settings.models, [p]: e.target.value.trim() } })}
          />
          <button className="btn" disabled={loading || (info.needsKey && !settings.keys[p] && p !== 'openrouter')} onClick={load}>
            {loading ? t('connecting') : t('aiLoadModels')}
          </button>
        </div>
        <datalist id="ai-models">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </label>
      {error && <p className="warn small">{error}</p>}

      <label className="check">
        <input type="checkbox" checked={settings.shareWithGuests} onChange={(e) => updateAISettings({ shareWithGuests: e.target.checked })} />
        {t('aiShare')}
      </label>
      <p className="muted small">{isHost ? t('aiShareHelpLive') : t('aiShareHelp')}</p>

      <div className="modal-foot">
        <span className="muted small">{hasOwnAI(settings) ? t('aiReady') : t('aiNotReady')}</span>
        <button className="btn primary" onClick={onClose}>
          {t('done')}
        </button>
      </div>
    </Modal>
  );
}
