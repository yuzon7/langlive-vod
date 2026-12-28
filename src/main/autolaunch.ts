import { app } from 'electron'

export function resolveLaunchExecutablePath(
  env: NodeJS.ProcessEnv = process.env,
  execPath: string = process.execPath
): string {
  const portableExe = env['PORTABLE_EXECUTABLE_FILE']?.trim()
  if (portableExe) {
    return portableExe
  }
  return execPath
}

export function applyLaunchAtLogin(enabled: boolean): void {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return
  }
  const executablePath = resolveLaunchExecutablePath()
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: executablePath,
    args: ['--autostart']
  })
}

export function getLaunchAtLoginStatus(): boolean {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return false
  }
  const executablePath = resolveLaunchExecutablePath()
  const status = app.getLoginItemSettings({
    path: executablePath,
    args: ['--autostart']
  })
  return Boolean(status.openAtLogin)
}
