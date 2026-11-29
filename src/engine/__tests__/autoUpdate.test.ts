import { describe, expect, it, vi } from 'vitest';
import { createAutoUpdateController } from '../../pwa/autoUpdate';

describe('PWA smart auto-update controller', () => {
  it('does not reload on initial service worker claim (first visit)', () => {
    const reload = vi.fn();
    const ctrl = createAutoUpdateController(reload, false);
    ctrl.onControllerChange();
    expect(reload).not.toHaveBeenCalled();
    expect(ctrl.isPending()).toBe(false);
  });

  it('reloads immediately on update when unblocked (Map / Zen / Wordle)', () => {
    const reload = vi.fn();
    const ctrl = createAutoUpdateController(reload, true);
    ctrl.onControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ctrl.isPending()).toBe(false);
  });

  it('defers reload while mid-Saga-level and reloads when returning to Map', () => {
    const reload = vi.fn();
    const ctrl = createAutoUpdateController(reload, true);
    ctrl.setReloadBlocked(true);
    ctrl.onControllerChange();
    expect(reload).not.toHaveBeenCalled();
    expect(ctrl.isPending()).toBe(true);

    ctrl.setReloadBlocked(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ctrl.isPending()).toBe(false);
  });

  it('flushes a deferred update cleanly on Next Level boundary', () => {
    const reload = vi.fn();
    const ctrl = createAutoUpdateController(reload, true);
    ctrl.setReloadBlocked(true);
    ctrl.onControllerChange();
    expect(ctrl.flushPendingUpdate()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ctrl.flushPendingUpdate()).toBe(false);
  });
});
