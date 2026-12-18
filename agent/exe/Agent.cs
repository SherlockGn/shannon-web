// Shannon remote agent - .NET Framework 4 implementation.
//
// One program, one core: the Share My File dialect (/api/text, /api/files,
// /api/glob, /api/grep, /api/exec, /api/jobs). The core is a pure function
// (method, path, body) -> (status, json); --server wraps it in an HttpListener.
// C# 5 only (the csc.exe that ships with .NET 4 supports nothing newer),
// no third-party dependencies, one file.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

static class AgentProgram
{
    const string Version = "1.0.0";
    const string ShellName = "bash";
    const int DefaultPort = 9100;
    const string DefaultHost = "0.0.0.0";
    const int RuleSeconds = 25;
    const int DefaultTimeoutMs = 120000;

    static readonly Dictionary<string, Job> Jobs = new Dictionary<string, Job>();
    static readonly object JobsLock = new object();

    class Resp
    {
        public int Status;
        public string Body;

        public Resp(int status, string body)
        {
            Status = status;
            Body = body;
        }
    }

    class Job
    {
        public string Id;
        public int Status = 200;
        public string Body = "";
        public readonly ManualResetEvent Done = new ManualResetEvent(false);
    }

    // ------------------------------------------------------------------ json

    class Obj
    {
        readonly StringBuilder parts = new StringBuilder();
        bool first = true;

        void Add(string key, string raw)
        {
            if (!first) parts.Append(',');
            first = false;
            parts.Append(Quote(key)).Append(':').Append(raw);
        }

        public Obj S(string key, string value)
        {
            Add(key, Quote(value == null ? "" : value));
            return this;
        }

        public Obj N(string key, long value)
        {
            Add(key, value.ToString(CultureInfo.InvariantCulture));
            return this;
        }

        public Obj B(string key, bool value)
        {
            Add(key, value ? "true" : "false");
            return this;
        }

        public void AddRaw(string key, string raw)
        {
            Add(key, raw);
        }

        public Obj Null(string key)
        {
            Add(key, "null");
            return this;
        }

        public string Json()
        {
            return "{" + parts.ToString() + "}";
        }
    }

    static string Quote(string s)
    {
        StringBuilder sb = new StringBuilder(s.Length + 2);
        sb.Append('"');
        for (int i = 0; i < s.Length; i++)
        {
            char c = s[i];
            if (c == '"') sb.Append("\\\"");
            else if (c == '\\') sb.Append("\\\\");
            else if (c == '\n') sb.Append("\\n");
            else if (c == '\r') sb.Append("\\r");
            else if (c == '\t') sb.Append("\\t");
            else if (c == '\b') sb.Append("\\b");
            else if (c == '\f') sb.Append("\\f");
            else if (c < 0x20 || c > 0x7e) sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
            else sb.Append(c);
        }
        sb.Append('"');
        return sb.ToString();
    }

    static string Arr(IEnumerable<string> items)
    {
        StringBuilder sb = new StringBuilder("[");
        bool first = true;
        foreach (string item in items)
        {
            if (!first) sb.Append(',');
            first = false;
            sb.Append(Quote(item));
        }
        return sb.Append(']').ToString();
    }

    // Items that are already JSON, as the entries of a listing are.
    static string ArrRaw(IEnumerable<string> items)
    {
        StringBuilder sb = new StringBuilder("[");
        bool first = true;
        foreach (string item in items)
        {
            if (!first) sb.Append(',');
            first = false;
            sb.Append(item);
        }
        return sb.Append(']').ToString();
    }

    // A small recursive-descent JSON reader; System.Web.Extensions is not used
    // on purpose (a machine with only the .NET 4 client profile would miss it).
    class Reader
    {
        readonly string text;
        int at;

        public Reader(string text)
        {
            this.text = text;
        }

        public static object Parse(string text)
        {
            Reader reader = new Reader(text);
            reader.Skip();
            return reader.Value();
        }

        void Skip()
        {
            while (at < text.Length && (text[at] == ' ' || text[at] == '\t' || text[at] == '\n' || text[at] == '\r')) at++;
        }

        object Value()
        {
            Skip();
            if (at >= text.Length) throw new FormatException("unexpected end of json");
            char c = text[at];
            if (c == '{') return Object();
            if (c == '[') return Array();
            if (c == '"') return Str();
            if (Match("true")) return true;
            if (Match("false")) return false;
            if (Match("null")) return null;
            return Number();
        }

        bool Match(string word)
        {
            if (at + word.Length > text.Length) return false;
            if (string.CompareOrdinal(text, at, word, 0, word.Length) != 0) return false;
            at += word.Length;
            return true;
        }

        Dictionary<string, object> Object()
        {
            Dictionary<string, object> map = new Dictionary<string, object>();
            at++; // '{'
            Skip();
            if (at < text.Length && text[at] == '}') { at++; return map; }
            while (true)
            {
                Skip();
                string key = Str();
                Skip();
                if (at < text.Length && text[at] == ':') at++;
                map[key] = Value();
                Skip();
                if (at >= text.Length) break;
                if (text[at] == ',') { at++; continue; }
                if (text[at] == '}') { at++; break; }
                break;
            }
            return map;
        }

        List<object> Array()
        {
            List<object> list = new List<object>();
            at++; // '['
            Skip();
            if (at < text.Length && text[at] == ']') { at++; return list; }
            while (true)
            {
                list.Add(Value());
                Skip();
                if (at >= text.Length) break;
                if (text[at] == ',') { at++; continue; }
                if (text[at] == ']') { at++; break; }
                break;
            }
            return list;
        }

        string Str()
        {
            StringBuilder sb = new StringBuilder();
            at++; // '"'
            while (at < text.Length)
            {
                char c = text[at++];
                if (c == '"') return sb.ToString();
                if (c != '\\') { sb.Append(c); continue; }
                if (at >= text.Length) break;
                char esc = text[at++];
                switch (esc)
                {
                    case 'n': sb.Append('\n'); break;
                    case 'r': sb.Append('\r'); break;
                    case 't': sb.Append('\t'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case '/': sb.Append('/'); break;
                    case '"': sb.Append('"'); break;
                    case '\\': sb.Append('\\'); break;
                    case 'u':
                        if (at + 4 <= text.Length)
                        {
                            sb.Append((char)Convert.ToInt32(text.Substring(at, 4), 16));
                            at += 4;
                        }
                        break;
                    default: sb.Append(esc); break;
                }
            }
            return sb.ToString();
        }

        object Number()
        {
            int start = at;
            while (at < text.Length && "+-0123456789.eE".IndexOf(text[at]) >= 0) at++;
            if (start == at) throw new FormatException("bad json value");
            double value;
            if (!double.TryParse(text.Substring(start, at - start), NumberStyles.Float, CultureInfo.InvariantCulture, out value))
                throw new FormatException("bad json number");
            return value;
        }
    }

    static object Field(Dictionary<string, object> body, string key)
    {
        object value;
        if (body != null && body.TryGetValue(key, out value)) return value;
        return null;
    }

    static string Text(object value)
    {
        if (value == null) return null;
        string s = value as string;
        if (s != null) return s;
        if (value is double)
        {
            double d = (double)value;
            if (d == Math.Floor(d)) return ((long)d).ToString(CultureInfo.InvariantCulture);
            return d.ToString(CultureInfo.InvariantCulture);
        }
        if (value is bool) return ((bool)value) ? "true" : "false";
        return null;
    }

    static double Number(object value)
    {
        if (value is double) return (double)value;
        if (value is bool) return ((bool)value) ? 1 : 0;
        double parsed;
        string s = Text(value);
        if (s != null && double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out parsed)) return parsed;
        return 0;
    }

    static bool Flag(object value)
    {
        if (value is bool) return (bool)value;
        if (value is double) return ((double)value) != 0;
        return Text(value) == "true";
    }

    static Resp Err(int status, string message)
    {
        Obj o = new Obj();
        o.S("error", message);
        return new Resp(status, o.Json());
    }

    static string ErrBody(string message)
    {
        Obj o = new Obj();
        o.S("error", message);
        return o.Json();
    }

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

    // -------------------------------------------------------------- routing

    static Resp Handle(string method, string path, string body)
    {
        if (path == "/browser") return Err(404, "not found");
        if (path.StartsWith("/browser/", StringComparison.Ordinal)) path = path.Substring("/browser".Length);
        return Route(method, path, body);
    }

    // What runs on this machine, and when it is done: the console shows the work.
    static Resp Route(string method, string path, string body)
    {
        Dictionary<string, object> parsed = ParseBody(body);
        string name = ToolName(method, path);
        if (name.Length > 0)
        {
            Console.WriteLine(name + ": " + ToolDetail(path, parsed));
            Console.Out.Flush();
        }
        Resp result = Route2(method, path, parsed);
        if (name.Length > 0 && name != "Bash")
        {
            Console.WriteLine("done");
            Console.Out.Flush();
        }
        return result;
    }

    static string ToolName(string method, string path)
    {
        if (path.StartsWith("/api/jobs/", StringComparison.Ordinal)) return "";
        if (path == "/api/exec") return "Bash";
        if (path == "/api/glob") return "Glob";
        if (path == "/api/grep") return "Grep";
        if (path.StartsWith("/api/text/", StringComparison.Ordinal)) return method == "GET" ? "Read" : "Write";
        if (path.StartsWith("/api/files/", StringComparison.Ordinal)) return method == "GET" ? "List" : "MakeDir";
        return "";
    }

    static string ToolDetail(string path, Dictionary<string, object> body)
    {
        if (path == "/api/exec") return ShownCommand(Text(Field(body, "command")) ?? "");
        if (path == "/api/glob" || path == "/api/grep") return Text(Field(body, "pattern")) ?? "";
        if (path.StartsWith("/api/text/", StringComparison.Ordinal)) return DecodeRest(path, "/api/text/") ?? "";
        if (path.StartsWith("/api/files/", StringComparison.Ordinal)) return DecodeRest(path, "/api/files/") ?? "";
        return "";
    }

    // A command with non-ASCII characters arrives base64-wrapped, so the log shows
    // what runs and not the wrapper.
    static string ShownCommand(string command)
    {
        int at = command.IndexOf("base64 -d)", StringComparison.Ordinal);
        if (at < 0) return command;
        int quote = command.LastIndexOf('\'', at);
        int start = command.LastIndexOf('\'', quote - 1);
        if (quote < 0 || start < 0) return command;
        try
        {
            byte[] bytes = Convert.FromBase64String(command.Substring(start + 1, quote - start - 1));
            return new UTF8Encoding(false).GetString(bytes);
        }
        catch (Exception)
        {
            return command;
        }
    }

    static Resp Route2(string method, string path, Dictionary<string, object> body)
    {
        if (path.StartsWith("/api/text/", StringComparison.Ordinal))
        {
            string rest = DecodeRest(path, "/api/text/");
            if (method == "GET") return ReadText(rest);
            if (method == "PUT") return WriteText(rest, body);
            return Err(404, "not found");
        }
        if (path.StartsWith("/api/files/", StringComparison.Ordinal))
        {
            string rest = DecodeRest(path, "/api/files/");
            if (method == "GET") return ListFiles(rest);
            if (method == "PUT") return MakeDir(rest, body);
            return Err(404, "not found");
        }
        if (path == "/api/glob")
        {
            if (method != "POST") return Err(404, "not found");
            return DoGlob(body);
        }
        if (path == "/api/grep")
        {
            if (method != "POST") return Err(404, "not found");
            return DoGrep(body);
        }
        if (path == "/api/exec/session")
        {
            if (method != "GET") return Err(404, "not found");
            Obj o = new Obj();
            o.B("on", true);
            o.S("shell", ShellName);
            o.Null("until");
            o.S("user", Environment.UserName);
            return new Resp(200, o.Json());
        }
        if (path == "/api/exec")
        {
            if (method != "POST") return Err(404, "not found");
            return DoExec(body);
        }
        if (path.StartsWith("/api/jobs/", StringComparison.Ordinal))
        {
            if (method != "GET") return Err(404, "not found");
            string id = path.Substring("/api/jobs/".Length);
            return PollJob(id);
        }
        return Err(404, "not found");
    }

    static Dictionary<string, object> ParseBody(string body)
    {
        if (body == null || body.Trim().Length == 0) return new Dictionary<string, object>();
        try
        {
            object parsed = Reader.Parse(body);
            Dictionary<string, object> map = parsed as Dictionary<string, object>;
            return map == null ? new Dictionary<string, object>() : map;
        }
        catch (Exception)
        {
            return new Dictionary<string, object>();
        }
    }

    // ------------------------------------------------------------------ text

    static Resp ReadText(string rel)
    {
        string file = WinPath(rel);
        if (file == null || !File.Exists(file)) return Err(404, "not found");
        byte[] raw;
        try
        {
            raw = File.ReadAllBytes(file);
        }
        catch (Exception ex)
        {
            return Err(500, ex.Message);
        }
        string encoding;
        string content;
        if (raw.Length >= 3 && raw[0] == 0xef && raw[1] == 0xbb && raw[2] == 0xbf)
        {
            encoding = "utf-8-bom";
            content = new UTF8Encoding(false).GetString(raw, 3, raw.Length - 3);
        }
        else if (raw.Length >= 2 && raw[0] == 0xff && raw[1] == 0xfe)
        {
            encoding = "utf-16le";
            content = Encoding.Unicode.GetString(raw, 2, raw.Length - 2);
        }
        else if (raw.Length >= 2 && raw[0] == 0xfe && raw[1] == 0xff)
        {
            encoding = "utf-16be";
            content = Encoding.BigEndianUnicode.GetString(raw, 2, raw.Length - 2);
        }
        else
        {
            encoding = "utf-8";
            content = new UTF8Encoding(false).GetString(raw, 0, raw.Length);
        }
        Obj o = new Obj();
        o.S("content", content);
        o.S("encoding", encoding);
        return new Resp(200, o.Json());
    }

    static Resp WriteText(string rel, Dictionary<string, object> body)
    {
        string file = WinPath(rel);
        if (file == null || file.Length == 0) return Err(400, "bad path");
        string encoding = Text(Field(body, "encoding"));
        if (string.IsNullOrEmpty(encoding)) encoding = "utf-8";
        Encoding target;
        if (encoding == "utf-8") target = new UTF8Encoding(false);
        else if (encoding == "utf-8-bom") target = new UTF8Encoding(true);
        else if (encoding == "utf-16le") target = Encoding.Unicode;
        else if (encoding == "utf-16be") target = Encoding.BigEndianUnicode;
        else return Err(422, "unknown variant '" + encoding + "', expected one of 'utf-8', 'utf-8-bom', 'utf-16le', 'utf-16be'");

        string content = Text(Field(body, "content"));
        if (content == null) content = "";
        byte[] payload = target.GetBytes(content);
        byte[] preamble = target.GetPreamble();
        byte[] bytes = new byte[preamble.Length + payload.Length];
        Buffer.BlockCopy(preamble, 0, bytes, 0, preamble.Length);
        Buffer.BlockCopy(payload, 0, bytes, preamble.Length, payload.Length);
        try
        {
            string dir = Path.GetDirectoryName(file);
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
            File.WriteAllBytes(file, bytes);
        }
        catch (Exception ex)
        {
            return Err(500, ex.Message);
        }
        Obj o = new Obj();
        o.S("encoding", encoding);
        o.S("path", Slash(file));
        return new Resp(200, o.Json());
    }

    // ----------------------------------------------------------------- files

    class Entry
    {
        public string Name;
        public string Path;
        public bool IsDir;
        public long Size;
        public long Modified;
        public bool IsSymlink;
    }

    static Entry MakeEntry(string path, bool isDir)
    {
        Entry entry = new Entry();
        entry.Name = isDir ? Path.GetFileName(path.TrimEnd('\\')) : Path.GetFileName(path);
        entry.Path = Slash(path);
        entry.IsDir = isDir;
        entry.Size = 0;
        entry.Modified = 0;
        entry.IsSymlink = false;
        try
        {
            FileAttributes attributes = File.GetAttributes(path);
            entry.IsSymlink = (attributes & FileAttributes.ReparsePoint) == FileAttributes.ReparsePoint;
            if (!isDir) entry.Size = new FileInfo(path).Length;
            entry.Modified = UnixMs(File.GetLastWriteTimeUtc(path));
        }
        catch (Exception)
        {
        }
        return entry;
    }

    static string Kind(Entry entry)
    {
        if (entry.IsDir) return "folder";
        string ext = Path.GetExtension(entry.Name);
        if (ext.StartsWith(".")) ext = ext.Substring(1);
        return ext;
    }

    static string EntryJson(Entry entry)
    {
        Obj o = new Obj();
        o.S("name", entry.Name);
        o.S("path", entry.Path);
        o.S("kind", Kind(entry));
        o.N("size", entry.Size);
        o.N("modified", entry.Modified);
        o.B("is_dir", entry.IsDir);
        o.B("is_symlink", entry.IsSymlink);
        return o.Json();
    }

    static Resp ListFiles(string rel)
    {
        string dir = WinPath(rel);
        if (dir == null || dir.Length == 0) return Err(404, "not found");
        if (!Directory.Exists(dir)) return Err(404, "not found");
        List<Entry> entries = new List<Entry>();
        try
        {
            foreach (string file in Directory.GetFiles(dir)) entries.Add(MakeEntry(file, false));
        }
        catch (Exception)
        {
        }
        try
        {
            foreach (string sub in Directory.GetDirectories(dir)) entries.Add(MakeEntry(sub, true));
        }
        catch (Exception)
        {
        }
        entries.Sort(delegate(Entry a, Entry b)
        {
            return string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
        });
        List<string> items = new List<string>();
        foreach (Entry entry in entries) items.Add(EntryJson(entry));
        string parent = "";
        try
        {
            string parentDir = Path.GetDirectoryName(dir);
            if (!string.IsNullOrEmpty(parentDir)) parent = Slash(parentDir);
        }
        catch (Exception)
        {
        }
        Obj o = new Obj();
        o.AddRaw("entries", ArrRaw(items));
        o.S("parent", parent);
        o.S("path", Slash(dir));
        o.B("upload_blocked", false);
        return new Resp(200, o.Json());
    }

    static Resp MakeDir(string rel, Dictionary<string, object> body)
    {
        string dir = WinPath(rel);
        if (dir == null || dir.Length == 0) return Err(400, "bad path");
        string type = Text(Field(body, "type"));
        if (type != null && type != "directory") return Err(422, "unknown variant '" + type + "', expected 'directory'");
        try
        {
            if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
        }
        catch (Exception ex)
        {
            return Err(500, ex.Message);
        }
        return new Resp(200, EntryJson(MakeEntry(dir, true)));
    }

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

    // ------------------------------------------------------------------ exec

    static Resp DoExec(Dictionary<string, object> body)
    {
        string command = Text(Field(body, "command"));
        if (command == null) return Err(422, "missing field `command`");
        string cwd = Text(Field(body, "cwd"));
        int timeout = DefaultTimeoutMs;
        object rawTimeout = Field(body, "timeout_ms");
        if (rawTimeout != null) timeout = (int)Number(rawTimeout);

        string dir = null;
        if (!string.IsNullOrEmpty(cwd))
        {
            // The folder the caller names is not on every machine: the nearest folder
            // that is takes the command, so the shell still runs.
            dir = ExistingDir(WinPath(cwd));
        }

        Job job = new Job();
        job.Id = NewId();
        lock (JobsLock) Jobs[job.Id] = job;
        Thread worker = new Thread(delegate()
        {
            RunCommand(job, command, dir, timeout);
        });
        worker.IsBackground = true;
        worker.Start();

        bool done = job.Done.WaitOne(RuleSeconds * 1000);
        if (done)
        {
            lock (JobsLock) Jobs.Remove(job.Id);
            return new Resp(job.Status, job.Body);
        }
        Obj o = new Obj();
        o.S("job", job.Id);
        return new Resp(202, o.Json());
    }

    static Resp PollJob(string id)
    {
        Job job;
        lock (JobsLock)
        {
            if (!Jobs.TryGetValue(id, out job)) return Err(404, "not found");
        }
        bool done = job.Done.WaitOne(RuleSeconds * 1000);
        if (done)
        {
            lock (JobsLock) Jobs.Remove(id);
            return new Resp(job.Status, job.Body);
        }
        Obj o = new Obj();
        o.S("job", id);
        return new Resp(202, o.Json());
    }

    static void RunCommand(Job job, string command, string dir, int timeout)
    {
        try
        {
            string bash = FindBash();
            if (bash == null)
            {
                job.Status = 500;
                job.Body = ErrBody("bash not found");
                return;
            }
            // The cd sits on line 1 and the command on line 2, as Share My File does it.
            string script = command;
            if (!string.IsNullOrEmpty(dir)) script = "cd " + QuoteShell(dir.Replace('\\', '/')) + "\n" + script;
            string file = WriteTempScript(script);
            try
            {
                job.Status = 200;
                job.Body = RunProcess(bash, file, dir, timeout);
            }
            finally
            {
                try { File.Delete(file); } catch (Exception) { }
            }
        }
        catch (Exception ex)
        {
            job.Status = 500;
            job.Body = ErrBody(ex.Message);
        }
        finally
        {
            job.Done.Set();
            Console.WriteLine("done");
            Console.Out.Flush();
        }
    }

    static string QuoteShell(string value)
    {
        return "'" + value.Replace("'", "'\\''") + "'";
    }

    static string WriteTempScript(string script)
    {
        string file = Path.Combine(Path.GetTempPath(), "shannon-agent-" + Guid.NewGuid().ToString("N") + ".sh");
        byte[] bytes = new UTF8Encoding(false).GetBytes(script.Replace("\r\n", "\n"));
        File.WriteAllBytes(file, bytes);
        return file;
    }

    static string ReadUtf8(Stream stream)
    {
        MemoryStream buffer = new MemoryStream();
        byte[] chunk = new byte[8192];
        int read;
        while ((read = stream.Read(chunk, 0, chunk.Length)) > 0) buffer.Write(chunk, 0, read);
        return new UTF8Encoding(false).GetString(buffer.ToArray());
    }

    static string RunProcess(string bash, string scriptFile, string dir, int timeout)
    {
        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = bash;
        // The script is a file, not an argument: passing it inline would have to
        // survive the quoting rules of both Windows and MSYS, and a script with
        // newlines and quotes in it does not.
        info.Arguments = "\"" + scriptFile + "\"";
        info.UseShellExecute = false;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        info.RedirectStandardInput = true;
        info.CreateNoWindow = true;
        // The shell's output is read as UTF-8, so the shell is told to speak UTF-8:
        // what it prints must not depend on the locale of the machine it runs on.
        info.EnvironmentVariables["LC_ALL"] = "C.UTF-8";
        info.EnvironmentVariables["LANG"] = "C.UTF-8";
        if (!string.IsNullOrEmpty(dir)) info.WorkingDirectory = dir;

        Process process = new Process();
        process.StartInfo = info;
        StringBuilder stdout = new StringBuilder();
        StringBuilder stderr = new StringBuilder();
        process.Start();
        try { process.StandardInput.Close(); } catch (Exception) { }

        // The child's output is UTF-8, so it is read as bytes: the default
        // decoding would use the system's ANSI codepage and garble it.
        Thread outReader = new Thread(delegate() { stdout.Append(ReadUtf8(process.StandardOutput.BaseStream)); });
        Thread errReader = new Thread(delegate() { stderr.Append(ReadUtf8(process.StandardError.BaseStream)); });
        outReader.IsBackground = true;
        errReader.IsBackground = true;
        outReader.Start();
        errReader.Start();

        bool finished = true;
        if (timeout > 0) finished = process.WaitForExit(timeout);
        else process.WaitForExit();
        if (!finished)
        {
            KillTree(process);
            try { process.WaitForExit(5000); } catch (Exception) { }
            outReader.Join(2000);
            errReader.Join(2000);
            return ExecBody(null, "", "Command timed out after " + timeout.ToString(CultureInfo.InvariantCulture) + " ms", true);
        }
        process.WaitForExit();
        outReader.Join(5000);
        errReader.Join(5000);
        int code;
        try { code = process.ExitCode; }
        catch (Exception) { code = 0; }
        return ExecBody(code, stdout.ToString(), CleanStderr(stderr.ToString(), scriptFile), false);
    }

    // bash names the script file in front of every message it prints ("file: line 2:
    // ..."); that path is ours, not the user's, so it goes.
    static string CleanStderr(string stderr, string scriptFile)
    {
        stderr = stderr.Replace(scriptFile, "").Replace(scriptFile.Replace('\\', '/'), "");
        if (stderr.StartsWith(": ", StringComparison.Ordinal)) stderr = stderr.Substring(2);
        return stderr;
    }

    static void KillTree(Process process)
    {
        try
        {
            using (Process killer = Process.Start(new ProcessStartInfo("taskkill", "/PID " + process.Id.ToString(CultureInfo.InvariantCulture) + " /T /F")))
            {
                killer.WaitForExit(5000);
            }
        }
        catch (Exception)
        {
            try { process.Kill(); } catch (Exception) { }
        }
    }

    static string ExecBody(int? code, string stdout, string stderr, bool timedOut)
    {
        Obj o = new Obj();
        if (code.HasValue) o.N("code", code.Value);
        else o.Null("code");
        o.S("shell", ShellName);
        o.S("stderr", stderr);
        o.S("stdout", stdout);
        o.B("timed_out", timedOut);
        return o.Json();
    }

    static string FindBash()
    {
        List<string> candidates = new List<string>();
        string programFiles = Environment.GetEnvironmentVariable("ProgramFiles");
        string programFilesX86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
        string localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if (!string.IsNullOrEmpty(programFiles)) candidates.Add(Path.Combine(programFiles, "Git", "bin", "bash.exe"));
        if (!string.IsNullOrEmpty(programFilesX86)) candidates.Add(Path.Combine(programFilesX86, "Git", "bin", "bash.exe"));
        if (!string.IsNullOrEmpty(localAppData)) candidates.Add(Path.Combine(localAppData, "Programs", "Git", "bin", "bash.exe"));
        candidates.Add("C:\\Program Files\\Git\\bin\\bash.exe");
        candidates.Add("C:\\Program Files (x86)\\Git\\bin\\bash.exe");
        foreach (string candidate in candidates)
        {
            if (File.Exists(candidate)) return candidate;
        }
        string path = Environment.GetEnvironmentVariable("PATH");
        if (!string.IsNullOrEmpty(path))
        {
            foreach (string dir in path.Split(';'))
            {
                string trimmed = dir.Trim();
                if (trimmed.Length == 0) continue;
                string candidate = Path.Combine(trimmed, "bash.exe");
                if (File.Exists(candidate)) return candidate;
            }
        }
        return null;
    }

    static string NewId()
    {
        byte[] bytes = new byte[16];
        using (RNGCryptoServiceProvider random = new RNGCryptoServiceProvider()) random.GetBytes(bytes);
        StringBuilder sb = new StringBuilder(32);
        for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2", CultureInfo.InvariantCulture));
        return sb.ToString();
    }

    // ------------------------------------------------------------------ http

    static void Serve(string host, int port)
    {
        string bind = (host == "0.0.0.0" || host == "*") ? "+" : host;
        HttpListener listener = new HttpListener();
        listener.Prefixes.Add("http://" + bind + ":" + port.ToString(CultureInfo.InvariantCulture) + "/");
        try
        {
            listener.Start();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("cannot listen on " + bind + ":" + port + ": " + ex.Message);
            if (bind == "+") Console.Error.WriteLine("every address needs administrator rights; run this as an administrator, or use --host 127.0.0.1");
            Environment.Exit(1);
        }
        Console.WriteLine("shannon-agent " + Version + " listening on http://" + bind + ":" + port + "/");
        Console.WriteLine();
        Console.WriteLine("if you want the Shannon server to connect to this machine:");
        Console.WriteLine("http://" + host + ":" + port);
        Console.WriteLine();
        Console.WriteLine("if you want the Shannon browser to connect to this machine:");
        Console.WriteLine("http://" + host + ":" + port + "/browser");
        Console.WriteLine("limitation: only one browser instance. A Shannon on https cannot fetch an http tool, so the browser blocks it.");
        Console.WriteLine();
        Console.WriteLine("stop the tool when the work is done");
        Console.Out.Flush();
        while (listener.IsListening)
        {
            HttpListenerContext context;
            try
            {
                context = listener.GetContext();
            }
            catch (HttpListenerException)
            {
                break;
            }
            catch (ObjectDisposedException)
            {
                break;
            }
            ThreadPool.QueueUserWorkItem(delegate(object state)
            {
                Answer(context);
            }, context);
        }
    }

    static void Answer(HttpListenerContext context)
    {
        HttpListenerResponse response = context.Response;
        try
        {
            HttpListenerRequest request = context.Request;
            response.Headers["Access-Control-Allow-Origin"] = "*";
            response.Headers["Access-Control-Allow-Headers"] = "content-type";
            response.Headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, OPTIONS";
            if (request.HttpMethod == "OPTIONS")
            {
                response.StatusCode = 200;
                response.Close();
                return;
            }
            string body = "";
            if (request.HasEntityBody)
            {
                using (StreamReader reader = new StreamReader(request.InputStream, Encoding.UTF8))
                {
                    body = reader.ReadToEnd();
                }
            }
            string raw = request.RawUrl ?? "";
            int mark = raw.IndexOf('?');
            string path = mark >= 0 ? raw.Substring(0, mark) : raw;
            Resp result = Handle(request.HttpMethod, path, body);
            byte[] data = new UTF8Encoding(false).GetBytes(result.Body);
            response.StatusCode = result.Status;
            response.ContentType = "application/json";
            response.ContentLength64 = data.Length;
            response.OutputStream.Write(data, 0, data.Length);
            response.Close();
        }
        catch (Exception)
        {
            try
            {
                response.StatusCode = 500;
                response.Close();
            }
            catch (Exception)
            {
            }
        }
    }

    // ------------------------------------------------------------------ agent

    // The id this machine answers to: the same on every run, so the plugin's
    // server_url can name it.
    static string MachineId()
    {
        string machine = "";
        try
        {
            using (Microsoft.Win32.RegistryKey key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography"))
            {
                object value = key == null ? null : key.GetValue("MachineGuid");
                if (value != null) machine = value.ToString();
            }
        }
        catch (Exception)
        {
        }
        string seed = machine + "|" + Environment.UserName + "|shannon-agent";
        byte[] hash;
        using (SHA256 sha = SHA256.Create()) hash = sha.ComputeHash(Encoding.UTF8.GetBytes(seed));
        byte[] bytes = new byte[16];
        Array.Copy(hash, bytes, 16);
        bytes[7] = (byte)((bytes[7] & 0x0F) | 0x40);
        bytes[8] = (byte)((bytes[8] & 0x3F) | 0x80);
        return new Guid(bytes).ToString("D");
    }

    // The work Shannon sends over the event stream, run here, and the answer sent back.
    static void RunWork(string baseUrl, string data)
    {
        try
        {
            Dictionary<string, object> envelope = Reader.Parse(data) as Dictionary<string, object>;
            if (envelope == null) return;
            if (Text(Field(envelope, "channel")) != "agent:work") return;
            Dictionary<string, object> payload = Field(envelope, "payload") as Dictionary<string, object>;
            if (payload == null) return;
            string id = Text(Field(payload, "id"));
            string method = Text(Field(payload, "method")) ?? "GET";
            string path = Text(Field(payload, "path")) ?? "/";
            string body = Text(Field(payload, "body")) ?? "";
            Resp result = Handle(method, path, body);
            PostResult(baseUrl, id, result.Status, result.Body);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("could not run the work: " + ex.Message);
        }
    }

    static void PostResult(string baseUrl, string id, int status, string body)
    {
        Obj o = new Obj();
        o.S("id", id);
        o.N("status", status);
        o.S("body", body);
        byte[] data = new UTF8Encoding(false).GetBytes(o.Json());
        HttpWebRequest request = (HttpWebRequest)WebRequest.Create(baseUrl + "/agent/result");
        request.Method = "POST";
        request.ContentType = "application/json";
        request.ContentLength = data.Length;
        if (SessionCookie.Length > 0) request.Headers["Cookie"] = SessionCookie;
        using (Stream stream = request.GetRequestStream()) stream.Write(data, 0, data.Length);
        using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
        {
        }
    }

    // The session of the gateway in front of Shannon, replayed on every request.
    static string SessionCookie = "";

    class Reply
    {
        public int Status;
        public string Body = "";
        public string Cookie = "";
    }

    static Reply Send(string url, string method, string body, string cookie)
    {
        Reply reply = new Reply();
        HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
        request.Method = method;
        request.Timeout = 30000;
        if (cookie != null && cookie.Length > 0) request.Headers["Cookie"] = cookie;
        try
        {
            if (body != null)
            {
                byte[] data = new UTF8Encoding(false).GetBytes(body);
                request.ContentType = "application/json";
                request.ContentLength = data.Length;
                using (Stream stream = request.GetRequestStream()) stream.Write(data, 0, data.Length);
            }
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            {
                reply.Status = (int)response.StatusCode;
                reply.Cookie = response.Headers["Set-Cookie"] ?? "";
                using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                    reply.Body = reader.ReadToEnd();
            }
        }
        catch (WebException ex)
        {
            HttpWebResponse response = ex.Response as HttpWebResponse;
            if (response == null)
            {
                reply.Status = 0;
                reply.Body = ex.Message;
                return reply;
            }
            reply.Status = (int)response.StatusCode;
            reply.Cookie = response.Headers["Set-Cookie"] ?? "";
            using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                reply.Body = reader.ReadToEnd();
            response.Close();
        }
        return reply;
    }

    static string CookieValue(string setCookie)
    {
        if (setCookie == null) return "";
        int end = setCookie.IndexOf(';');
        return (end < 0 ? setCookie : setCookie.Substring(0, end)).Trim();
    }

    static Dictionary<string, object> ParseObject(string text)
    {
        try
        {
            return Reader.Parse(text) as Dictionary<string, object>;
        }
        catch (Exception)
        {
            return null;
        }
    }

    static string ErrorOf(string body)
    {
        Dictionary<string, object> map = ParseObject(body);
        string error = Text(Field(map, "error"));
        return error ?? body;
    }

    // Shannon answers an unknown path with {"ok":false,"error":"not found: ..."}; the gateway
    // answers {"error":"Not logged in"}. The body says which one is in front of us.
    static bool IsGateway(string baseUrl)
    {
        Reply reply = Send(baseUrl + "/__gw/api/session", "GET", null, "");
        if (reply.Status == 0) return false;
        Dictionary<string, object> map = ParseObject(reply.Body);
        if (map == null || Field(map, "ok") != null) return false;
        return Text(Field(map, "error")) == "Not logged in";
    }

    // The gateway in front of Shannon: log in, open the app, and keep the session
    // cookie for every request after that.
    static void LoginToGateway(string baseUrl, string user, string password, string app)
    {
        Reply reply = Send(baseUrl + "/__gw/api/session", "POST",
            "{\"name\":" + Quote(user) + ",\"password\":" + Quote(password) + "}", "");
        if (reply.Status == 404)
            throw new Exception("the address is not a gateway");
        if (reply.Status != 200 && reply.Status != 204)
            throw new Exception("the gateway refused the login: " + ErrorOf(reply.Body));
        SessionCookie = CookieValue(reply.Cookie);

        Reply session = Send(baseUrl + "/__gw/api/session", "GET", null, SessionCookie);
        if (session.Status != 200)
            throw new Exception("the gateway did not answer: " + ErrorOf(session.Body));
        Dictionary<string, object> info = ParseObject(session.Body);
        string appId = Text(Field(info, "appId"));
        if (appId == null || appId.Length == 0)
        {
            appId = "";
            StringBuilder names = new StringBuilder();
            List<object> apps = Field(info, "apps") as List<object>;
            if (apps != null)
                foreach (object item in apps)
                {
                    Dictionary<string, object> entry = item as Dictionary<string, object>;
                    string name = Text(Field(entry, "name"));
                    string id = Text(Field(entry, "id"));
                    if (name == null) continue;
                    if (names.Length > 0) names.Append(", ");
                    names.Append(name).Append(" (").Append(id).Append(")");
                    // The app is named by its name or by its id.
                    if (app == null || app.Length == 0) continue;
                    if (name.ToLowerInvariant() == app.ToLowerInvariant()
                        || (id != null && id.ToLowerInvariant() == app.ToLowerInvariant()))
                        appId = id;
                }
            if (appId.Length == 0)
            {
                if (app != null && app.Length > 0)
                    throw new Exception("the gateway has no app named " + app + "; it has: " + names.ToString());
                throw new Exception("the gateway has no app open; pick one with --onegate-app: " + names.ToString());
            }
        }
        Reply opened = Send(baseUrl + "/__gw/api/session/app", "PUT",
            "{\"appId\":" + Quote(appId) + "}", SessionCookie);
        if (opened.Status != 200 && opened.Status != 204)
            throw new Exception("the gateway did not open the app: " + ErrorOf(opened.Body));
    }

    // Listen to Shannon and run what it sends; reconnect whenever the stream ends.
    static void RunAgent(string baseUrl)
    {
        string id = MachineId();
        Console.WriteLine("shannon-agent " + Version + " - agent");
        Console.WriteLine("agent ID: " + id);
        Console.WriteLine();
        Console.WriteLine("stop the tool when the work is done");
        Console.Out.Flush();
        while (true)
        {
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(baseUrl + "/agent/events?client=" + id);
                request.Method = "GET";
                request.Accept = "text/event-stream";
                request.Timeout = 30000;
                request.ReadWriteTimeout = Timeout.Infinite;
                if (SessionCookie.Length > 0) request.Headers["Cookie"] = SessionCookie;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                    {
                        if (!line.StartsWith("data: ")) continue;
                        RunWork(baseUrl, line.Substring(6));
                    }
                }
                Console.Error.WriteLine("the stream ended; reconnecting");
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("no answer from " + baseUrl + ": " + ex.Message);
            }
            Thread.Sleep(3000);
        }
    }

    // ------------------------------------------------------------------ cli

    static void PrintHelp()
    {
        Console.WriteLine("shannon-agent " + Version + " - serve the file API dialect on this machine");
        Console.WriteLine();
        Console.WriteLine("  agent.exe --server [--host <addr>] [--port <n>]");
        Console.WriteLine("  agent.exe <server url>");
        Console.WriteLine("  agent.exe --version");
        Console.WriteLine("  agent.exe --help");
        Console.WriteLine();
        Console.WriteLine("  --host  address to bind (default " + DefaultHost + "; 127.0.0.1 needs no admin rights)");
        Console.WriteLine("  --port  port to listen on (default " + DefaultPort + ")");
        Console.WriteLine("  --ignore-ssl  accept any certificate when the Shannon Web address is https");
        Console.WriteLine("  --onegate-user <name>      log in to the gateway in front of Shannon");
        Console.WriteLine("  --onegate-password <text>  the gateway password");
        Console.WriteLine("  --onegate-app <name|id>    the gateway app to open, such as Shannon Web");
        Console.WriteLine();
        Console.WriteLine("  <server url>  the Shannon Web address to dial out to");
        Console.WriteLine();
        Console.WriteLine("  what to put in the plugin's server_url:");
        Console.WriteLine("    http://<this machine>:" + DefaultPort + "          the Shannon server connects to this machine");
        Console.WriteLine("    http://<this machine>:" + DefaultPort + "/browser  the Shannon browser connects to this machine");
        Console.WriteLine("    the agent ID agent.exe prints      an agent that dialled in to Shannon");
        Console.WriteLine();
        Console.WriteLine("  limitation: only one browser instance. A Shannon on https cannot fetch an http tool, so the browser blocks it.");
        Console.WriteLine();
        Console.WriteLine("  stop the tool when the work is done");
    }

    // The Shannon Web address can be https with a certificate this machine does not
    // trust. With --ignore-ssl, which certificate it is says nothing about the work.
    static void IgnoreCertificates()
    {
        ServicePointManager.ServerCertificateValidationCallback =
            delegate(object sender, System.Security.Cryptography.X509Certificates.X509Certificate certificate,
                     System.Security.Cryptography.X509Certificates.X509Chain chain,
                     System.Net.Security.SslPolicyErrors errors)
            {
                return true;
            };
    }

    static int Main(string[] args)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        bool ignoreSsl = false;

        string mode = null;
        string host = DefaultHost;
        int port = DefaultPort;
        string agentUrl = "";
        string user = "";
        string password = "";
        string app = "";

        for (int i = 0; i < args.Length; i++)
        {
            string arg = args[i];
            if (arg == "--version" || arg == "-v")
            {
                Console.WriteLine("shannon-agent " + Version);
                return 0;
            }
            if (arg == "--help" || arg == "-h")
            {
                PrintHelp();
                return 0;
            }
            if (arg == "--server")
            {
                mode = "server";
                continue;
            }
            if (arg == "--host")
            {
                if (i + 1 < args.Length) host = args[++i];
                continue;
            }
            if (arg == "--port")
            {
                if (i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[++i], NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed)) port = parsed;
                }
                continue;
            }
            if (arg == "--onegate-user")
            {
                if (i + 1 < args.Length) user = args[++i];
                continue;
            }
            if (arg == "--onegate-password" || arg == "--onegate-passowrd")
            {
                if (i + 1 < args.Length) password = args[++i];
                continue;
            }
            if (arg == "--onegate-app")
            {
                if (i + 1 < args.Length) app = args[++i];
                continue;
            }
            if (arg == "--ignore-ssl")
            {
                ignoreSsl = true;
                continue;
            }
            if (arg.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                || arg.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                mode = "agent";
                agentUrl = arg;
                continue;
            }
            Console.Error.WriteLine("unknown option: " + arg);
            PrintHelp();
            return 2;
        }

        if (ignoreSsl) IgnoreCertificates();

        if (mode == "agent")
        {
            string url = agentUrl.Trim().TrimEnd('/');
            if (user.Length > 0)
            {
                if (password.Length == 0)
                {
                    Console.Error.WriteLine("--onegate-user needs the password too: --onegate-password");
                    return 2;
                }
                try
                {
                    LoginToGateway(url, user, password, app);
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine(ex.Message);
                    return 2;
                }
            }
            else if (IsGateway(url))
            {
                Console.Error.WriteLine("the address is a gateway: log in with --onegate-user and --onegate-password, and open the app with --onegate-app");
                return 2;
            }
            RunAgent(url);
            return 0;
        }
        if (mode != "server")
        {
            PrintHelp();
            return 2;
        }
        Serve(host, port);
        return 0;
    }
}
