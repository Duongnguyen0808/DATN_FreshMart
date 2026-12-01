import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

function getLocalAuth(): typeof import('expo-local-authentication') | null {
  if (Platform.OS === 'web') return null;
  try {
    return require('expo-local-authentication') as typeof import('expo-local-authentication');
  } catch {
    return null;
  }
}

const CREDENTIAL_KEY = 'freshmart_biometric_credentials';
const BIOMETRIC_ENABLED_KEY = 'freshmart_biometric_enabled';
const LAST_EMAIL_KEY = 'freshmart_last_login_email';

export interface SavedCredentials {
  email: string;
  password: string;
}

export interface BiometricCapability {
  supported: boolean;
  enrolled: boolean;
  hasFace: boolean;
  hasFingerprint: boolean;
  label: string;
}

const NATIVE_SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function saveLoginCredentials(email: string, password: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) return;

  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LAST_EMAIL_KEY, normalized);
      }
    } catch {
      // ignore storage errors
    }
    return;
  }

  try {
    await SecureStore.setItemAsync(
      CREDENTIAL_KEY,
      JSON.stringify({ email: normalized, password }),
      NATIVE_SECURE_OPTIONS,
    );
    await SecureStore.setItemAsync(LAST_EMAIL_KEY, normalized, NATIVE_SECURE_OPTIONS);
    const existingPref = await SecureStore.getItemAsync(BIOMETRIC_ENABLED_KEY);
    if (existingPref === null) {
      await SecureStore.setItemAsync(BIOMETRIC_ENABLED_KEY, 'true', NATIVE_SECURE_OPTIONS);
    }
  } catch (err) {
    console.warn('Could not save biometric credentials', err);
  }
}

export async function getSavedCredentials(): Promise<SavedCredentials | null> {
  if (Platform.OS === 'web') return null;
  try {
    const raw = await SecureStore.getItemAsync(CREDENTIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCredentials>;
    if (typeof parsed.email === 'string' && typeof parsed.password === 'string' && parsed.email && parsed.password) {
      return { email: parsed.email, password: parsed.password };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getLastSavedEmail(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem(LAST_EMAIL_KEY) : null;
    } catch {
      return null;
    }
  }
  try {
    return await SecureStore.getItemAsync(LAST_EMAIL_KEY);
  } catch {
    return null;
  }
}

export async function clearSavedCredentials(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(LAST_EMAIL_KEY);
      }
    } catch {
      // ignore
    }
    return;
  }
  try {
    await SecureStore.deleteItemAsync(CREDENTIAL_KEY);
    await SecureStore.deleteItemAsync(LAST_EMAIL_KEY);
  } catch {
    // ignore
  }
}

export async function isBiometricLoginEnabled(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const val = await SecureStore.getItemAsync(BIOMETRIC_ENABLED_KEY);
    return val !== 'false';
  } catch {
    return true;
  }
}

export async function setBiometricLoginEnabled(enabled: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await SecureStore.setItemAsync(
      BIOMETRIC_ENABLED_KEY,
      enabled ? 'true' : 'false',
      NATIVE_SECURE_OPTIONS,
    );
  } catch {
    // ignore
  }
}

export async function getBiometricCapabilities(): Promise<BiometricCapability> {
  const LocalAuthentication = getLocalAuth();
  if (!LocalAuthentication) {
    return { supported: false, enrolled: false, hasFace: false, hasFingerprint: false, label: 'Sinh trắc học' };
  }
  try {
    const [hasHardware, isEnrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const hasFace = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    const hasFingerprint = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
    const label = hasFace
      ? Platform.OS === 'ios'
        ? 'Face ID'
        : 'Quét khuôn mặt'
      : hasFingerprint
      ? Platform.OS === 'ios'
        ? 'Touch ID'
        : 'Vân tay'
      : 'Sinh trắc học';

    return {
      supported: hasHardware,
      enrolled: isEnrolled,
      hasFace,
      hasFingerprint,
      label,
    };
  } catch {
    return { supported: false, enrolled: false, hasFace: false, hasFingerprint: false, label: 'Sinh trắc học' };
  }
}

export async function authenticateWithBiometrics(label = 'Khuôn mặt'): Promise<{ success: boolean; error?: string }> {
  const LocalAuthentication = getLocalAuth();
  if (!LocalAuthentication) {
    return { success: false, error: 'Đăng nhập sinh trắc học chỉ hỗ trợ trên thiết bị iOS và Android.' };
  }
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: `Dùng ${label} để đăng nhập FreshMart Ops`,
      cancelLabel: 'Nhập mật khẩu',
      fallbackLabel: 'Dùng mật mã máy',
      disableDeviceFallback: false,
    });
    if (res.success) {
      return { success: true };
    }
    return { success: false, error: res.error };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Không thể xác thực sinh trắc học.' };
  }
}
