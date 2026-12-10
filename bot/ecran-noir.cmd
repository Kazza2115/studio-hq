@echo off
rem Eteint l ecran tout de suite (le PC et le bot restent allumes).
rem Bouge la souris ou appuie sur une touche pour rallumer l ecran.
powershell -NoProfile -Command "(Add-Type -MemberDefinition '[DllImport(\"user32.dll\")] public static extern int SendMessage(int hWnd, int hMsg, int wParam, int lParam);' -Name Ecran -Namespace Studio -PassThru)::SendMessage(-1, 0x0112, 0xF170, 2)"
