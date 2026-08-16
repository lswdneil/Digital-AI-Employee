import { useThemeContext } from '@/renderer/hooks/context/ThemeContext';

/**
 * 输入框聚焦环色 — D+B：聚焦用品牌红褐（--primary），非聚焦用中性灰（--border-base）
 * Input focus ring — D+B: focus uses brand red-brown, idle uses neutral border.
 */
export const useInputFocusRing = () => {
  const { theme } = useThemeContext();
  const isDarkTheme = theme === 'dark';

  return {
    activeBorderColor: 'var(--primary)',
    inactiveBorderColor: 'var(--border-base)',
    activeShadow: isDarkTheme
      ? '0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent)'
      : '0 0 0 3px color-mix(in srgb, var(--primary) 14%, transparent)',
  };
};
