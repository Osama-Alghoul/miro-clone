import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { useElements, useUI } from '../store/ui';
import type { Board, VotingState } from '../store/board';
import type { El } from '../types';
import { useSession } from '../session/session';
import { worldToScreen } from '../canvas/geom';
import { screen, zoomToFit } from '../canvas/actions';
import { Icon } from '../ui/icons';
import { Modal } from '../ui/Modal';
import { toast } from '../ui/Toast';

/** Things people can vote on: notes, shapes, text and images. */
export const votable = (e: El) => e.type !== 'frame' && e.type !== 'arrow' && e.type !== 'line' && e.type !== 'pen';

/** Votes are counted per person: your session identity, or "me" when not in a session. */
export function useVoterId() {
  return useSession((s) => (s.status === 'connected' && s.selfId ? s.selfId : 'me'));
}

/** Voting state and vote counts, kept current as anyone votes. */
export function useVoting(board: Board | null) {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!board) return;
    const update = () => bump((n) => n + 1);
    board.votes.observe(update);
    board.meta.observe(update);
    return () => {
      board.votes.unobserve(update);
      board.meta.unobserve(update);
    };
  }, [board]);
  return board?.voting ?? null;
}

const used = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

// ---------- top-bar button and dialog ----------

export function VoteButton() {
  const t = useT();
  const board = useUI((s) => s.board);
  const voting = useVoting(board);
  const voter = useVoterId();
  const [open, setOpen] = useState(false);
  const left = voting?.active && board ? voting.perPerson - used(board.myVotes(voter)) : 0;
  return (
    <>
      <button className={`tool${voting?.active ? ' active' : ''}`} title={t('voting')} aria-label={t('voting')} onClick={() => setOpen(true)}>
        <Icon name="vote" />
        {voting?.active && <span className="tool-badge">{left}</span>}
      </button>
      {open && board && <VoteDialog board={board} voting={voting} onClose={() => setOpen(false)} />}
    </>
  );
}

function VoteDialog({ board, voting, onClose }: { board: Board; voting: VotingState | null; onClose: () => void }) {
  const t = useT();
  const readOnly = useUI((s) => s.readOnly);
  const voter = useVoterId();
  const [perPerson, setPerPerson] = useState(voting?.perPerson ?? 3);
  useElements(); // re-render when elements change (results list)
  const totals = [...board.voteTotals()].sort((a, b) => b[1] - a[1]);

  const results = totals.length > 0 && (
    <>
      <h3>{t('voteResults')}</h3>
      <ol className="vote-results">
        {totals.slice(0, 10).map(([id, n]) => {
          const el = board.get(id)!;
          return (
            <li key={id}>
              <button
                className="linkish"
                dir="auto"
                onClick={() => {
                  useUI.getState().select([id]);
                  zoomToFit(true);
                  onClose();
                }}
              >
                {(el.text || el.name || t(el.type as 'sticky')).slice(0, 60)}
              </button>
              <span className="vote-count">{n}</span>
            </li>
          );
        })}
      </ol>
    </>
  );

  if (voting?.active) {
    const mine = used(board.myVotes(voter));
    return (
      <Modal title={t('voting')} onClose={onClose}>
        <p>
          {t('votesLeft')}: <b>{voting.perPerson - mine}</b> / {voting.perPerson}
        </p>
        <p className="muted small">{t('voteHowTo')}</p>
        {results}
        <div className="modal-foot">
          <span />
          <button
            className="btn primary"
            disabled={readOnly}
            onClick={() => {
              board.endVoting();
              toast(t('votingEnded'));
            }}
          >
            {t('endVoting')}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={t('voting')} onClose={onClose}>
      <p className="muted">{t('voteIntro')}</p>
      <label className="field">
        <span>{t('votesPerPerson')}</span>
        <div className="chips">
          {[1, 3, 5, 10].map((n) => (
            <button key={n} className={`chip${perPerson === n ? ' on' : ''}`} onClick={() => setPerPerson(n)}>
              {n}
            </button>
          ))}
        </div>
      </label>
      {results}
      <div className="modal-foot">
        {totals.length ? (
          <button className="btn danger" disabled={readOnly} onClick={() => board.clearVotes()}>
            {t('clearVotes')}
          </button>
        ) : (
          <span />
        )}
        <button
          className="btn primary"
          disabled={readOnly}
          onClick={() => {
            board.startVoting(perPerson);
            onClose();
          }}
        >
          {t('startVoting')}
        </button>
      </div>
    </Modal>
  );
}

// ---------- vote badges on the canvas ----------

/** Badges over votable elements: buttons while voting is open, read-only counts after. */
export function VotingOverlay() {
  const t = useT();
  const board = useUI((s) => s.board);
  const viewport = useUI((s) => s.viewport);
  const readOnly = useUI((s) => s.readOnly);
  const voting = useVoting(board);
  const voter = useVoterId();
  const els = useElements();
  if (!board || !voting) return null;

  const totals = board.voteTotals();
  const mine = board.myVotes(voter);
  const left = voting.perPerson - used(mine);
  const visible = els.filter((e) => {
    if (!votable(e) || (!voting.active && !totals.get(e.id))) return false;
    const p = worldToScreen(viewport, { x: e.x + e.w, y: e.y });
    return p.x > -20 && p.y > -20 && p.x < screen.w + 20 && p.y < screen.h + 20;
  });

  const cast = (id: string, delta: 1 | -1) => {
    if (!board.vote(id, voter, delta) && delta > 0) toast(t('noVotesLeft'));
  };

  return (
    <div className="vote-layer" dir="ltr">
      {visible.map((e) => {
        const p = worldToScreen(viewport, { x: e.x + e.w, y: e.y });
        const total = totals.get(e.id) ?? 0;
        const my = mine.get(e.id) ?? 0;
        const style = { left: p.x, top: p.y };
        if (!voting.active || readOnly) {
          return (
            <span key={e.id} className="vote-badge done" style={style}>
              {total}
            </span>
          );
        }
        return (
          <button
            key={e.id}
            className={`vote-badge${my ? ' mine' : ''}${left <= 0 && !my ? ' spent' : ''}`}
            style={style}
            title={`${t('voteHowTo')}${my ? ` (${t('yourVotes')}: ${my})` : ''}`}
            aria-label={`${t('vote')}: ${total}`}
            onClick={(ev) => cast(e.id, ev.shiftKey || ev.altKey ? -1 : 1)}
            onContextMenu={(ev) => {
              ev.preventDefault();
              cast(e.id, -1);
            }}
            onPointerDown={(ev) => ev.stopPropagation()}
          >
            {total || '+'}
          </button>
        );
      })}
    </div>
  );
}
