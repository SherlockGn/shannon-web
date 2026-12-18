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
}
