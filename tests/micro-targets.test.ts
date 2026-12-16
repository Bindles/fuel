import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { backupJson } from '../src/lib/export';
import {
  emptyState,
  hydrate,
  hydrateMirror,
  importState,
  microTargets,
  migrate,
  setMicroTargets,
} from '../src/lib/store';

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: () => undefined,
    },
  });
  hydrate({ entries: [] });
});

afterEach(() => {
  hydrate(emptyState());
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

describe('custom micronutrient target storage', () => {
  test('a fresh profile has no custom targets', () => {
    expect(microTargets()).toEqual({});
  });

  test('migration keeps only positive finite values and clamps the ceiling', () => {
    const state = migrate({
      settings: {
        microTargets: {
          calcium: 1_200,
          iron: 0,
          zinc: -4,
          vitaminD: '15',
          folate: 99_999,
          unknown: 20,
        },
      },
    });
    expect(state.settings.microTargets).toEqual({ calcium: 1_200, folate: 5_000 });
  });

  test('saving replaces the set and drops invalid entries', () => {
    setMicroTargets({ calcium: 1_200.126, iron: 0, vitaminD: 15 });
    expect(microTargets()).toEqual({ calcium: 1_200.13, vitaminD: 15 });

    setMicroTargets({});
    expect(microTargets()).toEqual({});
  });

  test('a target that rounds to zero is dropped, not stored as zero', () => {
    setMicroTargets({ calcium: 0.001 });
    expect(microTargets()).toEqual({});
  });

  test('backups keep targets and import restores them', () => {
    setMicroTargets({ calcium: 1_200, vitaminD: 25 });
    const payload = JSON.parse(backupJson()) as {
      state: { settings: { microTargets: unknown } };
    };
    expect(payload.state.settings.microTargets).toEqual({ calcium: 1_200, vitaminD: 25 });

    hydrate({ entries: [] });
    expect(microTargets()).toEqual({});

    importState(payload.state);
    expect(microTargets()).toEqual({ calcium: 1_200, vitaminD: 25 });
  });

  test('a clean old mirror without the field is migrated instead of trusted', () => {
    const old = JSON.parse(JSON.stringify(emptyState())) as {
      settings: Record<string, unknown>;
    };
    delete old.settings.microTargets;
    hydrateMirror(old);
    expect(microTargets()).toEqual({});
  });
});
