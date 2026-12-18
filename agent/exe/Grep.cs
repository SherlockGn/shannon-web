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
    // ------------------------------------------------------------------ grep

    static List<string> AllFiles(string dir)
    {
        List<string> files = new List<string>();
        string[] here;
        string[] subs;
        try
        {
            here = Directory.GetFiles(dir);
            subs = Directory.GetDirectories(dir);
        }
        catch (Exception)
        {
            return files;
        }
        files.AddRange(here);
        foreach (string sub in subs) files.AddRange(AllFiles(sub));
        return files;
    }

    static string ReadAsText(string file)
    {
        byte[] raw;
        try
        {
            raw = File.ReadAllBytes(file);
        }
        catch (Exception)
        {
            return null;
        }
        for (int i = 0; i < raw.Length && i < 8000; i++)
        {
            if (raw[i] == 0) return null; // binary
        }
        if (raw.Length >= 3 && raw[0] == 0xef && raw[1] == 0xbb && raw[2] == 0xbf)
            return new UTF8Encoding(false).GetString(raw, 3, raw.Length - 3);
        if (raw.Length >= 2 && raw[0] == 0xff && raw[1] == 0xfe)
            return Encoding.Unicode.GetString(raw, 2, raw.Length - 2);
        if (raw.Length >= 2 && raw[0] == 0xfe && raw[1] == 0xff)
            return Encoding.BigEndianUnicode.GetString(raw, 2, raw.Length - 2);
        return new UTF8Encoding(false).GetString(raw, 0, raw.Length);
    }

    static int LineOf(string text, int index)
    {
        int line = 1;
        for (int i = 0; i < index && i < text.Length; i++)
        {
            if (text[i] == '\n') line++;
        }
        return line;
    }

    static string LineText(string text, int index)
    {
        int start = index;
        while (start > 0 && text[start - 1] != '\n') start--;
        int end = index;
        while (end < text.Length && text[end] != '\n') end++;
        return text.Substring(start, end - start).TrimEnd('\r');
    }

    static Resp DoGrep(Dictionary<string, object> body)
    {
        string mode = Text(Field(body, "mode"));
        if (mode == null) return Err(422, "missing field `mode`");
        if (mode != "content" && mode != "files_with_matches" && mode != "count")
            return Err(400, "unknown mode: " + mode);
        string path = Text(Field(body, "path"));
        if (path == null) return Err(422, "missing field `path`");
        string pattern = Text(Field(body, "pattern"));
        if (pattern == null) return Err(422, "missing field `pattern`");

        string target = WinPath(path);
        bool single = File.Exists(target);
        List<string> files = new List<string>();
        if (single) files.Add(target);
        else if (Directory.Exists(target)) files.AddRange(AllFiles(target));
        else return Err(404, "not found");

        string glob = Text(Field(body, "glob"));
        Regex globRe = null;
        if (!string.IsNullOrEmpty(glob))
        {
            try
            {
                globRe = GlobRegex(glob);
            }
            catch (Exception)
            {
                globRe = null;
            }
        }
        string type = Text(Field(body, "type"));
        bool caseInsensitive = Flag(Field(body, "case_insensitive"));
        bool multiline = Flag(Field(body, "multiline"));
        bool lineNumbers = Field(body, "line_numbers") == null ? true : Flag(Field(body, "line_numbers"));
        int before = (int)Number(Field(body, "before"));
        int after = (int)Number(Field(body, "after"));

        RegexOptions options = RegexOptions.CultureInvariant;
        if (caseInsensitive) options |= RegexOptions.IgnoreCase;
        Regex re;
        try
        {
            re = new Regex(pattern, options);
        }
        catch (Exception ex)
        {
            return Err(400, "bad pattern: " + ex.Message);
        }

        List<string> matchedFiles = new List<string>();
        List<string> lines = new List<string>();

        foreach (string file in files)
        {
            if (globRe != null && !globRe.IsMatch(Path.GetFileName(file))) continue;
            if (!string.IsNullOrEmpty(type))
            {
                string ext = Path.GetExtension(file);
                if (ext.StartsWith(".")) ext = ext.Substring(1);
                string wantedType = type.StartsWith(".") ? type.Substring(1) : type;
                if (!string.Equals(ext, wantedType, StringComparison.OrdinalIgnoreCase)) continue;
            }
            string content = ReadAsText(file);
            if (content == null) continue;

            List<int> hits = new List<int>();
            if (multiline)
            {
                foreach (Match match in re.Matches(content)) hits.Add(LineOf(content, match.Index));
            }
            else
            {
                string[] rows = content.Split('\n');
                for (int i = 0; i < rows.Length; i++)
                {
                    if (re.IsMatch(rows[i].TrimEnd('\r'))) hits.Add(i + 1);
                }
            }
            if (hits.Count == 0) continue;
            matchedFiles.Add(file);

            if (mode == "files_with_matches") continue;

            if (mode == "count")
            {
                int count = new List<int>(hits).Count;
                lines.Add(Line(file, single, count.ToString(CultureInfo.InvariantCulture)));
                continue;
            }

            // content: the matched lines, plus the context around them
            List<int> wanted = new List<int>();
            foreach (int hit in hits)
            {
                int from = hit - before;
                if (from < 1) from = 1;
                int to = hit + after;
                for (int line = from; line <= to; line++) wanted.Add(line);
            }
            wanted.Sort();
            string[] contentRows = content.Split('\n');
            int previous = -1;
            foreach (int line in wanted)
            {
                if (line == previous) continue;
                previous = line;
                if (line < 1 || line > contentRows.Length) continue;
                string row = contentRows[line - 1].TrimEnd('\r');
                lines.Add(Line(file, single, lineNumbers ? line.ToString(CultureInfo.InvariantCulture) + ":" + row : row));
            }
        }

        Obj o = new Obj();
        if (mode == "files_with_matches")
        {
            o.AddRaw("files", Arr(matchedFiles));
            o.AddRaw("lines", Arr(new List<string>()));
        }
        else
        {
            o.AddRaw("files", Arr(new List<string>()));
            o.AddRaw("lines", Arr(lines));
        }
        return new Resp(200, o.Json());
    }

    // "path:line:text" - without the path when a single file was searched.
    static string Line(string file, bool single, string rest)
    {
        if (single) return rest;
        return Slash(file) + ":" + rest;
    }
}
