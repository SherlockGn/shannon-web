using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

static partial class AgentProgram
{
    // ----------------------------------------------------------------- paths

    // "/api/text/C%3A/Users/x" -> "C:/Users/x"
    static string DecodeRest(string path, string prefix)
    {
        if (!path.StartsWith(prefix, StringComparison.Ordinal)) return null;
        string rest = path.Substring(prefix.Length);
        string[] parts = rest.Split('/');
        StringBuilder sb = new StringBuilder();
        foreach (string part in parts)
        {
            if (part.Length == 0) continue;
            if (sb.Length > 0) sb.Append('/');
            sb.Append(Uri.UnescapeDataString(part));
        }
        return sb.ToString();
    }

    static string WinPath(string path)
    {
        if (path == null) return null;
        string s = path.Replace('/', '\\');
        if (s.Length == 2 && s[1] == ':') s = s + "\\";
        return s;
    }

    static string Slash(string path)
    {
        return path == null ? "" : path.Replace('\\', '/');
    }

    // The nearest folder that is there, when the one named is not.
    static string ExistingDir(string path)
    {
        string dir = path;
        while (dir.Length > 0)
        {
            if (Directory.Exists(dir)) return dir;
            int cut = dir.LastIndexOf('\\');
            if (cut < 0) break;
            dir = dir.Substring(0, cut);
            if (dir.EndsWith(":", StringComparison.Ordinal)) dir += "\\";
        }
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (home.Length > 0 && Directory.Exists(home)) return home;
        return Path.GetTempPath();
    }

    static long UnixMs(DateTime time)
    {
        return (long)(time - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
    }
}
