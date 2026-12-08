// Bot Studio: list of bots (#/bot) and the visual flow editor (#/bot/edit/:id).
// Bots are saved in the database (see ../bot/store.js).
import { mountList, unmountList } from '../bot/list.js';
import { mountEditor, unmountEditor } from '../bot/editor.js';

let mode = null;

export async function mount(el, { params }) {
  if (params[0] === 'edit' && params[1]) {
    mode = 'editor';
    el.classList.add('full-bleed');
    return mountEditor(el, decodeURIComponent(params[1]));
  }
  mode = 'list';
  el.classList.remove('full-bleed');
  return mountList(el);
}

export function unmount() {
  if (mode === 'editor') unmountEditor();
  if (mode === 'list') unmountList();
  document.getElementById('view')?.classList.remove('full-bleed');
  mode = null;
}
