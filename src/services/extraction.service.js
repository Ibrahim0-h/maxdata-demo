import { get, list } from './assets.service';
import { load } from './demo-api';

export async function getReviewSummary(dataset = 'assets') {
  const { rows } = await load(dataset);
  const linked = rows.filter((row) => row.source_path).length;
  const cited = rows.filter((row) => row.source_doc).length;
  return {
    all: rows.length,
    linked,
    unlinked: cited - linked,
    uncited: rows.length - cited,
    valid: rows.length, // demo status
    review: 0,
    exception: 0,
    duplicate: 0,
  };
}

/**
 * Every column of one row, as the inspector's read-only fields.
 *
 * @returns {Promise<Array<{field:string, key:string, value:string|number|null}>>}
 */
export async function getExtractedValues(id, dataset = 'assets') {
  const [{ columns }, row] = await Promise.all([list({}, dataset), get(id, dataset)]);
  return columns.map((column) => ({ field: column.label, key: column.key, value: row[column.key] }));
}

/**
 * Where the row was read: file and page are recorded, but no PDFs ship with the demo, so there is no preview.
 * path = that file in the bundle tree, null when the name did not match exactly one file.
 */
export async function getSourceDocument(id, dataset = 'assets') {
  const row = await get(id, dataset);
  return { fileName: row.source_doc, page: row.source_page, path: row.source_path };
}

export default { getReviewSummary, getExtractedValues, getSourceDocument };
