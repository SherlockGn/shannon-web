// Shannon remote agent - .NET Framework 4 implementation.
//
// One program, one core: the Share My File dialect (/api/text, /api/files,
// /api/glob, /api/grep, /api/exec, /api/jobs). The core is a pure function
// (method, path, body) -> (status, json); --server wraps it in an HttpListener.
// C# 5 only (the csc.exe that ships with .NET 4 supports nothing newer),
// no third-party dependencies.
//
// The program is split across the .cs files in this folder, one partial class.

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
}
