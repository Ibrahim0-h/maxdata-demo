import { byId, escapeHtml, setText } from './dom';

export function renderBundleHeader(project) {
  setText(byId('projName'), project.name);
  byId('projMeta').innerHTML = [project.id, project.site, project.facility].map(escapeHtml).join(' <span>|</span> ');
  setText(byId('projId'), project.id);
}
