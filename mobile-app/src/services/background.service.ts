import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { apiClient, ensureFreshMobileSession, getActiveStoreId, initApiConfig } from './api';
import { dispatchDeduplicatedAlertNotification } from './notification.service';

export const BACKGROUND_SYNC_TASK = 'com.freshmart.retail.ops.background-sync';

const isExpoGoClient = Constants.appOwnership === 'expo' || Constants.executionEnvironment === 'storeClient';

function getBackgroundModules(): {
  TaskManager: typeof import('expo-task-manager');
  BackgroundTask: typeof import('expo-background-task');
} | null {
  if (Platform.OS === 'web' || isExpoGoClient) return null;
  try {
    // Lazy require avoids crashing Expo Go if native background modules are absent.
    const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager');
    const BackgroundTask = require('expo-background-task') as typeof import('expo-background-task');
    return { TaskManager, BackgroundTask };
  } catch {
    return null;
  }
}

const bgModules = getBackgroundModules();
if (bgModules && !bgModules.TaskManager.isTaskDefined(BACKGROUND_SYNC_TASK)) {
  const { TaskManager, BackgroundTask } = bgModules;
  TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
    try {
      await initApiConfig();
      const token = await ensureFreshMobileSession();
      if (!token) {
        return BackgroundTask.BackgroundTaskResult.Success;
      }

      const activeStoreId = await getActiveStoreId();
      const [monitor, risks] = await Promise.all([
        apiClient<{ alerts?: Array<{ id: string; message?: string; status?: string }> }>(
          `/iot/access/monitor${activeStoreId ? `?storeId=${encodeURIComponent(activeStoreId)}` : ''}`,
        ).catch(() => null),
        apiClient<{ items?: Array<{ lotId?: string; productName?: string; daysRemaining?: number }> }>(
          '/forecasts/fefo-risks?days=3',
        ).catch(() => null),
      ]);

      const openAlerts = (monitor?.alerts ?? []).filter((a) => a.status !== 'RESOLVED');
      if (openAlerts.length > 0) {
        const latest = openAlerts[0]!;
        await dispatchDeduplicatedAlertNotification({
          dedupeKey: `bg-iot-${latest.id}`,
          title: 'Cảnh báo an ninh kho',
          body: latest.message || 'Phát hiện sự kiện bất thường tại cửa kho FreshMart.',
          targetRoute: '/(tabs)/iot',
        });
      }

      const urgentLots = (risks?.items ?? []).filter((r) => (r.daysRemaining ?? 99) <= 2);
      if (urgentLots.length > 0) {
        const first = urgentLots[0]!;
        await dispatchDeduplicatedAlertNotification({
          dedupeKey: `bg-fefo-${first.lotId ?? first.productName ?? 'lot'}`,
          title: `Cảnh báo cận hạn (${urgentLots.length} lô)`,
          body: `${first.productName ?? 'Sản phẩm'} sắp hết hạn (còn ${first.daysRemaining ?? 0} ngày).`,
          targetRoute: '/(tabs)/alerts',
        });
      }

      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function registerBackgroundSyncTask(): Promise<void> {
  if (!bgModules) return;
  try {
    const { TaskManager, BackgroundTask } = bgModules;
    const status = await BackgroundTask.getStatusAsync();
    if (status === BackgroundTask.BackgroundTaskStatus.Restricted) return;

    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (!alreadyRegistered) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: 15,
      });
    }
  } catch {
    // Gracefully ignored in unsupported environments
  }
}
