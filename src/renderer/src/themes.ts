import type { ThemeId } from '../../shared/types'

export interface ThemeMeta {
  id: ThemeId
  name: string
  subtitle: string
  mode: 'light' | 'dark'
  swatches: [string, string, string]
}

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'dark-sunset',
    name: '極夜落日',
    subtitle: '極夜暮霞 · 預設',
    mode: 'dark',
    swatches: ['#0e0c12', '#17131e', '#ff8a65']
  },
  {
    id: 'warm-creator',
    name: '暖陽奶油白',
    subtitle: '柔和暖白淺色',
    mode: 'light',
    swatches: ['#fbf8f4', '#ffffff', '#e85d4a']
  },
  {
    id: 'fluent-light',
    name: '清爽天空藍',
    subtitle: '明亮簡約藍白',
    mode: 'light',
    swatches: ['#f3f6fb', '#ffffff', '#0067c0']
  },
  {
    id: 'github-light',
    name: '極簡純淨白',
    subtitle: '俐落乾淨白底',
    mode: 'light',
    swatches: ['#f6f8fa', '#ffffff', '#0969da']
  },
  {
    id: 'catppuccin-latte',
    name: '薰衣草拿鐵',
    subtitle: '淡雅粉紫淺色',
    mode: 'light',
    swatches: ['#eff1f5', '#ffffff', '#8839ef']
  },
  {
    id: 'solarized-light',
    name: '護眼暖米紙',
    subtitle: '柔和米黃閱讀風',
    mode: 'light',
    swatches: ['#fdf6e3', '#eee8d5', '#268bd2']
  },
  {
    id: 'github-dark',
    name: '午夜深海藍',
    subtitle: '沉穩藍黑夜色',
    mode: 'dark',
    swatches: ['#0d1117', '#161b22', '#58a6ff']
  },
  {
    id: 'vscode-dark',
    name: '經典炭灰黑',
    subtitle: '耐看低反差深灰',
    mode: 'dark',
    swatches: ['#1e1e1e', '#252526', '#3794ff']
  },
  {
    id: 'one-dark-pro',
    name: '柔和石墨灰',
    subtitle: '舒適護眼灰黑',
    mode: 'dark',
    swatches: ['#282c34', '#2f343f', '#61afef']
  },
  {
    id: 'dracula',
    name: '夢幻霓虹紫',
    subtitle: '暗夜紫粉活力風',
    mode: 'dark',
    swatches: ['#282a36', '#313444', '#bd93f9']
  },
  {
    id: 'nord',
    name: '北歐冰川藍',
    subtitle: '清冷霧藍深色',
    mode: 'dark',
    swatches: ['#2e3440', '#3b4252', '#88c0d0']
  },
  {
    id: 'tokyo-night',
    name: '東京星夜藍',
    subtitle: '微光靛藍夜景',
    mode: 'dark',
    swatches: ['#1a1b26', '#24283b', '#7aa2f7']
  },
  {
    id: 'catppuccin-mocha',
    name: '香草摩卡黑',
    subtitle: '溫潤粉紫深色',
    mode: 'dark',
    swatches: ['#1e1e2e', '#262637', '#cba6f7']
  }
]
