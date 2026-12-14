@echo off
rem Opened by a Claude Deck key. The folder is already set by the caller (wt -d / start /D).
rem %1 = key id. It goes to CLAUDE_DECK, which the hooks pass back to the plugin: that is how
rem each key recognizes the sessions it opened.
set "CLAUDE_DECK=%~1"
if not defined CLAUDE_DECK set "CLAUDE_DECK=1"
title Claude
set "CLAUDE_EXE=%USERPROFILE%\.local\bin\claude.exe"
if not exist "%CLAUDE_EXE%" set "CLAUDE_EXE=claude"
"%CLAUDE_EXE%"
