/**
 * Number / time formatting used across the intake and review screens.
 */
export const formatNumber = (value) => Number(value || 0).toLocaleString('en-US');

export const percent = (part, total) => (!total ? 0 : Math.round((part / total) * 100));

export const formatEta = (seconds) => {
  if (!seconds || seconds <= 0) return 'Done';
  return `${seconds} second${seconds === 1 ? '' : 's'} remaining`;
};

export const formatMinutes = (minutes) => `~ ${formatNumber(minutes)} minutes`;

export const formatCount = (count, singular, plural = `${singular}s`) =>
  `${formatNumber(count)} ${Number(count) === 1 ? singular : plural}`;
