import { EditorSelection } from '@codemirror/state';
import type { Command, KeyBinding } from '@codemirror/view';

// wrap toggles markers around each selection, removing them when they already surround it
function wrap(open: string, close = open): Command {
  return ({ state, dispatch }) => {
    const changes = state.changeByRange(({ from, to }) => {
      if (state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + close.length) === close) {
        return {
          changes: [
            { from: from - open.length, to: from },
            { from: to, to: to + close.length },
          ],
          range: EditorSelection.range(from - open.length, to - open.length),
        };
      }
      const text = state.sliceDoc(from, to);
      if (text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
        return {
          changes: [
            { from, to: from + open.length },
            { from: to - close.length, to },
          ],
          range: EditorSelection.range(from, to - open.length - close.length),
        };
      }
      return {
        changes: [
          { from, insert: open },
          { from: to, insert: close },
        ],
        range: EditorSelection.range(from + open.length, to + open.length),
      };
    });
    dispatch(state.update(changes, { scrollIntoView: true, userEvent: 'input' }));
    return true;
  };
}

// link wraps each selection as link text and places the cursor in the empty destination
const link: Command = ({ state, dispatch }) => {
  const changes = state.changeByRange(({ from, to }) => ({
    changes: [
      { from, insert: '[' },
      { from: to, insert: ']()' },
    ],
    range: EditorSelection.cursor(to + 3),
  }));
  dispatch(state.update(changes, { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

export const formattingKeymap: KeyBinding[] = [
  { key: 'Mod-b', run: wrap('**') },
  { key: 'Mod-i', run: wrap('_') },
  { key: 'Mod-u', run: wrap('<u>', '</u>') },
  { key: 'Mod-Shift-x', run: wrap('~~') },
  { key: 'Mod-e', run: wrap('`') },
  { key: 'Mod-k', run: link },
];
