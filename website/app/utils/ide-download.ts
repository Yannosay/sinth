export type System = 'windows' | 'macos' | 'linux'

export interface Installer { file: string, label: string, version?: string }

export interface SystemDownload {
  id: System
  name: string
  needs: string
  note?: string
  installers: [Installer, ...Installer[]]
  firstStart: string
}

export const IDE_RELEASES = 'https://github.com/Yannosay/sinth-ide/releases'

/** The release workflow of Sinth IDE publishes these names with every version. An installer with a `version` stays at that one. */
export const installerUrl = ({ file, version }: Installer): string => `${IDE_RELEASES}/${version ? `download/v${version}` : 'latest/download'}/${file}`

export const ideDownloads: [SystemDownload, ...SystemDownload[]] = [
  {
    id: 'windows',
    name: 'Windows',
    needs: 'Windows 10 or 11, 64-bit',
    installers: [{ file: 'Sinth-IDE-Windows.exe', label: 'Installer (.exe)' }],
    firstStart: 'Open the installer. If Windows shows a blue SmartScreen notice, choose More info, then Run anyway.'
  },
  {
    id: 'macos',
    name: 'macOS',
    needs: 'macOS 10.15 or newer, Apple silicon and Intel',
    note: 'Version 0.3.0 for now. The Mac build of 0.5.0 follows, and the app then updates itself.',
    installers: [{ file: 'Sinth.IDE_0.3.0_universal.dmg', label: 'Disk image (.dmg)', version: '0.3.0' }],
    firstStart: 'Drag Sinth IDE into Applications and open it. macOS stops the first start because the app is not notarized by Apple yet: go to System Settings, Privacy & Security, and choose Open Anyway.'
  },
  {
    id: 'linux',
    name: 'Linux',
    needs: '64-bit x86, Ubuntu 22.04 or a system of that age or newer',
    installers: [
      { file: 'Sinth-IDE-Linux.AppImage', label: 'AppImage' },
      { file: 'Sinth-IDE-Linux.deb', label: 'Debian, Ubuntu (.deb)' },
      { file: 'Sinth-IDE-Linux.rpm', label: 'Fedora, openSUSE (.rpm)' }
    ],
    firstStart: 'Install the .deb or .rpm with your package manager. For the AppImage, allow it to run as a program first.'
  }
]

/** The visitor's desktop system, or null on phones, tablets and systems without an installer. */
export function detectSystem(userAgent: string, touchPoints: number): System | null {
  if (/android|iphone|ipad|ipod|mobile|cros/i.test(userAgent)) return null
  if (/windows/i.test(userAgent)) return 'windows'
  if (/macintosh|mac os x/i.test(userAgent)) return touchPoints > 1 ? null : 'macos'
  return /linux|x11/i.test(userAgent) && !/aarch64|armv\d/i.test(userAgent) ? 'linux' : null
}
