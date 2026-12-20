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

    // What the machine is: it goes with the call that opens the stream, so the server
    // knows who dialled in without asking the machine again.
    static string EventQuery(string id)
    {
        return "client=" + Uri.EscapeDataString(id) +
            "&name=" + Uri.EscapeDataString(Environment.MachineName) +
            "&os=" + Uri.EscapeDataString(SystemName()) +
            "&user=" + Uri.EscapeDataString(Environment.UserName) +
            "&shell=" + Uri.EscapeDataString(ShellName());
    }

    // The Windows version. The registry knows it; Environment.OSVersion answers with
    // the version the program was manifested for, which is older than the machine.
    static string SystemName()
    {
        try
        {
            using (Microsoft.Win32.RegistryKey key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion"))
            {
                if (key != null)
                {
                    int major = Convert.ToInt32(key.GetValue("CurrentMajorVersionNumber", 0));
                    int minor = Convert.ToInt32(key.GetValue("CurrentMinorVersionNumber", 0));
                    string build = Text(key.GetValue("CurrentBuild")) ?? "";
                    if (major > 0) return "Windows " + major + "." + minor + "." + build;
                }
            }
        }
        catch (Exception)
        {
        }
        Version version = Environment.OSVersion.Version;
        return "Windows " + version.Major + "." + version.Minor + "." + version.Build;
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
        request.UserAgent = "Shannon agent (exe)";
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
        request.UserAgent = "Shannon agent (exe)";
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

    // Onegate refuses a logout while an app is open, so the app is closed first.
    static void LogoutFromGateway(string baseUrl)
    {
        if (SessionCookie.Length == 0) return;
        string cookie = SessionCookie;
        SessionCookie = "";
        try
        {
            Send(baseUrl + "/__gw/api/session/app", "DELETE", null, cookie);
            Send(baseUrl + "/__gw/api/session", "DELETE", null, cookie);
        }
        catch (Exception)
        {
        }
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
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(baseUrl + "/agent/events?" + EventQuery(id));
                request.Method = "GET";
                request.UserAgent = "Shannon agent (exe)";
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
}
