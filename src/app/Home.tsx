import { useEffect, useState } from 'react';
import { deleteBoardMeta, listBoards, type BoardMeta } from '../store/board';
import { useLang, useT } from '../i18n';
import { openBoardFile } from '../io/file';
import { Icon } from '../ui/icons';
import { toast } from '../ui/Toast';
import { boardHash, createBoard, openImportedBoard } from './navigation';
import { GitHubDialog, OpenFromGitHubDialog } from '../github/GitHubUI';
import { forgetLink, useGitHubConfig } from '../github/sync';
import { TemplatesDialog } from '../templates/TemplatesUI';

export function Home() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const setLang = useLang((s) => s.setLang);
  const [boards, setBoards] = useState<BoardMeta[]>(listBoards);
  const [dialog, setDialog] = useState<'github' | 'open' | 'templates' | null>(null);
  const gh = useGitHubConfig((s) => s.config);

  useEffect(() => {
    document.title = 'Lawha';
  }, []);

  const open = async () => {
    const res = await openBoardFile();
    if (res === 'invalid') toast(t('invalidFile'));
    else if (res) openImportedBoard(res.file, res.handle);
  };

  const fmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="home">
      <header className="home-header">
        <div className="brand">
          <span className="logo" />
          <h1>{t('appName')}</h1>
        </div>
        <button className="btn ghost" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
          <Icon name="globe" size={18} /> {t('language')}
        </button>
      </header>
      <p className="tagline">{t('tagline')}</p>
      <div className="home-actions">
        <button className="btn primary" onClick={() => createBoard()}>
          <Icon name="plus" size={18} /> {t('newBoard')}
        </button>
        <button className="btn" onClick={() => setDialog('templates')}>
          <Icon name="template" size={18} /> {t('newFromTemplate')}
        </button>
        <button className="btn" onClick={open}>
          <Icon name="file" size={18} /> {t('openFile')}
        </button>
        <button className="btn" onClick={() => setDialog('open')}>
          <Icon name="github" size={18} /> {t('ghOpenTitle')}
        </button>
        <button className="btn ghost" onClick={() => setDialog('github')} title={t('ghTitle')}>
          <Icon name={gh ? 'cloudCheck' : 'cloudOff'} size={18} /> {gh ? `${gh.owner}/${gh.repo}` : t('ghConnectTitle')}
        </button>
      </div>
      {dialog === 'github' && <GitHubDialog onClose={() => setDialog(null)} />}
      {dialog === 'open' && <OpenFromGitHubDialog onClose={() => setDialog(null)} />}
      {dialog === 'templates' && <TemplatesDialog mode="new" onClose={() => setDialog(null)} />}
      <h2>{t('myBoards')}</h2>
      {boards.length === 0 ? (
        <p className="muted">{t('noBoards')}</p>
      ) : (
        <ul className="board-list">
          {boards.map((b) => (
            <li key={b.id}>
              <a href={boardHash(b.id)} className="board-card">
                <Icon name="board" size={28} />
                <span className="board-card-name">{b.name || t('untitled')}</span>
                <span className="muted small">
                  {t('edited')} {fmt.format(b.updatedAt)}
                </span>
              </a>
              <button
                className="tool small danger"
                title={t('delete')}
                aria-label={t('delete')}
                onClick={() => {
                  if (confirm(t('deleteBoardConfirm'))) {
                    deleteBoardMeta(b.id);
                    forgetLink(b.id);
                    setBoards(listBoards());
                  }
                }}
              >
                <Icon name="trash" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
