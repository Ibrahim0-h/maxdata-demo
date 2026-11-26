import { bundle, load } from './demo-api';

/**
 * Rows of one dataset of the open bundle, filtered. Nothing tracks review state: every row shows as valid (green).
 * dataset = 'assets' or any other in the manifest (jobplans, spareparts, ...), all shaped {columns, rows}.
 *
 * @returns {Promise<{columns: Array<{key:string,label:string}>, items: Array<object>, total: number}>}
 */
export async function list({ status = 'all', search = '' } = {}, dataset = 'assets') {
  const { columns, rows } = await load(dataset);
  const visibleColumns = columns.filter(({ key }) =>
    rows.some((row) => row[key] != null && (key !== 'id' || row.id !== row.asset_id))
  );
  const term = search.trim().toLowerCase();
  const matches = (row) => visibleColumns.some((column) => String(row[column.key] ?? '').toLowerCase().includes(term));
  const items = status === 'all' || status === 'valid' ? rows.filter((row) => !term || matches(row)) : [];
  return { columns: visibleColumns, items, total: items.length };
}

export async function get(id, dataset = 'assets') {
  return (await load(dataset)).rows.find((row) => row.id === id);
}

/**
 * Fake push to IBM Maximo: answers after a short wait as if every row went in.
 */
export async function importToMaximo(ids) {
  await new Promise((resolve) => window.setTimeout(resolve, 1200));
  return { imported: ids.length };
}

/**
 * Review report download descriptor: { fileName, mimeType, content }, a CSV of the rows the table shows.
 */
export async function exportReviewReport(filters = {}, dataset = 'assets') {
  const bundleId = bundle.id;
  const { columns, items } = await list(filters, dataset);
  const rows = [columns.map((column) => column.label), ...items.map((row) => columns.map((column) => row[column.key]))];
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

  return {
    fileName: `MaxData_${bundleId}_${dataset}.csv`,
    mimeType: 'text/csv;charset=utf-8',
    content: `\uFEFF${csv}`, // BOM, so Excel reads UTF-8 (Arabic file names)
  };
}

export default { list, get, importToMaximo, exportReviewReport };
