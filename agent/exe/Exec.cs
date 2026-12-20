using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

static partial class AgentProgram
{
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
            string bash = BashPath();
            string busybox = bash.Length > 0 ? "" : BusyboxPath();
            bool hasBash = bash.Length > 0 || busybox.Length > 0;
            string script;
            string file;
            if (hasBash)
            {
                // The cd sits on line 1 and the command on line 2, as Share My File does it.
                script = command;
                if (!string.IsNullOrEmpty(dir)) script = "cd " + QuoteShell(dir.Replace('\\', '/')) + "\n" + script;
                file = WriteTempScript(script, ".sh", "\n");
            }
            else
            {
                file = WriteTempScript(CmdScript(command, dir), ".cmd", "\r\n");
            }
            try
            {
                job.Status = 200;
                job.Body = RunProcess(hasBash ? (bash.Length > 0 ? bash : busybox) : CmdExe(), file, dir, timeout, !hasBash, bash.Length == 0 && busybox.Length > 0);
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

    // cmd.exe reads the script with the console code page, so the page is set to
    // UTF-8 before the command with non-ASCII characters in it. cmd reads the file
    // a line at a time, so the change takes effect for the lines after it.
    static string CmdScript(string command, string dir)
    {
        StringBuilder script = new StringBuilder();
        script.Append("@echo off\n");
        script.Append("chcp 65001 > nul\n");
        if (!string.IsNullOrEmpty(dir)) script.Append("cd /d \"" + dir + "\"\n");
        script.Append(command);
        if (!command.EndsWith("\n")) script.Append("\n");
        return script.ToString();
    }

    static string CmdExe()
    {
        string comspec = Environment.GetEnvironmentVariable("ComSpec");
        return comspec == null || comspec.Length == 0 ? "cmd.exe" : comspec;
    }

    static string WriteTempScript(string script, string extension, string newline)
    {
        string file = Path.Combine(Path.GetTempPath(), "shannon-agent-" + Guid.NewGuid().ToString("N") + extension);
        byte[] bytes = new UTF8Encoding(false).GetBytes(script.Replace("\r\n", "\n").Replace("\n", newline));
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

    static string RunProcess(string exe, string scriptFile, string dir, int timeout, bool isCmd, bool busybox)
    {
        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = exe;
        // The script is a file, not an argument: passing it inline would have to
        // survive the quoting rules of both Windows and MSYS, and a script with
        // newlines and quotes in it does not.
        info.Arguments = isCmd ? "/c call \"" + scriptFile + "\"" : (busybox ? "sh \"" + scriptFile + "\"" : "\"" + scriptFile + "\"");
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
        o.S("shell", ShellName());
        o.S("stderr", stderr);
        o.S("stdout", stdout);
        o.B("timed_out", timedOut);
        return o.Json();
    }

    // The shell this machine has: bash where Git is installed, the bundled busybox
    // sh elsewhere, cmd.exe as the last resort.
    static string cachedBash;
    static bool bashChecked;

    static string BashPath()
    {
        if (!bashChecked)
        {
            string bash = FindBash();
            cachedBash = bash == null ? "" : bash;
            bashChecked = true;
        }
        return cachedBash;
    }

    static string ShellName()
    {
        if (BashPath().Length > 0) return "bash";
        return BusyboxPath().Length > 0 ? "busybox" : "cmd";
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

    static string cachedBusybox;
    static bool busyboxChecked;
    static readonly object busyboxLock = new object();

    static string BusyboxPath()
    {
        lock (busyboxLock)
        {
            if (!busyboxChecked)
            {
                cachedBusybox = ExtractBusybox();
                busyboxChecked = true;
            }
            return cachedBusybox;
        }
    }

    static string ExtractBusybox()
    {
        try
        {
            using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("Shannon.busybox.exe"))
            {
                if (resource == null) return "";
                string root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                if (string.IsNullOrEmpty(root)) root = Path.GetTempPath();
                string dir = Path.Combine(root, "Shannon", "agent");
                Directory.CreateDirectory(dir);
                // busybox picks its applet from the file name, so the name is fixed.
                string path = Path.Combine(dir, "busybox.exe");
                if (File.Exists(path) && new FileInfo(path).Length == resource.Length) return path;
                string temp = path + "." + Guid.NewGuid().ToString("N");
                using (FileStream file = File.Create(temp)) resource.CopyTo(file);
                try
                {
                    if (File.Exists(path)) File.Delete(path);
                    File.Move(temp, path);
                }
                catch (Exception)
                {
                    try { File.Delete(temp); } catch (Exception) { }
                    if (!File.Exists(path)) return "";
                }
                return path;
            }
        }
        catch (Exception)
        {
            return "";
        }
    }

    static string NewId()
    {
        byte[] bytes = new byte[16];
        using (RNGCryptoServiceProvider random = new RNGCryptoServiceProvider()) random.GetBytes(bytes);
        StringBuilder sb = new StringBuilder(32);
        for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2", CultureInfo.InvariantCulture));
        return sb.ToString();
    }
}
