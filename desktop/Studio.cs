using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DCIMLab
{
    internal sealed partial class Studio : Form
    {
        const string LocalHost = "dcimcrossover.example";
        const string Origin = "https://" + LocalHost;
        readonly WebView2 browser = new WebView2();
        readonly bool testing = Bootstrap.QA != null;
        CoreWebView2Environment environment;
        bool closing, allowClose, exporting;
        internal Studio()
        {
            Text = Bootstrap.Title;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.Dpi;
            BackColor = Color.FromArgb(16,21,26);
            MinimumSize = new Size(860,580);
            var area = Screen.PrimaryScreen.WorkingArea;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(Math.Min(1586,area.Width-80), Math.Min(992,area.Height-98));
            if (testing)
            {
                WindowState = FormWindowState.Normal;
                ShowInTaskbar = false;
                FormBorderStyle = FormBorderStyle.None;
                StartPosition = FormStartPosition.Manual;
                Opacity = 0.01;
                Location = new Point(-4000,-3000);
                ClientSize = new Size(1586,992);
            }
            browser.Dock = DockStyle.Fill;
            browser.DefaultBackgroundColor = BackColor;
            Controls.Add(browser);
            Shown += OnShown;
            FormClosing += CheckClosing;
        }
        static bool IsApp(string address)
        {
            Uri uri;
            return Uri.TryCreate(address, UriKind.Absolute, out uri) && uri.Scheme == "https" &&
                   uri.Host == LocalHost && uri.IsDefaultPort && String.IsNullOrEmpty(uri.UserInfo);
        }
        async void OnShown(object sender, EventArgs args)
        {
            try
            {
                double dpi;
                using (var graphics = CreateGraphics()) dpi = graphics.DpiX / 96.0;
                var area = Screen.FromHandle(Handle).WorkingArea;
                if (!testing && (area.Width / dpi < 1540 || area.Height / dpi < 920))
                    WindowState = FormWindowState.Maximized;
                else
                {
                    var width = (int)Math.Round(1586 * dpi);
                    var height = (int)Math.Round(992 * dpi);
                    ClientSize = testing ? new Size(width,height) : new Size(Math.Min(width,area.Width-70),Math.Min(height,area.Height-86));
                    if (!testing) CenterToScreen();
                }
                CoreWebView2Environment.SetLoaderDllFolderPath(Bootstrap.Runtime);
                environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Bootstrap.Data, "Profile"));
                if (IsDisposed) return;
                await browser.EnsureCoreWebView2Async(environment);
                var web = browser.CoreWebView2;
                var settings = web.Settings;
                settings.AreDevToolsEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.IsGeneralAutofillEnabled = false;
                settings.IsPasswordAutosaveEnabled = false;
                settings.IsWebMessageEnabled = true;
                settings.IsBuiltInErrorPageEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = false;
                web.SetVirtualHostNameToFolderMapping(LocalHost, Path.Combine(Bootstrap.Runtime,"web"), CoreWebView2HostResourceAccessKind.Deny);
                web.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs e) {
                    if (!IsApp(e.Uri)) e.Cancel = true;
                };
                web.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs e) {
                    e.Handled = true;
                    if (!testing && e.IsUserInitiated && Regex.IsMatch(e.Uri, @"^https://ieeexplore\.ieee\.org/document/[0-9]{5,12}/?$"))
                    {
                        var target = e.Uri;
                        BeginInvoke(new Action(delegate { ShellOpen(target); }));
                    }
                };
                web.PermissionRequested += delegate(object s, CoreWebView2PermissionRequestedEventArgs e) { e.State = CoreWebView2PermissionState.Deny; };
                web.WebMessageReceived += HandleMessage;
                web.DownloadStarting += OnDownload;
                web.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs e) {
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                        Abort(new Exception("页面进程意外退出，请重新启动。"));
                };
                web.NavigationCompleted += delegate(object s, CoreWebView2NavigationCompletedEventArgs e) {
                    if (!e.IsSuccess) Abort(new Exception("本地页面打开失败，"+ e.WebErrorStatus));
                };
                web.Navigate(Origin + "/index.html" + (Bootstrap.SafeMode ? "?safe=1" : ""));
                if (testing) await ValidatePackage();
            }
            catch (Exception e) { Abort(e); }
        }
        async void CheckClosing(object sender, FormClosingEventArgs e)
        {
            if (testing || allowClose || browser.CoreWebView2==null) return;
            e.Cancel=true;
            if (closing || exporting) return;
            closing=true;
            try
            {
                await Task.Delay(60);
                for (int i=0;i<40;i++)
                {
                    var busy=await browser.CoreWebView2.ExecuteScriptAsync("document.documentElement.hasAttribute('data-saving')");
                    if (busy!="true") break;
                    await Task.Delay(50);
                }
                if (await browser.CoreWebView2.ExecuteScriptAsync("document.querySelector('.store-issue')!==null || document.documentElement.hasAttribute('data-saving')")=="true" &&
                    MessageBox.Show(this,"部分数据可能尚未写入本地。仍要关闭吗？建议先到设置导出备份。",Bootstrap.Title,
                    MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)
                { closing=false;return; }
            }
            catch { }
            allowClose=true;
            BeginInvoke(new Action(Close));
        }
        void Abort(Exception error)
        {
            if (IsDisposed || Disposing || closing) return;
            allowClose=true;
            Bootstrap.Fail(error);
            Close();
        }
        void Alert(string msg)
        {
            if (testing) throw new InvalidOperationException(msg);
            MessageBox.Show(this,msg,Bootstrap.Title,MessageBoxButtons.OK,MessageBoxIcon.Information);
        }
        void ShellOpen(string name)
        {
            try { Process.Start(new ProcessStartInfo(name){UseShellExecute=true}); }
            catch(Exception e) { Alert("系统没有成功打开该文件或链接。\n"+e.Message); }
        }
        void HandleMessage(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            if (!IsApp(args.Source)) return;
            string command;
            try { command=args.TryGetWebMessageAsString(); } catch { return; }
            if (String.IsNullOrEmpty(command)) return;
            BeginInvoke(new Action(async delegate {
                try
                {
                    if (command=="print") await SavePdf();
                    else if (!testing && command=="help") ShellOpen(Path.Combine(Bootstrap.Runtime,"web","manual.html"));
                }
                catch(Exception e) { if (testing) Abort(e); else Alert(e.Message); }
            }));
        }
        static string CleanName(string name)
        {
            string safe = Regex.Replace(name,@"[^\p{L}\p{N}._ -]","_").Trim(' ','.');
            if (safe.Length>190) safe=safe.Substring(0,176)+Path.GetExtension(safe);
            return safe;
        }
        void OnDownload(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            var op=e.DownloadOperation;
            var name=CleanName(Path.GetFileName(e.ResultFilePath));
            var extension=Path.GetExtension(name).ToLowerInvariant();
            if ((!op.Uri.StartsWith("blob:"+Origin+"/",StringComparison.Ordinal) && !IsApp(op.Uri)) ||
                !Regex.IsMatch(extension,@"^\.(csv|txt|md|html|json|zip|rpt|vcd|sv|mem)$"))
            {e.Cancel=true;return;}
            var wait=e.GetDeferral();
            e.Handled=true;
            BeginInvoke(new Action(delegate {
                try
                {
                    string target = testing ? Path.Combine(Bootstrap.QA,"test-download"+extension) : ChooseSave(name,extension);
                    if (String.IsNullOrEmpty(target)) e.Cancel=true;
                    else
                    {
                        e.ResultFilePath=target;
                        op.StateChanged += delegate {
                            if (op.State==CoreWebView2DownloadState.Interrupted)
                            {
                                var reason=op.InterruptReason.ToString();
                                BeginInvoke(new Action(delegate { if (testing) Abort(new IOException(reason)); else Alert("文件未能保存。\n"+reason); }));
                            }
                        };
                    }
                }
                catch (Exception ex) {e.Cancel=true;if (testing) Abort(ex);else Alert(ex.Message);}
                finally {wait.Complete();}
            }));
        }
        string ChooseSave(string name,string ext)
        {
            using (var saver=new SaveFileDialog())
            {
                saver.Title="保存到本机";
                saver.DefaultExt=ext.Substring(1);
                saver.FileName=name;
                saver.Filter=ext.Substring(1).ToUpperInvariant()+" 文件|*"+ext;
                saver.CheckPathExists=true;
                saver.OverwritePrompt=true;
                saver.RestoreDirectory=true;
                if (saver.ShowDialog(this)!=DialogResult.OK) return null;
                if (!Path.GetExtension(saver.FileName).Equals(ext,StringComparison.OrdinalIgnoreCase))
                    throw new IOException("请保留 "+ext+" 文件扩展名。");
                return saver.FileName;
            }
        }
        async Task SavePdf()
        {
            if (exporting) return;
            exporting=true;
            try
            {
                string target=testing?Path.Combine(Bootstrap.QA,"review.pdf"):ChooseSave("DCIM-评审-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".pdf",".pdf");
                if (target==null) return;
                var settings=environment.CreatePrintSettings();
                settings.ShouldPrintBackgrounds=true;
                settings.ShouldPrintHeaderAndFooter=false;
                settings.MediaSize=CoreWebView2PrintMediaSize.Custom;
                settings.PageHeight=297.0/25.4;
                settings.PageWidth=210.0/25.4;
                settings.MarginTop=settings.MarginBottom=settings.MarginLeft=settings.MarginRight=14.0/25.4;
                bool saved=await browser.CoreWebView2.PrintToPdfAsync(target,settings);
                if (!saved) throw new IOException("PDF 未能保存，请关闭占用目标文件的程序。");
                if (!testing) Alert("已保存 A4 评审页。\n"+target);
            }
            finally {exporting=false;}
        }
    }
}
