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
}
