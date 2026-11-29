Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
Name "Riffbound Drum Helper"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Riffbound Drum Helper"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Installs the browser companion only. Your existing Rock Band mapper and ViGEmBus driver are kept. Close the helper using its tray icon before updating it. After setup, open Riffbound Drum Helper from the Start menu and connect it in the browser game."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${PROJECT_DIR}/THIRD-PARTY-NOTICES.txt"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section "Helper"
 SetOutPath "$INSTDIR"
 File /r "${PROJECT_DIR}/release/win-unpacked/*"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateShortcut "$SMPROGRAMS\Riffbound Drum Helper.lnk" "$INSTDIR\Riffbound Drum Helper.exe"
 CreateShortcut "$DESKTOP\Riffbound Drum Helper.lnk" "$INSTDIR\Riffbound Drum Helper.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RiffboundDrumHelper" "DisplayName" "Riffbound Drum Helper"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RiffboundDrumHelper" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
SectionEnd
Section "Uninstall"
 Delete "$SMPROGRAMS\Riffbound Drum Helper.lnk"
 Delete "$DESKTOP\Riffbound Drum Helper.lnk"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RiffboundDrumHelper"
 DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Riffbound Drum Helper"
 RMDir /r "$INSTDIR"
SectionEnd
