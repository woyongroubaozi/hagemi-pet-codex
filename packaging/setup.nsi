Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "x64.nsh"
Name "哈基米 Codex 1.0.0"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\HagemiCodex"
Icon "..\assets\Hagemi.ico"
UninstallIcon "..\assets\Hagemi.ico"
SetCompressor zlib
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HagemiCodex"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!macro CheckRunning
 System::Call 'kernel32::OpenMutexW(i 0x100000,i 0,w "Local\HagemiCodexPet_1") p.r0'
 System::Call 'kernel32::OpenMutexW(i 0x100000,i 0,w "Local\HagemiCodexFollow_1") p.r1'
 StrCmp $0 0 0 busy
 StrCmp $1 0 stopped
 busy:
 MessageBox MB_OK "请先退出哈基米，并在任务管理器中结束 HagemiFollow.exe。" /SD IDOK
 Abort
 stopped:
!macroend
Function .onInit
  ${IfNot} ${RunningX64}
    Abort
  ${EndIf}
FunctionEnd
Section "哈基米 Codex（必选）"
 SectionIn RO
 IfFileExists "$INSTDIR\*.*" 0 ready
 IfFileExists "$INSTDIR\Uninstall.exe" 0 occupied
 IfFileExists "$INSTDIR\HagemiCodex.exe" ready occupied
 occupied:
 MessageBox MB_OK "安装位置已有其他版本。请先退出桌宠和联动程序并备份旧程序目录。" /SD IDOK
 Abort
 ready:
 IfFileExists "$INSTDIR\HagemiCodex.exe" 0 fresh
 !insertmacro CheckRunning
 fresh:
 SetOutPath "$INSTDIR"
 File /r "${STAGE}\*.*"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 WriteRegStr HKCU "${KEY}" "DisplayName" "哈基米 Codex"
 WriteRegStr HKCU "${KEY}" "DisplayVersion" "1.0.0"
 WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 CreateShortcut "$DESKTOP\哈基米 Codex.lnk" "$INSTDIR\HagemiCodex.exe" "" "$INSTDIR\assets\Hagemi.ico"
 CreateShortcut "$SMPROGRAMS\Codex 与哈基米一起启动.lnk" "$INSTDIR\StartTogether.exe" "" "$INSTDIR\assets\Hagemi.ico"
SectionEnd
Section "登录时启用 Codex 联动"
 CreateShortcut "$SMSTARTUP\Hagemi Codex Follow.lnk" "$INSTDIR\HagemiFollow.exe"
 IfSilent +2
 Exec '"$INSTDIR\HagemiFollow.exe"'
SectionEnd
Section /o "审批提醒（备份并修改 hooks.json，需自行信任）"
 nsExec::ExecToLog '"$INSTDIR\node.exe" "$INSTDIR\packaging\hooks.mjs" install'
 Pop $0
 StrCmp $0 0 ok
 MessageBox MB_OK "未能配置审批提醒，请查阅 README.md。" /SD IDOK
 Goto done
 ok:
 WriteRegDWORD HKCU "${KEY}" "Hooks" 1
 MessageBox MB_OK "请在 Codex CLI 中运行 /hooks，核对并信任两项哈基米观察器。" /SD IDOK
 done:
SectionEnd
Section "Uninstall"
 !insertmacro CheckRunning
 ReadRegDWORD $0 HKCU "${KEY}" "Hooks"
 StrCmp $0 1 0 skip
 nsExec::ExecToLog '"$INSTDIR\node.exe" "$INSTDIR\packaging\hooks.mjs" remove'
 Pop $0
 StrCmp $0 0 skip
 MessageBox MB_OK "请先手动移除 hooks.json 中的两项哈基米观察器。" /SD IDOK
 Abort
 skip:
 Delete "$DESKTOP\哈基米 Codex.lnk"
 Delete "$SMPROGRAMS\Codex 与哈基米一起启动.lnk"
 Delete "$SMSTARTUP\Hagemi Codex Follow.lnk"
 !include "${MANIFEST}"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
 DeleteRegKey HKCU "${KEY}"
SectionEnd

