Set sh = CreateObject("WScript.Shell")
cmd = sh.ExpandEnvironmentStrings("%USERPROFILE%\.pi\qqbot\start-gateway.cmd")
sh.Run "cmd.exe /c """ & cmd & """", 0, False
