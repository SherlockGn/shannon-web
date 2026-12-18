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
}
