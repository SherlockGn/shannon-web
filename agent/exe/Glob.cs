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
    // ------------------------------------------------------------------ glob

    // Glob to regex. "**" crosses directories, "*" and "?" do not.
    static Regex GlobRegex(string pattern)
    {
        pattern = pattern.Replace('\\', '/');
        StringBuilder re = new StringBuilder("^");
        int i = 0;
        while (i < pattern.Length)
        {
            char c = pattern[i];
            if (c == '*')
            {
                if (i + 1 < pattern.Length && pattern[i + 1] == '*')
                {
                    i += 2;
                    if (i < pattern.Length && pattern[i] == '/')
                    {
                        re.Append("(?:[^/]+/)*");
                        i++;
                    }
                    else re.Append(".*");
                    continue;
                }
                re.Append("[^/]*");
                i++;
                continue;
            }
            if (c == '?')
            {
                re.Append("[^/]");
                i++;
                continue;
            }
            if (c == '[')
            {
                int close = pattern.IndexOf(']', i + 1);
                if (close < 0)
                {
                    re.Append("\\[");
                    i++;
                    continue;
                }
                string cls = pattern.Substring(i + 1, close - i - 1);
                if (cls.StartsWith("!")) cls = "^" + cls.Substring(1);
                re.Append("[" + cls.Replace("\\", "\\\\") + "]");
                i = close + 1;
                continue;
            }
            re.Append(Regex.Escape(c.ToString()));
            i++;
        }
        re.Append("$");
        return new Regex(re.ToString(), RegexOptions.CultureInvariant);
    }

    static string Relative(string root, string full)
    {
        string rel = full;
        if (rel.Length > root.Length) rel = rel.Substring(root.Length);
        rel = rel.TrimStart('\\', '/');
        return rel.Replace('\\', '/');
    }

    static void GlobWalk(string root, string dir, Regex re, bool byPath, List<string> found)
    {
        string[] files;
        string[] dirs;
        try
        {
            files = Directory.GetFiles(dir);
            dirs = Directory.GetDirectories(dir);
        }
        catch (Exception)
        {
            return;
        }
        foreach (string file in files)
        {
            string target = byPath ? Relative(root, file) : Path.GetFileName(file);
            if (re.IsMatch(target)) found.Add(file);
        }
        foreach (string sub in dirs) GlobWalk(root, sub, re, byPath, found);
    }

    static Resp DoGlob(Dictionary<string, object> body)
    {
        string path = Text(Field(body, "path"));
        if (path == null) return Err(422, "missing field `path`");
        string root = WinPath(path);
        if (!Directory.Exists(root)) return Err(404, "not a directory: " + path);
        string pattern = Text(Field(body, "pattern"));
        if (pattern == null) pattern = "*";
        if (pattern.Length == 0) pattern = "*";
        bool byPath = pattern.Replace('\\', '/').IndexOf('/') >= 0;
        Regex re;
        try
        {
            re = GlobRegex(pattern);
        }
        catch (Exception ex)
        {
            return Err(400, "bad glob: " + ex.Message);
        }
        List<string> found = new List<string>();
        GlobWalk(root, root, re, byPath, found);
        found.Sort(delegate(string a, string b)
        {
            return string.Compare(a, b, StringComparison.OrdinalIgnoreCase);
        });
        int limit = 0;
        object rawLimit = Field(body, "limit");
        if (rawLimit != null) limit = (int)Number(rawLimit);
        List<string> files = new List<string>();
        foreach (string file in found)
        {
            if (limit > 0 && files.Count >= limit) break;
            files.Add(file);
        }
        Obj o = new Obj();
        o.AddRaw("files", Arr(files));
        o.N("total", found.Count);
        return new Resp(200, o.Json());
    }
}
