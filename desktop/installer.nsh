!macro customInstall
  DetailPrint "Installing Riffbound Rock Band drum components..."
  ExecWait '"$INSTDIR\\resources\\rb4-setup\\RB4InstrumentMapperInstaller-x64.exe" /install /passive /norestart' $0
  ${If} $0 == 3010
    SetRebootFlag true
  ${ElseIf} $0 != 0
    MessageBox MB_OK "Rock Band mapper setup returned $0. Use Install / repair drum support inside Riffbound if needed."
  ${EndIf}
  ExecWait '"$INSTDIR\\resources\\rb4-setup\\ViGEmBus-1.22.0.exe" /install /passive /norestart' $0
  ${If} $0 == 3010
    SetRebootFlag true
  ${ElseIf} $0 != 0
    MessageBox MB_OK "Virtual controller driver setup returned $0. Use Install / repair drum support inside Riffbound if needed."
  ${EndIf}
!macroend
