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
    id: 'warm-creator',
    name: 'Warm Creator',
    subtitle: '暖白創作者 · 預設',
    mode: 'light',
    swatches: ['#fbf8f4', '#ffffff', '#e85d4a']
  },
  {
    id: 'fluent-light',
    name: 'Fluent Light',
    subtitle: 'Win11 清爽淺色',
    mode: 'light',
    swatches: ['#f3f6fb', '#ffffff', '#0067c0']
  },
  {
    id: 'github-light',
    name: 'GitHub Light',
    subtitle: 'GitHub 經典白',
    mode: 'light',
    swatches: ['#f6f8fa', '#ffffff', '#0969da']
  },
  {
    id: 'catppuccin-latte',
    name: 'Catppuccin Latte',
    subtitle: '貓布丁拿鐵淺色',
    mode: 'light',
    swatches: ['#eff1f5', '#ffffff', '#8839ef']
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    subtitle: '經典護眼米黃',
    mode: 'light',
    swatches: ['#fdf6e3', '#eee8d5', '#268bd2']
  },
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    subtitle: 'GitHub 暗夜藍黑',
    mode: 'dark',
    swatches: ['#0d1117', '#161b22', '#58a6ff']
  },
  {
    id: 'vscode-dark',
    name: 'VS Code Dark+',
    subtitle: 'VS Code 經典深灰',
    mode: 'dark',
    swatches: ['#1e1e1e', '#252526', '#3794ff']
  },
  {
    id: 'one-dark-pro',
    name: 'One Dark Pro',
    subtitle: 'Atom 經典暗黑',
    mode: 'dark',
    swatches: ['#282c34', '#2f343f', '#61afef']
  },
  {
    id: 'dracula',
    name: 'Dracula',
    subtitle: '吸血鬼紫粉暗黑',
    mode: 'dark',
    swatches: ['#282a36', '#313444', '#bd93f9']
  },
  {
    id: 'nord',
    name: 'Nord',
    subtitle: '北歐極光冷藍',
    mode: 'dark',
    swatches: ['#2e3440', '#3b4252', '#88c0d0']
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    subtitle: '東京之夜霓虹靛',
    mode: 'dark',
    swatches: ['#1a1b26', '#24283b', '#7aa2f7']
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    subtitle: '貓布丁摩卡深色',
    mode: 'dark',
    swatches: ['#1e1e2e', '#262637', '#cba6f7']
  }
]
