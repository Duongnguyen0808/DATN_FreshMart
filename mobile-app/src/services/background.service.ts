import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import { apiClient, ensureFreshMobileSession, getActiveStoreId, initApiConfig } from './api';
import { dispatchDeduplicatedAlertNotification } from './notification.service';

export const BACKGROUND_SYNC_TASK = 'com.freshmart.retail.ops.background-sync';

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(BACKGROUND_SYNC_TASK)) {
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
  if (Platform.OS === 'web') return;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status === BackgroundTask.BackgroundTaskStatus.Restricted) return;

    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (!alreadyRegistered) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: 15,
      });
    }
  } catch {
    // Gracefully ignored in Expo Go or simulators where background task scheduling is unsupported
  }
}
