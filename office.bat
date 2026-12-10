@echo off
title Courtside Edge - The Office
start "" http://localhost:8080/office.html
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
