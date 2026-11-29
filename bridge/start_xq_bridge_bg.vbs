Set objShell = CreateObject("WScript.Shell")
strDir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
strPy = objShell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\Python\Python312\pythonw.exe")
If Not CreateObject("Scripting.FileSystemObject").FileExists(strPy) Then
  strPy = "pythonw.exe"
End If
objShell.Run """" & strPy & """ """ & strDir & "\xq_bridge.py""", 0, False
