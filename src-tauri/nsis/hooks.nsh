; Gerado por scripts/make-fileicons.mjs — não edite à mão.
;
; O template NSIS do Tauri escreve o ícone do programa em toda associação
; (DefaultIcon = quickcode.exe,0), e não oferece um campo de ícone por tipo.
; Este gancho roda logo depois das associações, ainda dentro da seção de
; instalação, e troca cada uma pelo ícone do seu tipo.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Python\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Python.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.JavaScript\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.JavaScript.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.TypeScript\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.TypeScript.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Html\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Html.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Css\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Css.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Json\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Json.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Markdown\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Markdown.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Yaml\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Yaml.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Php\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Php.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.CSharp\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.CSharp.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Shell\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Shell.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Xml\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Xml.ico"
  WriteRegStr SHELL_CONTEXT "Software\Classes\QuickCode.Text\DefaultIcon" "" \
    "$INSTDIR\filetypes\QuickCode.Text.ico"

  ; O template não avisa o Explorer que as associações mudaram; sem isto os
  ; ícones novos só apareceriam quando o processo fosse reiniciado.
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

; A desinstalação não precisa mexer no registro: o APP_UNASSOCIATE do Tauri faz
; DeleteRegKey na classe inteira, e o DefaultIcon vai junto. Só avisamos o
; Explorer para que os ícones antigos voltem na hora.
!macro NSIS_HOOK_POSTUNINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend
