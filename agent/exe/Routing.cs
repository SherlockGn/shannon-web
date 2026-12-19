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
            o.S("shell", ShellName());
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
}
