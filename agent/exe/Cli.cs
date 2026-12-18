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
                    LogoutFromGateway(url);
                    Console.Error.WriteLine(ex.Message);
                    return 2;
                }
                Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
                {
                    LogoutFromGateway(url);
                };
                AppDomain.CurrentDomain.ProcessExit += delegate
                {
                    LogoutFromGateway(url);
                };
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
