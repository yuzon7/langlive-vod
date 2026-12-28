import { useEffect, useState } from 'react'
import { Bell, FolderOpen, FolderSearch, Palette, RefreshCw, Save, Send } from 'lucide-react'
import type {
  AppSettings,
  FolderSyncResult,
  SystemHealth,
  ThemeId,
  VideoFormat,
  WebhookType
} from '../../../shared/types'
import { THEME_OPTIONS } from '../themes'

interface SettingsPageProps {
  settings: AppSettings
  health: SystemHealth
  onSave: (patch: Partial<AppSettings>) => Promise<void>
  onSelectTheme: (theme: ThemeId) => Promise<void>
  onPickOutputDir: () => Promise<string | null>
  onSyncFolders: (dir?: string) => Promise<FolderSyncResult>
  onTestWebhook: () => Promise<{ ok: boolean; detail: string }>
  onRefreshHealth: () => Promise<void>
}

const FORMAT_OPTIONS: VideoFormat[] = ['TS', 'MP4', 'FLV', 'MKV', 'MP3', 'M4A']

export function SettingsPage({
  settings,
  health,
  onSave,
  onSelectTheme,
  onPickOutputDir,
  onSyncFolders,
  onTestWebhook,
  onRefreshHealth
}: SettingsPageProps) {
  const [form, setForm] = useState<AppSettings>(settings)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    setForm((prev) => ({ ...prev, theme: settings.theme }))
  }, [settings.theme])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      await onSave(form)
      setNotice({ ok: true, text: '設定已儲存並立即生效' })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  const handleBrowse = async () => {
    const picked = await onPickOutputDir()
    if (!picked) {
      return
    }
    setForm((prev) => ({ ...prev, outputDir: picked }))
    setSaving(true)
    setNotice(null)
    try {
      await onSave({ outputDir: picked })
      const sync = await onSyncFolders(picked)
      setNotice({
        ok: true,
        text:
          sync.matched.length > 0 || sync.added.length > 0
            ? `錄影儲存資料夾已儲存（對應 ${sync.matched.length} 位既有主播，自動搜尋加入 ${sync.added.length} 位新主播）：${picked}`
            : `錄影儲存資料夾已儲存：${picked}`
      })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  const handleManualSyncFolders = async () => {
    setSaving(true)
    setNotice(null)
    try {
      const sync = await onSyncFolders(form.outputDir)
      setNotice({
        ok: true,
        text: `已掃描「${sync.scannedDir}」：共 ${sync.totalFolders} 個子資料夾，對應 ${sync.matched.length} 位既有主播，自動搜尋加入 ${sync.added.length} 位新主播`
      })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  const handleTestWebhook = async () => {
    setNotice(null)
    await onSave(form)
    const result = await onTestWebhook()
    setNotice({ ok: result.ok, text: result.detail })
  }

  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {notice && (
        <div className={`alert ${notice.ok ? 'alert-success' : 'alert-error'}`}>{notice.text}</div>
      )}

      <div className="panel-card">
        <div className="section-title">
          <Palette size={17} />
          系統外觀與配色（12 款精選主題）
        </div>
        <div className="theme-grid">
          {THEME_OPTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`theme-card ${form.theme === item.id ? 'active' : ''}`}
              onClick={() => {
                setForm((prev) => ({ ...prev, theme: item.id }))
                void onSelectTheme(item.id)
              }}
            >
              <div className="theme-swatches">
                {item.swatches.map((hex, idx) => (
                  <span
                    key={`${item.id}-${idx}`}
                    className="theme-dot"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <div>
                <div className="theme-card-name">{item.name}</div>
                <div className="theme-card-sub">{item.subtitle}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="panel-card">
        <div className="section-title">錄製與輸出設定</div>
        <div className="form-grid">
          <div className="field field-full">
            <label className="field-label">錄影儲存資料夾</label>
            <div className="row">
              <input
                className="input"
                value={form.outputDir}
                onChange={(e) => setForm({ ...form, outputDir: e.target.value })}
              />
              <button className="btn btn-ghost" type="button" onClick={() => void handleBrowse()}>
                <FolderOpen size={14} />
                選擇資料夾
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={saving}
                onClick={() => void handleManualSyncFolders()}
              >
                <FolderSearch size={14} />
                掃描對應主播
              </button>
            </div>
          </div>

          <div className="field">
            <label className="field-label">輸出格式（推薦 TS 防斷線損檔）</label>
            <select
              className="select"
              value={form.format}
              onChange={(e) => setForm({ ...form, format: e.target.value as VideoFormat })}
            >
              {FORMAT_OPTIONS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label">開播輪詢間隔（秒，最低 10 秒）</label>
            <input
              className="input"
              type="number"
              min={10}
              max={600}
              value={form.pollIntervalSec}
              onChange={(e) =>
                setForm({ ...form, pollIntervalSec: Math.max(10, Number(e.target.value) || 30) })
              }
            />
          </div>

          <div className="field">
            <label className="field-label">分段錄製每段長度（秒，最低 60 秒）</label>
            <input
              className="input"
              type="number"
              min={60}
              step={60}
              disabled={!form.segmentEnabled}
              value={form.segmentSeconds}
              onChange={(e) =>
                setForm({ ...form, segmentSeconds: Math.max(60, Number(e.target.value) || 1800) })
              }
            />
          </div>

          <div className="field">
            <label className="field-label">磁碟空間保護閾值（GB，低於此值自動停止錄製）</label>
            <input
              className="input"
              type="number"
              min={0}
              step={0.5}
              value={form.minDiskSpaceGb}
              onChange={(e) =>
                setForm({ ...form, minDiskSpaceGb: Math.max(0, Number(e.target.value) || 0) })
              }
            />
          </div>

          <div className="field field-full">
            <div className="row" style={{ flexWrap: 'wrap', gap: 18 }}>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={form.autoRemuxToMp4}
                  disabled={form.format !== 'TS'}
                  onChange={(e) => setForm({ ...form, autoRemuxToMp4: e.target.checked })}
                />
                錄製 TS 結束後自動無損轉檔為 MP4
              </label>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={form.deleteTsAfterRemux}
                  disabled={form.format !== 'TS' || !form.autoRemuxToMp4}
                  onChange={(e) => setForm({ ...form, deleteTsAfterRemux: e.target.checked })}
                />
                轉檔成功後刪除原始 TS 檔
              </label>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={form.segmentEnabled}
                  onChange={(e) => setForm({ ...form, segmentEnabled: e.target.checked })}
                />
                啟用分段錄製
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="panel-card">
        <div className="section-title">FFmpeg 與網路設定</div>
        <div className="form-grid">
          <div className="field field-full">
            <label className="field-label">
              FFmpeg 路徑（留空時自動優先使用軟體內建最新版 FFmpeg，其次系統 PATH）
            </label>
            <div className="row">
              <input
                className="input"
                value={form.ffmpegPath}
                onChange={(e) => setForm({ ...form, ffmpegPath: e.target.value })}
                placeholder="留空自動偵測內建 FFmpeg"
              />
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => void onRefreshHealth()}
              >
                <RefreshCw size={14} />
                重新檢測
              </button>
            </div>
            <span
              style={{
                fontSize: 12,
                color: health.ffmpegAvailable ? 'var(--success)' : 'var(--danger)'
              }}
            >
              {health.ffmpegAvailable
                ? `已偵測：${health.ffmpegVersion}`
                : health.ffmpegError || '尚未偵測到 FFmpeg'}
            </span>
          </div>

          <div className="field">
            <label className="field-label">Proxy 代理位址（選填，例如 http://127.0.0.1:7890）</label>
            <input
              className="input"
              value={form.proxyUrl}
              onChange={(e) => setForm({ ...form, proxyUrl: e.target.value })}
              placeholder="留空代表直連"
            />
          </div>

          <div className="field">
            <label className="field-label">浪Live Cookie（選填，平時免填即可錄製）</label>
            <input
              className="input"
              value={form.cookie}
              onChange={(e) => setForm({ ...form, cookie: e.target.value })}
              placeholder="留空代表不帶 Cookie"
            />
          </div>
        </div>
      </div>

      <div className="panel-card">
        <div className="section-title">
          <Bell size={16} />
          通知與視窗行為
        </div>
        <div className="form-grid">
          <div className="field field-full">
            <div className="row" style={{ flexWrap: 'wrap', gap: 18 }}>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={form.desktopNotify}
                  onChange={(e) => setForm({ ...form, desktopNotify: e.target.checked })}
                />
                啟用 Windows 原生桌面通知（開播／完成／異常）
              </label>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={form.minimizeToTray}
                  onChange={(e) => setForm({ ...form, minimizeToTray: e.target.checked })}
                />
                關閉視窗時縮至系統匣繼續背景監控與錄製
              </label>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={form.launchAtLogin}
                  onChange={(e) => setForm({ ...form, launchAtLogin: e.target.checked })}
                />
                開機時自動啟動 LangLive VOD（搭配系統匣可靜默背景監控）
              </label>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={form.webhook.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      webhook: { ...form.webhook, enabled: e.target.checked }
                    })
                  }
                />
                啟用 Webhook 外部推播
              </label>
            </div>
          </div>

          {form.webhook.enabled && (
            <>
              <div className="field">
                <label className="field-label">Webhook 類型</label>
                <select
                  className="select"
                  value={form.webhook.type}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      webhook: { ...form.webhook, type: e.target.value as WebhookType }
                    })
                  }
                >
                  <option value="discord">Discord Webhook</option>
                  <option value="telegram">Telegram Bot</option>
                  <option value="custom">自訂 JSON Webhook</option>
                </select>
              </div>

              {form.webhook.type === 'telegram' ? (
                <>
                  <div className="field">
                    <label className="field-label">Telegram Bot Token</label>
                    <input
                      className="input"
                      value={form.webhook.telegramBotToken}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          webhook: { ...form.webhook, telegramBotToken: e.target.value }
                        })
                      }
                      placeholder="123456:ABC-DEF..."
                    />
                  </div>
                  <div className="field field-full">
                    <label className="field-label">Telegram Chat ID</label>
                    <input
                      className="input"
                      value={form.webhook.telegramChatId}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          webhook: { ...form.webhook, telegramChatId: e.target.value }
                        })
                      }
                      placeholder="例如 123456789 或 -100..."
                    />
                  </div>
                </>
              ) : (
                <div className="field">
                  <label className="field-label">Webhook URL</label>
                  <input
                    className="input"
                    value={form.webhook.url}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        webhook: { ...form.webhook, url: e.target.value }
                      })
                    }
                    placeholder="https://discord.com/api/webhooks/..."
                  />
                </div>
              )}

              <div className="field field-full">
                <div>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => void handleTestWebhook()}
                  >
                    <Send size={14} />
                    儲存並發送測試通知
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-primary" type="submit" disabled={saving}>
          <Save size={15} />
          {saving ? '儲存中...' : '儲存設定'}
        </button>
      </div>
    </form>
  )
}
