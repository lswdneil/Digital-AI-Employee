/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ICssTheme } from '@/common/config/storage.ts';

import {
  defaultThemeCover,
  skylineCover,
  zephyrCover,
  purityCover,
  frostMoonCover,
  oceanDeepCover,
  darkInkCover,
  piTealCover,
} from './themeCovers.ts';

// Theme CSS loaded as raw strings via Vite ?raw imports
import defaultCss from './presets/default.css?raw';
import skylineCss from './presets/skyline.css?raw';
import zephyrCss from './presets/zephyr.css?raw';
import purityCss from './presets/purity.css?raw';
import frostMoonCss from './presets/frost-moon.css?raw';
import oceanDeepCss from './presets/ocean-deep.css?raw';
import darkInkCss from './presets/dark-ink.css?raw';
import piTealCss from './presets/pi-teal.css?raw';

/**
 * 默认主题 ID / Default theme ID
 */
export const DEFAULT_THEME_ID = 'default-theme';

/**
 * 预设 CSS 主题列表 / Preset CSS themes list
 */
export const PRESET_THEMES: ICssTheme[] = [
  {
    id: DEFAULT_THEME_ID,
    name: 'Default',
    name_i18n: { 'zh-CN': '默认', 'en-US': 'Default' },
    is_preset: true,
    cover: defaultThemeCover,
    css: defaultCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'skyline',
    name: 'Skyline',
    name_i18n: { 'zh-CN': '霁蓝', 'en-US': 'Skyline' },
    is_preset: true,
    cover: skylineCover,
    css: skylineCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'zephyr',
    name: 'Zephyr',
    name_i18n: { 'zh-CN': '晴空', 'en-US': 'Zephyr' },
    is_preset: true,
    cover: zephyrCover,
    css: zephyrCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'purity',
    name: 'Purity',
    name_i18n: { 'zh-CN': '素白', 'en-US': 'Purity' },
    is_preset: true,
    cover: purityCover,
    css: purityCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'frost-moon',
    name: 'Frost Moon',
    name_i18n: { 'zh-CN': '霜月', 'en-US': 'Frost Moon' },
    is_preset: true,
    cover: frostMoonCover,
    css: frostMoonCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'ocean-deep',
    name: 'Ocean Deep',
    name_i18n: { 'zh-CN': '沧海', 'en-US': 'Ocean Deep' },
    is_preset: true,
    cover: oceanDeepCover,
    css: oceanDeepCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'dark-ink',
    name: 'Dark Ink',
    name_i18n: { 'zh-CN': '玄墨', 'en-US': 'Dark Ink' },
    is_preset: true,
    cover: darkInkCover,
    css: darkInkCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'pi-teal',
    name: 'Pi Teal',
    name_i18n: { 'zh-CN': 'Pi 青绿', 'en-US': 'Pi Teal' },
    is_preset: true,
    cover: piTealCover,
    css: piTealCss,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
];
