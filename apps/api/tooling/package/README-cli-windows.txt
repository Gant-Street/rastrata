Rastrata command line (Windows)

The rastrata command for working on your Rastrata workspace (app.rastrata.com) from PowerShell
or Command Prompt, with an AI agent or by hand. It installs no background service and needs no
administrator password.

Install:

  .\install.ps1

This verifies SHA256SUMS, installs rastrata.exe to %LOCALAPPDATA%\Rastrata\bin, and adds that
folder to your user Path. Open a new terminal after installing.

Connect your workspace in the folder where your agent works:

  rastrata login                 sign in through your browser
  rastrata connect <CODE>        or use a one-time code from Settings, Agents (SSH or headless)

To remove it later, delete %LOCALAPPDATA%\Rastrata\bin\rastrata.exe.

bin\rastrata.exe         the rastrata command
install.ps1              verifies checksums and installs rastrata.exe
SHA256SUMS               SHA-256 checksum of every file in this package
