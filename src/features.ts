interface AppConfig {
  practice: 'local' | 'remote';
  discard: 'local' | 'remote';
  photo: boolean;
}

declare global {
  interface Window { MAHJONG_CONFIG?: Partial<AppConfig> }
}

// The static edition must never contact an API unless explicitly configured.
const config = typeof window === 'undefined' ? undefined : window.MAHJONG_CONFIG;
export const features: Readonly<AppConfig> = {
  practice: config?.practice === 'remote' ? 'remote' : 'local',
  discard: config?.discard === 'remote' ? 'remote' : 'local',
  photo: config?.photo === true,
};
