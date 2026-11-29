Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"
Name "Riffbound Windows Preview"
RequestExecutionLevel admin
InstallDir "$PROGRAMFILES64\Riffbound"
InstallDirRegKey HKLM "Software\Riffbound" "InstallDir"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "This preview installs Riffbound, RB4InstrumentMapper with Microsoft GameInput, and the ViGEmBus virtual controller driver. Approve Windows setup prompts. Restart may be required. You still need an Xbox Wireless Adapter for your drum kit."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${PROJECT_DIR}/THIRD-PARTY-NOTICES.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Function .onInit
 ${IfNot} ${RunningX64}
  MessageBox MB_OK "Riffbound requires 64-bit Windows."
  Abort
 ${EndIf}
 SetRegView 64
FunctionEnd
Function .onVerifyInstDir
 ${GetFileName} "$INSTDIR" $0
 ${If} $0 != "Riffbound"
  Abort
 ${EndIf}
FunctionEnd
Function un.onInit
 SetRegView 64
FunctionEnd
Section "Riffbound and drum support"
 SetShellVarContext all
 ReadRegStr $1 HKLM "Software\Riffbound" "InstallDir"
 SetOutPath "$INSTDIR"
 File /r "${PROJECT_DIR}/release/win-unpacked/*"
 WriteUninstaller "$INSTDIR\Uninstall Riffbound.exe"
 WriteRegStr HKLM "Software\Riffbound" "InstallDir" "$INSTDIR"
 WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Riffbound" "DisplayName" "Riffbound Windows Preview"
 WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Riffbound" "UninstallString" '$\"$INSTDIR\Uninstall Riffbound.exe$\"'
 WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Riffbound" "DisplayVersion" "0.1.1"
 WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Riffbound" "Publisher" "Riffbound"
 CreateDirectory "$SMPROGRAMS\Riffbound"
 CreateShortcut "$SMPROGRAMS\Riffbound\Riffbound.lnk" "$INSTDIR\Riffbound.exe"
 CreateShortcut "$DESKTOP\Riffbound.lnk" "$INSTDIR\Riffbound.exe"
 ${If} $1 != ""
  DetailPrint "Riffbound updated. Existing drum support kept; use repair inside the app if needed."
  Goto support_done
 ${EndIf}
 DetailPrint "Installing Microsoft GameInput and the Rock Band mapper..."
 ExecWait '$\"$INSTDIR\resources\rb4-setup\RB4InstrumentMapperInstaller-x64.exe$\"' $0
 ${If} $0 == 3010
  SetRebootFlag true
 ${ElseIf} $0 != 0
  MessageBox MB_OK "Mapper setup returned $0. Use Install / repair drum support inside Riffbound if needed."
 ${EndIf}
 DetailPrint "Installing the virtual controller driver..."
 ExecWait '$\"$INSTDIR\resources\rb4-setup\ViGEmBus-1.22.0.exe$\"' $0
 ${If} $0 == 3010
  SetRebootFlag true
 ${ElseIf} $0 != 0
  MessageBox MB_OK "Driver setup returned $0. Use Install / repair drum support inside Riffbound if needed."
 ${EndIf}
support_done:
SectionEnd
Section "Uninstall"
 SetShellVarContext all
 Delete "$DESKTOP\Riffbound.lnk"
 RMDir /r "$SMPROGRAMS\Riffbound"
 DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Riffbound"
 DeleteRegKey HKLM "Software\Riffbound"
 RMDir /r "$INSTDIR"
 MessageBox MB_OK "Riffbound removed. Shared drum drivers and saved songs were kept. Remove shared components separately in Windows Installed apps if no longer needed."
SectionEnd
