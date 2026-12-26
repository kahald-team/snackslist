import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Persists all months in one JSON file, replacing it atomically after each save. */
export function createStore(file) {
  mkdirSync(dirname(file), { recursive: true });
  let state = { periods: {} };
  try {
    state = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    // Stop on a damaged file instead of replacing it with an empty one.
    if (error.code !== 'ENOENT') {
      throw new Error(`Không đọc được ${file}: ${error.message}`, { cause: error });
    }
  }
  const periods = new Map(Object.entries(state.periods || {}));

  return {
    get: (key) => structuredClone(periods.get(key)),
    put(period) {
      const next = {
        ...state,
        periods: { ...Object.fromEntries(periods), [period.key]: period },
        updatedAt: new Date().toISOString(),
      };
      const temporary = `${file}.tmp`;
      writeFileSync(temporary, JSON.stringify(next, null, 2), 'utf8');
      renameSync(temporary, file);
      periods.set(period.key, structuredClone(period));
    },
  };
}
