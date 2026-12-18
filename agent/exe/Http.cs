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
    // ------------------------------------------------------------------ http

    // The addresses a browser can actually reach: 0.0.0.0 only says which interfaces to listen on.
    static List<string> Addresses(string host)
    {
        List<string> list = new List<string>();
        if (host != "0.0.0.0" && host != "*")
        {
            list.Add(host);
            return list;
        }
        try
        {
            foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up) continue;
                foreach (UnicastIPAddressInformation ua in nic.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    if (IPAddress.IsLoopback(ua.Address)) continue;
                    list.Add(ua.Address.ToString());
                }
            }
        }
        catch
        {
        }
        if (list.Count == 0) list.Add("127.0.0.1");
        return list;
    }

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
        List<string> addresses = Addresses(host);
        Console.WriteLine();
        Console.WriteLine("if you want the Shannon server to connect to this machine:");
        foreach (string address in addresses) Console.WriteLine("http://" + address + ":" + port);
        Console.WriteLine();
        Console.WriteLine("if you want the Shannon browser to connect to this machine:");
        foreach (string address in addresses) Console.WriteLine("http://" + address + ":" + port + "/browser");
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
}
