import { create } from 'zustand';
import { useT, type TKey } from '../i18n';
import { Modal } from './Modal';

export const useShortcutsHelp = create<{ open: boolean }>(() => ({ open: false }));
export const openShortcutsHelp = () => useShortcutsHelp.setState({ open: true });

const ROWS: [string, TKey][] = [
  ['V H N T R O D A L P E F I', 'kbTools'],
  ['Space + drag', 'kbPan'],
  ['Ctrl + wheel / pinch', 'kbZoom'],
  ['Double-click', 'kbEdit'],
  ['Enter / Esc', 'kbEnterEsc'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'kbUndo'],
  ['Ctrl+C / X / V / D / A', 'kbClipboard'],
  ['Delete', 'kbDelete'],
  ['[ / ]', 'kbOrder'],
  ['← ↑ → ↓ (Shift)', 'kbNudge'],
  ['Shift+1 / Shift+2', 'kbFit'],
  ['Ctrl+= / Ctrl+- / Ctrl+0', 'kbZoomKeys'],
  ['Ctrl+S / Ctrl+Shift+S / Ctrl+O', 'kbFiles'],
  ['Shift', 'kbShift'],
  ['← → / Space / Esc', 'kbPresent'],
  ['?', 'kbHelp'],
];

export function ShortcutsDialog() {
  const t = useT();
  const open = useShortcutsHelp((s) => s.open);
  if (!open) return null;
  return (
    <Modal title={t('shortcuts')} onClose={() => useShortcutsHelp.setState({ open: false })}>
      <table className="shortcuts">
        <tbody>
          {ROWS.map(([keys, label]) => (
            <tr key={label}>
              <td>
                <kbd dir="ltr">{keys}</kbd>
              </td>
              <td>{t(label)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
