import * as Updates from 'expo-updates';

import { installUpdateNow } from '@/lib/use-update-check';

jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
}));

const updates = Updates as jest.Mocked<typeof Updates> & { isEnabled: boolean };

beforeEach(() => {
  jest.clearAllMocks();
  updates.isEnabled = true;
});

describe('installUpdateNow', () => {
  it('downloads a newer update and restarts into it', async () => {
    updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true } as never);
    updates.fetchUpdateAsync.mockResolvedValue({ isNew: true } as never);
    await expect(installUpdateNow()).resolves.toBe(true);
    expect(updates.fetchUpdateAsync).toHaveBeenCalled();
    expect(updates.reloadAsync).toHaveBeenCalled();
  });

  it('leaves the app alone when it already runs the newest update', async () => {
    updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false } as never);
    await expect(installUpdateNow()).resolves.toBe(false);
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('gives up quietly when offline', async () => {
    updates.checkForUpdateAsync.mockRejectedValue(new Error('offline'));
    await expect(installUpdateNow()).resolves.toBe(false);
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('does nothing where updates are off (development builds)', async () => {
    updates.isEnabled = false;
    await expect(installUpdateNow()).resolves.toBe(false);
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });
});
