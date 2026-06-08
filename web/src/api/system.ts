import type {
  KernelExtra,
  SmartReport,
  SpeedTestResult,
  SystemSnapshot,
  SystemStatic,
  SystemDynamic,
  ThermalSnapshot,
  WanInfo,
} from '@kylymba/shared';
import { api } from './client';

export const system = {
  health(): Promise<{ ok: boolean; timestamp: string; host: string; uptime: number }> {
    return api.get<{ ok: boolean; timestamp: string; host: string; uptime: number }>(
      '/system/health',
    );
  },
  snapshot(signal?: AbortSignal): Promise<SystemSnapshot> {
    return api.get<SystemSnapshot>('/system/snapshot', signal);
  },
  static(signal?: AbortSignal): Promise<SystemStatic> {
    return api.get<SystemStatic>('/system/static', signal);
  },
  dynamic(signal?: AbortSignal): Promise<SystemDynamic> {
    return api.get<SystemDynamic>('/system/dynamic', signal);
  },
  wan(signal?: AbortSignal): Promise<WanInfo> {
    return api.get<WanInfo>('/system/wan', signal);
  },
  thermal(signal?: AbortSignal): Promise<ThermalSnapshot> {
    return api.get<ThermalSnapshot>('/system/thermal', signal);
  },
  kernel(signal?: AbortSignal): Promise<KernelExtra> {
    return api.get<KernelExtra>('/system/kernel', signal);
  },
  smart(device: string, signal?: AbortSignal): Promise<SmartReport> {
    return api.get<SmartReport>(
      `/system/smart/${encodeURIComponent(device)}`,
      signal,
    );
  },
  speedtestStart(force = false): Promise<SpeedTestResult> {
    return api.post<SpeedTestResult>('/system/speedtest', { force });
  },
  speedtestLatest(signal?: AbortSignal): Promise<SpeedTestResult | null> {
    return api.get<SpeedTestResult | null>('/system/speedtest', signal);
  },
};
