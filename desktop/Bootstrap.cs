using System;
using System.IO;
using System.IO.Compression;
using System.Windows.Forms;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using System.Runtime.InteropServices;
using System.Runtime.CompilerServices;
using System.Text;

[assembly: AssemblyTitle("临界点 · DCIM Lab · 独立版")]
[assembly: AssemblyProduct("临界点 · DCIM Lab")]
[assembly: AssemblyDescription("数字存内计算架构实验室")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]
[assembly: ComVisible(false)]

namespace DCIMLab
{
    internal static class Bootstrap
    {
        internal const string Title = "临界点 · DCIM Lab";
        internal static readonly string Base = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        internal static string Data, Runtime, QA;
        internal static int ExitCode = 0;
        internal static bool SafeMode;
        [DllImport("user32.dll", CharSet=CharSet.Unicode)]
        static extern IntPtr FindWindow(string className, string title);
        [DllImport("user32.dll")]
        static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")]
        static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")]
        static extern bool ShowWindow(IntPtr hWnd, int code);

        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                SafeMode = args.Length == 1 && args[0] == "--safe";
                bool testing = args.Length == 1 && args[0] == "--self-test";
                QA = testing ? Path.Combine(Environment.CurrentDirectory, ".cache", "native-check") : null;
                if (testing)
                {
                    Directory.CreateDirectory(QA);
                    ExitCode = 10;
                    File.WriteAllText(Path.Combine(QA, "result.txt"), "running", Encoding.UTF8);
                }
                // Keep the LevelDB manifest path short even when the QA artifacts have a deep path.
                string tests = testing && QA.Length > 130 ? Path.GetTempPath() : QA;
                Data = testing ? Path.Combine(tests, "dl-" + Guid.NewGuid().ToString("N").Substring(0,12)) : Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DCIMCrossover");
                Directory.CreateDirectory(Data);
                bool owned;
                using (var gate = new Mutex(true, @"Local\DCIMCrossover.1" + (testing ? ".validation" : ""), out owned))
                {
                    if (!owned)
                    {
                        if (!testing)
                        {
                            IntPtr win = FindWindow(null, Title);
                            if (win != IntPtr.Zero)
                            {
                                if (IsIconic(win)) ShowWindow(win, 9);
                                SetForegroundWindow(win);
                            }
                        }
                        return testing ? 11 : 0;
                    }
                    try
                    {
                        Runtime = Install();
                        AppDomain.CurrentDomain.AssemblyResolve += Resolve;
                        Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs e) { Fail(e.Exception); Application.Exit(); };
                        Start();
                    }
                    finally { gate.ReleaseMutex(); }
                }
            }
            catch (Exception e) { Fail(e); }
            return ExitCode;
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Start()
        {
            using (var form = new Studio()) Application.Run(form);
        }
        internal static void Fail(Exception e)
        {
            ExitCode = 1;
            if (QA != null) File.WriteAllText(Path.Combine(QA, "result.txt"), e.ToString(), Encoding.UTF8);
            else MessageBox.Show("未能打开工作台。请确认 Windows x64 已安装 Microsoft Edge WebView2 运行时，并检查本地应用目录是否可写。\n\n"
                + e.GetBaseException().Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        static Assembly Resolve(object sender, ResolveEventArgs e)
        {
            string name = new AssemblyName(e.Name).Name;
            if (name != "Microsoft.Web.WebView2.WinForms" && name != "Microsoft.Web.WebView2.Core") return null;
            return Assembly.LoadFrom(Path.Combine(Runtime, name + ".dll"));
        }
        internal static string Hash(Stream stream)
        {
            using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }
        internal static string HashFile(string file)
        {
            using (var f = File.OpenRead(file)) return Hash(f);
        }
        // The application is a single file. Validate every embedded byte before
        // loading the runtime or serving static content from the local profile.
        static string Install()
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            {
                string key = Hash(stream).Substring(0, 20);
                string root = Path.GetFullPath(Path.Combine(Data, "Runtime", key));
                Directory.CreateDirectory(root);
                stream.Position = 0;
                using (var archive = new ZipArchive(stream, ZipArchiveMode.Read))
                {
                    foreach (var item in archive.Entries)
                    {
                        if (String.IsNullOrEmpty(item.Name)) continue;
                        string file = Path.GetFullPath(Path.Combine(root, item.FullName.Replace('/', '\\')));
                        if (!file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("资源路径无效");
                        Directory.CreateDirectory(Path.GetDirectoryName(file));
                        string expected;
                        using (var part = item.Open()) expected = Hash(part);
                        if (File.Exists(file) && HashFile(file) == expected) continue;
                        using (var part = item.Open())
                        using (var output = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None))
                            part.CopyTo(output);
                        if (HashFile(file) != expected) throw new IOException("本机资源校验失败");
                    }
                }
                return root;
            }
        }
    }
}
