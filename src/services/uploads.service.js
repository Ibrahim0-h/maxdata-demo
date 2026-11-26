import { config } from '../config';
import { endpoints } from './endpoints';
import { http, readStoredToken } from './http';
import { consumeEvents } from './sse';

export function getLimits() {
  return http.get(endpoints.uploadLimits());
}

export function selectionError(files, folder, limits) {
  const large = files.find((file) => file.size > limits.max_file_size_mb * 1024 * 1024);
  if (large) return `${large.webkitRelativePath || large.name} exceeds the ${limits.max_file_size_mb} MB file limit.`;
  if (!folder) return null;
  if (files.length > limits.max_folder_files) return `Select at most ${limits.max_folder_files} files per folder upload.`;
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > limits.max_folder_size_mb * 1024 * 1024) return `The folder exceeds the ${limits.max_folder_size_mb} MB total limit.`;
  return null;
}

export function upload(files, { folder, path, onProgress }) {
  const body = new FormData();
  for (const file of files) body.append(folder ? 'files' : 'file', file, folder ? file.webkitRelativePath : file.name);
  const url = new URL(`${config.apiBaseUrl}${folder ? endpoints.uploadFolder() : endpoints.uploadFile()}`, window.location.origin);
  if (path) url.searchParams.set('path', path);

  // XHR reports bytes sent and exposes the server's saving progress as SSE arrives.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let offset = 0;
    let buffer = '';
    let result;
    let error;
    xhr.open('POST', url);
    const token = readStoredToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'text/event-stream');
    xhr.upload.onprogress = (event) => onProgress({ phase: 'sending', progress: event.lengthComputable ? event.loaded / event.total : null });
    xhr.upload.onload = () => onProgress({ phase: 'saving', progress: null });
    const readEvents = () => {
      buffer += xhr.responseText.slice(offset);
      offset = xhr.responseText.length;
      buffer = consumeEvents(buffer, (type, data) => {
        if (type === 'progress') onProgress({ ...data, phase: 'saving' });
        if (type === 'completed') result = data;
        if (type === 'error') error = new Error(data.error_message);
      });
    };
    xhr.onprogress = () => {
      if (xhr.status === 200) {
        try { readEvents(); } catch (cause) { error = cause; }
      }
    };
    xhr.onload = () => {
      try {
        if (xhr.status !== 200) {
          let message = `Upload failed (${xhr.status}).`;
          try {
            const data = JSON.parse(xhr.responseText);
            message = data.error_message || data.detail || message;
          } catch { /* Non-JSON proxy errors keep the HTTP status. */ }
          throw new Error(message);
        }
        readEvents();
        if (error) throw error;
        if (!result) throw new Error('The upload ended before the server confirmed completion.');
        resolve(result);
      } catch (cause) { reject(cause); }
    };
    xhr.onerror = () => reject(new Error('The upload connection was interrupted.'));
    xhr.send(body);
  });
}
