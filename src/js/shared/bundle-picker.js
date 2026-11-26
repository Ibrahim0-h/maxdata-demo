import { services } from '../../services';
import { byId, escapeHtml, setText } from './dom';

// header project button = the bundle picker: a native select laid invisibly over it
// choosing a bundle remembers it and reloads the page on it
export function initBundlePicker() {
  const { current, list, select } = services.bundles;
  const picker = byId('bundlePicker');
  picker.innerHTML = list.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(`${item.id} · ${item.name}`)}</option>`).join('');
  picker.value = current.id;
  picker.addEventListener('change', () => {
    select(picker.value);
    window.location.reload();
  });

  setText(byId('projName'), current.name);
  byId('projMeta').innerHTML = [current.id, current.site, current.facility].map(escapeHtml).join(' <span>|</span> ');
  setText(byId('projId'), current.id);
}
