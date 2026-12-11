@echo off
cd /d "%~dp0"
title RareLink Local Services
"C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe" server.js
pause
