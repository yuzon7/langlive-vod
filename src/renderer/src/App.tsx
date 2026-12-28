import { useEffect, useState } from 'react'
import { FolderOpen, Palette, Radio, ScrollText, Settings } from 'lucide-react'
import type { AppSettings, LogEntry, RoomItem, SystemHealth, ThemeId } from '../../shared/types'
import { LogsPage } from './pages/LogsPage'
import { RoomsPage } from './pages/RoomsPage'
import { SettingsPage } from './pages/SettingsPage'
import { THEME_OPTIONS } from './themes'

type TabKey = 'rooms' | 'logs' | 'settings'

export default function App() {
  const [tab, setTab] = useState<TabKey>('rooms')
  const [rooms, setRooms] = useState<RoomItem[]>([])
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [health, setHealth] = useState<SystemHealth>({
    ffmpegAvailable: false,
    freeDiskGb: 0,
    diskWarning: false
  })

  const activeTheme: ThemeId = settings?.theme ?? 'warm-creator'

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme)
  }, [activeTheme])

  useEffect(() => {
    const api = window.langliveApi
    void Promise.all([
      api.listRooms(),
      api.getSettings(),
      api.getSystemHealth(),
      api.listLogs()
    ]).then(([r, s, h, l]) => {
      setRooms(r)
      setSettings(s)
      setHealth(h)
      setLogs(l)
    })

    const offRooms = api.onRoomsUpdated(setRooms)
    const offLogs = api.onLogAppended((entry) => {
      setLogs((prev) => [entry, ...prev].slice(0, 500))
    })
    const offHealth = api.onHealthUpdated(setHealth)

    return () => {
      offRooms()
      offLogs()
      offHealth()
    }
  }, [])

  const handleThemeChange = async (nextTheme: ThemeId) => {
    document.documentElement.setAttribute('data-theme', nextTheme)
    setSettings((prev) => (prev ? { ...prev, theme: nextTheme } : prev))
    const updated = await window.langliveApi.updateSettings({ theme: nextTheme })
    setSettings(updated)
  }

  const recordingCount = rooms.filter((r) => r.status === 'recording').length
  const errorLogCount = logs.filter((l) => l.level === 'error').length

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-left">
          <div className="brand">
            <span className="brand-icon">
              <Radio size={20} />
            </span>
            <div>
              <div className="brand-title">LangLive VOD</div>
              <div className="brand-sub">輕鬆自動備份每一場精彩直播</div>
            </div>
          </div>

          <nav className="nav-pills" aria-label="主導覽">
            <button
              type="button"
              className={`nav-pill ${tab === 'rooms' ? 'active' : ''}`}
              onClick={() => setTab('rooms')}
            >
              <Radio size={15} />
              主播監控
              {recordingCount > 0 && <span className="nav-count">{recordingCount}</span>}
            </button>

            <button
              type="button"
              className={`nav-pill ${tab === 'logs' ? 'active' : ''}`}
              onClick={() => setTab('logs')}
            >
              <ScrollText size={15} />
              執行日誌
              {errorLogCount > 0 && <span className="nav-count">{errorLogCount}</span>}
            </button>

            <button
              type="button"
              className={`nav-pill ${tab === 'settings' ? 'active' : ''}`}
              onClick={() => setTab('settings')}
            >
              <Settings size={15} />
              系統設定
            </button>
          </nav>
        </div>

        <div className="header-right">
          <label className="theme-quick-wrap" title="快速切換系統配色">
            <Palette size={14} />
            <select
              className="theme-quick-select"
              aria-label="切換系統配色"
              value={activeTheme}
              onChange={(e) => void handleThemeChange(e.target.value as ThemeId)}
            >
              <optgroup label="淺色主題">
                {THEME_OPTIONS.filter((t) => t.mode === 'light').map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="深色開發主題">
                {THEME_OPTIONS.filter((t) => t.mode === 'dark').map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          {settings && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void window.langliveApi.openFolder(settings.outputDir)}
            >
              <FolderOpen size={14} />
              錄影目錄
            </button>
          )}

          {settings?.minimizeToTray && <span className="tray-pill">系統匣監控中</span>}
        </div>
      </header>

      <main className="page-content">
        {tab === 'rooms' && (
          <RoomsPage
            rooms={rooms}
            health={health}
            defaultOutputDir={settings?.outputDir ?? ''}
            onAddRoom={async (input) => {
              await window.langliveApi.addRoom(input)
            }}
            onRemoveRoom={(id) => window.langliveApi.removeRoom(id)}
            onToggleMonitor={async (id, enabled) => {
              await window.langliveApi.toggleMonitor(id, enabled)
            }}
            onStartManual={async (id) => {
              await window.langliveApi.startManualRecord(id)
            }}
            onStopRecord={async (id) => {
              await window.langliveApi.stopRecord(id)
            }}
            onOpenFolder={(path) => window.langliveApi.openFolder(path)}
          />
        )}

        {tab === 'logs' && (
          <LogsPage
            logs={logs}
            onClearLogs={async () => {
              await window.langliveApi.clearLogs()
              setLogs([])
            }}
          />
        )}

        {tab === 'settings' && settings && (
          <SettingsPage
            settings={settings}
            health={health}
            onSave={async (patch) => {
              const updated = await window.langliveApi.updateSettings(patch)
              setSettings(updated)
            }}
            onSelectTheme={handleThemeChange}
            onPickOutputDir={() => window.langliveApi.pickOutputDir()}
            onTestWebhook={() => window.langliveApi.testWebhook()}
            onRefreshHealth={async () => {
              const h = await window.langliveApi.getSystemHealth()
              setHealth(h)
            }}
          />
        )}
      </main>
    </div>
  )
}
