Set sh = CreateObject("Wscript.Shell")
dest = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\YesWeigh\PrintHelper"
sh.CurrentDirectory = dest
sh.Run """" & dest & "\YesWeighPrintHelper.exe"" """ & dest & "\server.mjs""", 0, False
