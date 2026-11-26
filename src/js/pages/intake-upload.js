import { services } from '../../services';
import { byId, escapeHtml, setText } from '../shared/dom';

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

export function initUpload({ selectedPath, onUploaded }) {
  const dialog = byId('uploadDialog');
  let folder = false;
  let limits = null;
  let busy = false;
  let finished = false;
  const input = () => byId(folder ? 'uploadFolderInput' : 'uploadFileInput');

  function checkSelection() {
    const files = Array.from(input().files);
    const error = limits ? services.uploads.selectionError(files, folder, limits) : null;
    setText(byId('uploadSelection'), error || (files.length ? `${files.length} file(s), ${mb(files.reduce((sum, file) => sum + file.size, 0))}` : 'Nothing selected.'));
    byId('uploadSelection').classList.toggle('md-state--error', Boolean(error));
    byId('uploadSubmit').disabled = busy || finished || !limits || !files.length || Boolean(error);
    return !error && limits && files.length;
  }

  function setBusy(value) {
    busy = value;
    ['uploadClose', 'uploadPath', 'uploadFileInput', 'uploadFolderInput'].forEach((id) => { byId(id).disabled = value; });
    checkSelection();
  }

  async function open(isFolder, path) {
    folder = isFolder;
    limits = null;
    finished = false;
    byId('uploadForm').reset();
    byId('uploadPath').value = path;
    byId('uploadFileLabel').hidden = folder;
    byId('uploadFolderLabel').hidden = !folder;
    byId('uploadProgress').hidden = true;
    byId('uploadResults').innerHTML = '';
    setText(byId('uploadTitle'), folder ? 'Upload folder' : 'Upload file');
    setText(byId('uploadLimits'), 'Loading upload limits…');
    setText(byId('uploadStatus'), '');
    byId('uploadStatus').classList.remove('md-state--error');
    setBusy(false);
    dialog.showModal();
    try {
      limits = await services.uploads.getLimits();
      setText(byId('uploadLimits'), `File: ${limits.max_file_size_mb} MB maximum. Folder: ${limits.max_folder_size_mb} MB and ${limits.max_folder_files} files maximum.`);
      checkSelection();
    } catch (error) {
      setText(byId('uploadLimits'), 'Upload limits could not be loaded. Close and reopen to retry.');
      setText(byId('uploadStatus'), error.message);
      byId('uploadStatus').classList.add('md-state--error');
    }
  }

  function showProgress(data) {
    const bar = byId('uploadProgress');
    bar.hidden = false;
    if (data.progress == null) bar.removeAttribute('value');
    else bar.value = data.progress * 100;
    const percent = data.progress == null ? '' : ` ${Math.round(data.progress * 100)}%`;
    setText(byId('uploadStatus'), data.phase === 'sending'
      ? `Sending files…${percent}`
      : `Saving files…${percent}${data.filename ? ` · ${data.filename}` : ''}${data.files_total != null ? ` · ${data.files_completed}/${data.files_total} files` : ''}`);
  }

  byId('btnAddFolder').addEventListener('click', () => open(true, ''));
  byId('btnUploadFile').addEventListener('click', () => open(false, selectedPath() || ''));
  byId('uploadClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  ['uploadFileInput', 'uploadFolderInput'].forEach((id) => byId(id).addEventListener('change', () => {
    finished = false;
    checkSelection();
  }));
  byId('uploadForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !checkSelection()) return;
    const files = Array.from(input().files);
    const path = byId('uploadPath').value.trim();
    byId('uploadResults').innerHTML = '';
    byId('uploadStatus').classList.remove('md-state--error');
    setBusy(true);
    try {
      const result = await services.uploads.upload(files, { folder, path, onProgress: showProgress });
      finished = true;
      const saved = folder ? result.files : [result];
      const archiveErrors = saved.flatMap((file) => file.archives || []).filter((archive) => archive.error);
      byId('uploadProgress').value = 100;
      setText(byId('uploadStatus'), `Uploaded ${saved.length} file(s), ${mb(result.size_bytes)}.${archiveErrors.length ? ' Some archives could not be unpacked; see details below.' : ''}`);
      byId('uploadResults').innerHTML = saved.map((file) => `<li>${escapeHtml(file.filename)} · ${mb(file.size_bytes)}${(file.archives || []).map((archive) => `<div class="${archive.error ? 'md-state--error' : ''}">${escapeHtml(archive.filename)}: ${escapeHtml(archive.error || 'Unpacked')}</div>`).join('')}</li>`).join('');
      const uploadedPath = folder ? [path, files[0].webkitRelativePath.split('/')[0]].filter(Boolean).join('/') : path;
      try { await onUploaded(uploadedPath); }
      catch (error) { setText(byId('uploadStatus'), `Upload saved. Could not refresh the file list: ${error.message}`); }
    } catch (error) {
      setText(byId('uploadStatus'), error.message);
      byId('uploadStatus').classList.add('md-state--error');
    } finally {
      setBusy(false);
    }
  });
}
